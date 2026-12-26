/// <reference types="vite/client" />
import {
  diffSchema,
  getExpectedSchema,
  type IntrospectedTable,
} from '@better-auth/core/db/internal'
import { oauthProvider } from '@better-auth/oauth-provider'
import { betterAuth, type BetterAuthOptions } from 'better-auth'
import { hashPassword } from 'better-auth/crypto'
import { jwt } from 'better-auth/plugins'
import { validate } from 'convex-helpers/validators'
import { convexTest } from 'convex-test'
import {
  componentsGeneric,
  defineSchema,
  mutationGeneric,
  queryGeneric,
  type FunctionReference,
  type GenericActionCtx,
  type GenericDataModel,
} from 'convex/server'
import { v } from 'convex/values'
import { decodeJwt } from 'jose'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createConvexAuthAdapter } from '../../src/runtime/convex-auth/adapter/create-adapter'
import type { AuthSchemaMetadata } from '../../src/runtime/convex-auth/adapter/metadata'
import type { ComponentApi } from '../../src/runtime/convex-auth/component/_generated/component'
import authSchema from '../../src/runtime/convex-auth/component/schema'
import authSchemaMetadata from '../../src/runtime/convex-auth/component/schemaMetadata'
import { rotateSigningKeyWithOfficialJwt } from '../../src/runtime/convex-auth/jwks-rotation'
import { queryOAuthLiveGrant } from '../../src/runtime/convex-auth/oauth-live-access'
import { convexAuth } from '../../src/runtime/convex-auth/plugin'
import { createConvexAuthRateLimitStorage } from '../../src/runtime/convex-auth/rate-limit-storage'
import { tables as beta7Tables } from '../fixtures/auth-upgrade/beta7/schema'

const rootModules = import.meta.glob('../fixtures/jwks-rotation/convex/**/*.ts')
const authModules = import.meta.glob('../../src/runtime/convex-auth/component/**/*.ts')
const componentRoot = Object.keys(authModules)
  .find((path) => path.includes('/_generated/'))!
  .split('_generated')[0]!

// Raw storage access, standing in for rows a 1.0.0-beta deployment already holds.
const betaStorage = {
  insert: mutationGeneric({
    args: { table: v.string(), row: v.any() },
    returns: v.null(),
    handler: async (ctx, args) => {
      await ctx.db.insert(args.table as never, args.row as never)
      return null
    },
  }),
  rows: queryGeneric({
    args: { table: v.string() },
    returns: v.any(),
    handler: async (ctx, args) =>
      (await ctx.db.query(args.table as never).collect()).map(
        ({ _creationTime, ...row }: Record<string, unknown>) => row,
      ),
  }),
}

const component = (
  componentsGeneric() as unknown as {
    authRotation: ComponentApi<'authRotation'> & {
      betaStorage: {
        insert: FunctionReference<'mutation', 'internal', { table: string; row: unknown }, null>
        rows: FunctionReference<'query', 'internal', { table: string }, Record<string, unknown>[]>
      }
    }
  }
).authRotation
const now = 1_700_000_000_000
const origin = 'https://app.example.test'
const issuer = `${origin}/api/auth`
const resource = 'https://deployment.convex.site/mcp'
const scopes = ['mcp:read', 'mcp:write', 'offline_access']
const disabledPaths = [
  '/token',
  '/get-access-token',
  '/refresh-token',
  '/.well-known/openid-configuration',
  '/oauth2/register',
  '/oauth2/introspect',
  '/oauth2/userinfo',
  '/oauth2/end-session',
  '/oauth2/end-session/confirm',
  '/admin/oauth2/create-client',
  '/admin/oauth2/update-client',
  '/admin/oauth2/resources',
  '/oauth2/create-client',
  '/oauth2/get-client',
  '/oauth2/get-clients',
  '/oauth2/update-client',
  '/oauth2/client/rotate-keys',
  '/oauth2/client/rotate-secret',
  '/oauth2/delete-client',
]
const originalToken = 'SyntheticOnlyRefreshTokenForProviderTest'

/** Unpadded base64url SHA-256: the stored refresh-token hash and the PKCE S256 challenge. */
async function sha256Base64Url(token: string): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))
  return btoa(String.fromCharCode(...new Uint8Array(hash)))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '')
}

