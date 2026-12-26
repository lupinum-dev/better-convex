/// <reference types="vite/client" />
import type { JwtOptions } from 'better-auth/plugins'
import { describe, expect, it } from 'vitest'

import {
  authComponent,
  createBetterConvexAuth,
  createRealAuth,
  SITE_URL,
  useAuthEnvironment,
} from '../helpers/real-auth'

// Loads Better Auth, so it must come after real-auth has switched the host to production.
const { rotateSigningKeyWithOfficialJwt } =
  await import('../../src/runtime/convex-auth/jwks-rotation')

const RESOURCE = 'https://deployment.convex.site/mcp'
const REDIRECT = 'https://claude.ai/api/mcp/auth_callback'
const VERIFIER = 'A'.repeat(64)

interface Profile {
  appName?: string
  renewal?: boolean
  scopes?: Record<string, string>
}

const before: Required<Profile> = {
  appName: 'Notes',
  renewal: false,
  scopes: { 'notes:read': 'Read', 'notes:write': 'Write' },
}

function options({ appName, renewal, scopes }: Required<Profile>) {
  return {
    appName,
    email: async () => {},
    emailAndPassword: { requireEmailVerification: false },
    oauth: { mcp: { hosts: ['claude' as const], renewal, scopes } },
  }
}

async function setup() {
  const real = createRealAuth(options(before))
  let cookie = ''
  let ip = 0

  /** The deployment after `profile` was deployed: same data, new configuration. */
  function deploy(profile: Profile) {
    const auth = createBetterConvexAuth(authComponent, options({ ...before, ...profile }) as never)
    async function send(path: string, init: RequestInit = {}) {
      ip += 1
      return real.test.action(async (ctx) => {
        const instance = await auth.createAuth(ctx)
        const response = await instance.handler(
          new Request(`${SITE_URL}/api/auth${path}`, {
            ...init,
            headers: {
              accept: 'application/json',
              cookie,
              origin: SITE_URL,
              'x-bcn-verified-client-ip': `192.0.2.${ip}`,
              ...(init.headers as Record<string, string>),
            },
          }),
        )
        const text = await response.text()
        return {
          status: response.status,
          body: (text ? JSON.parse(text) : {}) as Record<string, string>,
          location: response.headers.get('location') ?? '',
          cookies: response.headers.getSetCookie(),
        }
      })
    }
    const json = (path: string, body: object) =>
      send(path, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })
    const createClient = async () =>
      (
        await real.test.action((ctx) =>
          auth.oauthOperator.createHostClient(ctx, { host: 'claude' }),
        )
      ).clientId

    /** Authorize, consent and exchange the code; a refusal returns its OAuth error. */
    async function connect(clientId: string, scope: string) {
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(VERIFIER))
      const challenge = btoa(String.fromCharCode(...new Uint8Array(digest)))
        .replaceAll('+', '-')
        .replaceAll('/', '_')
        .replaceAll('=', '')
      const authorize = await send(
        `/oauth2/authorize?${new URLSearchParams({
          client_id: clientId,
          redirect_uri: REDIRECT,
          response_type: 'code',
          scope,
          resource: RESOURCE,
          code_challenge: challenge,
          code_challenge_method: 'S256',
          state: 'state',
        })}`,
      )
      let target = new URL(authorize.location || authorize.body.url || SITE_URL, SITE_URL)
      if (target.pathname === '/oauth/consent') {
        const consent = await json('/oauth2/consent', {
          accept: true,
          oauth_query: target.search.slice(1),
        })
        target = new URL(consent.body.url!)
      }
      const code = target.searchParams.get('code')
      if (!code) {
        return { error: target.searchParams.get('error') ?? authorize.body.error, tokens: null }
      }
      const exchange = await send('/oauth2/token', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: clientId,
          grant_type: 'authorization_code',
          code,
          redirect_uri: REDIRECT,
          code_verifier: VERIFIER,
          resource: RESOURCE,
        }).toString(),
      })
      expect(exchange.status, JSON.stringify(exchange.body)).toBe(200)
      return { error: undefined, tokens: exchange.body }
    }
    /** Create the signing key, as `jwksOperatorFunctions` does in a deployment. */
    const provisionKey = () =>
      real.test.mutation(async (ctx) => {
        const instance = await auth.createAuth(ctx)
        const context = (await instance.$context) as Parameters<
          typeof rotateSigningKeyWithOfficialJwt
        >[0] & { getPlugin(id: 'jwt'): { options: unknown } }
        await rotateSigningKeyWithOfficialJwt(
          context,
          context.getPlugin('jwt').options as JwtOptions,
          (next) => ctx.runMutation(authComponent.adapter.rotateSigningKey, { next }),
        )
      })
    return { createClient, connect, json, provisionKey }
  }

  const first = deploy(before)
  await first.provisionKey()
  const account = { email: 'person@example.test', password: 'Synthetic password for tests 2026' }
  expect((await first.json('/sign-up/email', { name: 'Person', ...account })).status).toBe(200)
  const signIn = await first.json('/sign-in/email', account)
  expect(signIn.status).toBe(200)
  cookie = signIn.cookies.map((value) => value.split(';')[0]).join('; ')
  return { real, deploy, first }
}

