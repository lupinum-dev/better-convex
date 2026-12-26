import type { AuthTokenFetcher, ConvexClient } from 'convex/browser'

import { ConvexCallError, type ConvexCallErrorCode } from '../errors'
import { createIdentityChangedError } from './identity-changed-error'
import type { ClientIdentityPort, ClientIdentitySnapshot } from './identity-port'

export type BrowserAuthStatus = 'pending' | 'authenticated' | 'anonymous' | 'error'

/** Provider-neutral browser identity snapshot. It contains no credential or client control. */
export interface BrowserAuthSnapshot {
  readonly status: BrowserAuthStatus
  /** Stable, non-secret provider subject used only for local state isolation. */
  readonly identityKey: string | null
  /** Non-secret monotonic credential lifecycle owned by the provider adapter. */
  readonly sessionGeneration: number
  readonly error: Error | null
}

/** Provider-neutral auth adapter. It deliberately contains no client controls. */
export interface BrowserAuthAdapter {
  snapshot(): BrowserAuthSnapshot
  subscribe(listener: () => void): () => void
  /**
   * Convex's token fetcher. It may wait out a temporary failure before it
   * answers, but it must settle: the runtime fails the identity closed when a
   * fetch takes longer than 60 seconds, and when Convex does not confirm a
   * returned token within 10 seconds.
   */
  fetchToken: AuthTokenFetcher
  refreshSession(): Promise<void>
  /**
   * Seconds before a token expires at which Convex asks for the next one
   * (Convex's `authRefreshTokenLeewaySeconds`, default 10). A longer leeway lets
   * `fetchToken` wait out a temporary failure while the current token still
   * works. It must stay well below the token lifetime.
   */
  readonly tokenRefreshLeewaySeconds?: number
}

export interface AuthAdapterIdentityPort extends ClientIdentityPort {
  refresh(): Promise<void>
  dispose(): void
}

/** How long Convex may take to confirm a token after the adapter returned it. */
const CONFIRMATION_TIMEOUT_MS = 10_000
/** How long the adapter's `fetchToken` may take; it may wait out temporary failures. */
const TOKEN_FETCH_TIMEOUT_MS = 60_000

/**
 * Pauses before the next attempt after Convex did not confirm in time: 2 s, 4 s
 * ... up to 60 s, plus jitter. The missing answer says nothing about the person.
 */
const RECOVERY_BASE_DELAY_MS = 2_000
const RECOVERY_MAX_DELAY_MS = 60_000

function validateSnapshot(snapshot: BrowserAuthSnapshot): BrowserAuthSnapshot {
  if (!Number.isSafeInteger(snapshot.sessionGeneration) || snapshot.sessionGeneration < 0) {
    throw new TypeError('Auth adapter sessionGeneration must be a non-negative safe integer.')
  }
  if (snapshot.status === 'authenticated') {
    if (typeof snapshot.identityKey !== 'string' || snapshot.identityKey.length === 0) {
      throw new TypeError(
        'An authenticated auth adapter snapshot requires a non-empty identityKey.',
      )
    }
  } else if (snapshot.identityKey !== null) {
    throw new TypeError(
      'A non-authenticated auth adapter snapshot cannot carry a user identityKey.',
    )
  }
  if (snapshot.status === 'error' && !(snapshot.error instanceof Error)) {
    throw new TypeError('An error auth adapter snapshot requires an Error.')
  }
  return snapshot
}

function clientIdentityKey(snapshot: BrowserAuthSnapshot): ClientIdentitySnapshot['identityKey'] {
  return snapshot.status === 'authenticated' ? `user:${snapshot.identityKey}` : 'anonymous'
}

function publicError(snapshot: BrowserAuthSnapshot): ConvexCallError | null {
  if (snapshot.status !== 'error') return null
  // A library-created failure is already safe to show and keeps its code.
  // A raw provider error may carry private detail, so it gets generic text.
  if (snapshot.error instanceof ConvexCallError) return snapshot.error
  return new ConvexCallError({
    kind: 'authentication',
    message: 'Authentication failed',
  })
}