/** The component, not Better Auth, writes the session-generation authority fields. */
const componentOwnedFields = new Set([
  'user.bcnSecurityGeneration',
  'session.bcnAssuranceGeneration',
])

function introspectComponent(metadata: AuthSchemaMetadata): IntrospectedTable[] {
  return Object.values(metadata.models).map((model) => ({
    name: model.physicalName,
    columns: Object.values(model.fields).map((field) => ({
      name: field.physicalName,
      nullable: field.nullable,
      hasDefault: componentOwnedFields.has(`${model.logicalName}.${field.logicalName}`),
    })),
  }))
}

function createAuth(ctx: GenericActionCtx<GenericDataModel>) {
  const options = {
    accessTokenExpiresIn: 600,
    allowDynamicClientRegistration: false,
    allowPublicClientPrelogin: true,
    allowUnauthenticatedClientRegistration: false,
    clientPrivileges: async () => true,
    codeExpiresIn: 120,
    consentPage: '/oauth/consent',
    customAccessTokenClaims: async () => ({ token_use: 'oauth-access' }),
    dpop: { signingAlgorithms: [] },
    enforcePerClientResources: true,
    grantTypes: ['authorization_code', 'refresh_token'],
    loginPage: '/login',
    rateLimit: {
      authorize: { max: 30, window: 60 },
      revoke: { max: 30, window: 60 },
      token: { max: 20, window: 60 },
    },
    refreshTokenExpiresIn: 604800,
    refreshTokenReuseInterval: 10,
    resourcePrivileges: async () => true,
    scopes,
    storeClientSecret: 'hashed' as const,
    storeTokens: 'hashed' as const,
  }
  const jwtOptions = {
    disableSettingJwtHeader: true,
    jwks: {
      disablePrivateKeyEncryption: false,
      gracePeriod: 1260,
      keyPairConfig: { alg: 'RS256' as const },
    },
    jwt: { audience: issuer, expirationTime: '10m', issuer },
  }
  const auth = betterAuth<BetterAuthOptions>({
    emailAndPassword: { enabled: true },
    disabledPaths,
    account: { encryptOAuthTokens: true, storeAccountCookie: false },
    basePath: '/api/auth',
    baseURL: origin,
    database: createConvexAuthAdapter(ctx, component),
    advanced: { ipAddress: { ipAddressHeaders: ['x-bcn-verified-client-ip'] } },
    logger: { disabled: true },
    secret: 'synthetic-provider-test-secret-with-adequate-entropy',
    secrets: [
      {
        version: 1,
        value: 'synthetic-provider-test-secret-with-adequate-entropy',
      },
    ],
    plugins: [
      jwt(jwtOptions),
      convexAuth({
        authConfig: {
          providers: [
            {
              type: 'customJwt',
              algorithm: 'RS256',
              applicationID: 'convex',
              issuer: 'https://deployment.convex.site',
            },
          ],
        },
        oauthProvider: options,
        sessionJwt: {
          issuer: 'https://deployment.convex.site',
          audience: 'convex',
          expirationTime: '15m',
        },
      }),
      oauthProvider(options),
    ],
    rateLimit: {
      enabled: true,
      storage: 'database',
      modelName: 'rateLimit',
      customStorage: createConvexAuthRateLimitStorage(ctx, component, 60),
    },
    verification: { storeIdentifier: 'hashed' },
    trustedOrigins: [origin],
  })
  return { auth, jwtOptions }
}

