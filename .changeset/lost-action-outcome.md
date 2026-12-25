---
'@lupinum/better-convex-nuxt': patch
'@lupinum/better-convex-vue': patch
---

Fix the error of an action whose connection was lost while it ran: `error.outcome` is now `'unknown'`, as documented, because the action may have run. Before, it was `undefined`, like a failure that Convex confirmed.
