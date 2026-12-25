---
'@lupinum/better-convex-nuxt': minor
'@lupinum/better-convex-vue': minor
'@lupinum/better-convex-functions': minor
'@lupinum/better-convex-agents': minor
---

Change the minimum versions to Nuxt 4.6.4 and Convex 1.48.0, which fix known security problems.

Nuxt 4.6.0 to 4.6.3 let some request paths skip route rules and middleware checks. Convex before 1.48.0 let a website read the admin key of a local anonymous deployment. Update `nuxt` and `convex` in your app first if they are older. An app that stays on Nuxt 4.6.0 or Convex 1.46.0 or newer keeps working, but pnpm warns about the peer mismatch and npm stops the install.
