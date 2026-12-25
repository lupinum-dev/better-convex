/*
 * Adapted from get-convex/better-auth at
 * c628916b451a6b4cff0f5464f134475464b1a6da (Apache-2.0).
 * All race-sensitive reads and writes stay in the same Convex mutation.
 */
/* eslint-disable @typescript-eslint/no-explicit-any -- the component is generated from a dynamic schema */
import {
  internalMutationGeneric,
  makeFunctionReference,
  mutationGeneric,
  paginationOptsValidator,
  paginationResultValidator,
  queryGeneric,
  type FunctionHandle,
  type GenericQueryCtx,
  type GenericMutationCtx,
  type SchemaDefinition,
} from 'convex/server'
import { v, type GenericId } from 'convex/values'

import {
  JWKS_GRACE_PERIOD_SECONDS,
  describeKeyIdForLog,
  isPrunableSigningKeyExpiry,
  normalizeSigningKeyCandidate,
  normalizeSigningKeyPruneBatchSize,
  reportCurrentSigningKeyInvalid,
  signingKeyCandidateValidator,
  storedSigningKeyDocumentIssue,
  warnRetiredSigningKeySkipped,
} from '../jwks-rotation'
import { oauthLiveAccessArgs, readOAuthLiveGrant } from '../oauth-live-access'
import {
  admitOAuthRefresh,
  deleteExpiredOAuthRefreshRows,
  equalityRange,
  prepareOAuthRefreshCreate,
  revokeOAuthRefreshConsent,
} from '../oauth-refresh'
import {
  assertSessionGenerationUpdate,
  currentSessionOrNull,
  invalidateSessionCollection,
  prepareSessionGenerationCreate,
  readAuthSessionAdmission,
  sessionGenerationAuthority,
  withSessionGenerationSelect,
} from '../session-generation'
import type { AuthFieldMetadata, AuthSchemaMetadata } from './metadata'
import {
  assertAuthSchemaMatchesMetadata,
  getAuthFieldMetadata,
  getAuthModelMetadata,
} from './metadata'
import {
  authDocumentValidator,
  authValueValidator,
  collectAuthRows,
  countAuthRows,
  findAuthRows,
  matchesAuthWhere,
  paginateAuthRows,
  toBetterAuthDocument,
  validateAuthReadArgs,
  type AuthDocument,
  type AuthReadArgs,
  type AuthWhere,
} from './query'
import { AUTH_BULK_OPERATION_LIMIT, createAuthRelationshipEngine } from './relationships'

const whereValidator = v.object({
  field: v.string(),
  operator: v.optional(
    v.union(
      v.literal('lt'),
      v.literal('lte'),
      v.literal('gt'),
      v.literal('gte'),
      v.literal('eq'),
      v.literal('in'),
      v.literal('not_in'),
      v.literal('ne'),
      v.literal('contains'),
      v.literal('starts_with'),
      v.literal('ends_with'),
    ),
  ),
  value: authValueValidator,
  connector: v.optional(v.union(v.literal('AND'), v.literal('OR'))),
  mode: v.optional(v.union(v.literal('sensitive'), v.literal('insensitive'))),
})

const readArgs = {
  model: v.string(),
  where: v.optional(v.array(whereValidator)),
  select: v.optional(v.array(v.string())),
  sortBy: v.optional(
    v.object({
      field: v.string(),
      direction: v.union(v.literal('asc'), v.literal('desc')),
    }),
  ),
  offset: v.optional(v.number()),
}

// The generated adapter module owns this chain inside its component namespace.
const expireSessionReference = makeFunctionReference<
  'mutation',
  { storageId: GenericId<'session'> },
  null
>('adapter:expireSession')

const pruneRateLimitsReference = makeFunctionReference<'mutation', Record<string, never>, null>(
  'adapter:pruneRateLimits',
)

// A user delete removes at most this many sessions with the user; more go through
// expireSession, so the rest of the cascade keeps room within the bulk limit.
const SESSION_CASCADE_LIMIT = AUTH_BULK_OPERATION_LIMIT / 2
// Convex refuses to schedule more than 5 years ahead. An expiry job for a
// longer-lived row runs at this horizon instead, finds the row unexpired, and
// schedules itself again.
const EXPIRY_SCHEDULE_HORIZON_MS = 365 * 24 * 60 * 60 * 1000
const expiryRunAt = (expiresAt: number) =>
  Math.min(expiresAt, Date.now() + EXPIRY_SCHEDULE_HORIZON_MS)

const expireVerificationReference = makeFunctionReference<
  'mutation',
  { storageId: GenericId<'verification'> },
  null
>('adapter:expireVerification')

// Expired refresh rows go through deleteMany, not a function of their own: a
// local component lists its exports by hand and would lack a new one.
const deleteManyReference = makeFunctionReference<
  'mutation',
  { model: string; where: AuthWhere[] },
  number
>('adapter:deleteMany')

export interface DefineAuthAdapterFunctionsOptions<Schema extends SchemaDefinition<any, any>> {
  schema: Schema
  metadata: AuthSchemaMetadata
}

function assertRecord(value: unknown, code: string): asserts value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(code)
}

function assertValue(field: AuthFieldMetadata, value: unknown): void {
  if (value === null) {
    if (!field.nullable) throw new Error(`AUTH_FIELD_NULL_FORBIDDEN:${field.physicalName}`)
    return
  }
  switch (field.kind) {
    case 'string':
    case 'json':
      if (typeof value !== 'string') throw new Error(`AUTH_FIELD_TYPE:${field.physicalName}`)
      return
    case 'number':
    case 'date':
      if (typeof value !== 'number' || !Number.isFinite(value)) {
        throw new TypeError(`AUTH_FIELD_TYPE:${field.physicalName}`)
      }
      return
    case 'boolean':
      if (typeof value !== 'boolean') throw new Error(`AUTH_FIELD_TYPE:${field.physicalName}`)
      return
    case 'string[]':
      if (!Array.isArray(value) || value.some((entry) => typeof entry !== 'string')) {
        throw new Error(`AUTH_FIELD_TYPE:${field.physicalName}`)
      }
      return
    case 'number[]':
      if (
        !Array.isArray(value) ||
        value.some((entry) => typeof entry !== 'number' || !Number.isFinite(entry))
      ) {
        throw new Error(`AUTH_FIELD_TYPE:${field.physicalName}`)
      }
  }
}

