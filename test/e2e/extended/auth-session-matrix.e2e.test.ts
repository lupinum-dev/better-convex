import { fileURLToPath } from 'node:url'

import { setup } from '@nuxt/test-utils/e2e'
import { ConvexHttpClient } from 'convex/browser'
import { makeFunctionReference } from 'convex/server'
import { chromium, type APIRequestContext, type Browser, type Page } from 'playwright'
import { afterAll, describe, expect, it } from 'vitest'

import { assertLocalAuthReady, ensureLocalConvex } from '../../helpers/local-convex'

const playgroundCwd = fileURLToPath(new URL('../../../playground', import.meta.url))
const local = await ensureLocalConvex({ cwd: playgroundCwd })
await assertLocalAuthReady({ cwd: playgroundCwd, env: local.env, origin: 'http://localhost:3050' })
const convexUrl = local.env.NUXT_PUBLIC_CONVEX_URL
if (!convexUrl) throw new Error('Local Convex preflight did not provide NUXT_PUBLIC_CONVEX_URL')

const getPermissionContext = makeFunctionReference<
  'query',
  Record<string, never>,
  { role: string; userId: string }
>('auth:getPermissionContext')

// Simulate the normalized post-ingress value with one address per isolated
// browser context so Better Auth's production per-IP limits do not couple
// otherwise independent scenarios. Dedicated proxy security tests prove that
// the real boundary strips, authenticates, and forwards this header safely.
const testClientIpHeader = 'x-e2e-client-ip'
let nextTestClientIp = 1

async function createIsolatedBrowserContext(browser: Browser) {
  const clientIp = `192.0.2.${nextTestClientIp}`
  nextTestClientIp += 1
  const context = await browser.newContext({ extraHTTPHeaders: { [testClientIpHeader]: clientIp } })
  // Real browsers carry unrelated cookies, such as Vercel's deployment cookie.
  await context.addCookies([{ name: '__vdpl', value: 'dpl_e2e', url: 'http://localhost:3050' }])
  return context
}

async function registerAndSignIn(page: Page, email: string) {
  await page.goto('http://localhost:3050/auth/signup')
  await page.fill('#name', 'Security Matrix User')
  await page.fill('#email', email)
  await page.fill('#password', 'Password123456!')
  await page.click('button[type="submit"]')
  await page.waitForURL((url) => new URL(url).pathname === '/auth/signin', {
    timeout: 15_000,
  })
  await page.fill('#email', email)
  await page.fill('#password', 'Password123456!')
  await page.click('button[type="submit"]')
  await page.waitForURL((url) => new URL(url).pathname === '/', { timeout: 15_000 })
}

async function signIn(page: Page, email: string) {
  await page.goto('http://localhost:3050/auth/signin')
  await page.fill('#email', email)
  await page.fill('#password', 'Password123456!')
  await page.click('button[type="submit"]')
  await page.waitForURL((url) => new URL(url).pathname === '/', { timeout: 15_000 })
}

function decodeJwtPayload(token: string): Record<string, unknown> {
  return JSON.parse(Buffer.from(token.split('.')[1]!, 'base64url').toString('utf8')) as Record<
    string,
    unknown
  >
}

const pollOptions = { interval: 100, timeout: 15_000 }

async function expectAuthenticatedIdentity(page: Page): Promise<string> {
  await expect
    .poll(() => page.getByTestId('auth-state').textContent(), pollOptions)
    .toBe('authenticated')
  await expect
    .poll(async () => {
      const sessionUserId = await page.getByTestId('session-user-id').textContent()
      const convexSubject = await page.getByTestId('convex-auth-subject').textContent()
      return sessionUserId !== 'none' && sessionUserId === convexSubject
    }, pollOptions)
    .toBe(true)

  return (await page.getByTestId('session-user-id').textContent())!
}

async function expectAnonymousIdentity(page: Page): Promise<void> {
  await expect
    .poll(() => page.getByTestId('auth-state').textContent(), pollOptions)
    .toBe('anonymous')
  await expect.poll(() => page.getByTestId('auth-email').textContent(), pollOptions).toBe('none')
  await expect
    .poll(() => page.getByTestId('session-user-id').textContent(), pollOptions)
    .toBe('none')
  await expect
    .poll(() => page.getByTestId('convex-auth-subject').textContent(), pollOptions)
    .toBe('none')
}

