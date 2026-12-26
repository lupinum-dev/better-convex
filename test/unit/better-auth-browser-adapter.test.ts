import { inspect } from 'node:util'

import type { AuthTokenFetcher, ConvexClient } from 'convex/browser'
import { describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'

import { createAuthAdapterIdentityPort } from '../../packages/vue/src/internal/auth-adapter'
import { createBetterAuthBrowserAdapter } from '../../src/runtime/auth/better-auth-browser-adapter'
import { ConvexCallError } from '../../src/runtime/errors'
import { AUTH_UNAVAILABLE_MESSAGE } from '../../src/runtime/utils/convex-shared'

interface SessionState {
  data?: {
    session?: { token?: unknown }
    user?: { id?: unknown }
  } | null
  isPending?: boolean
  isRefetching?: boolean
  error?: unknown
  refetch?: () => Promise<void>
}

function jwt(sub: string, expiresInSeconds = 3_600, issuedAtMs = Date.now()) {
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url')
  const iat = Math.floor(issuedAtMs / 1_000)
  return `${encode({ alg: 'none' })}.${encode({ sub, iat, exp: iat + expiresInSeconds })}.signature`
}

function signedIn(token = 'session-a', id = 'alice'): SessionState {
  return { isPending: false, data: { session: { token }, user: { id } }, error: null }
}

function source(
  initial: SessionState,
  responses: Array<{ data?: { token: string | null } | null; error?: unknown }>,
) {
  const refetch = vi.fn(async () => {})
  const session = ref<SessionState>({ ...initial, refetch })
  const token = vi.fn(async () => responses.shift() ?? { data: null, error: null })
  return {
    session,
    refetch,
    token,
    client: {
      useSession: () => session,
      convex: { token },
    },
  }
}

describe('Better Auth browser adapter', () => {
  it('reports a 401 token response as an error when the session refetch hangs', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const fixture = source(signedIn(), [
      { data: { token: jwt('alice') } },
      { error: { status: 401 } },
    ])
    fixture.refetch.mockReturnValue(new Promise(() => {}))
    const anonymous = vi.fn()
    const adapter = createBetterAuthBrowserAdapter(fixture.client, {
      authenticated: vi.fn(),
      anonymous,
    })
    try {
      await expect(adapter.fetchToken({ forceRefreshToken: false })).resolves.toBeTypeOf('string')
      const refreshed = adapter.fetchToken({ forceRefreshToken: true })
      await vi.advanceTimersByTimeAsync(5_000)
      await expect(refreshed).resolves.toBeNull()
      expect(anonymous).toHaveBeenLastCalledWith({
        class: 'rejected',
        code: 'UNAUTHENTICATED',
        message: 'Authentication credentials are invalid or expired',
      })
    } finally {
      adapter.dispose()
      vi.useRealTimers()
    }
  })

  it('waits out a 429 and keeps the signed-in session instead of reporting it as signed out', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const fixture = source(signedIn(), [{ data: { token: jwt('alice') } }])
    // Better Fetch hands the raw response to `onError` before it resolves the error envelope.
    fixture.token.mockImplementationOnce(async (options?: unknown) => {
      const { onError } = (options as { fetchOptions: { onError(context: unknown): void } })
        .fetchOptions
      onError({ response: new Response(null, { status: 429, headers: { 'retry-after': '2' } }) })
      return { data: null, error: { status: 429 } }
    })
    const callbacks = { authenticated: vi.fn(), anonymous: vi.fn() }
    const adapter = createBetterAuthBrowserAdapter(fixture.client, callbacks)
    try {
      let settled = false
      const fetching = adapter.fetchToken({ forceRefreshToken: false }).finally(() => {
        settled = true
      })

      await vi.advanceTimersByTimeAsync(1_999)
      expect(fixture.token).toHaveBeenCalledOnce()
      expect(settled).toBe(false)

      await vi.advanceTimersByTimeAsync(1_001)
      await expect(fetching).resolves.toBeTypeOf('string')
      expect(fixture.token).toHaveBeenCalledTimes(2)
      expect(callbacks.anonymous).not.toHaveBeenCalled()
      expect(adapter.snapshot()).toMatchObject({ status: 'authenticated', identityKey: 'alice' })
    } finally {
      adapter.dispose()
      vi.useRealTimers()
    }
  })

  it.each([
    // Sign-out: the server revokes the session before Better Auth publishes it.
    ['the provider reports the session gone', null, []],
    // The server rejects a session the provider still holds: a real failure.
    [
      'the provider still reports the session',
      { session: { token: 'session-a' }, user: { id: 'alice' } },
      [
        'Authentication credentials are invalid or expired',
        'Convex rejected the authentication token',
      ],
    ],
  ] as const)(
    'on a 401 token response where %s, publishes the expected errors',
    async (_case, settledData, expectedErrors) => {
      const fixture = source(signedIn(), [{ data: { token: jwt('alice') } }])
      const visibleErrors: string[] = []
      const adapter = createBetterAuthBrowserAdapter(fixture.client, {
        authenticated: vi.fn(),
        anonymous(error) {
          if (error) visibleErrors.push(error.message)
        },
      })
      const port = createAuthAdapterIdentityPort(adapter)
      const stop = port.subscribe(() => {
        const error = port.snapshot().error
        if (error) visibleErrors.push(error.message)
      })
      let onChange!: (authenticated: boolean) => void
      const client = {
        setAuth: vi.fn((_fetchToken: AuthTokenFetcher, changed: typeof onChange) => {
          onChange = changed
        }),
      } as unknown as ConvexClient
      try {
        const initialized = port.initializePrimary(client)
        await expect(adapter.fetchToken({ forceRefreshToken: false })).resolves.toBeTypeOf('string')
        onChange(true)
        await initialized

        // Better Auth keeps the old data while its session refetch is running,
        // and the token route answers 401 first.
        fixture.session.value = { ...fixture.session.value, isRefetching: true }
        fixture.token.mockResolvedValueOnce({ error: { status: 401 } })
        const refreshed = adapter.fetchToken({ forceRefreshToken: true })
        await new Promise((resolve) => setTimeout(resolve, 0))
        fixture.session.value = {
          ...fixture.session.value,
          isRefetching: false,
          data: settledData,
        }
        await expect(refreshed).resolves.toBeNull()
        onChange(false)

        expect(port.snapshot().identityKey).toBe('anonymous')
        expect(visibleErrors).toEqual(expectedErrors)
      } finally {
        stop()
        port.dispose()
        adapter.dispose()
      }
    },
  )

  it.each(['full', 'rejected'] as const)(
    'ignores a late %s result after same-user cookie rotation',
    async (result) => {
      const fixture = source(
        {
          isPending: false,
          data: { session: { token: 'old' }, user: { id: 'alice' } },
          error: null,
        },
        [],
      )
      let resolve!: (value: { data?: { token: string }; error?: { status: number } }) => void
      fixture.token.mockImplementationOnce(
        () =>
          new Promise((done) => {
            resolve = done
          }),
      )
      const callbacks = { authenticated: vi.fn(), anonymous: vi.fn() }
      const adapter = createBetterAuthBrowserAdapter(fixture.client, callbacks)
      const fetch = adapter.fetchToken({ forceRefreshToken: false })
      fixture.session.value = {
        isPending: false,
        data: { session: { token: 'new' }, user: { id: 'alice' } },
        error: null,
      }
      resolve(result === 'full' ? { data: { token: jwt('alice') } } : { error: { status: 403 } })
      await expect(fetch).resolves.toBeNull()
      expect(adapter.snapshot()).toMatchObject({ status: 'authenticated', sessionGeneration: 2 })
      expect(callbacks.authenticated).not.toHaveBeenCalled()
      expect(callbacks.anonymous).not.toHaveBeenCalled()
      adapter.dispose()
    },
  )

  it.each([
    ['keeps matching', 'alice', 0],
    ['retires mismatched', 'bob', 1],
  ] as const)(
    '%s SSR identity provenance at initial provider settlement',
    (_case, userId, sessionGeneration) => {
      const fixture = source({ isPending: true, data: null, error: null }, [])
      const adapter = createBetterAuthBrowserAdapter(fixture.client, undefined, {
        initialIdentityKey: 'alice',
      })
      expect(adapter.snapshot()).toMatchObject({
        status: 'authenticated',
        identityKey: 'alice',
        sessionGeneration: 0,
      })

      fixture.session.value = signedIn(`session-${userId}`, userId)
      expect(adapter.snapshot()).toMatchObject({
        status: 'authenticated',
        identityKey: userId,
        sessionGeneration,
      })
      adapter.dispose()
    },
  )

  it('uses the same session parser for identity and reconciliation', () => {
    const stableData = signedIn().data!
    const fixture = source({ isPending: true, data: null, error: null }, [])
    const sessionChanged = vi.fn()
    const adapter = createBetterAuthBrowserAdapter(fixture.client, {
      authenticated: vi.fn(),
      anonymous: vi.fn(),
      sessionChanged,
    })

    expect(sessionChanged).not.toHaveBeenCalled()
    fixture.session.value = { isPending: false, data: stableData, error: null }
    expect(sessionChanged.mock.calls).toEqual([['session-a', null, 1]])
    expect(adapter.snapshot()).toMatchObject({
      status: 'authenticated',
      identityKey: 'alice',
    })

    fixture.session.value = { ...fixture.session.value }
    expect(sessionChanged).toHaveBeenCalledTimes(1)

    fixture.session.value = {
      ...fixture.session.value,
      data: {
        session: stableData.session,
        user: { ...stableData.user },
      },
    }
    expect(sessionChanged.mock.calls).toEqual([
      ['session-a', null, 1],
      ['session-a', null, 1],
    ])

    fixture.session.value = { isPending: false, data: null, error: null }
    expect(sessionChanged).toHaveBeenLastCalledWith(null, null, 2)
    adapter.dispose()
  })

  it('derives only a stable key and generation from public session state', () => {
    const fixture = source(
      {
        isPending: true,
        data: null,
        error: null,
      },
      [],
    )
    const adapter = createBetterAuthBrowserAdapter(fixture.client)
    expect(adapter.snapshot()).toMatchObject({
      status: 'pending',
      sessionGeneration: 0,
    })

    fixture.session.value = {
      isPending: false,
      data: {
        session: { token: 'better-auth-session-secret' },
        user: { id: 'alice' },
      },
      error: null,
    }
    expect(adapter.snapshot()).toMatchObject({
      status: 'authenticated',
      identityKey: 'alice',
      sessionGeneration: 1,
    })
    expect(JSON.stringify(adapter.snapshot())).not.toContain('session-secret')

    // A JSON-equal session observation is not a new credential lifecycle.
    fixture.session.value = { ...fixture.session.value }
    expect(adapter.snapshot().sessionGeneration).toBe(1)

    fixture.session.value = {
      isPending: false,
      data: {
        session: { token: 'better-auth-replacement-session-secret' },
        user: { id: 'alice' },
      },
      error: null,
    }
    expect(adapter.snapshot().sessionGeneration).toBe(2)

    fixture.session.value = { isPending: false, data: null, error: null }
    expect(adapter.snapshot()).toMatchObject({
      status: 'anonymous',
      identityKey: null,
      sessionGeneration: 3,
    })
    adapter.dispose()
  })

  it('reads the session again by itself after a missing answer, and not after a refusal', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const fixture = source(signedIn(), [])
    const callbacks = { authenticated: vi.fn(), anonymous: vi.fn() }
    const adapter = createBetterAuthBrowserAdapter(fixture.client, callbacks)
    try {
      adapter.failClosed({ code: null, message: 'refused' }, { readAgain: false })
      await vi.advanceTimersByTimeAsync(60_000)
      expect(fixture.refetch).not.toHaveBeenCalled()

      adapter.failClosed({ code: null, message: 'no answer in time' }, { readAgain: true })
      await vi.advanceTimersByTimeAsync(60_000)
      expect(fixture.refetch).toHaveBeenCalled()
    } finally {
      adapter.dispose()
      vi.useRealTimers()
    }
  })

  it('assigns a new revision when a failed-closed session later recovers', () => {
    const { data } = signedIn()
    const fixture = source({ isPending: false, data, error: null }, [])
    const sessionChanged = vi.fn()
    const adapter = createBetterAuthBrowserAdapter(fixture.client, {
      authenticated: vi.fn(),
      anonymous: vi.fn(),
      sessionChanged,
    })
    expect(sessionChanged).toHaveBeenLastCalledWith('session-a', null, 1)

    adapter.failClosed({ code: null, message: 'static failure' })
    expect(sessionChanged).toHaveBeenLastCalledWith(
      null,
      'Authentication is temporarily unavailable',
      2,
    )

    // Better Auth keeps the same `data` object when a read finds the same session.
    fixture.session.value = { isPending: false, isRefetching: true, data, error: null }
    expect(sessionChanged).toHaveBeenCalledTimes(2)
    fixture.session.value = { isPending: false, isRefetching: false, data, error: null }
    expect(sessionChanged).toHaveBeenLastCalledWith('session-a', null, 3)
    adapter.dispose()
  })

  it.each([
    ['a fresh token for the session user', jwt('alice'), true],
    ['a token for another subject', jwt('bob'), false],
    // The browser clock is an hour fast: by local time this fresh token already expired.
    [
      'a 15-minute token issued an hour before local time',
      jwt('alice', 900, Date.now() - 3_600_000),
      true,
    ],
    ['a token that lives no longer than the safety buffer', jwt('alice', 30), false],
  ])(
    'judges %s by subject and its own lifetime, not the local clock',
    async (_case, token, accepted) => {
      const fixture = source(
        signedIn(),
        Array.from({ length: 4 }, () => ({ data: { token }, error: null })),
      )
      const adapter = createBetterAuthBrowserAdapter(fixture.client)
      await expect(adapter.fetchToken({ forceRefreshToken: false })).resolves.toBe(
        accepted ? token : null,
      )
      expect(JSON.stringify(adapter.snapshot())).not.toContain(token)
      adapter.dispose()
    },
  )

  it('stands in with the cached token for a new client while it is usable, never for a forced refresh', async () => {
    const token = jwt('alice', 900)
    const nextToken = jwt('alice', 900)
    let outage = true
    const fixture = source(signedIn(), [])
    fixture.token
      .mockImplementation(async () =>
        outage
          ? { data: null, error: { status: 503 } }
          : { data: { token: nextToken }, error: null },
      )
      .mockImplementationOnce(async () => ({ data: { token }, error: null }))
    let monotonicMs = 1_000
    vi.spyOn(performance, 'now').mockImplementation(() => monotonicMs)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    const adapter = createBetterAuthBrowserAdapter(fixture.client)
    const answer = (forceRefreshToken: boolean) => {
      let settled = false
      const fetching = adapter.fetchToken({ forceRefreshToken }).finally(() => {
        settled = true
      })
      return { fetching, settled: () => settled }
    }
    try {
      await expect(adapter.fetchToken({ forceRefreshToken: false })).resolves.toBe(token)

      // A new client asks without forcing: during the outage the cached token stands in.
      monotonicMs += 60_000
      const newClient = answer(false)
      await vi.advanceTimersByTimeAsync(1_050)
      await expect(newClient.fetching).resolves.toBe(token)

      // Convex's scheduled refresh forces: it keeps asking until a new token arrives.
      const refresh = answer(true)
      await vi.advanceTimersByTimeAsync(20_000)
      expect(refresh.settled()).toBe(false)
      outage = false
      await vi.advanceTimersByTimeAsync(30_000)
      await expect(refresh.fetching).resolves.toBe(nextToken)

      // The system clock moves back an hour, but 15 minutes really passed: the
      // cached token is past its lifetime and never stands in.
      outage = true
      vi.setSystemTime(Date.now() - 3_600_000)
      monotonicMs += 15 * 60_000
      const late = answer(false)
      await vi.advanceTimersByTimeAsync(2_000)
      expect(late.settled()).toBe(false)
    } finally {
      adapter.dispose()
      vi.useRealTimers()
      vi.restoreAllMocks()
    }
  })

  it.each([
    ['malformed', 'not-a-jwt'],
    ['expired', jwt('alice', -60)],
  ])(
    'drops the cached token when every refresh returns an unusable (%s) token',
    async (_label, unusable) => {
      const token = jwt('alice', 900)
      const fixture = source(signedIn(), [
        { data: { token }, error: null },
        ...Array.from({ length: 8 }, () => ({ data: { token: unusable }, error: null })),
      ])
      const anonymous = vi.fn()
      const adapter = createBetterAuthBrowserAdapter(fixture.client, {
        authenticated: () => {},
        anonymous,
      })
      await expect(adapter.fetchToken({ forceRefreshToken: true })).resolves.toBe(token)

      await expect(adapter.fetchToken({ forceRefreshToken: true })).resolves.toBeNull()
      // A setup error: no retry spends the exchange budget on an answer that cannot change.
      expect(fixture.token).toHaveBeenCalledTimes(2)
      expect(anonymous).toHaveBeenCalledWith({
        class: 'setup',
        code: 'AUTH_MISCONFIGURED',
        message: 'Authentication is not set up correctly',
      })
      expect(adapter.snapshot()).toMatchObject({
        status: 'error',
        error: { code: 'AUTH_MISCONFIGURED' },
      })
      adapter.dispose()
    },
  )

  it('fails malformed/error session state closed and disposes observation once', () => {
    const fixture = source(
      {
        isPending: false,
        data: { session: { token: 'session-secret' }, user: {} },
        error: null,
      },
      [],
    )
    const adapter = createBetterAuthBrowserAdapter(fixture.client)
    const listener = vi.fn()
    adapter.subscribe(listener)
    expect(adapter.snapshot()).toMatchObject({
      status: 'error',
      identityKey: null,
    })
    expect(JSON.stringify(adapter.snapshot())).not.toContain('session-secret')

    adapter.dispose()
    adapter.dispose()
    fixture.session.value = { isPending: false, data: null, error: null }
    expect(listener).not.toHaveBeenCalled()
  })

  it('never forwards a raw Better Auth error through session reconciliation', () => {
    const sentinels = {
      message: 'SESSION_MESSAGE_SENTINEL_723e6a',
      cause: 'SESSION_CAUSE_SENTINEL_a52b11',
      stack: 'SESSION_STACK_SENTINEL_0c418f',
    }
    const error = new Error(sentinels.message, {
      cause: new Error(sentinels.cause),
    })
    error.stack = sentinels.stack
    const fixture = source({ isPending: false, data: null, error }, [])
    const sessionChanged = vi.fn()
    const adapter = createBetterAuthBrowserAdapter(fixture.client, {
      authenticated: vi.fn(),
      anonymous: vi.fn(),
      sessionChanged,
    })

    expect(sessionChanged).toHaveBeenCalledWith(
      null,
      'Authentication is temporarily unavailable',
      1,
    )
    const rendered = inspect(sessionChanged.mock.calls, { depth: null })
    for (const sentinel of Object.values(sentinels)) expect(rendered).not.toContain(sentinel)
    adapter.dispose()
  })

  it('keeps a server-rendered session when the first session read fails temporarily, not on 401', () => {
    const fixture = source({ isPending: true, data: null, error: null }, [])
    const adapter = createBetterAuthBrowserAdapter(fixture.client, undefined, {
      initialIdentityKey: 'alice',
    })

    fixture.session.value = {
      isPending: false,
      data: null,
      error: { status: 503, message: 'raw-upstream-sentinel' },
      refetch: fixture.refetch,
    }
    expect(adapter.snapshot()).toMatchObject({
      status: 'authenticated',
      identityKey: 'alice',
      sessionGeneration: 0,
    })

    fixture.session.value = {
      isPending: false,
      data: null,
      error: { status: 401, message: 'raw-unauthorized-sentinel' },
      refetch: fixture.refetch,
    }
    expect(adapter.snapshot()).toMatchObject({ status: 'error', identityKey: null })
    adapter.dispose()
  })

  it.each([
    { status: 503, code: 'AUTH_UNAVAILABLE', message: AUTH_UNAVAILABLE_MESSAGE },
    { status: 429, code: 'AUTH_UNAVAILABLE', message: AUTH_UNAVAILABLE_MESSAGE },
    { status: 0, code: 'AUTH_UNAVAILABLE', message: AUTH_UNAVAILABLE_MESSAGE },
    { status: 401, code: undefined, message: 'Authentication failed' },
    { status: 403, code: undefined, message: 'Authentication failed' },
    {
      status: 404,
      code: 'AUTH_MISCONFIGURED',
      message: 'Authentication is not set up correctly',
    },
  ])(
    'publishes a first session read failing with $status as $code',
    ({ status, code, message }) => {
      const fixture = source({ isPending: true, data: null, error: null }, [])
      const adapter = createBetterAuthBrowserAdapter(fixture.client)
      const port = createAuthAdapterIdentityPort(adapter)
      expect(adapter.snapshot().status).toBe('pending')

      fixture.session.value = {
        isPending: false,
        data: null,
        error: { status },
        refetch: fixture.refetch,
      }
      expect(adapter.snapshot().status).toBe('error')
      const published = port.snapshot().error
      expect(published).toBeInstanceOf(ConvexCallError)
      expect(published).toMatchObject({ code, message })
      port.dispose()
      adapter.dispose()
    },
  )

  // Better Auth reads the session again only on focus or reconnect; the tab
  // here stays visible and online (#280).
  it.each([
    { initialIdentityKey: undefined, shown: 'error' },
    { initialIdentityKey: null, shown: 'anonymous' },
  ] as const)(
    'reads the session again after a temporary first-read failure (server render: $initialIdentityKey)',
    async ({ initialIdentityKey, shown }) => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      vi.spyOn(Math, 'random').mockReturnValue(0)
      const fixture = source({ isPending: true, data: null, error: null }, [])
      const adapter = createBetterAuthBrowserAdapter(
        fixture.client,
        { authenticated: vi.fn(), anonymous: vi.fn() },
        { initialIdentityKey },
      )
      try {
        fixture.session.value = {
          isPending: false,
          data: null,
          error: { status: 503 },
          refetch: fixture.refetch,
        }
        expect(adapter.snapshot().status).toBe(shown)

        // The backend recovers; the next read finds the session.
        fixture.refetch.mockImplementationOnce(async () => {
          fixture.session.value = { ...signedIn(), refetch: fixture.refetch }
        })
        await vi.advanceTimersByTimeAsync(1_999)
        expect(fixture.refetch).not.toHaveBeenCalled()
        await vi.advanceTimersByTimeAsync(1)
        expect(fixture.refetch).toHaveBeenCalledOnce()
        expect(adapter.snapshot()).toMatchObject({ status: 'authenticated', identityKey: 'alice' })
      } finally {
        adapter.dispose()
        vi.useRealTimers()
        vi.restoreAllMocks()
      }
    },
  )

  it('retains an established session on a transient refetch failure but retires it on 401', async () => {
    const { data } = signedIn()
    const fixture = source({ isPending: false, data, error: null }, [])
    const listener = vi.fn()
    const adapter = createBetterAuthBrowserAdapter(fixture.client)
    adapter.subscribe(listener)
    const generation = adapter.snapshot().sessionGeneration

    fixture.session.value = {
      isPending: false,
      data,
      error: { status: 503, message: 'raw-upstream-sentinel' },
      refetch: fixture.refetch,
    }
    expect(adapter.snapshot()).toMatchObject({
      status: 'authenticated',
      identityKey: 'alice',
      sessionGeneration: generation,
      error: null,
    })
    expect(listener).not.toHaveBeenCalled()

    await expect(adapter.refreshSession()).rejects.toThrow(
      'Authentication is temporarily unavailable',
    )
    expect(fixture.refetch).toHaveBeenCalledOnce()

    fixture.refetch.mockRejectedValueOnce(new Error('raw-refetch-rejection-sentinel'))
    await expect(adapter.refreshSession()).rejects.toThrow(
      'Authentication is temporarily unavailable',
    )

    fixture.session.value = {
      isPending: false,
      data,
      error: { status: 401, message: 'raw-unauthorized-sentinel' },
      refetch: fixture.refetch,
    }
    expect(adapter.snapshot()).toMatchObject({
      status: 'error',
      identityKey: null,
      sessionGeneration: generation + 1,
    })
    expect(JSON.stringify(adapter.snapshot())).not.toContain('raw-unauthorized-sentinel')
    adapter.dispose()
  })

  it('waits for the canonical session ref to settle after refetch resolves', async () => {
    const { data } = signedIn()
    const fixture = source({ isPending: false, data, error: null }, [])
    fixture.refetch.mockImplementationOnce(async () => {
      fixture.session.value = {
        isPending: true,
        data,
        error: null,
        refetch: fixture.refetch,
      }
    })
    const adapter = createBetterAuthBrowserAdapter(fixture.client)
    const finished = vi.fn()
    const refresh = adapter.refreshSession().then(finished)

    await vi.waitFor(() => expect(adapter.snapshot().status).toBe('pending'))
    expect(finished).not.toHaveBeenCalled()

    fixture.session.value = {
      isPending: false,
      data: null,
      error: null,
      refetch: fixture.refetch,
    }
    await expect(refresh).resolves.toBeUndefined()
    expect(finished).toHaveBeenCalledOnce()
    expect(adapter.snapshot().status).toBe('anonymous')
    adapter.dispose()
  })

  it('waits for the winning refetch when a concurrent provider refresh aborts its request', async () => {
    const { data } = signedIn()
    const fixture = source({ isPending: false, data, error: null }, [])
    fixture.refetch.mockImplementationOnce(async () => {
      fixture.session.value = {
        isPending: false,
        isRefetching: true,
        data,
        error: null,
        refetch: fixture.refetch,
      }
    })
    const adapter = createBetterAuthBrowserAdapter(fixture.client)
    const finished = vi.fn()
    const refresh = adapter.refreshSession().then(finished)

    await Promise.resolve()
    expect(finished).not.toHaveBeenCalled()

    fixture.session.value = {
      isPending: false,
      isRefetching: false,
      data: null,
      error: null,
      refetch: fixture.refetch,
    }
    await expect(refresh).resolves.toBeUndefined()
    expect(finished).toHaveBeenCalledOnce()
    expect(adapter.snapshot().status).toBe('anonymous')
    adapter.dispose()
  })

  it('bounds a provider session ref that never settles', async () => {
    vi.useFakeTimers()
    try {
      const { data } = signedIn()
      const fixture = source({ isPending: false, data, error: null }, [])
      fixture.refetch.mockImplementationOnce(async () => {
        fixture.session.value = {
          isPending: true,
          data,
          error: null,
          refetch: fixture.refetch,
        }
      })
      const adapter = createBetterAuthBrowserAdapter(fixture.client)
      const refresh = expect(adapter.refreshSession()).rejects.toThrow(
        'Authentication is temporarily unavailable',
      )

      await vi.advanceTimersByTimeAsync(5_000)
      await refresh
      adapter.dispose()
    } finally {
      vi.useRealTimers()
    }
  })
})