function normalizeCreate(
  metadata: AuthSchemaMetadata,
  modelName: string,
  input: unknown,
): Record<string, unknown> {
  assertRecord(input, 'AUTH_CREATE_DATA_INVALID')
  const model = getAuthModelMetadata(metadata, modelName)
  const result: Record<string, unknown> = {}
  for (const key of Object.keys(input)) getAuthFieldMetadata(metadata, modelName, key)
  for (const field of Object.values(model.fields)) {
    const value = input[field.physicalName]
    if (value === undefined) {
      if (field.nullable) {
        result[field.physicalName] = null
        continue
      }
      throw new Error(`AUTH_FIELD_REQUIRED:${modelName}.${field.physicalName}`)
    }
    assertValue(field, value)
    result[field.physicalName] = value
  }
  if (typeof result.id !== 'string' || result.id.length === 0) {
    throw new Error(`AUTH_LOGICAL_ID_REQUIRED:${modelName}`)
  }
  return result
}

function normalizeUpdate(
  metadata: AuthSchemaMetadata,
  modelName: string,
  input: unknown,
  options: { allowEmpty?: boolean; allowUnique: boolean },
): Record<string, unknown> {
  assertRecord(input, 'AUTH_UPDATE_DATA_INVALID')
  const result: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(input)) {
    if (value === undefined) continue
    const field = getAuthFieldMetadata(metadata, modelName, key)
    if (!field.updatable || field.logicalName === 'id') {
      throw new Error(`AUTH_FIELD_IMMUTABLE:${modelName}.${field.physicalName}`)
    }
    if (!options.allowUnique && field.unique) {
      throw new Error(`AUTH_BULK_UNIQUE_UPDATE_FORBIDDEN:${modelName}.${field.physicalName}`)
    }
    assertValue(field, value)
    result[field.physicalName] = value
  }
  if (!options.allowEmpty && Object.keys(result).length === 0) throw new Error('AUTH_UPDATE_EMPTY')
  return result
}

function readShape(args: Record<string, unknown>): AuthReadArgs {
  return {
    model: args.model as string,
    where: args.where as AuthWhere[] | undefined,
    select: args.select as string[] | undefined,
    sortBy: args.sortBy as AuthReadArgs['sortBy'],
    offset: args.offset as number | undefined,
  }
}

async function assertUniqueConstraints(
  ctx: any,
  schema: SchemaDefinition<any, any>,
  metadata: AuthSchemaMetadata,
  modelName: string,
  changes: Record<string, unknown>,
  current?: Record<string, unknown>,
): Promise<void> {
  const model = getAuthModelMetadata(metadata, modelName)
  const data = current ? { ...current, ...changes } : changes
  for (const index of model.indexes) {
    if (index.unique !== true) continue
    if (current && index.fields.every((fieldName) => !(fieldName in changes))) continue
    const where: AuthWhere[] = []
    let complete = true
    for (const fieldName of index.fields) {
      const value = data[fieldName]
      if (value === null || value === undefined) {
        complete = false
        break
      }
      where.push({ field: fieldName, operator: 'eq', value: value as never })
    }
    if (!complete) continue
    const matches = await findAuthRows(
      ctx,
      schema,
      metadata,
      {
        model: modelName,
        where,
      },
      2,
    )
    if (matches.some((row) => row._id !== current?._id)) {
      throw new Error(`AUTH_UNIQUE_CONFLICT:${modelName}.${index.descriptor}`)
    }
  }
}

function assertBulkUniqueConstraints(
  metadata: AuthSchemaMetadata,
  modelName: string,
  patch: Record<string, unknown>,
  rows: readonly Record<string, unknown>[],
): void {
  const model = getAuthModelMetadata(metadata, modelName)
  for (const index of model.indexes) {
    if (index.unique !== true || !index.fields.some((field) => field in patch)) continue
    const seen = new Set<string>()
    for (const current of rows) {
      const candidate = { ...current, ...patch }
      const values = index.fields.map((field) => candidate[field])
      if (values.some((value) => value === null || value === undefined)) continue
      const key = JSON.stringify(values)
      if (seen.has(key)) throw new Error(`AUTH_UNIQUE_CONFLICT:${modelName}.${index.descriptor}`)
      seen.add(key)
    }
  }
}

async function runTrigger(
  ctx: any,
  handle: string | undefined,
  payload: Record<string, unknown>,
): Promise<void> {
  if (!handle) return
  await ctx.runMutation(handle as unknown as FunctionHandle<'mutation'>, payload)
}

function oneOrNull(
  rows: Record<string, unknown>[],
  operation: string,
): Record<string, unknown> | null {
  if (rows.length === 0) return null
  if (rows.length > 1) throw new Error(`${operation}_MATCHED_MULTIPLE_ROWS`)
  return rows[0] ?? null
}

