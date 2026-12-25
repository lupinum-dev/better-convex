import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { reactive } from 'vue'

import { useAgentConsent } from '../../src/runtime/composables/useAgentConsent'
import { captureInNuxt } from '../helpers/nuxt-runtime-harness'

const { route } = vi.hoisted(() => ({ route: { fullPath: '/' } }))
// Reactive, like the route of a page that stays mounted while its query changes.
mockNuxtImport('useRoute', () => () => reactive(route))

const siteUrl = 'https://notes.convex.site'
const callback = 'https://claude.ai/api/mcp/auth_callback'
const scopes = { 'notes:read': 'Read your notes.', 'notes:write': 'Change your notes.' }
const signed = {
  client_id: 'client-1',
  client_name: 'Name from the URL',
  redirect_uri: callback,
  resource: `${siteUrl}/mcp`,
  scope: 'notes:read offline_access',
  sig: 'signature',
}

type Reply = { status?: number; body?: unknown }
const prelogin = vi.fn((_body: unknown): Reply | Promise<Reply> => ({}))
const consent = vi.fn((_body: unknown): Reply | Promise<Reply> => ({}))
const assign = vi.fn()

function query(changes: Record<string, string> = {}): string {
  return new URLSearchParams({ ...signed, ...changes }).toString()
}

async function open(oauthQuery: string) {
  reactive(route).fullPath = `/oauth/consent?${oauthQuery}`
  const { result } = await captureInNuxt(() => useAgentConsent({ scopes }), {
    convexConfig: { siteUrl },
  })
  await vi.waitFor(() => expect(result.status.value).not.toBe('checking'))
  return result
}

