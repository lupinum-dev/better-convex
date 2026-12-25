---
'@lupinum/better-convex-nuxt': minor
---

Change the Better Auth peers to 1.7.32.

Install `better-auth`, `@better-auth/core` and `@better-auth/oauth-provider` at exactly `1.7.32` together with this version. The auth tables do not change.
With email codes, a verification code for an email address that is already verified no longer signs the user in. Use the sign-in code for that.
The setup link for an authenticator app now uses the `issuer` option of two-factor sign-in. Before, it always showed the app name.
