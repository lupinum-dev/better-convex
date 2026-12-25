import ConvexModule from '../../../src/module'

export default defineNuxtConfig({
  modules: [ConvexModule],
  vite: { server: { hmr: { port: 24701 } } },
  routeRules: {
    '/own-policy': { headers: { 'content-security-policy': "default-src 'self'" } },
  },
  convex: {
    url: 'https://notes.convex.cloud',
    siteUrl: 'https://notes.convex.site',
    auth: { origin: 'http://localhost:3000' },
  },
})
