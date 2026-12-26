import type { AuthTokenFetcher } from 'convex/browser'
import { Window } from 'happy-dom'
import { afterEach, test, vi } from 'vitest'
import { createApp, shallowRef, watch } from 'vue'

import type { AuthenticationManager as ConvexAuthenticationManager } from '../../node_modules/convex/dist/esm-types/browser/sync/authentication_manager.js'
import { createTestTransport } from '../../packages/vue/src/test/transport'
import { ANONYMOUS_IDENTITY, type AuthIdentity } from '../../src/runtime/auth/auth-identity'
import { SESSION_RECONCILIATION_TIMEOUT_MS } from '../../src/runtime/auth/better-auth-browser-adapter'
import type { ConvexRuntimeContext } from '../../src/runtime/runtime-context'
import type { AuthErrorState } from '../../src/runtime/utils/convex-shared'
import { runSeededAuthCorpus, type SeededRandom } from '../auth-fuzz/seeded'

// Random sign-ins, sign-outs, tab changes and waits over a network that loses requests, loses
// answers, cuts bodies, hangs and answers 429 or 503, at every request of the chain (sign-in,
// session read, token exchange). Catches a combination no single test lists: a page that stays on
// the wrong person, a sign-in that says "done" before Convex has the new person, a page that never
// recovers, and a call that never settles.
//
// Real: the browser plugin, the Better Auth client, the Vue runtime, and Convex's own token state
// machine. Simulated: the auth server (a cookie and a session table) and the network between.
// A failure prints its seed and the steps. Long runs: BCN_AUTH_FUZZ_CASES=300.

const { AuthenticationManager } = (await import(
  /* @vite-ignore */ new URL(
    './sync/authentication_manager.js',
    import.meta.resolve('convex/browser'),
  ).href
)) as { AuthenticationManager: typeof ConvexAuthenticationManager }

const { state, wire } = vi.hoisted(() => ({
  state: {} as {
    identity: { value: AuthIdentity }
    pending: { value: boolean }
    error: { value: AuthErrorState | null }
  },
  wire: { clients: [] as { user(): string | null; open: boolean }[], delay: (): number => 0 },
}))

vi.mock('#app', () => ({
  clearNuxtData: () => {},
  defineNuxtPlugin: (plugin: unknown) => plugin,
  useRuntimeConfig: () => ({ public: { convex: {} } }),
  useState: (key: string) => (key === 'convex:authError' ? state.error : shallowRef(null)),
}))
vi.mock('#convex/auth-client', () => ({ default: { options: {} } }))
vi.mock('convex/browser', async (importOriginal) => ({
  ...(await importOriginal<typeof import('convex/browser')>()),
  ConvexClient: vi.fn(function (_url: string, options: { authRefreshTokenLeewaySeconds?: number }) {
    return convexClient(options?.authRefreshTokenLeewaySeconds)
  }),
}))
vi.mock('../../src/runtime/utils/auth-identity-state', () => ({
  useConvexIdentityState: () => state.identity,
}))
vi.mock('../../src/runtime/utils/auth-pending-state', () => ({
  useConvexAuthPendingState: () => state.pending,
}))
vi.mock('../../src/runtime/utils/runtime-config', () => ({
  getConvexRuntimeConfig: () => ({
    url: 'https://demo.convex.cloud',
    auth: { defaultQueryAuth: 'optional' },
  }),
}))

const userOf = (token: string | undefined) =>
  token ? (JSON.parse(atob(token.split('.')[1]!)) as { sub: string }).sub : null

/** A client whose `setAuth` runs Convex's own AuthenticationManager; the server confirms tokens. */
function convexClient(leewaySeconds = 10) {
  let version = 0
  let auth: string | undefined
  /** The token that the server has confirmed; a token on its way does not count. */
  let confirmed: string | undefined
  const manager: ConvexAuthenticationManager = new AuthenticationManager(
    {
      isCurrentOrNewerAuthVersion: (seen: number) => seen >= version,
      markAuthCompletion() {},
      getAuth: () => (auth ? { value: auth } : undefined),
      hasAuth: () => auth !== undefined,
      isNewAuth: (value: string) => auth !== value,
    } as never,
    {
      authenticate(token: string) {
        auth = token
        const base = version++
        setTimeout(() => {
          if (version === base + 1) confirmed = token
          manager.onTransition({
            startVersion: { identity: base },
            endVersion: { identity: base + 1 },
            clientClockSkew: 0,
          } as never)
        }, wire.delay())
        return base
      },
      stopSocket: async () => {},
      tryRestartSocket: () => {},
      pauseSocket: () => {},
      resumeSocket: () => {},
      clearAuth() {
        auth = undefined
        confirmed = undefined
        version += 1
      },
    },
    {
      refreshTokenLeewaySeconds: leewaySeconds,
      initialAuthTokenReuse: true,
      logger: { logVerbose() {}, log() {}, warn() {}, error() {} } as never,
    },
  )
  const transport = createTestTransport().createClient()
  const seen = { user: () => userOf(confirmed), open: true }
  wire.clients.push(seen)
  return {
    ...transport,
    setAuth(fetchToken: AuthTokenFetcher, onChange: (ok: boolean) => void) {
      void manager.setConfig(fetchToken, onChange)
    },
    async close() {
      seen.open = false
      manager.stop()
      await transport.close()
    },
  }
}

