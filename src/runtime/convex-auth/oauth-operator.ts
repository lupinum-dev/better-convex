import type { GenericDataModel } from 'convex/server'

import { requireWritableAuthCtx, type AuthCtx, type WritableAuthCtx } from './context'
import { authConfigFailure } from './diagnostics'
import {
  resolveMcpHostRedirectUri,
  resolveMcpResource,
  type BetterConvexMcpHost,
  type ResolvedMcpProfile,
} from './mcp-profile'
import {
  parseMcpResourceUrl,
  validateOAuthRedirectUris,
  validateOAuthProviderProfile,
  type PinnedOAuthProviderProfile,
} from './oauth-security'
import type { AuthAdapterComponentApi } from './types'

export interface BetterConvexPublicOAuthClientInput {
  readonly name: string
  readonly profile: string
  readonly redirectUris: readonly [string, ...string[]]
  /** The protected resource. Defaults to the `oauth.mcp` resource, named `appName`. */
  readonly resource?: {
    readonly identifier: string
    readonly name: string
    readonly ownership: 'application'
  }
  readonly scopes: readonly [string, ...string[]]
}

/**
 * Every call writes OAuth records, so each takes a mutation or action ctx and throws
 * `AUTH_WRITE_REQUIRES_MUTATION_OR_ACTION` at entry when it gets a query ctx.
 */
export interface BetterConvexOAuthOperator<DataModel extends GenericDataModel> {
  readonly createPublicClient: (
    ctx: WritableAuthCtx<DataModel>,
    input: BetterConvexPublicOAuthClientInput,
  ) => Promise<{ readonly clientId: string }>
  readonly deleteClient: (
    ctx: WritableAuthCtx<DataModel>,
    input: { readonly clientId: string },
  ) => Promise<void>
  /**
   * Provision a public PKCE client for an MCP host preset (requires
   * `oauth.mcp` with the host listed in `hosts`). Claude uses its fixed
   * callback; ChatGPT needs the per-connector `redirectUri` it displays.
   * `scopes` defaults to every MCP scope, plus `offline_access` with renewal.
   */
  readonly createHostClient: (
    ctx: WritableAuthCtx<DataModel>,
    input: {
      readonly host: BetterConvexMcpHost
      readonly redirectUri?: string
      readonly name?: string
      readonly scopes?: readonly [string, ...string[]]
    },
  ) => Promise<{ readonly clientId: string }>
  /**
   * Disable or re-enable a client. A disabled client fails every live check
   * immediately, so its issued access tokens stop working.
   */
  readonly setClientDisabled: (
    ctx: WritableAuthCtx<DataModel>,
    input: { readonly clientId: string; readonly disabled: boolean },
  ) => Promise<void>
}

interface OAuthOperatorResource {
  accessTokenTtl?: unknown
  allowedScopes?: unknown
  disabled?: unknown
  dpopBoundAccessTokensRequired?: unknown
  identifier?: unknown
  name?: unknown
  signingAlgorithm?: unknown
}

interface OAuthOperatorAdapter {
  create(input: { data: Record<string, unknown>; model: string }): Promise<Record<string, unknown>>
  delete(input: { model: string; where: Array<{ field: string; value: string }> }): Promise<unknown>
  deleteMany(input: {
    model: string
    where: Array<{ field: string; value: string }>
  }): Promise<unknown>
  findOne(input: {
    model: string
    where: Array<{ field: string; value: string }>
  }): Promise<OAuthOperatorResource | null>
  update(input: {
    model: string
    where: Array<{ field: string; value: string }>
    update: Record<string, unknown>
  }): Promise<unknown>
}

function requireString(value: string, name: string): string {
  const normalized = value.trim()
  if (!normalized) throw new Error(`AUTH_OAUTH_CLIENT_${name}_INVALID`)
  return normalized
}

