/// <reference types="vite/client" />

import { convexTest } from 'convex-test'
import { componentsGeneric, defineSchema, defineTable } from 'convex/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { defineAuthAdapterFunctions } from '../../src/runtime/convex-auth/adapter/define-functions'
import {
  fingerprintAuthSchemaModels,
  type AuthSchemaMetadata,
} from '../../src/runtime/convex-auth/adapter/metadata'
import type { ComponentApi } from '../../src/runtime/convex-auth/component/_generated/component'
import authSchema, { tables } from '../../src/runtime/convex-auth/component/schema'
import authSchemaMetadata from '../../src/runtime/convex-auth/component/schemaMetadata'
import { queryOAuthLiveGrant } from '../../src/runtime/convex-auth/oauth-live-access'
import rootSchema from '../fixtures/auth-relationships-root/convex/schema'

const rootModules = import.meta.glob('../fixtures/auth-relationships-root/convex/**/*.ts')
const authModules = import.meta.glob('../../src/runtime/convex-auth/component/**/*.ts')
const components = componentsGeneric() as unknown as {
  relationshipAuth: ComponentApi<'relationshipAuth'>
}
const auth = components.relationshipAuth.adapter

const now = 1_700_000_000_000
const access = Object.freeze({
  grantId: 'oauth-consent-row',
  clientId: 'oauth-client',
  resource: 'https://deployment.example.test/mcp',
  scopes: Object.freeze(['mcp:read', 'mcp:write', 'offline_access']),
  sessionId: 'oauth-session',
  subject: 'oauth-user',
})

function initTest() {
  const test = convexTest(rootSchema, rootModules)
  test.registerComponent('relationshipAuth', authSchema, authModules)
  return test
}

/** A local component whose schema was generated before the refresh `expiresAt` index existed. */
function initTestWithoutExpiryIndex() {
  const { models } = structuredClone(authSchemaMetadata) as unknown as {
    models: Record<string, AuthSchemaMetadata['models'][string]>
  }
  const indexes = models.oauthRefreshToken!.indexes.filter(
    (index) => index.descriptor !== 'expiresAt',
  )
  models.oauthRefreshToken = { ...models.oauthRefreshToken!, indexes }
  let table = defineTable(tables.oauthRefreshToken.validator.fields) as unknown as {
    index(name: string, fields: string[]): typeof table
  }
  for (const index of indexes) table = table.index(index.descriptor, [...index.fields])
  const schema = defineSchema({
    ...tables,
    oauthRefreshToken: table as unknown as typeof tables.oauthRefreshToken,
  })
  const metadata = { fingerprint: fingerprintAuthSchemaModels(models), models }
  Object.defineProperty(schema, '__betterConvexNuxtAuthSchemaFingerprint', {
    value: metadata.fingerprint,
  })
  const adapterPath = Object.keys(authModules).find((path) => path.endsWith('/adapter.ts'))!
  const test = convexTest(rootSchema, rootModules)
  test.registerComponent('relationshipAuth', schema, {
    ...authModules,
    [adapterPath]: async () => defineAuthAdapterFunctions({ schema, metadata }),
  })
  return test
}

async function createRow(
  test: ReturnType<typeof initTest>,
  model: string,
  data: Record<string, unknown>,
) {
  await test.mutation(auth.create, { data, model })
}

async function createLiveGrant(test: ReturnType<typeof initTest>): Promise<void> {
  await createRow(test, 'user', {
    createdAt: now,
    email: 'oauth-user@example.test',
    emailVerified: true,
    id: access.subject,
    name: 'OAuth user',
    updatedAt: now,
  })
  await createRow(test, 'session', {
    createdAt: now,
    expiresAt: now + 60_000,
    id: access.sessionId,
    token: 'session-token',
    updatedAt: now,
    userId: access.subject,
  })
  await createRow(test, 'oauthClient', {
    clientId: access.clientId,
    disabled: false,
    id: 'oauth-client-row',
    redirectUris: ['https://client.example.test/callback'],
    scopes: [...access.scopes],
  })
  await createRow(test, 'oauthResource', {
    allowedScopes: [...access.scopes],
    disabled: false,
    id: 'oauth-resource-row',
    identifier: access.resource,
    name: 'MCP resource',
  })
  await createRow(test, 'oauthClientResource', {
    clientId: access.clientId,
    id: 'oauth-client-resource-row',
    resourceId: access.resource,
  })
  await createRow(test, 'oauthConsent', {
    clientId: access.clientId,
    id: 'oauth-consent-row',
    resources: [access.resource],
    scopes: [...access.scopes],
    userId: access.subject,
  })
}

