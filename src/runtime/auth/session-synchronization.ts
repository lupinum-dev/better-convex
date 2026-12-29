import { ConvexCallError } from '../errors'
import type { CanonicalSessionReconciler, SessionCheckpoint } from './integrated-client'

export interface ProviderSessionRevision {
  readonly sessionToken: string | null
  readonly revision: number
  readonly failed: boolean
}

export interface SessionSynchronization extends CanonicalSessionReconciler {
  /** Published synchronously by the one Better Auth session observer. */
  observeProvider(session: ProviderSessionRevision): void
  /** Published whenever Better Auth's own `$sessionSignal` fires. */
  observeSessionSignal(): void
  /** Published for every request the Better Auth client starts (route path, no origin). */
  observeRequest(routePath: string): void
  /**
   * Published only after the one Convex runtime has settled this generation,
   * with the runtime's error when it settled on one.
   */
  observeAccepted(session: ProviderSessionRevision, error: ConvexCallError | null): void
  /** Whether the application is inside a call of its integrated client, such as `signOut()`. */
  hasOpenCall(): boolean
  dispose(): void
}

/**
 * Better Auth 1.7 flips `$sessionSignal` for a session-mutating endpoint in a
 * `setTimeout(…, 10)` that it schedules before the action's Promise settles.
 */
export const BETTER_AUTH_SESSION_SIGNAL_DELAY_MS = 10

export interface BetterAuthSessionSignal {
  listen(listener: () => void): () => void
}

/**
 * Better Auth's own session-change signal. Core and every client plugin drive
 * it from their session-mutating endpoints (`atomListeners`) or `$store.notify`.
 */
export function readBetterAuthSessionSignal(client: object): BetterAuthSessionSignal | null {
  const store = Reflect.get(client, '$store') as { atoms?: Record<string, unknown> } | undefined
  const signal = store?.atoms?.$sessionSignal as Partial<BetterAuthSessionSignal> | undefined
  return signal && typeof signal.listen === 'function' ? (signal as BetterAuthSessionSignal) : null
}

/**
 * Better Auth routes known not to change the session, its cookies, its active
 * organization/team, or its signed claims. `$sessionSignal` alone is not a
 * complete change signal: several supported endpoints (`/reset-password`,
 * `/email-otp/*`, `/sign-in/social` with an ID token, anything sent with
 * `disableSignal`) rotate, revoke or re-claim the session without flipping it.
 * Every request outside this list is therefore treated as a potential session
 * change; the list only saves reconciliation work for reads and may be
 * incomplete without affecting correctness.
 *
 * Audited against Better Auth 1.7.32: none of these handlers or their plugin
 * hooks write the session record or cookies. The only writes they share come
 * from Better Auth's session middleware: the sliding expiry refresh keeps the
 * same session token and Convex claims, and an already-expired session's
 * cookies are cleared exactly as if no call had been made. Deliberately
 * excluded: `/organization/get-full-organization` and
 * `/organization/get-organization` clear the active organization for a
 * non-member before failing, `/account-info` can rotate provider tokens and
 * the account cookie, and plugin routes not shipped with the pinned version
 * (passkey) cannot be audited.
 */
export const READ_ONLY_AUTH_ROUTES: ReadonlySet<string> = new Set([
  '/get-session',
  '/convex/token',
  '/list-sessions',
  '/list-accounts',
  '/ok',
  '/organization/list',
  '/organization/list-members',
  '/organization/list-invitations',
  '/organization/list-user-invitations',
  '/organization/get-invitation',
  '/organization/get-active-member',
  '/organization/get-active-member-role',
  '/organization/has-permission',
  '/organization/check-slug',
  '/organization/list-teams',
  '/organization/list-team-members',
  '/organization/list-user-teams',
])

