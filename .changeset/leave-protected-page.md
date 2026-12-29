---
'@lupinum/better-convex-nuxt': major
---

Change what happens when a session ends in another tab, on another device or by expiry: an open protected page now goes to the sign-in page, with the return path. Before, it stayed open without its data.

Migration: remove a watcher in `app/app.vue` that did this. After your own `client.signOut()`, your application still decides where to go.