type Mode = 'ok' | 'slow' | 'refused' | 'lost' | 'cut' | 'hang' | '429' | '503'
type Step =
  | { do: 'in'; user: string; wait: boolean }
  | { do: 'out'; wait: boolean }
  /** Another tab of this browser signs in or out; this tab hears of it on focus. */
  | { do: 'tab'; user: string | null }
  | { do: 'focus' }
  /** The session ends on the server. */
  | { do: 'revoke' }
  | { do: 'wait'; ms: number }
  /** Convex cannot be reached for this long, so it confirms no token. */
  | { do: 'convex away'; ms: number }
  /** Only the exchange of the session for a Convex token fails for this long. */
  | { do: 'tokens away'; ms: number }
  /** From now on a request fails with this chance (in tenths). */
  | { do: 'network'; bad: number }

const seconds = 1_000
/** A browser gives a hanging request up at some point; the test's does after 60 seconds. */
const requestLimit = 60 * seconds

function generate(random: SeededRandom): Step[] {
  const user = () => random.pick(['ann', 'bob'])
  // In a quiet run only the person acts, sometimes faster than the page: no call may fail.
  const quiet = random.integer(4) === 0
  const steps: Step[] = quiet ? [] : [{ do: 'network', bad: random.pick([0, 2, 4, 6]) }]
  const person: (() => Step)[] = [
    () => ({ do: 'in', user: user(), wait: random.integer(4) > 0 }),
    () => ({ do: 'in', user: user(), wait: random.integer(4) > 0 }),
    () => ({ do: 'out', wait: random.integer(4) > 0 }),
    () => ({ do: 'focus' }),
    () => ({ do: 'wait', ms: random.pick([5, 200, 3_000, 20_000, 90_000, 900_000]) }),
  ]
  const trouble: (() => Step)[] = [
    () => ({ do: 'tab', user: random.pick([null, 'ann', 'bob']) }),
    () => ({ do: 'revoke' }),
    () => ({ do: 'convex away', ms: random.pick([5_000, 15_000, 120_000]) }),
    () => ({ do: 'tokens away', ms: random.pick([5_000, 15_000, 120_000]) }),
    () => ({ do: 'network', bad: random.pick([0, 0, 2, 4, 8, 10]) }),
  ]
  for (let i = 4 + random.integer(10); i > 0; i--)
    steps.push(random.pick(quiet ? person : [...person, ...trouble])())
  return steps
}

