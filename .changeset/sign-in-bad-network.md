---
'@lupinum/better-convex-nuxt': patch
'@lupinum/better-convex-vue': patch
---

Fix sign-in on a bad connection. A page no longer stays signed out until a reload when Convex could not be reached for 10 seconds, when the auth server was away for too long, or when a person clicked "Sign in" twice.
