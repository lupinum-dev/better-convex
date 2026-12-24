---
'@lupinum/better-convex-nuxt': minor
---

Change the Better Auth peers to 1.7.31.

Install `better-auth`, `@better-auth/core` and `@better-auth/oauth-provider` at exactly `1.7.31` together with this version.
`revoke-sessions` now also deletes the session cookie of the browser that calls it. A copy of the old cookie stays refused.
A refused PKCE verifier, client or redirect no longer uses up an authorization code. A code still works only once.
New signing keys are RSA 3072 instead of 2048 bits. Existing keys stay valid, and you do not need to rotate them.
