import type { HttpRouter, PublicHttpAction } from 'convex/server'

/**
 * Registers the five routes of the MCP door: `/mcp` and its OAuth discovery
 * document. `OPTIONS /mcp` is left out on purpose: it would let web pages on
 * other origins call the tools.
 *
 * It fits only the default `oauth.mcp.resource`. With another path, register the
 * same five routes at that path yourself: hosts get a 404 from this one.
 */
export function registerMcpRoutes(http: HttpRouter, mcp: PublicHttpAction): void {
  // GET and DELETE reach the handler's own 405 instead of a router 404.
  for (const method of ['POST', 'GET', 'DELETE'] as const) {
    http.route({ path: '/mcp', method, handler: mcp })
  }
  // Credential-free discovery for browser-based clients. Convex serves HEAD through GET.
  for (const method of ['GET', 'OPTIONS'] as const) {
    http.route({ path: '/.well-known/oauth-protected-resource/mcp', method, handler: mcp })
  }
}