const AUTH_TEST_PAGE = 'http://localhost:3050/labs/use-auth-test'

/** The page's trace: `<auth status>|<notes status>:<rows>|<permission context>` per change. */
async function readTrace(page: Page): Promise<string[]> {
  return await page.evaluate(() => (window as { __bcnTrace?: string[] }).__bcnTrace ?? [])
}

/** Browser auth traffic of one page: token and session requests, Authenticate tokens per socket. */
function recordAuthTraffic(page: Page) {
  const traffic = { tokenRequests: 0, sessionRequests: 0, authenticates: [] as string[][] }
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname
    if (path === '/api/auth/convex/token') traffic.tokenRequests += 1
    if (path === '/api/auth/get-session') traffic.sessionRequests += 1
  })
  page.on('websocket', (socket) => {
    const tokens: string[] = []
    traffic.authenticates.push(tokens)
    socket.on('framesent', ({ payload }) => {
      if (typeof payload !== 'string' || !payload.includes('"type":"Authenticate"')) return
      const message = JSON.parse(payload) as { value?: string }
      if (message.value) tokens.push(message.value)
    })
  })
  return traffic
}

async function readSsrResponse(request: APIRequestContext) {
  const response = await request.get('http://localhost:3050/labs/use-auth-test')
  return {
    body: await response.text(),
    headers: response.headers(),
    status: response.status(),
  }
}

