import type {
  GenericDataModel,
  GenericMutationCtx,
  GenericQueryCtx,
  IndexRange,
} from 'convex/server'
import type { GenericId } from 'convex/values'

import { readAuthSessionAdmission } from './session-generation'

interface EqualityRange {
  eq(field: string, value: string): EqualityRange
}

/** An exact range over a generated compound index, in the index's field order. */
export function equalityRange(...bounds: ReadonlyArray<readonly [field: string, value: string]>) {
  return (query: unknown): IndexRange =>
    bounds.reduce(
      (range, [field, value]) => range.eq(field, value),
      query as EqualityRange,
    ) as unknown as IndexRange
}

function strings(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every((v) => typeof v === 'string') &&
    new Set(value).size === value.length
  )
}

/** Existing provider rows are the only authority. Renewal never outlives the original session. */
export async function admitOAuthRefresh(
  ctx: GenericQueryCtx<GenericDataModel>,
  row: Record<string, unknown>,
  creating = false,
): Promise<{ expiresAt: number; grantId: string } | null> {
  if (
    typeof row.sessionId !== 'string' ||
    typeof row.userId !== 'string' ||
    typeof row.clientId !== 'string' ||
    !strings(row.resources) ||
    row.resources.length !== 1 ||
    !strings(row.scopes) ||
    !row.scopes.includes('offline_access') ||
    // A stored row without a consent binding was issued by a 1.0 beta: it never renews.
    (!creating && typeof row.bcnConsentId !== 'string')
  )
    return null
  const admission = await readAuthSessionAdmission(ctx, {
    sessionId: row.sessionId,
    userId: row.userId,
  })
  if (!admission) return null
  const clientId = row.clientId
  const userId = row.userId
  const identifier = row.resources[0]!
  const [client, resource, link, consents] = await Promise.all([
    ctx.db
      .query('oauthClient')
      .withIndex('clientId', (q) => q.eq('clientId', clientId))
      .unique(),
    ctx.db
      .query('oauthResource')
      .withIndex('identifier', (q) => q.eq('identifier', identifier))
      .unique(),
    ctx.db
      .query('oauthClientResource')
      .withIndex(
        'clientId_resourceId',
        equalityRange(['clientId', clientId], ['resourceId', identifier]),
      )
      .unique(),
    // Not unique in the database: a duplicate denies renewal, like the live check.
    ctx.db
      .query('oauthConsent')
      .withIndex('clientId_userId', equalityRange(['clientId', clientId], ['userId', userId]))
      .take(2),
  ])
  const consent = consents.length === 1 ? consents[0] : undefined
  if (
    !client ||
    client.disabled === true ||
    !strings(client.scopes) ||
    !resource ||
    resource.disabled === true ||
    !link ||
    !consent ||
    !strings(consent.scopes) ||
    !strings(consent.resources) ||
    !consent.resources.includes(identifier)
  )
    return null
  if ((!creating || row.bcnConsentId != null) && row.bcnConsentId !== consent.id) return null
  if (typeof consent.id !== 'string') return null
  const clientScopes = client.scopes
  const consentScopes = consent.scopes
  const resourceScopes = resource.allowedScopes
  if (
    row.scopes.some(
      (scope) =>
        !clientScopes.includes(scope) ||
        !consentScopes.includes(scope) ||
        (resourceScopes != null && (!strings(resourceScopes) || !resourceScopes.includes(scope))),
    )
  )
    return null
  return { expiresAt: admission.session.expiresAt as number, grantId: consent.id }
}

export async function prepareOAuthRefreshCreate(
  ctx: GenericMutationCtx<GenericDataModel>,
  row: Record<string, unknown>,
  parentId: string | undefined,
): Promise<Record<string, unknown>> {
  const admission = await admitOAuthRefresh(ctx, row, true)
  if (!admission || typeof row.expiresAt !== 'number') throw new Error('AUTH_OAUTH_REFRESH_INVALID')
  let expiresAt = Math.min(row.expiresAt, admission.expiresAt)
  if (parentId) {
    const parent = await ctx.db
      .query('oauthRefreshToken')
      .withIndex('id', (q) => q.eq('id', parentId))
      .unique()
    if (
      !parent ||
      parent.rotatedAt == null ||
      parent.revoked == null ||
      parent.clientId !== row.clientId ||
      parent.userId !== row.userId ||
      parent.sessionId !== row.sessionId ||
      parent.bcnConsentId !== admission.grantId ||
      !strings(parent.scopes) ||
      !strings(parent.resources) ||
      !strings(row.scopes) ||
      !strings(row.resources)
    )
      throw new Error('AUTH_OAUTH_REFRESH_INVALID')
    if (typeof parent.expiresAt !== 'number' || parent.expiresAt <= Date.now())
      throw new Error('AUTH_OAUTH_REFRESH_INVALID')
    expiresAt = Math.min(expiresAt, parent.expiresAt)
    const scopes = parent.scopes
    const resources = parent.resources
    if (
      row.scopes.some((scope) => !scopes.includes(scope)) ||
      row.resources.some((resource) => !resources.includes(resource))
    )
      throw new Error('AUTH_OAUTH_REFRESH_INVALID')
  }
  return { ...row, expiresAt, bcnConsentId: admission.grantId }
}

const EXPIRED_REFRESH_BATCH = 32

/**
 * Deletes up to 32 refresh rows that had expired at `now`, of any user, oldest
 * expiry first. Only expired rows: a used row must stay until then, because its
 * return is the sign of theft that ends the connection. The provider refuses an
 * expired token before it looks for reuse, and a successor never outlives its
 * parent, so once a used row expires there is no connection left to protect.
 * Reads and deletes at most 32 `oauthRefreshToken` rows; runs no delete triggers.
 */
export async function deleteExpiredOAuthRefreshRows(
  ctx: GenericMutationCtx<GenericDataModel>,
  now: number,
): Promise<number> {
  const expired = await ctx.db
    .query('oauthRefreshToken')
    // Without the lower bound the range would include rows without an expiry.
    .withIndex('expiresAt', (q) => q.gt('expiresAt', null).lte('expiresAt', now))
    .take(EXPIRED_REFRESH_BATCH)
  for (const row of expired) await ctx.db.delete(row._id as GenericId<'oauthRefreshToken'>)
  return expired.length
}

/** A provider family-reuse/revoke decision also revokes consent, denying outstanding JWTs. */
export async function revokeOAuthRefreshConsent(
  ctx: GenericMutationCtx<GenericDataModel>,
  rows: readonly Record<string, unknown>[],
): Promise<void> {
  const seen = new Set<string>()
  for (const row of rows) {
    if (typeof row.clientId !== 'string' || typeof row.userId !== 'string') continue
    const clientId = row.clientId
    const userId = row.userId
    const key = JSON.stringify([clientId, userId, row.bcnConsentId])
    if (seen.has(key)) continue
    seen.add(key)
    const consent = await ctx.db
      .query('oauthConsent')
      .withIndex('clientId_userId', equalityRange(['clientId', clientId], ['userId', userId]))
      .unique()
    if (consent && consent.id === row.bcnConsentId && typeof consent._id === 'string') {
      const id = ctx.db.normalizeId('oauthConsent', consent._id)
      if (id) await ctx.db.delete(id)
    }
  }
}