async function play(steps: Step[], random: SeededRandom) {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date', 'performance'] })
  // The retry pauses have jitter: from the seed, so that a failure can be replayed.
  vi.spyOn(Math, 'random').mockImplementation(() => random.integer(1_000) / 1_000)
  const page = new Window()
  vi.stubGlobal('document', page.document)
  const windowEvents = new EventTarget()
  vi.stubGlobal('window', {
    location: { origin: 'https://app.example.com' },
    addEventListener: windowEvents.addEventListener.bind(windowEvents),
    removeEventListener: windowEvents.removeEventListener.bind(windowEvents),
  })
  const sessions = new Map<string, string>()
  let cookie: string | null = null
  let serial = 0
  let bad = 0
  const trace: string[] = []
  const quiet = !steps.some((step) => ['network', 'convex away', 'tokens away'].includes(step.do))
  const at = () => `${((Date.now() - started) / seconds).toFixed(2)}s`
  const started = Date.now()

  let tokensBack = 0
  /** `sent`: the cookie the browser put on the request when it started. */
  const serve = (
    path: string,
    body: string,
    sent: string | null,
  ): { json: unknown; setCookie?: string | null } => {
    const user = sent === null ? undefined : sessions.get(sent)
    switch (path) {
      case '/get-session':
        return {
          json: user ? { session: { token: sent, userId: user }, user: { id: user } } : null,
        }
      case '/convex/token': {
        if (!user) return { json: 401 }
        const iat = Math.floor(Date.now() / seconds)
        const claims = Buffer.from(JSON.stringify({ sub: user, iat, exp: iat + 900 }))
        return { json: { token: `e30.${claims.toString('base64url')}.signature` } }
      }
      case '/sign-in/email': {
        const next = (JSON.parse(body) as { email: string }).email.split('@')[0]!
        const id = `s${++serial}-${next}`
        sessions.set(id, next)
        return { json: { token: id, user: { id: next } }, setCookie: id }
      }
      case '/sign-out':
        if (sent) sessions.delete(sent)
        return { json: { success: true }, setCookie: null }
      default:
        throw new Error(`The test's auth server has no ${path}`)
    }
  }

  vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
    const request = new Request(input, init)
    const path = new URL(request.url).pathname.replace('/api/auth', '')
    const sent = cookie
    const body = await request.text()
    const signal = init?.signal ?? undefined
    const mode: Mode =
      random.integer(10) < bad
        ? random.pick(['slow', 'refused', 'lost', 'cut', 'hang', '429', '503', '503'])
        : 'ok'
    const wait = (ms: number) =>
      new Promise<void>((resolve, reject) => {
        const stop = () => reject(new DOMException('aborted', 'AbortError'))
        if (signal?.aborted) return stop()
        signal?.addEventListener('abort', stop, { once: true })
        setTimeout(resolve, ms)
      })
    const line = `${at()} ${path} ${mode}`
    trace.push(line)
    await wait(random.pick([1, 30, 300]))
    if (path === '/convex/token' && Date.now() < tokensBack)
      return Response.json({ message: 'busy' }, { status: 503 })
    if (mode === 'refused') throw new TypeError('Failed to fetch')
    if (mode === '503') return Response.json({ message: 'busy' }, { status: 503 })
    if (mode === '429')
      return Response.json(
        {},
        { status: 429, headers: { 'retry-after': random.pick(['1', '20']) } },
      )
    if (mode === 'hang' && random.integer(2) === 0) {
      await wait(requestLimit)
      throw new TypeError('Failed to fetch')
    }
    const answer = serve(path, body, sent)
    if (mode === 'slow') await wait(random.pick([2_000, 8_000, 30_000]))
    if (mode === 'hang') await wait(requestLimit)
    if (mode === 'lost' || mode === 'hang') throw new TypeError('Failed to fetch')
    // The browser stores the cookie when the headers arrive, also when the body is cut after them.
    if (answer.setCookie !== undefined) cookie = answer.setCookie
    if (mode === 'cut')
      return new Response(
        new ReadableStream({ start: (stream) => stream.error(new TypeError('network error')) }),
        { headers: { 'content-type': 'application/json' } },
      )
    if (answer.json === 401) return Response.json({ message: 'no session' }, { status: 401 })
    return Response.json(answer.json)
  })

  wire.clients = []
  let convexBack = 0
  wire.delay = () => Math.max(0, convexBack - Date.now()) + random.pick([0, 50, 500])
  state.identity = shallowRef(ANONYMOUS_IDENTITY)
  state.pending = shallowRef(true)
  state.error = shallowRef(null)
  const plugin = (await import('../../src/runtime/plugin.auth.client')).default
  let runtime!: ConvexRuntimeContext
  const app = createApp({ render: () => null })
  const unmount: (() => void)[] = []
  vi.spyOn(app, 'onUnmount').mockImplementation((callback) => void unmount.push(callback))
  ;(plugin.setup as unknown as (nuxt: object) => void)({
    _id: 'nuxt-app',
    payload: { data: {}, state: {}, serverRendered: false },
    provide: (key: string, value: ConvexRuntimeContext) => {
      if (key === 'convexRuntime') runtime = value
    },
    vueApp: app,
  })
  const client = runtime.getAuthController()!.client as unknown as {
    signIn: { email(input: object): Promise<{ error: unknown }> }
    signOut(): Promise<{ error: unknown }>
    useSession(): { value: { refetch(): Promise<void> } }
  }

  const shown = () =>
    state.identity.value.status === 'authenticated' ? state.identity.value.user.id : null
  const inConvex = () => wire.clients.filter((c) => c.open).map((c) => c.user())
  const truth = () => (cookie === null ? null : (sessions.get(cookie) ?? null))
  let running = 0
  let started_ = 0
  const problems: string[] = []
  /**
   * The page shows a person only while Convex works for that person. During a change of the person
   * the page keeps the one before until Convex has accepted the new one.
   */
  const check = (when: string) => {
    const { settled } = runtime.attachment.identity.snapshot()
    if (settled && shown() !== null && !inConvex().includes(shown()))
      problems.push(
        `${at()} ${when}: shows ${shown()}, Convex works for ${JSON.stringify(inConvex())}`,
      )
  }

  const stopWatching = watch(
    () => shown(),
    (user) => {
      if (user !== null && !inConvex().includes(user))
        problems.push(`${at()} shows ${user} before Convex has accepted this person`)
    },
    { flush: 'sync' },
  )

  const act = (name: string, call: () => Promise<{ error: unknown }>, wanted: string | null) => {
    const alone = running === 0
    const mine = ++started_
    running += 1
    const from = Date.now()
    const failedBefore = state.error.value !== null
    return call()
      .then(
        ({ error }) => {
          trace.push(`${at()} ${name} -> ${error ? 'refused' : 'done'}; shows ${shown()}`)
          if (error && quiet) problems.push(`${at()} ${name} was refused on a good network`)
          // "Done" means done: the page and Convex have the new person, unless another action or
          // tab came between.
          if (!error && alone && mine === started_ && truth() === wanted && shown() !== wanted)
            problems.push(`${at()} ${name} says done, but the page shows ${shown()}`)
        },
        (error: { code?: string; message?: string }) => {
          if (quiet) problems.push(`${at()} ${name} failed on a good network: ${error.message}`)
          trace.push(`${at()} ${name} -> threw ${error.code ?? error.message}; shows ${shown()}`)
          // "Try again later" must not leave the page with an error that never goes away.
          if (
            error.code === 'AUTH_UNAVAILABLE' &&
            alone &&
            !failedBefore &&
            state.error.value?.code === null
          )
            problems.push(`${at()} ${name}: a temporary failure became a lasting one`)
        },
      )
      .finally(() => {
        running -= 1
        const took = Date.now() - from
        // Its own request, the session read and the wait for Convex are each bounded.
        const limit = requestLimit * 2 + SESSION_RECONCILIATION_TIMEOUT_MS + 5 * seconds
        if (took > limit) problems.push(`${name} took ${took / seconds} s`)
      })
  }
  const until = async (done: Promise<unknown>) => {
    let settled = false
    void done.finally(() => (settled = true))
    for (let i = 0; i < 400 && !settled; i++) await vi.advanceTimersByTimeAsync(seconds)
    if (!settled) problems.push(`${at()} a call never settled`)
  }

  const calls: Promise<unknown>[] = []
  for (const step of steps) {
    trace.push(`${at()} ## ${JSON.stringify(step)}`)
    if (step.do === 'network') bad = step.bad
    else if (step.do === 'wait') await vi.advanceTimersByTimeAsync(step.ms)
    else if (step.do === 'convex away') convexBack = Date.now() + step.ms
    else if (step.do === 'tokens away') tokensBack = Date.now() + step.ms
    else if (step.do === 'revoke') sessions.clear()
    else if (step.do === 'tab') {
      started_ += 1
      if (cookie) sessions.delete(cookie)
      cookie = null
      if (step.user) sessions.set((cookie = `t${++serial}-${step.user}`), step.user)
    } else if (step.do === 'focus')
      void client
        .useSession()
        .value.refetch()
        .catch(() => {})
    else {
      const call =
        step.do === 'in'
          ? act(
              `sign in ${step.user}`,
              () => client.signIn.email({ email: `${step.user}@example.com`, password: 'x' }),
              step.user,
            )
          : act('sign out', () => client.signOut(), null)
      calls.push(call)
      if (step.wait) await until(call)
      else await vi.advanceTimersByTimeAsync(random.pick([0, 20, 400]))
    }
    await vi.advanceTimersByTimeAsync(0)
    check(`after ${JSON.stringify(step)}`)
    if (problems.length) break
  }

  // The network heals. Every call settles, and with the next look at the page it shows the person
  // the browser's cookie stands for, without an error.
  if (!problems.length) {
    trace.push(`${at()} ## the network heals`)
    bad = 0
    convexBack = 0
    tokensBack = 0
    await until(Promise.all(calls))
    await vi.advanceTimersByTimeAsync(180 * seconds)
    if (state.error.value || state.pending.value)
      problems.push(
        `${at()} did not recover alone: pending ${state.pending.value}, error ${JSON.stringify(state.error.value)}`,
      )
    void client
      .useSession()
      .value.refetch()
      .catch(() => {})
    await vi.advanceTimersByTimeAsync(180 * seconds)
    check('at the end')
    if (shown() !== truth() || state.pending.value || state.error.value)
      problems.push(
        `${at()} at the end the page shows ${shown()} (pending ${state.pending.value}, error ${JSON.stringify(state.error.value)}), the cookie is ${truth()}`,
      )
  }
  stopWatching()
  for (const callback of unmount) callback()
  await vi.advanceTimersByTimeAsync(seconds)
  if (problems.length) throw new Error(`${problems.join('\n')}\n${trace.join('\n')}`)
}

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const cases = Number(process.env.BCN_AUTH_FUZZ_CASES ?? 60)

test(
  'the page ends on the person of the browser session, whatever the network loses',
  { timeout: 20_000 + cases * 1_000 },
  async () => {
    await runSeededAuthCorpus(
      'auth-bad-network',
      cases,
      (random) => play(generate(random), random),
      'unit test/unit/auth-bad-network.test.ts',
    )
  },
)