beforeEach(() => {
  prelogin.mockReset().mockReturnValue({
    body: { client_id: 'client-1', client_name: 'Claude' },
  })
  consent.mockReset().mockReturnValue({ body: { url: `${callback}?code=one` } })
  assign.mockReset()
  vi.spyOn(window.location, 'assign').mockImplementation(assign)
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const handler = {
      '/api/auth/oauth2/public-client-prelogin': prelogin,
      '/api/auth/oauth2/consent': consent,
    }[url]
    if (!handler) throw new Error(`Unexpected request: ${url}`)
    const reply = await handler(JSON.parse(init.body as string))
    return Response.json(reply.body ?? {}, { status: reply.status ?? 200 })
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('useAgentConsent', () => {
  it('shows what the agent asks for, with the client name from the server', async () => {
    const oauthQuery = query()
    const { request, error } = await open(oauthQuery)

    expect(error.value).toBeNull()
    expect(request.value).toEqual({
      clientName: 'Claude',
      resource: 'https://notes.convex.site/mcp',
      permissions: [{ scope: 'notes:read', description: 'Read your notes.' }],
      staysConnected: true,
      oauthQuery,
    })
    expect(prelogin).toHaveBeenCalledExactlyOnceWith({
      client_id: 'client-1',
      oauth_query: oauthQuery,
    })
  })

  // A sign-in page that another site frames can navigate to the consent page in
  // the browser; that page never gets its own response headers.
  it('refuses a page in a frame, where a click can be tricked', async () => {
    vi.spyOn(window, 'top', 'get').mockReturnValue({} as Window)
    const { status, request, approve } = await open(query())

    expect(status.value).toBe('invalid')
    expect(request.value).toBeNull()
    await approve()
    expect(prelogin).not.toHaveBeenCalled()
    expect(consent).not.toHaveBeenCalled()
  })

  // Requests that name something this page must never show or approve. They stop
  // in the browser, before any request to the server.
  it.each([
    ['no signed query', ''],
    ['a foreign resource', query({ resource: 'https://foreign.example/mcp' })],
    ['another path of this deployment', query({ resource: `${siteUrl}/mcp/admin` })],
    ['two resources', `${query()}&resource=https%3A%2F%2Fforeign.example%2Fmcp`],
    ['two clients', `${query()}&client_id=client-2`],
    ['two scope lists', `${query()}&scope=notes%3Awrite`],
    ['two callbacks', `${query()}&redirect_uri=https%3A%2F%2Fforeign.example`],
    ['an unknown scope', query({ scope: 'notes:read notes:delete' })],
    ['a scope named after an object member', query({ scope: 'notes:read constructor' })],
    ['a repeated scope', query({ scope: 'notes:read notes:read' })],
    ['an empty scope entry', query({ scope: 'notes:read  notes:write' })],
    ['no application scope', query({ scope: 'offline_access' })],
    ['a script callback', query({ redirect_uri: 'javascript:alert(1)' })],
    ['a missing callback', query({ redirect_uri: '' })],
    ['an oversized query', query({ state: 'x'.repeat(16 * 1024) })],
  ])('refuses %s without asking the server', async (_case, oauthQuery) => {
    const { request, error, status, approve, deny } = await open(oauthQuery)

    expect(status.value).toBe('invalid')
    expect(error.value).toBe('REQUEST_INVALID')
    expect(request.value).toBeNull()
    await approve()
    await deny()
    expect(prelogin).not.toHaveBeenCalled()
    expect(consent).not.toHaveBeenCalled()
  })

  it.each<[string, Reply]>([
    ['a tampered or expired query', { status: 400, body: { error: 'invalid_signature' } }],
    ['the name of another client', { body: { client_id: 'client-2', client_name: 'Claude' } }],
    ['a client without a name', { body: { client_id: 'client-1' } }],
    ['an oversized name', { body: { client_id: 'client-1', client_name: 'x'.repeat(201) } }],
  ])('refuses %s from the server', async (_case, reply) => {
    prelogin.mockReturnValue(reply)
    const { request, error, status, approve } = await open(query())

    expect(status.value).toBe('invalid')
    expect(error.value).toBe('REQUEST_INVALID')
    expect(request.value).toBeNull()
    await approve()
    expect(consent).not.toHaveBeenCalled()
  })

  it('shows and approves only the request of the current query', async () => {
    let answerFirst!: (reply: Reply) => void
    prelogin.mockReturnValueOnce(new Promise<Reply>((resolve) => (answerFirst = resolve)))
    const first = query({ state: 'first' })
    reactive(route).fullPath = `/oauth/consent?${first}`
    const { result } = await captureInNuxt(() => useAgentConsent({ scopes }), {
      convexConfig: { siteUrl },
    })
    await vi.waitFor(() => expect(prelogin).toHaveBeenCalledOnce())

    const second = query({ state: 'second' })
    reactive(route).fullPath = `/oauth/consent?${second}`
    await vi.waitFor(() => expect(result.request.value?.oauthQuery).toBe(second))
    // The late answer for the first query changes nothing.
    answerFirst({ body: { client_id: 'client-1', client_name: 'Claude' } })
    await new Promise((resolve) => setTimeout(resolve))
    expect(result.request.value?.oauthQuery).toBe(second)

    // While a new query is checked, nothing of the previous one can be approved.
    const third = query({ state: 'third' })
    let answerThird!: (reply: Reply) => void
    prelogin.mockReturnValueOnce(new Promise<Reply>((resolve) => (answerThird = resolve)))
    reactive(route).fullPath = `/oauth/consent?${third}`
    await vi.waitFor(() => expect(result.status.value).toBe('checking'))
    expect(result.request.value).toBeNull()
    await result.approve()
    answerThird({ body: { client_id: 'client-1', client_name: 'Claude' } })
    await vi.waitFor(() => expect(result.status.value).toBe('ready'))
    await result.approve()

    expect(consent).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ oauth_query: third }))
  })

  it('approves exactly the checked scopes, once, and returns to the agent', async () => {
    const oauthQuery = query()
    const { approve, deny, status } = await open(oauthQuery)

    await Promise.all([approve(), approve(), deny()])
    // A replayed decision after the answer is not sent either.
    await approve()

    expect(consent).toHaveBeenCalledExactlyOnceWith({
      accept: true,
      oauth_query: oauthQuery,
      scope: 'notes:read offline_access',
    })
    expect(assign).toHaveBeenCalledExactlyOnceWith(`${callback}?code=one`)
    expect(status.value).toBe('sending')
  })

  it('denies without granting a scope', async () => {
    const oauthQuery = query()
    consent.mockReturnValue({ body: { url: `${callback}?error=access_denied` } })
    const { deny } = await open(oauthQuery)

    await deny()

    expect(consent).toHaveBeenCalledExactlyOnceWith({ accept: false, oauth_query: oauthQuery })
    expect(assign).toHaveBeenCalledExactlyOnceWith(`${callback}?error=access_denied`)
  })

  it('follows the server to a page of this application', async () => {
    consent.mockReturnValue({ body: { url: '/login?sig=next' } })
    const { approve } = await open(query())

    await approve()

    expect(assign).toHaveBeenCalledExactlyOnceWith(`${window.location.origin}/login?sig=next`)
  })

  it.each([
    ['another site', 'https://attacker.example/'],
    ['a protocol-relative address', '//attacker.example/'],
    ['another path of the callback site', 'https://claude.ai/other'],
    ['a script', 'javascript:alert(1)'],
    ['a blob of this origin', `blob:${window.location.origin}/id`],
    ['an address with credentials', 'https://user@claude.ai/api/mcp/auth_callback'],
    ['no address', undefined],
  ])('does not leave for %s', async (_case, url) => {
    consent.mockReturnValue({ body: { url } })
    const { approve, error, status } = await open(query())

    await approve()

    expect(assign).not.toHaveBeenCalled()
    expect(error.value).toBe('DECISION_FAILED')
    expect(status.value).toBe('ready')
  })

  it('lets the person try again after a failed decision', async () => {
    consent.mockReturnValueOnce({ status: 503 })
    const { approve, error, request, status } = await open(query())

    await approve()
    expect(error.value).toBe('DECISION_FAILED')
    expect(status.value).toBe('ready')
    expect(request.value).not.toBeNull()

    await approve()
    expect(error.value).toBeNull()
    expect(assign).toHaveBeenCalledOnce()
  })
})
