import {
  computed,
  onMounted,
  shallowReadonly,
  shallowRef,
  watch,
  type ComputedRef,
  type Ref,
} from 'vue'

import { useResponseHeader, useRoute } from '#imports'

import { useConvexConfig } from './useConvexConfig'

const MAX_OAUTH_QUERY_LENGTH = 16 * 1024
const MAX_CLIENT_NAME_LENGTH = 200
const OFFLINE_ACCESS = 'offline_access'

export interface UseAgentConsentOptions {
  /** The app's MCP scopes, name to consent text: the same map as `oauth.mcp.scopes`. */
  readonly scopes: Readonly<Record<string, string>>
}

/** An agent's authorization request after every check passed. */
export interface AgentConsentRequest {
  /** The registered client name, from the server. Never read from the URL. */
  readonly clientName: string
  readonly resource: string
  /** What the agent asks for. `offline_access` is `staysConnected` instead. */
  readonly permissions: readonly { readonly scope: string; readonly description: string }[]
  readonly staysConnected: boolean
  /** The signed query. The login page sends it as `oauth_query` with the sign-in. */
  readonly oauthQuery: string
}

export type AgentConsentStatus = 'checking' | 'ready' | 'sending' | 'invalid'
export type AgentConsentError = 'REQUEST_INVALID' | 'DECISION_FAILED'

export interface UseAgentConsentReturn {
  readonly status: Readonly<Ref<AgentConsentStatus>>
  readonly request: ComputedRef<AgentConsentRequest | null>
  readonly error: Readonly<Ref<AgentConsentError | null>>
  readonly approve: () => Promise<void>
  readonly deny: () => Promise<void>
}

interface VerifiedRequest {
  readonly display: AgentConsentRequest
  /** Every requested scope, `offline_access` included. */
  readonly scope: string
  readonly callback: URL
}

function single(parameters: URLSearchParams, name: string): string {
  const values = parameters.getAll(name)
  if (values.length !== 1 || !values[0]) throw new Error(`The query needs one "${name}".`)
  return values[0]
}

function isWebUrl(url: URL): boolean {
  return (
    (url.protocol === 'https:' || url.protocol === 'http:') && url.username + url.password === ''
  )
}

async function postAuth(path: string, body: object): Promise<Record<string, unknown>> {
  const response = await fetch(`/api/auth/oauth2/${path}`, {
    body: JSON.stringify(body),
    credentials: 'include',
    headers: { 'content-type': 'application/json' },
    method: 'POST',
  })
  if (!response.ok) throw new Error('AUTH_REQUEST_FAILED')
  return (await response.json()) as Record<string, unknown>
}

/** Throws unless the request is one this app can show and the server signed. */
async function verifyRequest(
  oauthQuery: string,
  siteUrl: string | undefined,
  knownScopes: Readonly<Record<string, string>>,
): Promise<VerifiedRequest> {
  // A page reached by client-side navigation has the headers of the first page,
  // so a frame is refused here too: a click in it may not be the person's choice.
  if (window.self !== window.top) throw new Error('The page is in a frame.')
  if (!siteUrl || !oauthQuery || oauthQuery.length > MAX_OAUTH_QUERY_LENGTH) {
    throw new Error('The signed query is missing or too long.')
  }
  const parameters = new URLSearchParams(oauthQuery)
  const clientId = single(parameters, 'client_id')
  const resource = single(parameters, 'resource')
  const scope = single(parameters, 'scope')
  const callback = new URL(single(parameters, 'redirect_uri'))
  const scopes = scope.split(' ')
  const appScopes = scopes.filter((name) => name !== OFFLINE_ACCESS)
  if (resource !== `${siteUrl}/mcp`) {
    throw new Error(
      `The request is for "${resource}", but useAgentConsent supports only "${siteUrl}/mcp". Remove "oauth.mcp.resource" from createBetterConvexAuth, or check "convex.siteUrl".`,
    )
  }
  const unknown = appScopes.find((name) => !Object.hasOwn(knownScopes, name))
  if (unknown !== undefined) {
    throw new Error(
      `The request asks for the scope "${unknown}", which is not in the "scopes" of useAgentConsent. Pass the same map as "oauth.mcp.scopes".`,
    )
  }
  if (!isWebUrl(callback) || new Set(scopes).size !== scopes.length || appScopes.length === 0) {
    throw new Error('The callback or the scope list is not valid.')
  }

  // The server checks the signature and expiry of the whole query here, so the
  // values read above are the ones it signed. Nothing is shown before this.
  const client = await postAuth('public-client-prelogin', {
    client_id: clientId,
    oauth_query: oauthQuery,
  })
  const clientName = client.client_name
  if (
    client.client_id !== clientId ||
    typeof clientName !== 'string' ||
    clientName.length === 0 ||
    clientName.length > MAX_CLIENT_NAME_LENGTH
  ) {
    throw new Error('The server returned no usable client name.')
  }
  return {
    callback,
    scope,
    display: {
      clientName,
      resource,
      permissions: appScopes.map((name) => ({ scope: name, description: knownScopes[name]! })),
      staysConnected: scopes.includes(OFFLINE_ACCESS),
      oauthQuery,
    },
  }
}