function requireValues(values: readonly [string, ...string[]], name: string): string[] {
  const normalized = values.map((value) => requireString(value, name))
  if (new Set(normalized).size !== normalized.length) {
    throw new Error(`AUTH_OAUTH_CLIENT_${name}_INVALID`)
  }
  return normalized
}

function requireResourceUrl(value: string): string {
  const name = 'RESOURCE'
  const url = parseMcpResourceUrl(requireString(value, name))
  if (!url || url.pathname === '/') throw new Error(`AUTH_OAUTH_CLIENT_${name}_INVALID`)
  return url.toString()
}

function requireOperatorAdapter(context: unknown): OAuthOperatorAdapter {
  const candidate = (context as { adapter?: Partial<OAuthOperatorAdapter> } | null)?.adapter
  if (
    typeof candidate?.create !== 'function' ||
    typeof candidate.delete !== 'function' ||
    typeof candidate.deleteMany !== 'function' ||
    typeof candidate.findOne !== 'function' ||
    typeof candidate.update !== 'function'
  ) {
    throw new TypeError('AUTH_OAUTH_PROVIDER_REQUIRED')
  }
  return candidate as OAuthOperatorAdapter
}

function generatePublicClientId(): string {
  return crypto.randomUUID().replaceAll('-', '')
}

/** The security fields of a stored resource. Its name and scopes follow the profile. */
function assertResourceProfile(resource: OAuthOperatorResource, identifier: string): void {
  if (
    resource.identifier !== identifier ||
    resource.accessTokenTtl !== 600 ||
    resource.disabled !== false ||
    resource.dpopBoundAccessTokensRequired !== false ||
    resource.signingAlgorithm !== 'RS256'
  ) {
    throw new Error('AUTH_OAUTH_RESOURCE_PROFILE_INVALID')
  }
}

async function rollbackProvisioning(
  adapter: OAuthOperatorAdapter,
  input: {
    clientId?: string
    resourceCreated: boolean
    resourceIdentifier: string
  },
): Promise<void> {
  let clientRemoved = input.clientId === undefined
  let cleanupFailed = false
  if (input.clientId !== undefined) {
    let linksRemoved = false
    try {
      await adapter.deleteMany({
        model: 'oauthClientResource',
        where: [{ field: 'clientId', value: input.clientId }],
      })
      linksRemoved = true
    } catch {
      cleanupFailed = true
    }
    if (linksRemoved) {
      try {
        await adapter.delete({
          model: 'oauthClient',
          where: [{ field: 'clientId', value: input.clientId }],
        })
        clientRemoved = true
      } catch {
        cleanupFailed = true
      }
    }
  }
  if (input.resourceCreated && clientRemoved) {
    try {
      await adapter.delete({
        model: 'oauthResource',
        where: [{ field: 'identifier', value: input.resourceIdentifier }],
      })
    } catch {
      cleanupFailed = true
    }
  }
  if (cleanupFailed) throw new Error('AUTH_OAUTH_CLIENT_PARTIAL_CLEANUP_FAILED')
}

const HOST_CLIENT_NAMES: Record<BetterConvexMcpHost, string> = {
  chatgpt: 'ChatGPT',
  claude: 'Claude',
}