/**
 * Translates provider state into the shared
 * token-free identity port while retaining ownership of `setAuth` and raw clients.
 */
export function createAuthAdapterIdentityPort(
  adapter: BrowserAuthAdapter,
): AuthAdapterIdentityPort {
  let desired = validateSnapshot(adapter.snapshot())
  let identityGeneration = 0
  let disposed = false
  let currentClient: ConvexClient | null = null
  let currentClientGeneration = -1
  const activeAuthConfiguration = new WeakMap<ConvexClient, object>()
  let initialSettled = desired.status !== 'pending' && desired.status !== 'authenticated'
  // Whether the provider has reported a principal (anonymous, a user, or an
  // error) since the port started.
  let resolvedPrincipal = desired.status !== 'pending'
  let snapshot: ClientIdentitySnapshot = {
    authEnabled: true,
    settled: initialSettled,
    identityKey: clientIdentityKey(desired),
    identityGeneration,
    error: publicError(desired),
  }
  const listeners = new Set<() => void>()
  const settlementWaiters = new Set<() => void>()
  const generationSettlementWaiters = new Set<{
    check(): void
    cancel(error: ConvexCallError): void
  }>()
  let activeConfirmation: {
    client: ConvexClient
    generation: number
    promise: Promise<void>
    cancel(error: ConvexCallError): void
  } | null = null

  let recoveryTimer: ReturnType<typeof setTimeout> | null = null
  let recoveryAttempt = 0
  const cancelRecovery = () => {
    if (recoveryTimer !== null) clearTimeout(recoveryTimer)
    recoveryTimer = null
  }

  const notify = () => {
    for (const listener of [...listeners]) {
      try {
        listener()
      } catch {
        // Consumer observation must not change authentication state.
      }
    }
  }
  const resolveSettlement = () => {
    if (!snapshot.settled) return
    initialSettled = true
    for (const resolve of [...settlementWaiters]) resolve()
    settlementWaiters.clear()
  }
  const publish = (next: ClientIdentitySnapshot) => {
    snapshot = Object.freeze(next)
    resolveSettlement()
    for (const waiter of [...generationSettlementWaiters]) waiter.check()
    notify()
  }

  const waitForGenerationSettlement = (generation: number): Promise<void> => {
    if (snapshot.identityGeneration !== generation) {
      return Promise.reject(createIdentityChangedError('authentication refresh'))
    }
    if (snapshot.settled) {
      return snapshot.error ? Promise.reject(snapshot.error) : Promise.resolve()
    }
    return new Promise<void>((resolve, reject) => {
      const waiter = {
        check() {
          if (snapshot.identityGeneration !== generation) {
            waiter.cancel(createIdentityChangedError('authentication refresh'))
            return
          }
          if (!snapshot.settled) return
          generationSettlementWaiters.delete(waiter)
          if (snapshot.error) reject(snapshot.error)
          else resolve()
        },
        cancel(error: ConvexCallError) {
          generationSettlementWaiters.delete(waiter)
          reject(error)
        },
      }
      generationSettlementWaiters.add(waiter)
      waiter.check()
    })
  }

  const failClosed = (failedGeneration: number, cause: unknown) => {
    if (disposed || failedGeneration !== identityGeneration) return
    // Already failed closed: a failure of the fallback client stays terminal
    // until the provider reports a new state. A new generation here would make
    // the owner build another client, which fails again, without end.
    if (desired.status === 'error' && snapshot.settled) {
      activeConfirmation?.cancel(snapshot.error ?? createIdentityChangedError('authentication'))
      return
    }
    const rejection =
      cause instanceof ConvexCallError
        ? cause
        : new ConvexCallError({
            kind: 'authentication',
            message: 'Convex authentication failed',
          })
    identityGeneration += 1
    currentClient = null
    currentClientGeneration = -1
    desired = {
      status: 'error',
      identityKey: null,
      sessionGeneration: desired.sessionGeneration + 1,
      error: rejection,
    }
    publish({
      authEnabled: true,
      settled: true,
      identityKey: 'anonymous',
      identityGeneration,
      error: publicError(desired),
    })
    activeConfirmation?.cancel(rejection)
  }

  const confirm = (client: ConvexClient, expectedGeneration: number): Promise<void> => {
    if (
      activeConfirmation?.client === client &&
      activeConfirmation.generation === expectedGeneration
    ) {
      return activeConfirmation.promise
    }
    const superseded = createIdentityChangedError('authentication')
    activeConfirmation?.cancel(superseded)
    const configuration = {}
    activeAuthConfiguration.set(client, configuration)
    let resolvePromise!: () => void
    let rejectPromise!: (error: ConvexCallError) => void
    const promise = new Promise<void>((resolve, reject) => {
      resolvePromise = resolve
      rejectPromise = reject
    })
    let done = false
    let timer: ReturnType<typeof setTimeout> | null = null
    const confirmation = {
      client,
      generation: expectedGeneration,
      promise,
      cancel(error: ConvexCallError) {
        finish(error)
      },
    }
    const finish = (error?: ConvexCallError) => {
      if (done) return
      done = true
      if (timer !== null) clearTimeout(timer)
      timer = null
      if (activeConfirmation === confirmation) activeConfirmation = null
      if (error) rejectPromise(error)
      else resolvePromise()
    }
    activeConfirmation = confirmation
    const onTimeout = () => {
      const timeout = new ConvexCallError({
        kind: 'authentication',
        code: 'AUTH_CONFIRMATION_TIMEOUT' satisfies ConvexCallErrorCode,
        message: 'Convex authentication confirmation timed out',
      })
      if (expectedGeneration === identityGeneration) scheduleRecovery()
      failClosed(expectedGeneration, timeout)
      finish(timeout)
    }
    const arm = (delayMs: number) => {
      if (done) return
      if (timer !== null) clearTimeout(timer)
      timer = setTimeout(onTimeout, delayMs)
    }
    // The adapter may wait out a temporary failure inside `fetchToken`, so the
    // confirmation deadline starts only when it has answered.
    let fetching = 0
    const fetchToken: AuthTokenFetcher = async (args) => {
      fetching += 1
      arm(TOKEN_FETCH_TIMEOUT_MS)
      try {
        return await adapter.fetchToken(args)
      } finally {
        fetching -= 1
        if (fetching === 0) arm(CONFIRMATION_TIMEOUT_MS)
      }
    }
    arm(CONFIRMATION_TIMEOUT_MS)
    try {
      client.setAuth(fetchToken, (authenticated) => {
        if (
          disposed ||
          expectedGeneration !== identityGeneration ||
          client !== currentClient ||
          activeAuthConfiguration.get(client) !== configuration
        ) {
          finish(createIdentityChangedError('authentication'))
          return
        }
        if (!authenticated) {
          const rejection = new ConvexCallError({
            kind: 'authentication',
            message: 'Convex rejected the authentication token',
          })
          failClosed(expectedGeneration, rejection)
          finish(rejection)
          return
        }
        recoveryAttempt = 0
        publish({ ...snapshot, settled: true, error: null })
        finish()
      })
    } catch {
      const rejection = new ConvexCallError({
        kind: 'authentication',
        message: 'Convex authentication setup failed',
      })
      failClosed(expectedGeneration, rejection)
      finish(rejection)
    }
    return promise
  }

  const transition = (nextValue: BrowserAuthSnapshot) => {
    const next = validateSnapshot(nextValue)
    const previous = desired
    if (
      previous.status === next.status &&
      previous.identityKey === next.identityKey &&
      previous.sessionGeneration === next.sessionGeneration &&
      previous.error === next.error
    ) {
      return
    }
    desired = next
    cancelRecovery()
    const crossedIdentity =
      previous.status !== next.status ||
      previous.identityKey !== next.identityKey ||
      previous.sessionGeneration !== next.sessionGeneration

    // The first provider result after an unknown start that finds no session
    // retires nothing: no principal existed, queries waited, and the client is
    // already anonymous. Work started while loading continues as anonymous.
    if (crossedIdentity && !resolvedPrincipal && previous.status === 'pending') {
      resolvedPrincipal = true
      if (next.status === 'anonymous') {
        publish({ ...snapshot, settled: true, identityKey: 'anonymous', error: null })
        return
      }
    }
    if (next.status !== 'pending') resolvedPrincipal = true

    if (crossedIdentity) {
      const retired = createIdentityChangedError('authentication')
      activeConfirmation?.cancel(retired)
      identityGeneration += 1
      currentClient = null
      currentClientGeneration = -1
      publish({
        authEnabled: true,
        settled: next.status === 'anonymous' || next.status === 'error',
        identityKey: clientIdentityKey(next),
        identityGeneration,
        error: publicError(next),
      })
      return
    }

    // The official Convex client owns same-session token refresh. This branch is
    // only an observable provider-error change within the current generation.
    publish({ ...snapshot, error: publicError(next) })
  }

  const readAdapter = () => {
    if (disposed) return
    try {
      transition(adapter.snapshot())
    } catch (cause) {
      transition({
        status: 'error',
        identityKey: null,
        sessionGeneration: desired.sessionGeneration + 1,
        error: cause instanceof Error ? cause : new Error('Invalid auth adapter state'),
      })
    }
  }
  const unsubscribeAdapter = adapter.subscribe(readAdapter)

  // The adapter still reports the same person, so reading it again starts a new
  // generation with a new client.
  function scheduleRecovery() {
    cancelRecovery()
    const delayMs = Math.min(RECOVERY_BASE_DELAY_MS * 2 ** recoveryAttempt++, RECOVERY_MAX_DELAY_MS)
    recoveryTimer = setTimeout(readAdapter, delayMs * (1 + Math.random() * 0.25))
  }

  return Object.freeze({
    snapshot: () => snapshot,
    waitForInitialSettlement: () => {
      if (initialSettled || snapshot.settled) return Promise.resolve()
      return new Promise<void>((resolve) => settlementWaiters.add(resolve))
    },
    subscribe(listener: () => void) {
      if (disposed) return () => {}
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    async initializePrimary(candidate: ConvexClient) {
      if (disposed) throw new Error('Auth adapter identity port is disposed.')
      const client = candidate
      const generation = identityGeneration
      currentClient = client
      currentClientGeneration = generation
      if (desired.status !== 'authenticated') {
        // Replacement candidates are freshly constructed and therefore
        // anonymous. `convex/browser` exposes no `clearAuth()` on ConvexClient;
        // authenticated generations are retired by replacing the whole client.
        publish({ ...snapshot, settled: true })
        return
      }
      await confirm(client, generation)
    },
    failPrimary(failedGeneration: number, cause: unknown) {
      failClosed(failedGeneration, cause)
    },
    async refresh() {
      if (disposed) return
      await adapter.refreshSession()
      if (disposed || desired.status === 'anonymous') return
      if (desired.status !== 'authenticated') {
        throw (
          snapshot.error ??
          new ConvexCallError({
            kind: 'authentication',
            message: 'Authentication refresh failed',
          })
        )
      }
      const generation = identityGeneration
      const client = currentClient
      if (client) {
        await confirm(client, currentClientGeneration)
        return
      }
      await waitForGenerationSettlement(generation)
    },
    dispose() {
      if (disposed) return
      disposed = true
      cancelRecovery()
      const cancellation = new ConvexCallError({
        kind: 'authentication',
        message: 'Authentication runtime was disposed',
      })
      activeConfirmation?.cancel(cancellation)
      for (const waiter of [...generationSettlementWaiters]) waiter.cancel(cancellation)
      unsubscribeAdapter()
      listeners.clear()
      snapshot = Object.freeze({ ...snapshot, settled: true })
      resolveSettlement()
      currentClient = null
    },
  })
}