async function init() {
  const test = convexTest(defineSchema({}), rootModules)
  test.registerComponent('authRotation', authSchema, {
    ...authModules,
    [`${componentRoot}betaStorage.ts`]: async () => betaStorage,
  })
  const create = (model: string, data: Record<string, unknown>) =>
    test.mutation(component.adapter.create, { model, data })
  await create('user', {
    id: 'user',
    name: 'Synthetic',
    email: 'user@example.test',
    emailVerified: true,
    createdAt: now,
    updatedAt: now,
  })
  await create('account', {
    id: 'credential-account',
    accountId: 'user',
    providerId: 'credential',
    userId: 'user',
    password: await hashPassword('Synthetic password for tests 2026'),
    createdAt: now,
    updatedAt: now,
  })
  await create('session', {
    id: 'session',
    userId: 'user',
    token: 'synthetic-session',
    createdAt: now,
    updatedAt: now,
    expiresAt: now + 3600000,
  })
  await create('oauthClient', {
    id: 'client-row',
    clientId: 'client',
    disabled: false,
    subjectType: 'public',
    applicationType: 'native',
    tokenEndpointAuthMethod: 'none',
    grantTypes: ['authorization_code', 'refresh_token'],
    responseTypes: ['code'],
    requirePKCE: true,
    skipConsent: false,
    enableEndSession: false,
    dpopBoundAccessTokens: false,
    scopes,
    redirectUris: ['https://chatgpt.com/connector_platform_oauth_redirect'],
  })
  await create('oauthResource', {
    id: 'resource-row',
    identifier: resource,
    name: 'Synthetic',
    disabled: false,
    allowedScopes: scopes,
    accessTokenTtl: 600,
    signingAlgorithm: 'RS256',
    dpopBoundAccessTokensRequired: false,
  })
  await create('oauthClientResource', {
    id: 'link',
    clientId: 'client',
    resourceId: resource,
  })
  await create('oauthConsent', {
    id: 'consent',
    clientId: 'client',
    userId: 'user',
    resources: [resource],
    scopes,
  })
  await create('oauthRefreshToken', {
    id: 'refresh',
    token: await sha256Base64Url(originalToken),
    clientId: 'client',
    userId: 'user',
    sessionId: 'session',
    resources: [resource],
    scopes,
    createdAt: now,
    expiresAt: now + 3600000,
  })
  await test.action(async (ctx) => {
    const { auth, jwtOptions } = createAuth(ctx)
    await rotateSigningKeyWithOfficialJwt(await auth.$context, jwtOptions, (next) =>
      ctx.runMutation(component.adapter.rotateSigningKey, {
        next,
        onlyIfEmpty: true,
      }),
    )
  })
  const request = async (
    token = originalToken,
    overrides: Record<string, string> = {},
    path = 'token',
  ) =>
    test.action(async (ctx) => {
      const { auth } = createAuth(ctx)
      const response = await auth.handler(
        new Request(`${issuer}/oauth2/${path}`, {
          method: 'POST',
          headers: {
            'content-type': 'application/x-www-form-urlencoded',
            'x-bcn-verified-client-ip': '192.0.2.1',
          },
          body: new URLSearchParams(
            path === 'token'
              ? {
                  grant_type: 'refresh_token',
                  refresh_token: token,
                  client_id: 'client',
                  resource,
                  ...overrides,
                }
              : {
                  token,
                  token_type_hint: 'refresh_token',
                  client_id: 'client',
                  ...overrides,
                },
          ),
        }),
      )
      const text = await response.text()
      return { status: response.status, body: text ? JSON.parse(text) : {} }
    })
  const send = (request: Request) =>
    test.action(async (ctx) => {
      const { auth } = createAuth(ctx)
      const response = await auth.handler(request)
      return {
        status: response.status,
        headers: Object.fromEntries(response.headers),
        text: await response.text(),
      }
    })
  const signIn = () =>
    send(
      new Request(`${issuer}/sign-in/email`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin },
        body: JSON.stringify({
          email: 'user@example.test',
          password: 'Synthetic password for tests 2026',
        }),
      }),
    )
  return { test, request, send, signIn }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(now)
})
afterEach(() => vi.useRealTimers())

describe('Better Auth runtime contract of the canonical Convex adapter', () => {
  it('holds every table and column the runtime configuration writes', async () => {
    const { test } = await init()
    const result = await test.action(async (ctx) => {
      const context = await createAuth(ctx).auth.$context
      return {
        // The Convex adapter registers no request-time schema probe; the
        // generated component is checked here with Better Auth's own rules.
        runtimeCheck: context.checkSchema !== undefined,
        findings: diffSchema(
          getExpectedSchema(context.options),
          introspectComponent(authSchemaMetadata),
        ),
      }
    })
    expect(result).toEqual({ runtimeCheck: false, findings: [] })
  })

  it('rejects an overlong password before credential lookup for known and unknown users', async () => {
    const { send } = await init()
    const signIn = (email: string) =>
      send(
        new Request(`${issuer}/sign-in/email`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', origin },
          body: JSON.stringify({ email, password: 'x'.repeat(129) }),
        }),
      )
    const known = await signIn('user@example.test')
    const unknown = await signIn('nobody@example.test')
    expect(known.status).toBe(400)
    expect(JSON.parse(known.text)).toMatchObject({ code: 'PASSWORD_TOO_LONG' })
    expect([unknown.status, unknown.text]).toEqual([known.status, known.text])
  })
})

