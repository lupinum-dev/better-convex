import { registerMcpRoutes } from '@lupinum/better-convex-agents/mcp'
import { httpActionGeneric, httpRouter } from 'convex/server'
import { expect, test } from 'vitest'

test('registers the MCP door and its discovery document, without a CORS preflight for tools', () => {
  const http = httpRouter()
  const mcp = httpActionGeneric(async () => new Response())
  registerMcpRoutes(http, mcp)

  expect(
    http
      .getRoutes()
      .map(([path, method]) => `${method} ${path}`)
      .sort(),
  ).toEqual([
    'DELETE /mcp',
    'GET /.well-known/oauth-protected-resource/mcp',
    'GET /mcp',
    'OPTIONS /.well-known/oauth-protected-resource/mcp',
    'POST /mcp',
  ])
})