export function createOAuthOperator<DataModel extends GenericDataModel>(input: {
  appName?: string
  component: AuthAdapterComponentApi
  mcp?: ResolvedMcpProfile
  createAuth: (
    ctx: AuthCtx<DataModel>,
    profile: PinnedOAuthProviderProfile,
  ) => Promise<{ $context: Promise<unknown> }>
  resolveProfile: (
    ctx: AuthCtx<DataModel>,
  ) => PinnedOAuthProviderProfile | Promise<PinnedOAuthProviderProfile | undefined> | undefined
}): BetterConvexOAuthOperator<DataModel> {
  const appName = () => input.appName?.trim() || 'MCP'
  /** The `oauth.mcp` resource: the one place a client's default resource comes from. */
  const mcpResource = () => {
    if (!input.mcp) throw new TypeError('AUTH_OAUTH_MCP_PROFILE_REQUIRED')
    return {
      identifier: resolveMcpResource(input.mcp).href,
      name: appName(),
      ownership: 'application' as const,
    }
  }
  const operator: BetterConvexOAuthOperator<DataModel> = Object.freeze({
    async createPublicClient(
      ctx: WritableAuthCtx<DataModel>,
      clientInput: BetterConvexPublicOAuthClientInput,
    ) {
      requireWritableAuthCtx(ctx)
      const name = requireString(clientInput.name, 'NAME')
      const profile = requireString(clientInput.profile, 'PROFILE')
      const redirectUris = requireValues(clientInput.redirectUris, 'REDIRECT_URI')
      try {
        validateOAuthRedirectUris(redirectUris)
      } catch {
        throw new Error('AUTH_OAUTH_CLIENT_REDIRECT_URI_INVALID')
      }
      const scopes = requireValues(clientInput.scopes, 'SCOPE')
      const resourceInput = clientInput.resource ?? mcpResource()
      const resourceIdentifier = requireResourceUrl(resourceInput.identifier)
      if (resourceInput.ownership !== 'application') {
        throw new Error('AUTH_OAUTH_CLIENT_RESOURCE_OWNERSHIP_INVALID')
      }
      const resourceName = requireString(resourceInput.name, 'RESOURCE_NAME')
      let oauthProfile: PinnedOAuthProviderProfile | undefined
      try {
        oauthProfile = await input.resolveProfile(ctx)
        if (oauthProfile) validateOAuthProviderProfile(oauthProfile)
      } catch (error) {
        throw authConfigFailure('AUTH_CONFIG_OAUTH_PROFILE_FAILED', error)
      }
      if (!oauthProfile) throw new TypeError('AUTH_OAUTH_PROVIDER_REQUIRED')
      const admittedScopes = new Set(oauthProfile.scopes)
      if (scopes.some((scope) => !admittedScopes.has(scope))) {
        throw new Error('AUTH_OAUTH_CLIENT_SCOPE_NOT_ADMITTED')
      }
      const auth = await input.createAuth(ctx, oauthProfile)
      const adapter = requireOperatorAdapter(await auth.$context)
      let resource = await adapter.findOne({
        model: 'oauthResource',
        where: [{ field: 'identifier', value: resourceIdentifier }],
      })
      let resourceCreated = false
      if (!resource) {
        try {
          resource = await adapter.create({
            model: 'oauthResource',
            data: {
              accessTokenTtl: 600,
              allowedScopes: [...oauthProfile.scopes!],
              customClaims: null,
              disabled: false,
              dpopBoundAccessTokensRequired: false,
              identifier: resourceIdentifier,
              metadata: null,
              name: resourceName,
              policyVersion: 1,
              refreshTokenTtl: null,
              signingAlgorithm: 'RS256',
              signingKeyId: null,
              createdAt: new Date(),
              updatedAt: new Date(),
            },
          })
          resourceCreated = true
        } catch {
          resource = await adapter.findOne({
            model: 'oauthResource',
            where: [{ field: 'identifier', value: resourceIdentifier }],
          })
          if (!resource) throw new Error('AUTH_OAUTH_RESOURCE_CREATE_FAILED')
        }
      }
      try {
        assertResourceProfile(resource, resourceIdentifier)
      } catch {
        if (resourceCreated) {
          await rollbackProvisioning(adapter, {
            resourceCreated,
            resourceIdentifier,
          })
        }
        throw new Error('AUTH_OAUTH_RESOURCE_PROFILE_INVALID')
      }
      // The configuration is the source of the name and the scope limit. Clients and
      // consents keep their own scopes, so no existing connection gains one.
      if (!resourceCreated) {
        await adapter.update({
          model: 'oauthResource',
          where: [{ field: 'identifier', value: resourceIdentifier }],
          update: {
            allowedScopes: [...oauthProfile.scopes!],
            name: resourceName,
            updatedAt: new Date(),
          },
        })
      }
      const clientId = generatePublicClientId()
      try {
        const now = new Date(Math.floor(Date.now() / 1_000) * 1_000)
        await adapter.create({
          model: 'oauthClient',
          data: {
            applicationType: 'native',
            clientCredentialsScopes: [],
            clientDiscoveryId: null,
            clientId,
            createdAt: now,
            disabled: false,
            dpopBoundAccessTokens: false,
            enableEndSession: false,
            grantTypes: scopes.includes('offline_access')
              ? ['authorization_code', 'refresh_token']
              : ['authorization_code'],
            name,
            redirectUris,
            requirePKCE: true,
            responseTypes: ['code'],
            scopes,
            skipConsent: false,
            softwareId: profile,
            subjectType: 'public',
            tokenEndpointAuthMethod: 'none',
            updatedAt: now,
          },
        })
        await adapter.create({
          model: 'oauthClientResource',
          data: {
            clientId,
            createdAt: new Date(),
            resourceId: resourceIdentifier,
          },
        })
      } catch {
        await rollbackProvisioning(adapter, {
          clientId,
          resourceCreated,
          resourceIdentifier,
        })
        throw new Error('AUTH_OAUTH_CLIENT_PROVISION_FAILED')
      }
      return { clientId }
    },
    async deleteClient(
      ctx: WritableAuthCtx<DataModel>,
      clientInput: { readonly clientId: string },
    ) {
      requireWritableAuthCtx(ctx)
      const clientId = requireString(clientInput.clientId, 'ID')
      const oauthProfile = await input.resolveProfile(ctx)
      if (!oauthProfile) throw new TypeError('AUTH_OAUTH_PROVIDER_REQUIRED')
      const auth = await input.createAuth(ctx, oauthProfile)
      const adapter = requireOperatorAdapter(await auth.$context)
      await rollbackProvisioning(adapter, {
        clientId,
        resourceCreated: false,
        resourceIdentifier: '',
      })
    },
    async createHostClient(
      ctx: WritableAuthCtx<DataModel>,
      clientInput: {
        readonly host: BetterConvexMcpHost
        readonly redirectUri?: string
        readonly name?: string
        readonly scopes?: readonly [string, ...string[]]
      },
    ) {
      requireWritableAuthCtx(ctx)
      const mcp = input.mcp
      if (!mcp) throw new TypeError('AUTH_OAUTH_MCP_PROFILE_REQUIRED')
      if (!mcp.hosts.includes(clientInput?.host)) {
        throw new Error('AUTH_OAUTH_CLIENT_HOST_NOT_ENABLED')
      }
      const redirectUri = resolveMcpHostRedirectUri(clientInput.host, clientInput.redirectUri)
      const admitted = mcp.provider.scopes ?? []
      const scopes = clientInput.scopes ?? (admitted as [string, ...string[]])
      return await operator.createPublicClient(ctx, {
        name: clientInput.name ?? `${appName()} for ${HOST_CLIENT_NAMES[clientInput.host]}`,
        profile: `bcn-mcp-${clientInput.host}`,
        redirectUris: [redirectUri],
        scopes,
      })
    },
    async setClientDisabled(
      ctx: WritableAuthCtx<DataModel>,
      clientInput: { readonly clientId: string; readonly disabled: boolean },
    ) {
      requireWritableAuthCtx(ctx)
      const clientId = requireString(clientInput?.clientId ?? '', 'ID')
      if (typeof clientInput.disabled !== 'boolean') {
        throw new TypeError('AUTH_OAUTH_CLIENT_DISABLED_INVALID')
      }
      const updated = await ctx.runMutation(input.component.adapter.updateOne, {
        model: 'oauthClient',
        where: [{ field: 'clientId', value: clientId }],
        update: { disabled: clientInput.disabled, updatedAt: Date.now() },
      })
      if (!updated) throw new Error('AUTH_OAUTH_CLIENT_NOT_FOUND')
    },
  })
  return operator
}
