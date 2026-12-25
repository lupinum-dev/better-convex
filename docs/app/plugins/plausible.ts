// Plausible's own snippet, only when the script ID is set (on the production deployment, see nuxt.config.ts).
// A plugin, not app.vue, so error pages are counted too.
export default defineNuxtPlugin(() => {
  const { plausibleScriptId } = useRuntimeConfig().public
  if (!plausibleScriptId) return

  useHead({
    script: [
      { src: `https://plausible.io/js/pa-${plausibleScriptId}.js`, async: true },
      {
        innerHTML:
          'window.plausible=window.plausible||function(){(plausible.q=plausible.q||[]).push(arguments)},plausible.init=plausible.init||function(i){plausible.o=i||{}};plausible.init()',
      },
    ],
  })
})
