---
'@lupinum/better-convex-nuxt': patch
'@lupinum/better-convex-vue': patch
---

Change `isStale` and `keepPreviousData` of a paginated query to follow the rule of a query when the first page fails.

A loaded list that starts to fail now reports `isStale: true`. With `keepPreviousData`, a failure for new arguments keeps the old items in `data`. `restart(cursor)` now drops the old items, like `restart()`.
