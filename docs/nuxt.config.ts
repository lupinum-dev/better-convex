import ginko from './ginko.config'

export default defineNuxtConfig({
  extends: ['@lupinum/ginko-docs'],
  modules: ['@lupinum/ginko/nuxt', '@nuxt/eslint'],
  css: ['~/assets/css/main.css'],
  ginko,
  // Previews and local builds are not counted.
  runtimeConfig: {
    public: {
      plausibleScriptId: process.env.VERCEL_ENV === 'production' ? '03E34LSIgT0kGko07f39A' : '',
    },
  },
  // The MCP server's address before Ginko 0.19. 308 keeps the POST request a POST.
  routeRules: { '/mcp': { redirect: { to: '/__ginko/docs-mcp', statusCode: 308 } } },
  app: {
    head: {
      // Search engines may show a large preview image and text of any length.
      meta: [
        {
          name: 'robots',
          content: 'max-image-preview:large, max-snippet:-1, max-video-preview:-1',
        },
      ],
      link: [
        { rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' },
        { rel: 'icon', type: 'image/png', sizes: '96x96', href: '/favicon-96x96.png' },
        { rel: 'apple-touch-icon', href: '/apple-touch-icon.png' },
      ],
    },
  },
  compatibilityDate: '2026-12-01',
})
