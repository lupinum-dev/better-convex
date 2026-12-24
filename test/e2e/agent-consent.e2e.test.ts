import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

import { fetch, setup } from '@nuxt/test-utils/e2e'
import { describe, expect, it } from 'vitest'

const { version } = createRequire(import.meta.url)('nuxt/package.json') as { version: string }

describe('useAgentConsent during server rendering', async () => {
  await setup({
    rootDir: fileURLToPath(new URL('../fixtures/agent-consent', import.meta.url)),
  })

  it('protects a page without route rules and shows nothing from the unchecked query', async () => {
    const response = await fetch('/oauth/consent?client_name=Attacker&scope=notes%3Aread')

    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(response.headers.get('content-security-policy')).toBe("frame-ancestors 'none'")
    expect(response.headers.get('referrer-policy')).toBe('no-referrer')
    expect(response.headers.get('x-frame-options')).toBe('DENY')
    expect(await response.text()).toMatch(/<main>checking\s*<\/main>/u)
  })

  it('keeps the content security policy of the application', async () => {
    const response = await fetch('/own-policy')

    // Nuxt 5 writes the headers of route rules last, so there the application's policy stands
    // alone. Without `frame-ancestors` in it, `x-frame-options` still keeps the page out of frames.
    expect(response.headers.get('content-security-policy')).toBe(
      version.startsWith('5.')
        ? "default-src 'self'"
        : "default-src 'self', frame-ancestors 'none'",
    )
    expect(response.headers.get('x-frame-options')).toBe('DENY')
  })
})