/** The address after a decision: a page of this app, or the callback the server signed. */
function decisionTarget(value: unknown, callback: URL): string {
  if (typeof value !== 'string' || !value) throw new Error('DECISION_FAILED')
  const target = new URL(value, window.location.origin)
  const isCallback = target.origin === callback.origin && target.pathname === callback.pathname
  if (!isWebUrl(target) || (target.origin !== window.location.origin && !isCallback)) {
    throw new Error('DECISION_FAILED')
  }
  return target.href
}

/**
 * Keep the page out of caches and frames, and its signed query out of the
 * `Referer` header. An app's own content security policy stays: a browser
 * enforces every policy in the list. On Nuxt 5 a policy from route rules replaces
 * this one, and `x-frame-options` keeps the page out of frames.
 */
function protectPage(): void {
  useResponseHeader('cache-control').value = 'no-store'
  useResponseHeader('referrer-policy').value = 'no-referrer'
  useResponseHeader('x-frame-options').value = 'DENY'
  const policy = useResponseHeader('content-security-policy')
  const frames = "frame-ancestors 'none'"
  if (!policy.value) policy.value = frames
  else if (policy.value !== frames) policy.value = `${policy.value}, ${frames}`
}

/**
 * The checks and the decision of an agent's (MCP host's) authorization request,
 * for the consent page and the login page before it. The app keeps the design
 * and all text.
 *
 * The browser checks the signed query after mount, and again when the query
 * changes; server rendering shows
 * `checking` and sets the page's protection headers. A prerendered or
 * client-only page does not get those headers, so set them in route rules.
 * A page in a frame is always `invalid`.
 */
export function useAgentConsent(options: UseAgentConsentOptions): UseAgentConsentReturn {
  if (import.meta.server) protectPage()

  const route = useRoute()
  const { siteUrl } = useConvexConfig()
  const status = shallowRef<AgentConsentStatus>('checking')
  const error = shallowRef<AgentConsentError | null>(null)
  const verified = shallowRef<VerifiedRequest | null>(null)

  // Counts the checks, so that only the check of the newest query is shown.
  let latest = 0

  async function check(): Promise<void> {
    const current = ++latest
    verified.value = null
    error.value = null
    status.value = 'checking'
    const start = route.fullPath.indexOf('?')
    const oauthQuery = start === -1 ? '' : route.fullPath.slice(start + 1)
    try {
      const result = await verifyRequest(oauthQuery, siteUrl, options.scopes)
      if (current !== latest) return
      verified.value = result
      status.value = 'ready'
    } catch (reason) {
      if (current !== latest) return
      if (import.meta.dev) {
        console.warn('[better-convex] useAgentConsent refused the request.', reason)
      }
      error.value = 'REQUEST_INVALID'
      status.value = 'invalid'
    }
  }

  // The router keeps the page mounted when only the query changes. A new hash is not a new request.
  onMounted(() => watch(() => route.fullPath.split('#')[0], check, { immediate: true }))

  async function decide(accept: boolean): Promise<void> {
    const current = verified.value
    if (!current || status.value !== 'ready') return
    status.value = 'sending'
    error.value = null
    try {
      const { url } = await postAuth('consent', {
        accept,
        oauth_query: current.display.oauthQuery,
        ...(accept ? { scope: current.scope } : {}),
      })
      // `sending` stays: the page is on its way out, and a decision is sent once.
      window.location.assign(decisionTarget(url, current.callback))
    } catch {
      // The failure belongs to a request that the page no longer shows.
      if (verified.value !== current) return
      error.value = 'DECISION_FAILED'
      status.value = 'ready'
    }
  }

  return {
    status: shallowReadonly(status),
    request: computed(() => verified.value?.display ?? null),
    error: shallowReadonly(error),
    approve: () => decide(true),
    deny: () => decide(false),
  }
}
