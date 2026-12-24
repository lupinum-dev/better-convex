import { fileURLToPath } from 'node:url'

import { fetch, setup } from '@nuxt/test-utils/e2e'
import { describe, expect, it } from 'vitest'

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

    expect(response.headers.get('content-security-policy')).toBe(
      "default-src 'self', frame-ancestors 'none'",
    )
  })
})
