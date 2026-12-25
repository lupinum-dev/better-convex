---
'@lupinum/better-convex-nuxt': minor
---

Add an empty optional column, `bcnSecurityGeneration`, to the `oauthConsent` table. 1.x never writes it; it makes a rollback from a later major version possible.

With the packaged auth component you do nothing. With a local component that has OAuth tables, run `better-convex-nuxt auth schema` once and commit both files.