async function validate(test: ReturnType<typeof initTest>): Promise<boolean> {
  const { subject: userId, ...grant } = access
  return await test.query(
    async (ctx) =>
      (await queryOAuthLiveGrant(ctx, components.relationshipAuth, { ...grant, userId })) !== null,
  )
}

async function updateRow(
  test: ReturnType<typeof initTest>,
  model: string,
  id: string,
  update: Record<string, unknown>,
): Promise<void> {
  await test.mutation(auth.updateOne, {
    model,
    update,
    where: [{ field: 'id', value: id }],
  })
}

function findRefresh(test: ReturnType<typeof initTest>, id: string) {
  return test.query(auth.findOne, {
    model: 'oauthRefreshToken',
    where: [{ field: 'id', value: id }],
  })
}

/** The same user consents again to the same client after a revocation. */
function consentAgain(test: ReturnType<typeof initTest>, id = 'new-consent') {
  return createRow(test, 'oauthConsent', {
    id,
    clientId: access.clientId,
    userId: access.subject,
    resources: [access.resource],
    scopes: [...access.scopes],
  })
}

function refresh(id = 'refresh-1') {
  return {
    id,
    token: `hash-${id}`,
    clientId: access.clientId,
    userId: access.subject,
    sessionId: access.sessionId,
    resources: [access.resource],
    scopes: [...access.scopes],
    createdAt: now,
    expiresAt: now + 604800000,
  }
}
async function rotate(test: ReturnType<typeof initTest>, id = 'refresh-1') {
  return test.mutation(auth.incrementOne, {
    model: 'oauthRefreshToken',
    where: [
      { field: 'id', value: id },
      { field: 'revoked', value: null },
    ],
    increment: {},
    set: { revoked: now, rotatedAt: now, rotationReplayExpiresAt: now + 10000 },
  })
}
async function invalidate(test: ReturnType<typeof initTest>) {
  return test.mutation(auth.deleteMany, {
    model: 'oauthRefreshToken',
    where: [
      { field: 'clientId', value: access.clientId },
      { field: 'userId', value: access.subject },
    ],
  })
}

/** Give other users live renewable grants for the same client. */
async function createOtherClientUsers(
  test: ReturnType<typeof initTest>,
  count: number,
): Promise<void> {
  for (let index = 0; index < count; index++) {
    const userId = `other-user-${index}`
    const sessionId = `other-session-${index}`
    await createRow(test, 'user', {
      createdAt: now,
      email: `${userId}@example.test`,
      emailVerified: true,
      id: userId,
      name: userId,
      updatedAt: now,
    })
    await createRow(test, 'session', {
      createdAt: now,
      expiresAt: now + 60_000,
      id: sessionId,
      token: `${sessionId}-token`,
      updatedAt: now,
      userId,
    })
    await createRow(test, 'oauthConsent', {
      clientId: access.clientId,
      id: `other-consent-${index}`,
      resources: [access.resource],
      scopes: [...access.scopes],
      userId,
    })
    await createRow(test, 'oauthRefreshToken', {
      ...refresh(`other-refresh-${index}`),
      sessionId,
      userId,
    })
  }
}

