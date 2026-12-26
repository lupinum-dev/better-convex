---
'@lupinum/better-convex-nuxt': patch
---

Fix the `oauthProvider` resource checks to match the access verifier.

A resource URL in `resources` must use https, or http on a loopback host, without credentials, query, or fragment. Other URLs now fail at startup; they could not pass token verification before. A resource that omits its lifetime, scopes, or signing algorithm is also accepted when it is stored with `null`.
