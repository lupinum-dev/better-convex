// The Better Convex docs: Markdown in content/ (home.md and docs/), the frame from @lupinum/ginko-docs.
// The site reads only files; it needs no Ginko platform.
import { defineSite } from '@lupinum/ginko'
import { components, docsCollection, docsHome } from '@lupinum/ginko-docs/config'

import site from './site.json' with { type: 'json' }

export default defineSite({
  name: site.name,
  url: site.url,
  timeZone: 'Europe/Vienna',
  week: { firstDay: 'mo', workdays: ['mo', 'tu', 'we', 'th', 'fr'] },
  locales: ['en'],
  currency: 'EUR',
  seo: {
    titleTemplate: `%s - ${site.name}`,
    description: site.description,
    image: '/social-card.png',
  },
  agents: {
    description: 'Use this site to build and operate Convex applications with Nuxt or Vue.',
  },
  linkCheck: { anchors: 'error', redirected: 'error' },
  pages: { home: '/' },
  entries: { docs: '/docs/[slug]' },
  // `/docs`, and addresses from before Ginko 0.19 that are not a page. A page names its own in `$redirectFrom`.
  // The first rule that matches wins, so the pages with a new name come before the patterns.
  redirects: [
    { from: '/docs', to: '/docs/introduction' },
    { from: '/raw/docs.md', to: '/docs/documentation.md' },
    { from: '/raw/docs/build/authentication/overview.md', to: '/docs/authentication.md' },
    { from: '/raw/docs/build/agents/limits.md', to: '/docs/agent-limits.md' },
    { from: '/raw/docs/build/functions/start-here.md', to: '/docs/functions-start-here.md' },
    { from: '/raw/docs/build/functions/testing.md', to: '/docs/test-your-app.md' },
    { from: '/raw/docs/build/functions/cost.md', to: '/docs/function-costs.md' },
    { from: '/raw/docs/build/:group/:page', to: '/docs/:page' },
    { from: '/raw/docs/:section/:page', to: '/docs/:page' },
    { from: '/sitemap_index.xml', to: '/sitemap.xml' },
    { from: '/__sitemap__/en-US.xml', to: '/sitemap.xml' },
    { from: '/index.html', to: '/' },
  ],
  components,
  studio: { id: 'better-convex-docs', bricks: [] },
  bricks: { home: docsHome(), docs: docsCollection() },
})