describe('canonical OAuth refresh protection', () => {
  beforeEach(() => vi.spyOn(Date, 'now').mockReturnValue(now))
  afterEach(() => vi.restoreAllMocks())

  it('admits and revokes only the subject grant when other users share the client', async () => {
    const test = initTest()
    await createLiveGrant(test)
    await createRow(test, 'oauthRefreshToken', refresh())
    await createOtherClientUsers(test, 3)
    expect(await findRefresh(test, 'refresh-1')).toMatchObject({
      bcnConsentId: 'oauth-consent-row',
      userId: access.subject,
    })
    expect(await invalidate(test)).toBe(1)
    expect(await validate(test)).toBe(false)
    expect(await test.query(auth.count, { model: 'oauthConsent' })).toBe(3)
    for (let index = 0; index < 3; index++) {
      expect(
        await test.query(auth.findOne, {
          model: 'oauthRefreshToken',
          where: [{ field: 'id', value: `other-refresh-${index}` }],
        }),
      ).toMatchObject({ bcnConsentId: `other-consent-${index}` })
    }
  })

  it('caps refresh lifetime to the original session without extending it', async () => {
    const test = initTest()
    await createLiveGrant(test)
    await createRow(test, 'oauthRefreshToken', refresh())
    const row = await findRefresh(test, 'refresh-1')
    expect(row?.expiresAt).toBe(now + 60000)
    await rotate(test)
    await updateRow(test, 'session', access.sessionId, {
      expiresAt: now + 604800000,
    })
    await test.mutation(auth.create, {
      model: 'oauthRefreshToken',
      data: refresh('refresh-2'),
      oauthRefreshParentId: 'refresh-1',
    })
    const next = await findRefresh(test, 'refresh-2')
    expect(next?.expiresAt).toBe(now + 60000)
  })

  it('keeps renewing on a local component generated without the expiry index', async () => {
    const test = initTestWithoutExpiryIndex()
    await createLiveGrant(test)
    await createRow(test, 'oauthRefreshToken', refresh())
    await rotate(test)
    await test.mutation(auth.create, {
      model: 'oauthRefreshToken',
      data: refresh('refresh-2'),
      oauthRefreshParentId: 'refresh-1',
    })
    expect(await findRefresh(test, 'refresh-2')).not.toBeNull()
  })

  it('admits one concurrent rotation and rejects the other', async () => {
    const test = initTest()
    await createLiveGrant(test)
    await createRow(test, 'oauthRefreshToken', refresh())
    const results = await Promise.all([rotate(test), rotate(test)])
    expect(results.filter(Boolean)).toHaveLength(1)
  })

  it.each(['delete-before-create', 'create-before-delete'] as const)(
    'cannot resurrect a family during %s',
    async (order) => {
      const test = initTest()
      await createLiveGrant(test)
      await createRow(test, 'oauthRefreshToken', refresh())
      await rotate(test)
      const create = () =>
        test.mutation(auth.create, {
          model: 'oauthRefreshToken',
          data: refresh('refresh-2'),
          oauthRefreshParentId: 'refresh-1',
        })
      if (order === 'delete-before-create') {
        await invalidate(test)
        await expect(create()).rejects.toThrow('AUTH_OAUTH_REFRESH_INVALID')
      } else {
        await create()
        await invalidate(test)
      }
      expect(await test.query(auth.count, { model: 'oauthRefreshToken' })).toBe(0)
      expect(await validate(test)).toBe(false)
    },
  )

  it('does not resurrect an old rotation after the user consents again', async () => {
    const test = initTest()
    await createLiveGrant(test)
    await createRow(test, 'oauthRefreshToken', refresh())
    await rotate(test)
    await invalidate(test)
    await consentAgain(test)
    await expect(
      test.mutation(auth.create, {
        model: 'oauthRefreshToken',
        data: refresh('refresh-2'),
        oauthRefreshParentId: 'refresh-1',
      }),
    ).rejects.toThrow('AUTH_OAUTH_REFRESH_INVALID')
  })

  it.each([
    ['session', 'session', access.sessionId, { expiresAt: now }],
    ['client', 'oauthClient', 'oauth-client-row', { disabled: true }],
    ['consent', 'oauthConsent', 'oauth-consent-row', { scopes: ['mcp:read'] }],
    ['resource', 'oauthResource', 'oauth-resource-row', { disabled: true }],
  ])('rejects refresh reads and writes after revoked %s', async (_label, model, id, update) => {
    const test = initTest()
    await createLiveGrant(test)
    await createRow(test, 'oauthRefreshToken', refresh())
    await updateRow(test, model as string, id as string, update as Record<string, unknown>)
    expect(await findRefresh(test, 'refresh-1')).toBeNull()
    await expect(createRow(test, 'oauthRefreshToken', refresh('refresh-2'))).rejects.toThrow(
      'AUTH_OAUTH_REFRESH_INVALID',
    )
  })

  it('rejects a successor with changed client, scope, resource, or unrotated parent', async () => {
    const test = initTest()
    await createLiveGrant(test)
    await createRow(test, 'oauthRefreshToken', refresh())
    await expect(
      test.mutation(auth.create, {
        model: 'oauthRefreshToken',
        data: refresh('refresh-2'),
        oauthRefreshParentId: 'refresh-1',
      }),
    ).rejects.toThrow('AUTH_OAUTH_REFRESH_INVALID')
    await rotate(test)
    for (const patch of [
      { clientId: 'other-client' },
      { scopes: ['offline_access', 'admin'] },
      { resources: ['https://other.example/mcp'] },
    ]) {
      await expect(
        test.mutation(auth.create, {
          model: 'oauthRefreshToken',
          data: { ...refresh('refresh-2'), ...patch },
          oauthRefreshParentId: 'refresh-1',
        }),
      ).rejects.toThrow('AUTH_OAUTH_REFRESH_INVALID')
    }
  })
  it.each([
    [
      'by client and user',
      [
        { field: 'clientId', value: access.clientId },
        { field: 'userId', value: access.subject },
      ],
    ],
    [
      'when its original authorization code is replayed',
      [{ field: 'authorizationCodeId', value: 'original-code-hash' }],
    ],
  ])(
    'revokes a large family %s even when physical cleanup exceeds the bulk limit',
    async (_label, where) => {
      const test = initTest()
      await createLiveGrant(test)
      for (let index = 0; index < 130; index++)
        await createRow(test, 'oauthRefreshToken', {
          ...refresh(`refresh-${index}`),
          authorizationCodeId: 'original-code-hash',
        })
      expect(await test.mutation(auth.deleteMany, { model: 'oauthRefreshToken', where })).toBe(128)
      expect(await validate(test)).toBe(false)
      const retained = await test.query(auth.findMany, {
        model: 'oauthRefreshToken',
        paginationOpts: { cursor: null, numItems: 10 },
      })
      expect(retained.page).toHaveLength(2)
      for (const row of retained.page) expect(await findRefresh(test, String(row.id))).toBeNull()
      await consentAgain(test)
      for (const row of retained.page) expect(await findRefresh(test, String(row.id))).toBeNull()
    },
  )
  it.each([
    ['session', access.sessionId],
    ['user', access.subject],
    ['oauthClient', 'oauth-client-row'],
  ])(
    'removes %s authority when renewal history exceeds the relationship limit',
    async (model, id) => {
      const test = initTest()
      await createLiveGrant(test)
      const parent = await test.query(auth.findOne, {
        model,
        where: [{ field: 'id', value: id }],
      })
      expect(parent).not.toBeNull()
      for (let index = 0; index < 128; index++)
        await createRow(test, 'oauthRefreshToken', refresh(`refresh-${index}`))
      await test.mutation(auth.deleteOne, {
        model,
        where: [{ field: 'id', value: id }],
      })
      expect(await validate(test)).toBe(false)
      expect(await rotate(test, 'refresh-127')).toBeNull()
      await expect(
        createRow(test, 'oauthRefreshToken', refresh('after-revocation')),
      ).rejects.toThrow('AUTH_OAUTH_REFRESH_INVALID')
      await test.mutation(auth.deleteOne, {
        model: 'oauthConsent',
        where: [{ field: 'id', value: 'oauth-consent-row' }],
      })
      await createRow(test, model, parent!)
      if (model === 'user') {
        await createRow(test, 'session', {
          id: access.sessionId,
          userId: access.subject,
          token: 'replacement-session-token',
          createdAt: now,
          updatedAt: now,
          expiresAt: now + 60_000,
        })
      }
      if (model === 'oauthClient') {
        await createRow(test, 'oauthClientResource', {
          id: 'replacement-client-resource',
          clientId: access.clientId,
          resourceId: access.resource,
        })
      }
      await consentAgain(test, 'replacement-consent')
      expect(await validate(test)).toBe(false)
      expect(await rotate(test, 'refresh-127')).toBeNull()
      expect(await findRefresh(test, 'refresh-127')).toBeNull()
    },
  )
  it('does not let a stale in-flight family revoke replacement consent', async () => {
    const test = initTest()
    await createLiveGrant(test)
    await createRow(test, 'oauthRefreshToken', refresh())
    await test.mutation(auth.deleteOne, {
      model: 'oauthConsent',
      where: [{ field: 'id', value: 'oauth-consent-row' }],
    })
    await consentAgain(test)
    await createRow(test, 'oauthRefreshToken', refresh('new-grant-refresh'))
    await test.mutation(auth.deleteMany, {
      model: 'oauthRefreshToken',
      where: [
        { field: 'clientId', value: access.clientId },
        { field: 'userId', value: access.subject },
      ],
      oauthRefreshGrantId: 'oauth-consent-row',
    })
    expect(
      await test.query(auth.findOne, {
        model: 'oauthConsent',
        where: [{ field: 'id', value: 'new-consent' }],
      }),
    ).not.toBeNull()
    expect(await findRefresh(test, 'new-grant-refresh')).not.toBeNull()
  })
})
