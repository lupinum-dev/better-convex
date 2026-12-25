import site from '../../site.json' with { type: 'json' }

// The start page keeps the title and description that search engines know. The docs layer would take the
// headline and the lead of content/home.md.
export default defineNuxtPlugin(() => {
  const route = useRoute()
  useHead(
    () =>
      route.path === '/'
        ? {
            title: site.name,
            titleTemplate: null,
            meta: [{ name: 'description', content: site.description }],
          }
        : {},
    { tagPriority: 'high' },
  )
})