describe('canonical Better Auth session matrix', async () => {
  afterAll(async () => local.release())

  await setup({
    rootDir: playgroundCwd,
    env: { ...local.env, SITE_URL: 'http://localhost:3050' },
    port: 3050,
    nuxtConfig: {
      convex: {
        url: convexUrl,
        siteUrl: local.env.NUXT_PUBLIC_CONVEX_SITE_URL,
        auth: {
          origin: 'http://localhost:3050',
          trustedClientIpHeader: testClientIpHeader,
        },
      },
      routeRules: {
        '/labs/use-auth-test': {
          headers: {
            'cache-control': 'public, s-maxage=86400',
            'cdn-cache-control': 'public, s-maxage=86400',
            'surrogate-control': 'max-age=86400',
            'vercel-cdn-cache-control': 'public, s-maxage=86400',
          },
        },
      },
    },
  })

  it('propagates integrated Better Auth logout across tabs and clears Convex identity', async () => {
    const browser = await chromium.launch()
    const context = await createIsolatedBrowserContext(browser)
    const page = await context.newPage()
    const secondPage = await context.newPage()

    try {
      await registerAndSignIn(page, `raw-logout-${Date.now()}@example.com`)
      const authenticatesPerSocket: number[] = []
      for (const tab of [page, secondPage]) {
        tab.on('websocket', (socket) => {
          const index = authenticatesPerSocket.push(0) - 1
          socket.on('framesent', ({ payload }) => {
            if (typeof payload === 'string' && payload.includes('"type":"Authenticate"')) {
              authenticatesPerSocket[index]! += 1
            }
          })
        })
      }
      await page.goto('http://localhost:3050/labs/use-auth-test')
      await secondPage.goto('http://localhost:3050/labs/use-auth-test')
      const firstIdentity = await expectAuthenticatedIdentity(page)
      expect(await expectAuthenticatedIdentity(secondPage)).toBe(firstIdentity)
      // A confirmed first token is reused until its scheduled refresh. A second
      // Authenticate on one socket would re-run every authenticated query.
      await page.waitForTimeout(1_500)
      const authenticated = authenticatesPerSocket.filter((count) => count > 0)
      expect(authenticated.length).toBeGreaterThanOrEqual(2)
      expect(authenticated).toEqual(authenticated.map(() => 1))

      await page.getByTestId('integrated-signout').click()
      await expectAnonymousIdentity(page)
      await expectAnonymousIdentity(secondPage)
    } finally {
      await browser.close()
    }
  })

  it('leaves a protected page when the session ends in another tab, not after its own sign-out', async () => {
    const browser = await chromium.launch()
    const context = await createIsolatedBrowserContext(browser)
    const page = await context.newPage()
    const secondPage = await context.newPage()
    const protectedPage = 'http://localhost:3050/labs/guard-protected?view=list'

    try {
      const email = `leave-protected-${Date.now()}@example.com`
      await registerAndSignIn(page, email)
      await page.goto(protectedPage)
      await secondPage.goto(AUTH_TEST_PAGE)
      await expectAuthenticatedIdentity(secondPage)
      await page.waitForLoadState('networkidle')

      await secondPage.getByTestId('integrated-signout').click()
      await page.waitForURL((url) => url.pathname === '/auth/signin', { timeout: 15_000 })
      expect(new URL(page.url()).searchParams.get('redirect')).toBe(
        '/labs/guard-protected?view=list',
      )
      // A public page stays open.
      await expectAnonymousIdentity(secondPage)
      expect(secondPage.url()).toBe(AUTH_TEST_PAGE)

      await signIn(page, email)
      await page.goto(protectedPage)
      await page.waitForLoadState('networkidle')
      const visited: string[] = []
      page.on('framenavigated', (frame) => visited.push(new URL(frame.url()).pathname))
      await page.getByTestId('sign-out-and-go-home').click()
      await page.waitForURL((url) => url.pathname === '/', { timeout: 15_000 })
      await page.waitForTimeout(500)
      expect(new URL(page.url()).pathname).toBe('/')
      expect(visited).not.toContain('/auth/signin')
    } finally {
      await browser.close()
    }
  })

  it('loads a signed-in page from server data with one token and no token in the HTML', async () => {
    const browser = await chromium.launch()
    const context = await createIsolatedBrowserContext(browser)
    const page = await context.newPage()

    try {
      const email = `journey-load-${Date.now()}@example.com`
      await registerAndSignIn(page, email)
      await page.goto('about:blank')
      const traffic = recordAuthTraffic(page)
      const response = await page.goto(AUTH_TEST_PAGE)
      const html = (await response!.text()).replaceAll('&#64;', '@')
      expect(html).toContain(email)
      expect(html).not.toMatch(/eyJ[\w-]+\.eyJ[\w-]+/)
      const session = (await context.cookies()).find((cookie) =>
        cookie.name.endsWith('better-auth.session_token'),
      )
      expect(html).not.toContain(decodeURIComponent(session!.value).split('.')[0])

      await expectAuthenticatedIdentity(page)
      await page.waitForTimeout(1_500)
      // No loading, empty or pending frame after hydration.
      expect(await readTrace(page)).toEqual(['authenticated|success:data|user'])
      // The first confirmed token is reused: one token request, one Authenticate per socket.
      expect(traffic.tokenRequests).toBe(1)
      const authenticated = traffic.authenticates.filter((tokens) => tokens.length > 0)
      expect(authenticated.map((tokens) => tokens.length)).toEqual([1])
      // Public metadata stays readable for a browser that carries cookies.
      expect((await page.request.get('http://localhost:3050/api/auth/jwks')).status()).toBe(200)
    } finally {
      await browser.close()
    }
  })

  it('keeps server-rendered public data for an anonymous visitor through hydration', async () => {
    const browser = await chromium.launch()
    const context = await createIsolatedBrowserContext(browser)
    const page = await context.newPage()

    try {
      await page.goto(AUTH_TEST_PAGE)
      await expectAnonymousIdentity(page)
      await page.waitForTimeout(1_500)
      expect(await readTrace(page)).toEqual(['anonymous|success:data|none'])
    } finally {
      await browser.close()
    }
  })

  it('never shows a session as signed in when Convex rejects its token', async () => {
    const browser = await chromium.launch()
    const context = await createIsolatedBrowserContext(browser)
    const page = await context.newPage()

    try {
      await page.goto(AUTH_TEST_PAGE)
      await expectAnonymousIdentity(page)
      await page.getByRole('button', { name: 'Call signUp.email()' }).click()
      await expect.poll(() => page.locator('.result').textContent(), pollOptions).not.toBe('(idle)')
      // Corrupt the signature of every token the browser receives, so Convex rejects it.
      await page.route('**/api/auth/convex/token', async (route) => {
        const response = await route.fetch()
        const body = (await response.json()) as { token?: string }
        if (body.token) body.token = `${body.token.slice(0, -4)}AAAA`
        await route.fulfill({ response, json: body })
      })
      await page.evaluate(() => {
        ;(window as { __bcnTrace?: string[] }).__bcnTrace!.length = 0
      })

      await page.getByRole('button', { name: 'Call signIn.email()' }).click()
      await expect
        .poll(() => page.getByTestId('auth-state').textContent(), pollOptions)
        .toBe('error')
      expect((await readTrace(page)).filter((entry) => entry.startsWith('authenticated|'))).toEqual(
        [],
      )
    } finally {
      await browser.close()
    }
  })

  it('refreshes the Convex token before it expires and stays authenticated', async () => {
    const browser = await chromium.launch()
    const context = await createIsolatedBrowserContext(browser)
    const page = await context.newPage()

    try {
      await registerAndSignIn(page, `journey-refresh-${Date.now()}@example.com`)
      await page.goto('about:blank')
      await page.clock.install()
      const traffic = recordAuthTraffic(page)
      await page.goto(AUTH_TEST_PAGE)
      const identity = await expectAuthenticatedIdentity(page)
      // The page can show the user before the frame listener has stored the frame.
      await expect.poll(() => traffic.authenticates.flat().length, pollOptions).toBeGreaterThan(0)
      const first = traffic.authenticates.flat()[0]!
      const { exp, iat } = decodeJwtPayload(first) as { exp: number; iat: number }

      // Jump to just before expiry; the client must have scheduled a refresh.
      await page.clock.fastForward((exp - iat - 5) * 1_000)
      await expect
        .poll(() => new Set(traffic.authenticates.flat()).size, pollOptions)
        .toBeGreaterThan(1)
      expect(await expectAuthenticatedIdentity(page)).toBe(identity)
      expect(
        (await readTrace(page)).filter((entry) => !entry.startsWith('authenticated|')),
      ).toEqual([])
    } finally {
      await browser.close()
    }
  })

  it('signs in a browser whose clock runs an hour fast', async () => {
    const browser = await chromium.launch()
    const context = await createIsolatedBrowserContext(browser)
    const page = await context.newPage()

    try {
      await registerAndSignIn(page, `journey-clock-${Date.now()}@example.com`)
      await page.goto('about:blank')
      await page.clock.install({ time: Date.now() + 60 * 60 * 1_000 })
      await page.goto(AUTH_TEST_PAGE)
      await expectAuthenticatedIdentity(page)
      await page.waitForTimeout(1_500)
      expect(await readTrace(page)).toEqual(['authenticated|success:data|user'])
    } finally {
      await browser.close()
    }
  })

  it('replaces the prior account identity after logout and a second registration', async () => {
    const browser = await chromium.launch()
    const context = await createIsolatedBrowserContext(browser)
    const page = await context.newPage()
    const secondPage = await context.newPage()

    try {
      const firstEmail = `switch-a-${Date.now()}@example.com`
      const secondEmail = `switch-b-${Date.now()}@example.com`
      await registerAndSignIn(page, firstEmail)
      await page.goto('http://localhost:3050/labs/use-auth-test')
      await secondPage.goto('http://localhost:3050/labs/use-auth-test')
      await expect
        .poll(() => page.getByTestId('auth-email').textContent(), pollOptions)
        .toBe(firstEmail)
      const firstIdentity = await expectAuthenticatedIdentity(page)
      expect(await expectAuthenticatedIdentity(secondPage)).toBe(firstIdentity)

      await secondPage.getByTestId('integrated-signout').click()
      await expectAnonymousIdentity(page)
      await expectAnonymousIdentity(secondPage)

      await registerAndSignIn(secondPage, secondEmail)
      await secondPage.goto('http://localhost:3050/labs/use-auth-test')
      await expect
        .poll(() => secondPage.getByTestId('auth-email').textContent(), pollOptions)
        .toBe(secondEmail)
      // Sign-in does not promise a cross-tab refetch event. Reload the other
      // page so it consumes the new account from this context's shared cookie.
      await page.reload()
      await expect
        .poll(() => page.getByTestId('auth-email').textContent(), pollOptions)
        .toBe(secondEmail)
      const secondIdentity = await expectAuthenticatedIdentity(secondPage)
      expect(await expectAuthenticatedIdentity(page)).toBe(secondIdentity)
      expect(secondIdentity).not.toBe(firstIdentity)
    } finally {
      await browser.close()
    }
  })

  it('isolates sequential and concurrent SSR payloads and defeats shared-cache route headers', async () => {
    const browser = await chromium.launch()
    const contextA = await createIsolatedBrowserContext(browser)
    const contextB = await createIsolatedBrowserContext(browser)
    const anonymousContext = await createIsolatedBrowserContext(browser)
    const pageA = await contextA.newPage()
    const pageB = await contextB.newPage()

    try {
      const emailA = `ssr-isolation-a-${Date.now()}@example.com`
      const emailB = `ssr-isolation-b-${Date.now()}@example.com`
      await registerAndSignIn(pageA, emailA)
      await registerAndSignIn(pageB, emailB)

      const cookieA = (await contextA.cookies()).find((cookie) =>
        cookie.name.endsWith('session_token'),
      )
      const cookieB = (await contextB.cookies()).find((cookie) =>
        cookie.name.endsWith('session_token'),
      )
      expect(cookieA?.value).toBeTruthy()
      expect(cookieB?.value).toBeTruthy()
      expect(cookieA?.value).not.toBe(cookieB?.value)

      const assertAuthenticatedResponse = (
        response: Awaited<ReturnType<typeof readSsrResponse>>,
        ownEmail: string,
        otherEmail: string,
        cookieValue: string,
      ) => {
        expect(response.status).toBe(200)
        expect(response.headers['cache-control']).toBe('private, no-store')
        expect(response.headers.vary?.toLowerCase().split(/\s*,\s*/)).toContain('cookie')
        expect(response.headers['cdn-cache-control']).toBeUndefined()
        expect(response.headers['surrogate-control']).toBeUndefined()
        expect(response.headers['vercel-cdn-cache-control']).toBeUndefined()
        expect(response.body).toContain(ownEmail)
        expect(response.body).not.toContain(otherEmail)
        expect(response.body).not.toContain(cookieValue)
        // The exchanged Convex JWT stays on the server; the browser fetches its own.
        expect(response.body).not.toMatch(/eyJ[\w-]+\.eyJ[\w-]+\.[\w-]+/)
      }

      const sequentialA = await readSsrResponse(contextA.request)
      const sequentialB = await readSsrResponse(contextB.request)
      const sequentialAnonymous = await readSsrResponse(anonymousContext.request)
      assertAuthenticatedResponse(sequentialA, emailA, emailB, cookieA!.value)
      assertAuthenticatedResponse(sequentialB, emailB, emailA, cookieB!.value)
      expect(sequentialAnonymous.status).toBe(200)
      expect(sequentialAnonymous.headers.vary?.toLowerCase().split(/\s*,\s*/)).toContain('cookie')
      expect(sequentialAnonymous.body).not.toContain(emailA)
      expect(sequentialAnonymous.body).not.toContain(emailB)
      expect(sequentialAnonymous.body).not.toContain(cookieA!.value)
      expect(sequentialAnonymous.body).not.toContain(cookieB!.value)

      const [concurrentA, concurrentB, concurrentAnonymous] = await Promise.all([
        readSsrResponse(contextA.request),
        readSsrResponse(contextB.request),
        readSsrResponse(anonymousContext.request),
      ])
      assertAuthenticatedResponse(concurrentA, emailA, emailB, cookieA!.value)
      assertAuthenticatedResponse(concurrentB, emailB, emailA, cookieB!.value)
      expect(concurrentAnonymous.body).not.toContain(emailA)
      expect(concurrentAnonymous.body).not.toContain(emailB)
      expect(concurrentAnonymous.body).not.toContain(cookieA!.value)
      expect(concurrentAnonymous.body).not.toContain(cookieB!.value)
    } finally {
      await browser.close()
    }
  })

  it('rejects public session bearer exchange and denies a replayed Convex JWT once its session is revoked', async () => {
    const browser = await chromium.launch()
    const contextA = await createIsolatedBrowserContext(browser)
    const contextB = await createIsolatedBrowserContext(browser)
    const bearerContext = await createIsolatedBrowserContext(browser)
    const pageA = await contextA.newPage()
    const pageB = await contextB.newPage()

    try {
      const email = `session-revocation-${Date.now()}@example.com`
      await registerAndSignIn(pageA, email)
      await pageA.goto('http://localhost:3050/labs/use-auth-test')
      const userId = await expectAuthenticatedIdentity(pageA)

      const sessionsBefore = await contextA.request.get(
        'http://localhost:3050/api/auth/list-sessions',
      )
      expect(sessionsBefore.status()).toBe(200)
      const firstSessions = (await sessionsBefore.json()) as Array<{ token?: unknown }>
      expect(firstSessions).toHaveLength(1)
      expect(typeof firstSessions[0]?.token).toBe('string')
      const sessionTokenA = firstSessions[0]!.token as string

      const rawBearerBeforeRevocation = await bearerContext.request.get(
        'http://localhost:3050/api/auth/convex/token',
        { headers: { authorization: `Bearer ${sessionTokenA}` } },
      )
      expect(rawBearerBeforeRevocation.status()).toBe(401)

      const tokenResponseA = await contextA.request.get(
        'http://localhost:3050/api/auth/convex/token',
      )
      expect(tokenResponseA.status()).toBe(200)
      const convexTokenA = ((await tokenResponseA.json()) as { token: string }).token
      const claimsA = decodeJwtPayload(convexTokenA)
      expect(claimsA.sub).toBe(userId)
      expect(typeof claimsA.iat).toBe('number')
      expect(typeof claimsA.exp).toBe('number')
      // Session JWTs keep a bounded 15-minute lifetime.
      expect((claimsA.exp as number) - (claimsA.iat as number)).toBeGreaterThan(0)
      expect((claimsA.exp as number) - (claimsA.iat as number)).toBeLessThanOrEqual(15 * 60)

      await signIn(pageB, email)
      await pageB.goto('http://localhost:3050/labs/use-auth-test')
      expect(await expectAuthenticatedIdentity(pageB)).toBe(userId)

      const revokeA = await contextB.request.post('http://localhost:3050/api/auth/revoke-session', {
        data: { token: sessionTokenA },
        headers: { origin: 'http://localhost:3050' },
      })
      expect(revokeA.status()).toBe(200)
      expect(await revokeA.json()).toEqual({ status: true })

      const rejectedExchangeA = await contextA.request.get(
        'http://localhost:3050/api/auth/convex/token',
      )
      expect(rejectedExchangeA.status()).toBe(401)
      const rawBearerAfterRevocation = await bearerContext.request.get(
        'http://localhost:3050/api/auth/convex/token',
        { headers: { authorization: `Bearer ${sessionTokenA}` } },
      )
      expect(rawBearerAfterRevocation.status()).toBe(401)

      const replayClientA = new ConvexHttpClient(convexUrl)
      replayClientA.setAuth(convexTokenA)
      // The JWT still verifies until exp, but auth.getUser admits the session
      // live, so a revoked session reads as signed out immediately.
      await expect(replayClientA.query(getPermissionContext, {})).resolves.toBeNull()

      await pageA.reload()
      await expectAnonymousIdentity(pageA)
      // Revoking A must not disturb B's separate active session.
      await pageB.reload()
      expect(await expectAuthenticatedIdentity(pageB)).toBe(userId)

      const tokenResponseB = await contextB.request.get(
        'http://localhost:3050/api/auth/convex/token',
      )
      expect(tokenResponseB.status()).toBe(200)
      const convexTokenB = ((await tokenResponseB.json()) as { token: string }).token
      const cookiesB = await contextB.cookies('http://localhost:3050')
      const oldCookieB = cookiesB.map(({ name, value }) => `${name}=${value}`).join('; ')
      expect(oldCookieB).toContain('session_token=')

      const revokeAll = await contextB.request.post(
        'http://localhost:3050/api/auth/revoke-sessions',
        {
          data: {},
          headers: { origin: 'http://localhost:3050' },
        },
      )
      expect(revokeAll.status()).toBe(200)
      expect(await revokeAll.json()).toEqual({ status: true })
      // Since 1.7.31 revoke-sessions also deletes the session cookie, so this browser is signed out.
      const signedOutExchangeB = await contextB.request.get(
        'http://localhost:3050/api/auth/convex/token',
      )
      expect(signedOutExchangeB.status()).toBe(200)
      expect(await signedOutExchangeB.json()).toEqual({ token: null })
      // A copy of the old cookie must stay refused.
      const replayedCookieB = await fetch('http://localhost:3050/api/auth/convex/token', {
        headers: { cookie: oldCookieB, [testClientIpHeader]: '192.0.2.250' },
      })
      expect(replayedCookieB.status).toBe(401)

      const replayClientB = new ConvexHttpClient(convexUrl)
      replayClientB.setAuth(convexTokenB)
      // The JWT still verifies until exp, but auth.getUser admits the session
      // live, so a revoked session reads as signed out immediately.
      await expect(replayClientB.query(getPermissionContext, {})).resolves.toBeNull()
      await pageB.reload()
      await expectAnonymousIdentity(pageB)
    } finally {
      await browser.close()
    }
  })
})