describe('OAuth clients after the MCP profile changed', () => {
  useAuthEnvironment()

  const both = 'notes:read notes:write'

  it.each<{
    change: string
    after: Profile
    newScope: string
    /** The old client's answer for the new client's scopes. */
    oldClient: { scope: string; error: string | undefined }
    resource: { name: string; allowedScopes: string[] }
  }>([
    {
      change: 'renewal turned on',
      after: { renewal: true },
      newScope: `${both} offline_access`,
      oldClient: { scope: `${both} offline_access`, error: 'invalid_scope' },
      resource: { name: 'Notes', allowedScopes: ['notes:read', 'notes:write', 'offline_access'] },
    },
    {
      change: 'a scope added',
      after: { scopes: { ...before.scopes, 'notes:delete': 'Delete' } },
      newScope: `${both} notes:delete`,
      oldClient: { scope: 'notes:delete', error: 'invalid_scope' },
      resource: { name: 'Notes', allowedScopes: ['notes:read', 'notes:write', 'notes:delete'] },
    },
    {
      change: 'a scope removed',
      after: { scopes: { 'notes:read': 'Read' } },
      newScope: 'notes:read',
      // The old client still holds the removed scope, so it must be created again.
      oldClient: { scope: 'notes:read', error: 'invalid_client' },
      resource: { name: 'Notes', allowedScopes: ['notes:read'] },
    },
    {
      change: 'the app name changed',
      after: { appName: 'Notebook' },
      newScope: both,
      oldClient: { scope: both, error: undefined },
      resource: { name: 'Notebook', allowedScopes: ['notes:read', 'notes:write'] },
    },
  ])('connects a new client after $change', async (row) => {
    const { real, deploy, first } = await setup()
    const oldClient = await first.createClient()
    const old = await first.connect(oldClient, both)
    expect(old.tokens).toMatchObject({ scope: both })
    // A connection made without offline_access holds nothing to renew with.
    expect(old.tokens?.refresh_token).toBeUndefined()

    const next = deploy(row.after)
    const newClient = await next.createClient()
    const connected = await next.connect(newClient, row.newScope)
    expect(connected.tokens).toMatchObject({ scope: row.newScope })
    expect(await real.rows('oauthResource')).toMatchObject({ page: [row.resource] })

    const again = await next.connect(oldClient, row.oldClient.scope)
    expect(again.error).toBe(row.oldClient.error)
    // The old client's grant types did not change: it still gets nothing to renew with.
    expect((await next.connect(oldClient, both)).tokens?.refresh_token).toBeUndefined()
  })
})