describe('official provider renewal through the canonical Convex adapter', () => {
  it('rotates, replays a lost response briefly, and renews after access expiry', async () => {
    const { test, request } = await init()
    const first = await request()
    expect(first, JSON.stringify(first)).toMatchObject({ status: 200 })
    expect(first.body.refresh_token).toBeTypeOf('string')
    expect(first.body.refresh_token).not.toBe(originalToken)
    expect(first.body.expires_in).toBe(600)
    expect(decodeJwt(first.body.access_token)).toMatchObject({
      sid: 'session',
      sub: 'user',
      aud: resource,
      scope: scopes.join(' '),
    })
    const retry = await request()
    expect(retry.status).toBe(200)
    expect(retry.body.refresh_token).toBe(first.body.refresh_token)
    expect(retry.body.access_token).toBe(first.body.access_token)
    const rows = await test.query(component.adapter.findMany, {
      model: 'oauthRefreshToken',
      paginationOpts: { cursor: null, numItems: 10 },
    })
    expect(rows.page).toHaveLength(2)
    expect(JSON.stringify(rows.page)).not.toContain(first.body.refresh_token)
    vi.setSystemTime(now + 601000)
    const renewed = await request(first.body.refresh_token)
    expect(renewed.status).toBe(200)
    expect(renewed.body.refresh_token).not.toBe(first.body.refresh_token)
  })
  it('rejects token reuse outside grace and revokes the descendant plus live consent', async () => {
    const { test, request } = await init()
    const first = await request()
    expect(first, JSON.stringify(first)).toMatchObject({ status: 200 })
    vi.setSystemTime(now + 11000)
    expect((await request()).status).toBe(400)
    expect((await request(first.body.refresh_token)).status).toBe(400)
    expect(await test.query(component.adapter.count, { model: 'oauthConsent' })).toBe(0)
  })
  it('clears an expired backlog while one connection renews, and still ends it on token reuse', async () => {
    const { test, request } = await init()
    const row = await test.query(component.adapter.findOne, {
      model: 'oauthRefreshToken',
      where: [{ field: 'id', value: 'refresh' }],
    })
    for (let index = 0; index < 70; index++)
      await test.mutation(component.adapter.create, {
        model: 'oauthRefreshToken',
        data: {
          ...row,
          id: `expired-${index}`,
          token: `synthetic-expired-hash-${index}`,
          expiresAt: now + 1000,
        },
      })
    vi.setSystemTime(now + 2000)
    const counts: number[] = []
    let token = originalToken
    for (let renewal = 0; renewal < 3; renewal++) {
      const renewed = await request(token)
      expect(renewed, JSON.stringify(renewed)).toMatchObject({ status: 200 })
      token = renewed.body.refresh_token
      // The cleanup is a scheduled mutation of its own; only Date is faked here.
      await new Promise((ready) => setTimeout(ready, 0))
      await test.finishInProgressScheduledFunctions()
      counts.push(await test.query(component.adapter.count, { model: 'oauthRefreshToken' }))
    }
    // 71 rows, one more and at most 32 fewer per renewal. The four that stay are
    // the live token and the three used ones, which have not expired.
    expect(counts).toEqual([40, 9, 4])

    vi.setSystemTime(now + 20000)
    expect((await request()).status).toBe(400)
    expect((await request(token)).status).toBe(400)
    expect(await test.query(component.adapter.count, { model: 'oauthConsent' })).toBe(0)
  })
  it('handles concurrent refresh without creating two successors', async () => {
    const { test, request } = await init()
    const results = await Promise.all([request(), request()])
    expect(results.some((result) => result.status === 200)).toBe(true)
    const successes = results.filter((result) => result.status === 200)
    expect(new Set(successes.map((result) => result.body.refresh_token)).size).toBe(1)
    expect(await test.query(component.adapter.count, { model: 'oauthRefreshToken' })).toBe(2)
  })
  it('rejects crossed clients, scopes, resources, and revoked sessions', async () => {
    const { test, request } = await init()
    const deniedRequests: Record<string, string>[] = [
      { client_id: 'other' },
      { scope: 'admin' },
      { resource: 'https://other.example/mcp' },
    ]
    for (const overrides of deniedRequests)
      expect((await request(originalToken, overrides)).status).not.toBe(200)
    const first = await request()
    expect(first, JSON.stringify(first)).toMatchObject({ status: 200 })
    await test.mutation(component.adapter.deleteOne, {
      model: 'session',
      where: [{ field: 'id', value: 'session' }],
    })
    expect((await request(first.body.refresh_token)).status).toBe(400)
    expect((await request()).status).toBe(400)
  })
  it('makes explicit token revocation immediately invalidate consent', async () => {
    const { test, request } = await init()
    const first = await request()
    expect(first, JSON.stringify(first)).toMatchObject({ status: 200 })
    expect((await request(first.body.refresh_token, {}, 'revoke')).status).toBe(200)
    expect(await test.query(component.adapter.count, { model: 'oauthConsent' })).toBe(0)
    expect((await request(first.body.refresh_token)).status).toBe(400)
  })
  it('signs out the canonical session after a large renewal history', async () => {
    const { test, request, send, signIn } = await init()
    const login = await signIn()
    expect(login.status).toBe(200)
    const session = await test.query(component.adapter.findOne, {
      model: 'session',
      where: [{ field: 'token', value: JSON.parse(login.text).token }],
    })
    expect(session).not.toBeNull()
    if (typeof session?.id !== 'string') throw new Error('Expected the authenticated session ID')
    await test.mutation(component.adapter.updateOne, {
      model: 'oauthRefreshToken',
      where: [{ field: 'id', value: 'refresh' }],
      update: { sessionId: session.id },
    })
    const row = await test.query(component.adapter.findOne, {
      model: 'oauthRefreshToken',
      where: [{ field: 'id', value: 'refresh' }],
    })
    for (let index = 0; index < 127; index++)
      await test.mutation(component.adapter.create, {
        model: 'oauthRefreshToken',
        data: { ...row, id: `history-${index}`, token: `synthetic-history-hash-${index}` },
      })
    const first = await request()
    expect(first.status).toBe(200)
    const logout = await send(
      new Request(`${issuer}/sign-out`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin,
          cookie: login.headers['set-cookie']!.split(';')[0]!,
        },
        body: '{}',
      }),
    )
    expect(logout.status).toBe(200)
    expect(
      await test.query(component.adapter.findOne, {
        model: 'session',
        where: [{ field: 'id', value: session.id }],
      }),
    ).toBeNull()
    expect((await request(first.body.refresh_token)).status).toBe(400)
    expect((await request()).status).toBe(400)
  })
  it('rejects removal of renewal scope before consuming the token; permits bounded application downscope', async () => {
    const { request } = await init()
    expect(await request(originalToken, { scope: 'mcp:read' })).toMatchObject({
      status: 400,
      body: { error: 'invalid_scope' },
    })
    const narrowed = await request(originalToken, { scope: 'mcp:read offline_access' })
    expect(narrowed.status).toBe(200)
    expect(narrowed.body.scope).toBe('mcp:read offline_access')
    expect((await request(narrowed.body.refresh_token)).status).toBe(200)
  })
  // The (client, user) index of consents is not unique in the database.
  it('refuses renewal cleanly when the consent row is duplicated', async () => {
    const { test, request } = await init()
    await test.mutation(component.adapter.create, {
      model: 'oauthConsent',
      data: {
        id: 'duplicate-consent',
        clientId: 'client',
        userId: 'user',
        resources: [resource],
        scopes,
      },
    })
    expect(await request()).toMatchObject({ status: 400, body: { error: 'invalid_grant' } })
  })
  it('does not revive an old JWT when the same account consents again', async () => {
    const { test, request } = await init()
    const first = await request()
    expect(first.status).toBe(200)
    const claims = decodeJwt(first.body.access_token)
    const access = {
      clientId: 'client',
      userId: 'user',
      sessionId: 'session',
      resource,
      scopes,
      grantId: String(claims.bcn_grant_id),
    }
    const live = () =>
      test.query(async (ctx) => (await queryOAuthLiveGrant(ctx, component, access)) !== null)
    expect(await live()).toBe(true)
    await request(first.body.refresh_token, {}, 'revoke')
    expect(await live()).toBe(false)
    await test.mutation(component.adapter.create, {
      model: 'oauthConsent',
      data: {
        id: 'new-consent',
        clientId: 'client',
        userId: 'user',
        resources: [resource],
        scopes,
      },
    })
    expect(await live()).toBe(false)
  })
  it('does not revoke a different client when an old rotated token is submitted', async () => {
    const { test, request } = await init()
    expect((await request()).status).toBe(200)
    const client = await test.query(component.adapter.findOne, {
      model: 'oauthClient',
      where: [{ field: 'clientId', value: 'client' }],
    })
    await test.mutation(component.adapter.create, {
      model: 'oauthClient',
      data: { ...client, id: 'other-client-row', clientId: 'other' },
    })
    await test.mutation(component.adapter.create, {
      model: 'oauthClientResource',
      data: { id: 'other-link', clientId: 'other', resourceId: resource },
    })
    await test.mutation(component.adapter.create, {
      model: 'oauthConsent',
      data: {
        id: 'other-consent',
        clientId: 'other',
        userId: 'user',
        resources: [resource],
        scopes,
      },
    })
    await request(originalToken, { client_id: 'other' }, 'revoke')
    expect(
      await test.query(component.adapter.findOne, {
        model: 'oauthConsent',
        where: [{ field: 'id', value: 'other-consent' }],
      }),
    ).not.toBeNull()
  })
  it('exchanges a normal signed-in authorization code for the first renewable token', async () => {
    const { send, request, signIn } = await init()
    const login = await signIn()
    expect(login.status).toBe(200)
    const cookie = login.headers['set-cookie']?.split(';')[0]
    expect(cookie).toBeTypeOf('string')
    const verifier = 'A'.repeat(64)
    const challenge = await sha256Base64Url(verifier)
    const redirect = 'https://chatgpt.com/connector_platform_oauth_redirect'
    const parameters = new URLSearchParams({
      client_id: 'client',
      redirect_uri: redirect,
      response_type: 'code',
      scope: scopes.join(' '),
      resource,
      code_challenge: challenge,
      code_challenge_method: 'S256',
      state: 'synthetic-state',
    })
    const authorization = await send(
      new Request(`${issuer}/oauth2/authorize?${parameters}`, {
        headers: { cookie: cookie!, accept: 'text/html' },
      }),
    )
    expect(authorization.status).toBe(302)
    const code = new URL(authorization.headers.location!).searchParams.get('code')
    expect(code).toBeTypeOf('string')
    const exchange = await send(
      new Request(`${issuer}/oauth2/token`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: 'client',
          grant_type: 'authorization_code',
          code: code!,
          redirect_uri: redirect,
          code_verifier: verifier,
          resource,
        }),
      }),
    )
    expect(exchange.status).toBe(200)
    const result = JSON.parse(exchange.text)
    expect(result.refresh_token).toBeTypeOf('string')
    expect((await request(result.refresh_token)).status).toBe(200)
    expect(decodeJwt(result.access_token)).toMatchObject({
      bcn_grant_id: 'consent',
      sub: 'user',
      scope: scopes.join(' '),
    })
  })
})