export function defineAuthAdapterFunctions<Schema extends SchemaDefinition<any, any>>({
  schema,
  metadata,
}: DefineAuthAdapterFunctionsOptions<Schema>) {
  assertAuthSchemaMatchesMetadata(schema, metadata)
  const generationAuthority = sessionGenerationAuthority(metadata)
  const relationships = createAuthRelationshipEngine({
    schema,
    metadata,
    runTrigger,
    // A user with more sessions than one delete can hold keeps them out of the
    // cascade. They are inert at once, because every session check reads the
    // user, and expireSession deletes them in batches right after.
    deferCascade: async (ctx, childModel, parentModel, parent) => {
      if (
        !generationAuthority ||
        childModel !== generationAuthority.sessionModel ||
        parentModel !== generationAuthority.userModel ||
        typeof parent.id !== 'string'
      ) {
        return false
      }
      const userId = parent.id
      const sessions = await ctx.db
        .query('session')
        .withIndex('userId', (q: any) => q.eq('userId', userId))
        .take(SESSION_CASCADE_LIMIT + 1)
      if (sessions.length <= SESSION_CASCADE_LIMIT) return false
      await ctx.scheduler.runAfter(0, expireSessionReference, { storageId: sessions[0]._id })
      return true
    },
  })
  const readSelect = (model: string, select: readonly string[] | undefined) =>
    generationAuthority ? withSessionGenerationSelect(model, select, generationAuthority) : select
  const currentRow = async (
    ctx: GenericQueryCtx<any>,
    model: string,
    row: Record<string, unknown> | null,
  ): Promise<Record<string, unknown> | null> =>
    generationAuthority && model === generationAuthority.sessionModel
      ? await currentSessionOrNull(ctx, row, generationAuthority)
      : row
  function document(
    model: string,
    row: Record<string, unknown>,
    select?: readonly string[],
  ): AuthDocument
  function document(
    model: string,
    row: Record<string, unknown> | null,
    select?: readonly string[],
  ): AuthDocument | null
  function document(
    model: string,
    row: Record<string, unknown> | null,
    select?: readonly string[],
  ): AuthDocument | null {
    return toBetterAuthDocument(
      row,
      select?.length ? select : Object.keys(getAuthModelMetadata(metadata, model).fields),
    )
  }
  const scheduleRateLimitCleanup = async (
    ctx: GenericMutationCtx<any>,
    retentionWindow: number,
  ) => {
    const pending = await ctx.db.query('bcnRateLimitCleanup').unique()
    if (pending) {
      if (pending.retentionWindow < retentionWindow)
        await ctx.db.patch(pending._id, { retentionWindow })
      return
    }
    await ctx.db.insert('bcnRateLimitCleanup', { retentionWindow })
    await ctx.scheduler.runAfter(0, pruneRateLimitsReference, {})
  }
  const oauthGrantModels = ['oauthClient', 'oauthResource', 'oauthClientResource', 'oauthConsent']
  const hasOAuthGrantModels = oauthGrantModels.every((model) =>
    Object.hasOwn(metadata.models, model),
  )
  // A local component generated before 1.4 has no such index and must keep
  // renewing; it deletes nothing until the app regenerates its auth schema.
  const canDeleteExpiredRefreshRows =
    metadata.models.oauthRefreshToken?.indexes.some((index) => index.descriptor === 'expiresAt') ===
    true
  const assertOwnedFieldsUntouched = (model: string, patch: Record<string, unknown>) => {
    if (generationAuthority) assertSessionGenerationUpdate(model, patch, generationAuthority)
  }
  return {
    // Reads one scheduling singleton and the lastRequest index. Deletes at most
    // 128 rateLimit rows per mutation; only rate-limit subscriptions are invalidated.
    pruneRateLimits: internalMutationGeneric({
      args: {},
      returns: v.null(),
      handler: async (ctx) => {
        const pending = await ctx.db.query('bcnRateLimitCleanup').unique()
        if (!pending) return null
        const cutoff = Date.now() - pending.retentionWindow
        const stale = await ctx.db
          .query('rateLimit')
          .withIndex('lastRequest', (q) => q.lt('lastRequest', cutoff))
          .take(AUTH_BULK_OPERATION_LIMIT)
        for (const row of stale) await ctx.db.delete(row._id)
        if (stale.length === AUTH_BULK_OPERATION_LIMIT) {
          await ctx.scheduler.runAfter(0, pruneRateLimitsReference, {})
        } else {
          const oldest = await ctx.db.query('rateLimit').withIndex('lastRequest').first()
          if (oldest) {
            // Keep the singleton through the chain, including the next expiry, so
            // bursts schedule only one sweep and one-time keys are eventually removed.
            await ctx.scheduler.runAt(
              oldest.lastRequest + pending.retentionWindow + 1,
              pruneRateLimitsReference,
              {},
            )
          } else {
            await ctx.db.delete(pending._id)
          }
        }
        return null
      },
    }),

    // Scheduled at creation; follows extended expiry and deletes the row once it lapses.
    // A session whose user is gone has ended too: it deletes that user's sessions,
    // at most 128 per run, and schedules itself again until none is left.
    expireSession: internalMutationGeneric({
      args: { storageId: v.id('session') },
      returns: v.null(),
      handler: async (ctx, args) => {
        const session = await ctx.db.get('session', args.storageId)
        if (!session) return null
        const userId = session.userId
        const user =
          typeof userId === 'string'
            ? await ctx.db
                .query('user')
                .withIndex('id', (q) => q.eq('id', userId))
                .unique()
            : null
        // The owner check comes first: a deleted user's sweep may start from a
        // session that has already expired and must still reach the others.
        if (user) {
          const expiresAt = session.expiresAt
          if (
            typeof expiresAt !== 'number' ||
            !Number.isSafeInteger(expiresAt) ||
            expiresAt <= Date.now()
          ) {
            await ctx.db.delete('session', args.storageId)
          } else {
            await ctx.scheduler.runAt(expiryRunAt(expiresAt), expireSessionReference, args)
          }
          return null
        }
        const orphans = await ctx.db
          .query('session')
          .withIndex('userId', (q) => q.eq('userId', userId))
          .take(AUTH_BULK_OPERATION_LIMIT)
        for (const orphan of orphans) await ctx.db.delete('session', orphan._id)
        const next = await ctx.db
          .query('session')
          .withIndex('userId', (q) => q.eq('userId', userId))
          .first()
        if (next) await ctx.scheduler.runAfter(0, expireSessionReference, { storageId: next._id })
        return null
      },
    }),
    // Scheduled at creation, like expireSession. Better Auth's own sweep of
    // expired rows is off (verification.disableCleanup), so this job is the
    // only cleanup. It also removes other expired rows, in batches of 128
    // through the expiresAt index, so rows from before this job existed go too.
    // Reads one row and at most 128 index entries; writes at most 128 deletes.
    expireVerification: internalMutationGeneric({
      args: { storageId: v.id('verification') },
      returns: v.null(),
      handler: async (ctx, args) => {
        const now = Date.now()
        const row = await ctx.db.get('verification', args.storageId)
        const expiresAt = row?.expiresAt
        if (typeof expiresAt === 'number' && Number.isSafeInteger(expiresAt) && expiresAt > now) {
          await ctx.scheduler.runAt(expiryRunAt(expiresAt), expireVerificationReference, args)
          return null
        }
        const expired = await ctx.db
          .query('verification')
          .withIndex('expiresAt', (q) => q.lte('expiresAt', now))
          .take(AUTH_BULK_OPERATION_LIMIT)
        for (const stale of expired) await ctx.db.delete('verification', stale._id)
        if (expired.length === AUTH_BULK_OPERATION_LIMIT) {
          await ctx.scheduler.runAfter(0, expireVerificationReference, args)
        }
        return null
      },
    }),
    // Component API only: Convex exposes this to the parent as an internal
    // reference, never as a client-callable app query. Do not re-export it
    // from an application's public API; the result contains session material.
    sessionAdmission: queryGeneric({
      args: { sessionId: v.string(), userId: v.optional(v.string()) },
      returns: v.union(
        v.object({
          user: authDocumentValidator,
          session: authDocumentValidator,
        }),
        v.null(),
      ),
      handler: async (ctx, args) => {
        const admitted = await readAuthSessionAdmission(ctx, args)
        return admitted
          ? {
              user: document('user', admitted.user),
              session: document('session', admitted.session),
            }
          : null
      },
    }),
    // Component API only, like sessionAdmission. The single live OAuth grant
    // check: session admission, client, resource, client-resource link, and
    // consent in one transaction. Returns the admitted user and consent id.
    oauthLiveAccess: queryGeneric({
      args: oauthLiveAccessArgs,
      returns: v.union(
        v.object({
          user: authDocumentValidator,
          grantId: v.string(),
        }),
        v.null(),
      ),
      handler: async (ctx, args) => {
        if (!hasOAuthGrantModels) return null
        const grant = await readOAuthLiveGrant(ctx, args)
        return grant ? { user: document('user', grant.user), grantId: grant.grantId } : null
      },
    }),
    create: mutationGeneric({
      returns: authDocumentValidator,
      args: {
        model: v.string(),
        data: v.any(),
        oauthRefreshParentId: v.optional(v.string()),
        onCreateHandle: v.optional(v.string()),
      },
      handler: async (ctx, args) => {
        let row = normalizeCreate(
          metadata,
          args.model,
          generationAuthority
            ? await prepareSessionGenerationCreate(ctx, args.model, args.data, generationAuthority)
            : args.data,
        )
        if (args.model === 'oauthRefreshToken') {
          row = await prepareOAuthRefreshCreate(ctx, row, args.oauthRefreshParentId)
          // Its own mutation, never this one: parallel renewals would all delete the
          // same oldest rows, and a renewal lost to that write conflict has already
          // used up its parent token, so the connection would end.
          if (canDeleteExpiredRefreshRows)
            await ctx.scheduler.runAfter(0, deleteManyReference, {
              model: 'oauthRefreshToken',
              where: [{ field: 'expiresAt', operator: 'lte', value: Date.now() }],
            })
        } else if (args.oauthRefreshParentId !== undefined)
          throw new Error('AUTH_OAUTH_REFRESH_INVALID')
        await relationships.assertTargets(ctx, args.model, row)
        await assertUniqueConstraints(ctx, schema, metadata, args.model, row)
        const storageId = await ctx.db.insert(args.model as never, row as never)
        const created = await ctx.db.get(args.model as never, storageId as never)
        if (!created) throw new Error('AUTH_CREATE_READBACK_FAILED')
        await runTrigger(ctx, args.onCreateHandle, {
          model: args.model,
          doc: document(args.model, created as never),
        })
        const finalRow = await ctx.db.get(args.model as never, storageId as never)
        if (!finalRow) throw new Error('AUTH_CREATE_TRIGGER_DELETED_ROW')
        if (generationAuthority && args.model === generationAuthority.sessionModel) {
          const sessionId = ctx.db.normalizeId('session', storageId)
          if (typeof finalRow.expiresAt !== 'number' || !sessionId) {
            throw new Error('AUTH_SESSION_INVALID')
          }
          await ctx.scheduler.runAt(expiryRunAt(finalRow.expiresAt), expireSessionReference, {
            storageId: sessionId,
          })
        }
        if (args.model === 'verification') {
          const verificationId = ctx.db.normalizeId('verification', storageId)
          if (typeof finalRow.expiresAt !== 'number' || !verificationId) {
            throw new Error('AUTH_VERIFICATION_INVALID')
          }
          await ctx.scheduler.runAt(expiryRunAt(finalRow.expiresAt), expireVerificationReference, {
            storageId: verificationId,
          })
        }
        return document(args.model, finalRow as never)
      },
    }),

    findOne: queryGeneric({
      returns: v.union(authDocumentValidator, v.null()),
      args: {
        ...readArgs,
        join: v.optional(v.any()),
      },
      handler: async (ctx, args) => {
        const requested = readShape(args)
        const rows = await findAuthRows(
          ctx,
          schema,
          metadata,
          {
            ...requested,
            select:
              args.model === 'oauthRefreshToken'
                ? undefined
                : readSelect(args.model, requested.select),
          },
          2,
        )
        const row = oneOrNull(rows, 'AUTH_FIND_ONE')
        if (args.model === 'oauthRefreshToken' && row && !(await admitOAuthRefresh(ctx, row)))
          return null
        const view = await currentRow(ctx, args.model, row)
        return document(args.model, view, requested.select)
      },
    }),

    findMany: queryGeneric({
      returns: paginationResultValidator(authDocumentValidator),
      args: {
        ...readArgs,
        join: v.optional(v.any()),
        limit: v.optional(v.number()),
        paginationOpts: paginationOptsValidator,
      },
      handler: async (ctx, args) => {
        const requested = readShape(args)
        const result = await paginateAuthRows(
          ctx,
          schema,
          metadata,
          {
            ...requested,
            select: readSelect(args.model, requested.select),
          },
          args.paginationOpts,
        )
        const page = (await Promise.all(result.page.map((row) => currentRow(ctx, args.model, row))))
          .filter((row): row is AuthDocument => row !== null)
          .map((row) => document(args.model, row, requested.select)!)
        return {
          ...result,
          page: args.limit === undefined ? page : page.slice(0, args.limit),
        }
      },
    }),

    count: queryGeneric({
      returns: v.number(),
      args: { model: v.string(), where: v.optional(v.array(whereValidator)) },
      handler: async (ctx, args) => {
        if (!generationAuthority || args.model !== generationAuthority.sessionModel)
          return countAuthRows(ctx, schema, metadata, readShape(args))
        let count = 0
        let cursor: string | null = null
        while (true) {
          const page = await paginateAuthRows(ctx, schema, metadata, readShape(args), {
            cursor,
            numItems: 100,
          })
          for (const row of page.page) if (await currentRow(ctx, args.model, row)) count++
          if (page.isDone) return count
          if (page.continueCursor === cursor) throw new Error('AUTH_COUNT_PAGINATION_STALLED')
          cursor = page.continueCursor
        }
      },
    }),

    updateOne: mutationGeneric({
      returns: v.union(authDocumentValidator, v.null()),
      args: {
        model: v.string(),
        where: v.array(whereValidator),
        update: v.any(),
        onUpdateHandle: v.optional(v.string()),
      },
      handler: async (ctx, args) => {
        if (args.where.length === 0) return null
        const patch = normalizeUpdate(metadata, args.model, args.update, {
          allowUnique: true,
        })
        const current = oneOrNull(
          await findAuthRows(ctx, schema, metadata, readShape(args), 2),
          'AUTH_UPDATE_ONE',
        )
        if (!current) return null
        await relationships.assertTargets(
          ctx,
          args.model,
          { ...current, ...patch },
          new Set(Object.keys(patch)),
        )
        await assertUniqueConstraints(ctx, schema, metadata, args.model, patch, current)
        assertOwnedFieldsUntouched(args.model, patch)
        await ctx.db.patch(args.model as never, current._id as never, patch as never)
        const updated = await ctx.db.get(args.model as never, current._id as never)
        if (!updated) throw new Error('AUTH_UPDATE_READBACK_FAILED')
        await runTrigger(ctx, args.onUpdateHandle, {
          model: args.model,
          oldDoc: document(args.model, current),
          newDoc: document(args.model, updated as never),
        })
        const finalRow = await ctx.db.get(args.model as never, current._id as never)
        if (!finalRow) throw new Error('AUTH_UPDATE_TRIGGER_DELETED_ROW')
        return document(args.model, finalRow as never)
      },
    }),

    updateMany: mutationGeneric({
      returns: v.number(),
      args: {
        model: v.string(),
        where: v.array(whereValidator),
        update: v.any(),
        onUpdateHandle: v.optional(v.string()),
      },
      handler: async (ctx, args) => {
        const patch = normalizeUpdate(metadata, args.model, args.update, {
          allowUnique: false,
        })
        const rows = await relationships.collectOperationRows(ctx, readShape(args))
        assertBulkUniqueConstraints(metadata, args.model, patch, rows)
        for (const current of rows) {
          await relationships.assertTargets(
            ctx,
            args.model,
            { ...current, ...patch },
            new Set(Object.keys(patch)),
          )
          await assertUniqueConstraints(ctx, schema, metadata, args.model, patch, current)
        }
        for (const current of rows) {
          assertOwnedFieldsUntouched(args.model, patch)
          await ctx.db.patch(args.model as never, current._id as never, patch as never)
          if (!args.onUpdateHandle) continue
          const updated = await ctx.db.get(args.model as never, current._id as never)
          if (!updated) throw new Error('AUTH_BULK_UPDATE_READBACK_FAILED')
          await runTrigger(ctx, args.onUpdateHandle, {
            model: args.model,
            oldDoc: document(args.model, current),
            newDoc: document(args.model, updated as never),
          })
        }
        return rows.length
      },
    }),

    deleteOne: mutationGeneric({
      returns: v.union(authDocumentValidator, v.null()),
      args: {
        model: v.string(),
        where: v.array(whereValidator),
        onDeleteHandle: v.optional(v.string()),
        onDeleteModels: v.optional(v.array(v.string())),
        onUpdateHandle: v.optional(v.string()),
        onUpdateModels: v.optional(v.array(v.string())),
      },
      handler: async (ctx, args) => {
        const current = oneOrNull(
          await findAuthRows(ctx, schema, metadata, readShape(args), 2),
          'AUTH_DELETE_ONE',
        )
        if (!current) return null
        await relationships.applyDeletion(ctx, [current], args.model, args)
        return document(args.model, current)
      },
    }),

    deleteMany: mutationGeneric({
      returns: v.number(),
      args: {
        model: v.string(),
        oauthRefreshGrantId: v.optional(v.string()),
        where: v.array(whereValidator),
        onDeleteHandle: v.optional(v.string()),
        onDeleteModels: v.optional(v.array(v.string())),
        onUpdateHandle: v.optional(v.string()),
        onUpdateModels: v.optional(v.array(v.string())),
      },
      handler: async (ctx, args) => {
        // Provider family invalidation must not fail once a long-lived grant has more
        // rows than the ordinary bulk limit. Consent deletion revokes every bound JWT
        // and refresh row atomically; only a bounded batch of inert hashes is removed.
        if (
          args.model === 'oauthRefreshToken' &&
          args.where.length === 2 &&
          args.where.every(
            (clause) =>
              (clause.operator === undefined || clause.operator === 'eq') &&
              (clause.connector === undefined || clause.connector === 'AND') &&
              typeof clause.value === 'string',
          )
        ) {
          const clientId = args.where.find((clause) => clause.field === 'clientId')?.value
          const userId = args.where.find((clause) => clause.field === 'userId')?.value
          if (typeof clientId === 'string' && typeof userId === 'string') {
            const grantId = args.oauthRefreshGrantId
            const rows = await ctx.db
              .query('oauthRefreshToken')
              .withIndex(
                'clientId_userId',
                equalityRange(['clientId', clientId], ['userId', userId]),
              )
              .filter((query) =>
                grantId === undefined ? true : query.eq(query.field('bcnConsentId'), grantId),
              )
              .take(128)
            await revokeOAuthRefreshConsent(ctx, rows)
            await relationships.applyDeletion(ctx, rows, args.model, args)
            return rows.length
          }
        }
        const onlyClause = args.where.length === 1 ? args.where[0] : undefined
        // The cleanup that each new refresh row schedules: one bounded batch.
        if (
          canDeleteExpiredRefreshRows &&
          args.model === 'oauthRefreshToken' &&
          onlyClause?.field === 'expiresAt' &&
          onlyClause.operator === 'lte' &&
          typeof onlyClause.value === 'number'
        )
          return await deleteExpiredOAuthRefreshRows(ctx, onlyClause.value)
        const codeFamily = onlyClause
        if (
          args.model === 'oauthRefreshToken' &&
          codeFamily?.field === 'authorizationCodeId' &&
          (codeFamily.operator === undefined || codeFamily.operator === 'eq') &&
          typeof codeFamily.value === 'string'
        ) {
          const codeId = codeFamily.value
          const rows = await ctx.db
            .query('oauthRefreshToken')
            .withIndex('authorizationCodeId', (query) => query.eq('authorizationCodeId', codeId))
            .take(128)
          await revokeOAuthRefreshConsent(ctx, rows)
          await relationships.applyDeletion(ctx, rows, args.model, args)
          return rows.length
        }
        // Verification rows are one-time codes and tokens. Their two bulk deletes
        // (Better Auth's expired sweep and consuming every code of one address)
        // must never fail a sign-in because many rows match: delete one bounded
        // batch through an index. For an identifier the adapter repeats a full
        // batch, so no older code stays usable; expireVerification takes the rest
        // of the expired rows. Consuming names the identifier and leaves out the
        // row it consumes and newer rows, which must not count as part of the batch.
        if (
          args.model === 'verification' &&
          args.where.every(
            (clause) =>
              (clause.connector === undefined || clause.connector === 'AND') &&
              (clause.mode === undefined || clause.mode === 'sensitive'),
          )
        ) {
          // The indexed reads below skip the check that every other read gets.
          validateAuthReadArgs(metadata, readShape(args))
          const identifier = args.where.find(
            (clause) =>
              clause.field === 'identifier' &&
              (clause.operator === undefined || clause.operator === 'eq'),
          )?.value
          const expired =
            args.where.length === 1 &&
            args.where[0]?.field === 'expiresAt' &&
            args.where[0].operator === 'lt'
              ? args.where[0].value
              : undefined
          const codes: AuthDocument[] = []
          if (typeof identifier === 'string') {
            const newestFirst = ctx.db
              .query('verification')
              .withIndex('identifier', (q) => q.eq('identifier', identifier))
              .order('desc')
            for await (const row of newestFirst) {
              if (matchesAuthWhere(row, args.where)) codes.push(row)
              if (codes.length === AUTH_BULK_OPERATION_LIMIT) break
            }
          }
          const rows =
            typeof identifier === 'string'
              ? codes
              : typeof expired === 'number'
                ? await ctx.db
                    .query('verification')
                    .withIndex('expiresAt', (q) => q.lt('expiresAt', expired))
                    .take(AUTH_BULK_OPERATION_LIMIT)
                : null
          if (rows) {
            await relationships.applyDeletion(ctx, rows, args.model, args)
            return rows.length
          }
        }
        const invalidated = generationAuthority
          ? await invalidateSessionCollection(ctx, args.model, args.where, generationAuthority)
          : null
        if (invalidated !== null) return invalidated
        const rows = await relationships.collectOperationRows(ctx, readShape(args))
        if (
          args.model === 'oauthRefreshToken' &&
          (args.where.some((clause) => clause.field === 'authorizationCodeId') ||
            (args.where.some((clause) => clause.field === 'clientId') &&
              args.where.some((clause) => clause.field === 'userId')))
        ) {
          await revokeOAuthRefreshConsent(ctx, rows)
        }
        await relationships.applyDeletion(ctx, rows, args.model, args)
        return rows.length
      },
    }),

    consumeOne: mutationGeneric({
      returns: v.union(authDocumentValidator, v.null()),
      args: {
        model: v.string(),
        where: v.array(whereValidator),
        onDeleteHandle: v.optional(v.string()),
        onDeleteModels: v.optional(v.array(v.string())),
        onUpdateHandle: v.optional(v.string()),
        onUpdateModels: v.optional(v.array(v.string())),
      },
      handler: async (ctx, args) => {
        if (args.where.length === 0) throw new Error('AUTH_CONSUME_REQUIRES_GUARD')
        const current = oneOrNull(
          await findAuthRows(ctx, schema, metadata, readShape(args), 2),
          'AUTH_CONSUME_ONE',
        )
        if (!current) return null
        await relationships.applyDeletion(ctx, [current], args.model, args)
        return document(args.model, current)
      },
    }),

    consumeRateLimit: mutationGeneric({
      args: {
        key: v.string(),
        max: v.number(),
        retentionWindow: v.number(),
        window: v.number(),
      },
      returns: v.object({
        allowed: v.boolean(),
        retryAfter: v.union(v.number(), v.null()),
      }),
      handler: async (ctx, args) => {
        const windowInMs = args.window * 1_000
        const retentionWindowInMs = args.retentionWindow * 1_000
        if (
          args.key.length === 0 ||
          !Number.isSafeInteger(args.max) ||
          args.max <= 0 ||
          !Number.isFinite(args.window) ||
          args.window <= 0 ||
          !Number.isFinite(args.retentionWindow) ||
          args.retentionWindow < args.window ||
          !Number.isFinite(windowInMs) ||
          !Number.isFinite(retentionWindowInMs)
        ) {
          throw new Error('AUTH_RATE_LIMIT_RULE_INVALID')
        }
        const now = Date.now()
        const current = oneOrNull(
          await findAuthRows(
            ctx,
            schema,
            metadata,
            { model: 'rateLimit', where: [{ field: 'key', value: args.key }] },
            2,
          ),
          'AUTH_RATE_LIMIT',
        )
        if (!current) {
          await ctx.db.insert(
            'rateLimit' as never,
            {
              id: args.key,
              key: args.key,
              count: 1,
              lastRequest: now,
            } as never,
          )
          await scheduleRateLimitCleanup(ctx, retentionWindowInMs)
          return { allowed: true, retryAfter: null }
        }
        if (
          typeof current.count !== 'number' ||
          !Number.isSafeInteger(current.count) ||
          current.count < 0 ||
          typeof current.lastRequest !== 'number' ||
          !Number.isFinite(current.lastRequest)
        ) {
          throw new Error('AUTH_RATE_LIMIT_ROW_INVALID')
        }
        await scheduleRateLimitCleanup(ctx, retentionWindowInMs)
        // Leaky bucket: `count` is the number of admitted requests still in the
        // bucket at `lastRequest`, and one drains every `window / max`. A burst
        // of `max` is admitted, and steady traffic below `max` per `window` is
        // never refused. Better Auth's own rule instead keeps counting until the
        // key has been idle for a full window, so steady traffic reaches `max`.
        // Integer arithmetic only: `window / max` is often not a whole number of
        // ms, and a float anchor made a client that waited exactly `retryAfter`
        // seconds get refused again. Drained requests are floor(elapsed * max /
        // window); the anchor moves by the rounded-up time of those requests, so
        // the stored value stays an integer and never runs ahead of them.
        const elapsedMs = Math.max(0, now - current.lastRequest)
        const drained = Math.floor((elapsedMs * args.max) / windowInMs)
        const level = Math.max(0, current.count - drained)
        const anchor =
          level === 0 ? now : current.lastRequest + Math.ceil((drained * windowInMs) / args.max)
        if (level >= args.max) {
          const waitMs = Math.ceil(((drained + 1) * windowInMs) / args.max) - elapsedMs
          return { allowed: false, retryAfter: Math.max(1, Math.ceil(waitMs / 1_000)) }
        }
        await ctx.db.patch(
          current._id as never,
          {
            count: level + 1,
            lastRequest: anchor,
          } as never,
        )
        return { allowed: true, retryAfter: null }
      },
    }),

    incrementOne: mutationGeneric({
      returns: v.union(authDocumentValidator, v.null()),
      args: {
        model: v.string(),
        where: v.array(whereValidator),
        increment: v.any(),
        set: v.optional(v.any()),
        onUpdateHandle: v.optional(v.string()),
      },
      handler: async (ctx, args) => {
        assertRecord(args.increment, 'AUTH_INCREMENT_INVALID')
        assertRecord(args.set ?? {}, 'AUTH_INCREMENT_SET_INVALID')
        const incrementEntries = Object.entries(args.increment)
        const set = normalizeUpdate(metadata, args.model, args.set ?? {}, {
          allowEmpty: true,
          allowUnique: false,
        })
        if (incrementEntries.length === 0 && Object.keys(set).length === 0) {
          throw new Error('AUTH_INCREMENT_EMPTY')
        }
        for (const [fieldName, delta] of incrementEntries) {
          if (fieldName in set) throw new Error(`AUTH_INCREMENT_SET_OVERLAP:${fieldName}`)
          const field = getAuthFieldMetadata(metadata, args.model, fieldName)
          if (field.kind !== 'number' || field.unique || !field.updatable) {
            throw new Error(`AUTH_INCREMENT_FIELD_INVALID:${args.model}.${fieldName}`)
          }
          if (typeof delta !== 'number' || !Number.isFinite(delta)) {
            throw new TypeError(`AUTH_INCREMENT_DELTA_INVALID:${fieldName}`)
          }
        }
        const current = oneOrNull(
          await findAuthRows(ctx, schema, metadata, readShape(args), 2),
          'AUTH_INCREMENT_ONE',
        )
        if (!current) return null
        if (args.model === 'oauthRefreshToken') {
          if (!(await admitOAuthRefresh(ctx, current))) return null
          if (set.revoked != null && set.rotatedAt == null)
            await revokeOAuthRefreshConsent(ctx, [current])
        }
        const patch: Record<string, unknown> = { ...set }
        for (const [fieldName, delta] of incrementEntries) {
          const value = current[fieldName]
          if (typeof value !== 'number' || !Number.isFinite(value)) {
            throw new TypeError(`AUTH_INCREMENT_CURRENT_INVALID:${fieldName}`)
          }
          const next = value + (delta as number)
          if (!Number.isFinite(next)) throw new Error(`AUTH_INCREMENT_OVERFLOW:${fieldName}`)
          patch[fieldName] = next
        }
        await assertUniqueConstraints(ctx, schema, metadata, args.model, patch, current)
        await relationships.assertTargets(
          ctx,
          args.model,
          { ...current, ...patch },
          new Set(Object.keys(patch)),
        )
        assertOwnedFieldsUntouched(args.model, patch)
        await ctx.db.patch(args.model as never, current._id as never, patch as never)
        const updated = await ctx.db.get(args.model as never, current._id as never)
        if (!updated) throw new Error('AUTH_INCREMENT_READBACK_FAILED')
        await runTrigger(ctx, args.onUpdateHandle, {
          model: args.model,
          oldDoc: document(args.model, current),
          newDoc: document(args.model, updated as never),
        })
        return document(args.model, updated as never)
      },
    }),

    rotateSigningKey: mutationGeneric({
      returns: v.object({
        created: v.optional(v.boolean()),
        createdAt: v.number(),
        newKid: v.string(),
        previousKids: v.array(v.string()),
        previousVerifyUntil: v.number(),
        rotatedAt: v.number(),
      }),
      args: {
        next: signingKeyCandidateValidator,
        onlyIfEmpty: v.optional(v.boolean()),
      },
      handler: async (ctx, args) => {
        const next = normalizeSigningKeyCandidate(args.next)
        const rotationNow = Date.now()
        const rows = await collectAuthRows(ctx, schema, metadata, { model: 'jwks' }, 10_000)
        const keysCurrentAtCommit = rows
          .filter((row) => {
            const expiresAt = row.expiresAt
            return expiresAt === null || (typeof expiresAt === 'number' && expiresAt > rotationNow)
          })
          .sort((left, right) => {
            const byCreatedAt = Number(left.createdAt) - Number(right.createdAt)
            return byCreatedAt || String(left.id).localeCompare(String(right.id))
          })
        if (args.onlyIfEmpty && keysCurrentAtCommit.length > 0) {
          // The signer fails closed if ANY current key is unusable, so ensure
          // checks every one; it never reports a broken key set as ready.
          // Rotation retires every current key and replaces them.
          for (const key of keysCurrentAtCommit) {
            const issue = storedSigningKeyDocumentIssue(key)
            if (issue) throw reportCurrentSigningKeyInvalid(key.id, issue)
          }
          const current = keysCurrentAtCommit.at(-1)!
          return {
            created: false,
            createdAt: Number(current.createdAt),
            newKid: String(current.id),
            previousKids: [],
            previousVerifyUntil: rotationNow + JWKS_GRACE_PERIOD_SECONDS * 1_000,
            rotatedAt: rotationNow,
          }
        }
        if (rows.some((row) => row.id === next.id)) {
          throw new Error('AUTH_UNIQUE_CONFLICT:jwks.id')
        }
        // A malformed createdAt cannot order keys; skip it so one bad row
        // cannot block the rotation that retires it. Every current key is
        // retired below, so the new key is the only live signer either way.
        const latestCreatedAt = rows.reduce((latest, row) => {
          if (typeof row.createdAt !== 'number' || !Number.isSafeInteger(row.createdAt)) {
            warnRetiredSigningKeySkipped(row.id, 'AUTH_JWKS_CREATED_AT_INVALID')
            return latest
          }
          return Math.max(latest, row.createdAt)
        }, rotationNow - 1)
        if (latestCreatedAt >= Number.MAX_SAFE_INTEGER) {
          throw new Error('AUTH_JWKS_CREATED_AT_INVALID')
        }
        const createdAt = Math.max(rotationNow, latestCreatedAt + 1)

        await ctx.db.insert(
          'jwks' as never,
          {
            ...next,
            createdAt,
            expiresAt: null,
          } as never,
        )
        for (const previous of keysCurrentAtCommit) {
          await ctx.db.patch(previous._id as never, { expiresAt: rotationNow } as never)
        }

        return {
          ...(args.onlyIfEmpty ? { created: true } : {}),
          createdAt,
          newKid: next.id,
          previousKids: keysCurrentAtCommit.map((key) => String(key.id)),
          previousVerifyUntil: rotationNow + JWKS_GRACE_PERIOD_SECONDS * 1_000,
          rotatedAt: rotationNow,
        }
      },
    }),

    pruneSigningKeys: mutationGeneric({
      returns: v.object({
        deleted: v.number(),
        deletedKids: v.array(v.string()),
        hasMore: v.boolean(),
      }),
      args: {
        batchSize: v.optional(v.number()),
      },
      handler: async (ctx, args) => {
        const batchSize = normalizeSigningKeyPruneBatchSize(args.batchSize)
        const now = Date.now()
        const rows = await collectAuthRows(ctx, schema, metadata, { model: 'jwks' }, 10_000)
        const prunable = rows
          .filter((row) => isPrunableSigningKeyExpiry(row.expiresAt, now))
          .sort((left, right) => Number(left.expiresAt) - Number(right.expiresAt))
        const batch = prunable.slice(0, batchSize)
        for (const row of batch) {
          await ctx.db.delete('jwks' as never, row._id as never)
        }
        return {
          deleted: batch.length,
          deletedKids: batch.map((row) => describeKeyIdForLog(row.id)),
          hasMore: prunable.length > batch.length,
        }
      },
    }),
  }
}
