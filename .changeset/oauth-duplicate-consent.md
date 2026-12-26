---
'@lupinum/better-convex-nuxt': patch
---

Fix token renewal to answer `invalid_grant` instead of a server error when a user has more than one consent record for a client.