describe('beta refresh tokens after the 1.0 upgrade', () => {
  const betaToken = 'SyntheticOnlyBetaRefreshTokenWithoutConsentBinding'

  // A refresh token exactly as 1.0.0-beta.7 stored it: no `bcnConsentId`.
  async function betaRefreshRow() {
    return {
      id: 'beta-refresh',
      token: await sha256Base64Url(betaToken),
      clientId: 'client',
      sessionId: 'session',
      userId: 'user',
      referenceId: null,
      authorizationCodeId: null,
      resources: [resource],
      requestedUserInfoClaims: null,
      expiresAt: now + 3600000,
      createdAt: now,
      revoked: null,
      rotatedAt: null,
      rotationReplayResponse: null,
      rotationReplayExpiresAt: null,
      authTime: null,
      confirmation: null,
      scopes,
    }
  }

  it('keeps the beta row valid but denies it every read, rotation and rebinding', async () => {
    const { test } = await init()
    const row = await betaRefreshRow()
    expect(validate(beta7Tables.oauthRefreshToken.validator, row)).toBe(true)
    // The deploy accepts the beta row: the column is optional.
    await test.mutation(component.betaStorage.insert, { table: 'oauthRefreshToken', row })

    for (const where of [
      [{ field: 'id', value: 'beta-refresh' }],
      [{ field: 'token', value: row.token }],
    ]) {
      expect(
        await test.query(component.adapter.findOne, { model: 'oauthRefreshToken', where }),
      ).toBeNull()
    }
    expect(
      await test.mutation(component.adapter.incrementOne, {
        model: 'oauthRefreshToken',
        where: [
          { field: 'id', value: 'beta-refresh' },
          { field: 'revoked', value: null },
        ],
        increment: {},
        set: { revoked: now, rotatedAt: now, rotationReplayExpiresAt: now + 10000 },
      }),
    ).toBeNull()
    await expect(
      test.mutation(component.adapter.create, {
        model: 'oauthRefreshToken',
        data: { ...row, id: 'beta-refresh-child', token: 'synthetic-beta-child-hash' },
        oauthRefreshParentId: 'beta-refresh',
      }),
    ).rejects.toThrow('AUTH_OAUTH_REFRESH_INVALID')
    await expect(
      test.mutation(component.adapter.updateOne, {
        model: 'oauthRefreshToken',
        where: [{ field: 'id', value: 'beta-refresh' }],
        update: { bcnConsentId: 'consent' },
      }),
    ).rejects.toThrow('AUTH_FIELD_IMMUTABLE:oauthRefreshToken.bcnConsentId')
  })

  it('answers invalid_grant to a beta refresh token and mints nothing', async () => {
    const { test, request } = await init()
    await test.mutation(component.betaStorage.insert, {
      table: 'oauthRefreshToken',
      row: await betaRefreshRow(),
    })
    const before = await test.query(component.betaStorage.rows, { table: 'oauthRefreshToken' })

    const denied = await request(betaToken)
    expect(denied.status).toBe(400)
    expect(denied.body.error).toBe('invalid_grant')
    expect(denied.body).not.toHaveProperty('access_token')
    expect(denied.body).not.toHaveProperty('refresh_token')
    expect(await test.query(component.betaStorage.rows, { table: 'oauthRefreshToken' })).toEqual(
      before,
    )
    expect(await test.query(component.adapter.count, { model: 'oauthConsent' })).toBe(1)

    // The same client, user, session and consent still renew with a 1.0 token.
    const renewed = await request()
    expect(renewed.status, JSON.stringify(renewed.body)).toBe(200)
    expect(decodeJwt(renewed.body.access_token)).toMatchObject({ bcn_grant_id: 'consent' })
  })
})

describe('consents that a later major version stored before a rollback', () => {
  it('validates, renews and ignores the reserved security generation', async () => {
    const { test, request } = await init()
    const consent = await test.query(component.adapter.findOne, {
      model: 'oauthConsent',
      where: [{ field: 'id', value: 'consent' }],
    })
    expect(consent).not.toBeNull()
    await test.mutation(component.adapter.deleteOne, {
      model: 'oauthConsent',
      where: [{ field: 'id', value: 'consent' }],
    })
    await test.mutation(component.betaStorage.insert, {
      table: 'oauthConsent',
      row: { ...consent, bcnSecurityGeneration: 3 },
    })

    expect((await request()).status).toBe(200)
    expect(
      await test.query(component.adapter.findOne, {
        model: 'oauthConsent',
        where: [{ field: 'id', value: 'consent' }],
      }),
    ).toEqual(consent)
    await expect(
      test.mutation(component.adapter.updateOne, {
        model: 'oauthConsent',
        where: [{ field: 'id', value: 'consent' }],
        update: { bcnSecurityGeneration: 4 },
      }),
    ).rejects.toThrow('AUTH_FIELD_UNKNOWN:oauthConsent.bcnSecurityGeneration')
  })
})