/** Route path of a Better Auth client request, without query or fragment. */
export function authRoutePath(url: string): string {
  const end = url.search(/[?#]/)
  return end === -1 ? url : url.slice(0, end)
}

/** The session did not settle in time. This says nothing about the person. */
const TIMEOUT_CODE = 'SESSION_RECONCILIATION_TIMEOUT'
const DISPOSED_CODE = 'AUTH_CLIENT_DISPOSED'
const REFRESH_FAILED_CODE = 'SESSION_RECONCILIATION_REFRESH_FAILED'
const RUNTIME_FAILED_CODE = 'SESSION_RECONCILIATION_RUNTIME_FAILED'
const SYNC_CHANGE_CODE = 'SYNCHRONOUS_SESSION_CHANGE'
/** The auth server or Convex did not answer. The adapter or the Vue runtime keeps trying. */
const TEMPORARY_CODES: ReadonlySet<string | undefined> = new Set([
  'AUTH_UNAVAILABLE',
  'AUTH_CONFIRMATION_TIMEOUT',
])
const IDENTITY_CHANGED_CODE = 'IDENTITY_CHANGED'

function failure(code: string, message: string): ConvexCallError {
  return new ConvexCallError({ kind: 'authentication', code, message })
}

const timedOut = () => failure(TIMEOUT_CODE, 'Better Auth session reconciliation timed out')

const isTemporary = (error: unknown): boolean =>
  error instanceof ConvexCallError && TEMPORARY_CODES.has(error.code)

function sameSession(left: ProviderSessionRevision, right: ProviderSessionRevision): boolean {
  return left.revision === right.revision && left.sessionToken === right.sessionToken
}

/**
 * Correlates the canonical Better Auth session revision with Convex runtime
 * acceptance. Provider tokens remain private to this browser-only boundary.
 */
export function createSessionSynchronization(input: {
  timeoutMs: number
  refetchCanonicalSession: () => Promise<void>
  /** `readAgain`: only an answer was missing, so the session may be read again. */
  failClosed: (failure: ConvexCallError, options: { readAgain: boolean }) => void
  /**
   * Better Auth flips `$sessionSignal` for a session-mutating endpoint in a
   * timer of this delay, scheduled before the action's Promise settles. Waiting
   * at least as long after settlement orders this check after that flip.
   * `null` means no session signal is observable, so every Promise operation
   * reconciles.
   */
  sessionSignalDelayMs: number | null
}): SessionSynchronization {
  let disposed = false
  let sessionSignals = 0
  let sessionRequests = 0
  let openCalls = 0
  let provider: ProviderSessionRevision | undefined
  let accepted:
    | { readonly session: ProviderSessionRevision; readonly error: ConvexCallError | null }
    | undefined
  const listeners = new Set<() => void>()

  const notify = () => {
    for (const listener of [...listeners]) listener()
  }

  const failClosed = (authFailure: ConvexCallError): never => {
    try {
      input.failClosed(authFailure, { readAgain: authFailure.code === TIMEOUT_CODE })
    } catch {
      // The static library error remains the only caller-visible failure.
    }
    throw authFailure
  }

  const assertActive = () => {
    if (disposed) {
      throw failure(DISPOSED_CODE, 'The integrated authentication client was disposed')
    }
  }

  const waitForNotification = (deadline: number): Promise<void> => {
    assertActive()
    const remaining = deadline - Date.now()
    if (remaining <= 0) {
      return Promise.reject(timedOut())
    }
    return new Promise<void>((resolve, reject) => {
      let active = true
      const finish = (reason?: unknown) => {
        if (!active) return
        active = false
        clearTimeout(timer)
        listeners.delete(wake)
        if (reason) reject(reason)
        else resolve()
      }
      const wake = () => finish()
      const timer = setTimeout(() => finish(timedOut()), remaining)
      listeners.add(wake)
      if (disposed) {
        finish(failure(DISPOSED_CODE, 'The integrated authentication client was disposed'))
      }
    })
  }

  const withinDeadline = async <Value>(operation: Promise<Value>, deadline: number) => {
    const remaining = deadline - Date.now()
    if (remaining <= 0) {
      throw timedOut()
    }
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      return await Promise.race([
        operation,
        new Promise<never>((_resolve, reject) => {
          timer = setTimeout(() => reject(timedOut()), remaining)
        }),
      ])
    } finally {
      if (timer !== undefined) clearTimeout(timer)
    }
  }

  const waitForSessionSignalDelivery = async () => {
    const delay = input.sessionSignalDelayMs
    if (delay === null) return
    await new Promise<void>((resolve) => setTimeout(resolve, delay))
    assertActive()
  }

  const changedSince = (checkpoint: SessionCheckpoint): boolean =>
    input.sessionSignalDelayMs === null ||
    sessionSignals !== checkpoint.sessionSignals ||
    sessionRequests !== checkpoint.sessionRequests ||
    (provider?.revision ?? -1) !== checkpoint.revision

  const waitForProvider = async (deadline: number): Promise<ProviderSessionRevision> => {
    for (;;) {
      assertActive()
      if (provider) return provider
      await waitForNotification(deadline)
    }
  }

  const waitForAcceptanceOrChurn = async (
    expected: ProviderSessionRevision,
    deadline: number,
  ): Promise<'accepted' | 'changed'> => {
    for (;;) {
      assertActive()
      if (provider && !sameSession(provider, expected)) return 'changed'
      if (accepted && sameSession(accepted.session, expected)) {
        if (accepted.error) {
          if (isTemporary(accepted.error)) throw accepted.error
          throw failure(RUNTIME_FAILED_CODE, 'Convex rejected the refreshed Better Auth session')
        }
        return 'accepted'
      }
      await waitForNotification(deadline)
    }
  }

  const reconcile = async (_checkpoint: SessionCheckpoint): Promise<void> => {
    assertActive()
    const deadline = Date.now() + input.timeoutMs

    try {
      // A concurrent operation may advance the provider while this one waits.
      // Re-read and retry until one exact stable revision is accepted.
      for (;;) {
        try {
          await withinDeadline(input.refetchCanonicalSession(), deadline)
        } catch (error) {
          // Another operation or tab changed the session while this refresh
          // waited for Convex. That is churn, not a failure: read again.
          if (error instanceof ConvexCallError && error.code === IDENTITY_CHANGED_CODE) continue
          throw error
        }
        const expected = await waitForProvider(deadline)
        if (expected.failed) {
          throw failure(REFRESH_FAILED_CODE, 'The canonical Better Auth session refresh failed')
        }
        const outcome = await waitForAcceptanceOrChurn(expected, deadline)
        if (outcome === 'accepted') return
      }
    } catch (error) {
      if (error instanceof ConvexCallError && error.code === DISPOSED_CODE) throw error
      // A temporary auth failure says nothing about the person: keep the
      // session and reject this operation with that error while the adapter or
      // the Vue runtime keeps trying. It may reach here directly, or as the error
      // the runtime settled on for the current provider session, which then
      // retires the confirmation this operation waited for.
      if (isTemporary(error)) throw error
      const settled = accepted && provider && sameSession(accepted.session, provider)
      if (settled && isTemporary(accepted?.error)) throw accepted?.error
      if (error instanceof ConvexCallError) failClosed(error)
      failClosed(failure(REFRESH_FAILED_CODE, 'The canonical Better Auth session refresh failed'))
    }
  }

  return {
    observeProvider(session) {
      if (disposed) return
      provider = session
      notify()
    },
    observeSessionSignal() {
      if (disposed) return
      sessionSignals += 1
    },
    observeRequest(routePath) {
      if (disposed) return
      if (!READ_ONLY_AUTH_ROUTES.has(authRoutePath(routePath))) sessionRequests += 1
    },
    observeAccepted(session, error) {
      if (disposed) return
      accepted = { session, error }
      notify()
    },
    checkpoint(): SessionCheckpoint {
      assertActive()
      openCalls += 1
      return { revision: provider?.revision ?? -1, sessionSignals, sessionRequests }
    },
    cancel(checkpoint) {
      openCalls -= 1
      assertActive()
      if (provider && provider.revision !== checkpoint.revision) {
        failClosed(
          failure(
            SYNC_CHANGE_CODE,
            'A synchronous Better Auth operation changed the provider session',
          ),
        )
      }
    },
    async settle(checkpoint) {
      try {
        assertActive()
        await waitForSessionSignalDelivery()
        if (!changedSince(checkpoint)) return
        await reconcile(checkpoint)
      } finally {
        openCalls -= 1
      }
    },
    hasOpenCall: () => openCalls > 0,
    reconcile,
    dispose() {
      if (disposed) return
      disposed = true
      notify()
      listeners.clear()
      provider = undefined
      accepted = undefined
    },
  }
}
