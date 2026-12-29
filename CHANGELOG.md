# Changelog

## 1.5.2

### Patch Changes

- [#430](https://github.com/lupinum-dev/better-convex/pull/430) [`2342e19`](https://github.com/lupinum-dev/better-convex/commit/2342e19ee4c1d3c6c631cc32857c8688eede46ab) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the `jose` dependency to 6.3.1 and `convex-helpers` to 0.1.136.
- Updated dependencies []:
  - @lupinum/better-convex-vue@1.5.2

## 1.5.1

### Patch Changes

- [#415](https://github.com/lupinum-dev/better-convex/pull/415) [`c073569`](https://github.com/lupinum-dev/better-convex/commit/c07356919398e18e4013a173772b946ef209c1b2) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix token renewal to answer `invalid_grant` instead of a server error when a user has more than one consent record for a client.

- [#415](https://github.com/lupinum-dev/better-convex/pull/415) [`c073569`](https://github.com/lupinum-dev/better-convex/commit/c07356919398e18e4013a173772b946ef209c1b2) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix creating an MCP client after you turn on renewal, add or remove a scope, or change the app name.
  
  The stored resource now takes its name and scope limit from the current configuration when the operator creates a client. Existing clients and consents gain nothing. After you remove a scope or turn renewal off, create the clients that hold it again.

- [#415](https://github.com/lupinum-dev/better-convex/pull/415) [`c073569`](https://github.com/lupinum-dev/better-convex/commit/c07356919398e18e4013a173772b946ef209c1b2) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix the `oauthProvider` resource checks to match the access verifier.
  
  A resource URL in `resources` must use https, or http on a loopback host, without credentials, query, or fragment. Other URLs now fail at startup; they could not pass token verification before. A resource that omits its lifetime, scopes, or signing algorithm is also accepted when it is stored with `null`.

- [#417](https://github.com/lupinum-dev/better-convex/pull/417) [`1385b24`](https://github.com/lupinum-dev/better-convex/commit/1385b2482841387e8e04a7c6b351d7c35912d1cf) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix sign-in on a bad connection. A page no longer stays signed out until a reload when Convex could not be reached for 10 seconds, when the auth server was away for too long, or when a person clicked "Sign in" twice.

- [#415](https://github.com/lupinum-dev/better-convex/pull/415) [`c073569`](https://github.com/lupinum-dev/better-convex/commit/c07356919398e18e4013a173772b946ef209c1b2) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix a skipped or not-started paginated query to stay `idle` when authentication fails, like a query.

- [#415](https://github.com/lupinum-dev/better-convex/pull/415) [`c073569`](https://github.com/lupinum-dev/better-convex/commit/c07356919398e18e4013a173772b946ef209c1b2) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change `isStale` and `keepPreviousData` of a paginated query to follow the rule of a query when the first page fails.
  
  A loaded list that starts to fail now reports `isStale: true`. With `keepPreviousData`, a failure for new arguments keeps the old items in `data`. `restart(cursor)` now drops the old items, like `restart()`.
- Updated dependencies [[`1385b24`](https://github.com/lupinum-dev/better-convex/commit/1385b2482841387e8e04a7c6b351d7c35912d1cf), [`c073569`](https://github.com/lupinum-dev/better-convex/commit/c07356919398e18e4013a173772b946ef209c1b2), [`c073569`](https://github.com/lupinum-dev/better-convex/commit/c07356919398e18e4013a173772b946ef209c1b2)]:
  - @lupinum/better-convex-vue@1.5.1

## 1.5.0

### Minor Changes

- [#411](https://github.com/lupinum-dev/better-convex/pull/411) [`9ecc100`](https://github.com/lupinum-dev/better-convex/commit/9ecc100abc8e5afe6ef1ca67f6e002cd927ab1f7) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the Better Auth peers to 1.7.32.
  
  Install `better-auth`, `@better-auth/core` and `@better-auth/oauth-provider` at exactly `1.7.32` together with this version. The auth tables do not change.
  With email codes, a verification code for an email address that is already verified no longer signs the user in. Use the sign-in code for that.
  The setup link for an authenticator app now uses the `issuer` option of two-factor sign-in. Before, it always showed the app name.

### Patch Changes

- Updated dependencies []:
  - @lupinum/better-convex-vue@1.5.0

## 1.4.0

### Minor Changes

- [#403](https://github.com/lupinum-dev/better-convex/pull/403) [`7c52415`](https://github.com/lupinum-dev/better-convex/commit/7c524157385704126a7010565566182bc2b47dab) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add `useAgentConsent({ scopes })` for the login and consent pages of MCP hosts. It checks the signed request, sends the decision once, and goes only to your application or the host's callback. Your application keeps the design and the text.

- [#407](https://github.com/lupinum-dev/better-convex/pull/407) [`b8d44bd`](https://github.com/lupinum-dev/better-convex/commit/b8d44bd270712ccf322c2e4e052c7a0be5c82a86) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change `auth init` to use the auth component from the package and to offer password or email codes.
  
  New apps no longer get a `convex/betterAuth/` folder. `--sign-in password` or `--sign-in email-codes` answers the new question; `--yes` alone still means password. Email codes also write `convex-auth.ts` in the Nuxt source folder, usually `app/`. For organizations, two-factor or guests, pass `--local-component`. Apps that have a local component keep it. The command now waits until `pnpm dev` has uploaded the new files. It shows the error when Convex refuses a step. A script that pipes answers must pass `--sign-in` and send no answer for the schema.

- [#401](https://github.com/lupinum-dev/better-convex/pull/401) [`4b42104`](https://github.com/lupinum-dev/better-convex/commit/4b421041da6a4bad4711834b742096c539094deb) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add production builds to `better-convex-nuxt convex deploy`: without `.env.local`, it uses a production `CONVEX_DEPLOY_KEY` from the environment, so a Vercel project needs no build script.
  
  Before the deploy, one error names every missing or wrong production setting. Vercel preview builds deploy nothing.
  With `.env.local`, `deploy` now stops when the environment also has a deploy key of another deployment.

- [#404](https://github.com/lupinum-dev/better-convex/pull/404) [`b733115`](https://github.com/lupinum-dev/better-convex/commit/b733115ec2e9786f6ae296e1c0d3e5f578a145a1) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix expired OAuth refresh tokens that stayed in the database forever: each new refresh token now starts a cleanup that deletes up to 32 expired ones.
  
  With the packaged auth component you do nothing. With a local component that has OAuth tables, run `better-convex-nuxt auth schema` once with your usual `--config` and `--output`, commit both files and deploy.
  Until then the app still deploys and connections still renew, but expired rows stay and `auth schema --check` fails; it now prints the command to run.

- [#405](https://github.com/lupinum-dev/better-convex/pull/405) [`7359e3e`](https://github.com/lupinum-dev/better-convex/commit/7359e3e72032fb03cfbef0a3655175989e0fb7f1) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the minimum versions to Nuxt 4.6.4 and Convex 1.48.0, which fix known security problems.
  
  Nuxt 4.6.0 to 4.6.3 let some request paths skip route rules and middleware checks. Convex before 1.48.0 let a website read the admin key of a local anonymous deployment. Update `nuxt` and `convex` in your app first if they are older. An app that stays on Nuxt 4.6.0 or Convex 1.46.0 or newer keeps working, but pnpm warns about the peer mismatch and npm stops the install.

- [#404](https://github.com/lupinum-dev/better-convex/pull/404) [`b733115`](https://github.com/lupinum-dev/better-convex/commit/b733115ec2e9786f6ae296e1c0d3e5f578a145a1) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add an empty optional column, `bcnSecurityGeneration`, to the `oauthConsent` table. 1.x never writes it; it makes a rollback from a later major version possible.
  
  With the packaged auth component you do nothing. With a local component that has OAuth tables, run `better-convex-nuxt auth schema` once and commit both files.

- [#407](https://github.com/lupinum-dev/better-convex/pull/407) [`b8d44bd`](https://github.com/lupinum-dev/better-convex/commit/b8d44bd270712ccf322c2e4e052c7a0be5c82a86) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add a log warning for `triggers` without `authFunctions`, which never ran.
  
  When a handler should run and has no function to run it, Convex logs `AUTH_TRIGGERS_NOT_CONNECTED` once with the line to add. Sign-in keeps working. The types stay the same.

### Patch Changes

- [#408](https://github.com/lupinum-dev/better-convex/pull/408) [`af4cd0a`](https://github.com/lupinum-dev/better-convex/commit/af4cd0a2de8707b667d047e58ccde1f9a2233d71) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix data of the previous user that stayed in the page source after a sign-out or a user switch without a page load. The module now also empties the Nuxt payload element (`__NUXT_DATA__`), which held the user and the query results of the server render.

- [#408](https://github.com/lupinum-dev/better-convex/pull/408) [`af4cd0a`](https://github.com/lupinum-dev/better-convex/commit/af4cd0a2de8707b667d047e58ccde1f9a2233d71) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix the error of an action whose connection was lost while it ran: `error.outcome` is now `'unknown'`, as documented, because the action may have run. Before, it was `undefined`, like a failure that Convex confirmed.
- Updated dependencies [[`af4cd0a`](https://github.com/lupinum-dev/better-convex/commit/af4cd0a2de8707b667d047e58ccde1f9a2233d71), [`7359e3e`](https://github.com/lupinum-dev/better-convex/commit/7359e3e72032fb03cfbef0a3655175989e0fb7f1)]:
  - @lupinum/better-convex-vue@1.4.0

## 1.3.0

### Minor Changes

- [#397](https://github.com/lupinum-dev/better-convex/pull/397) [`ca44c38`](https://github.com/lupinum-dev/better-convex/commit/ca44c386d02d6c9df283f8e3f0246a562c385dda) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the Better Auth peers to 1.7.31.
  
  Install `better-auth`, `@better-auth/core` and `@better-auth/oauth-provider` at exactly `1.7.31` together with this version.
  `revoke-sessions` now also deletes the session cookie of the browser that calls it. A copy of the old cookie stays refused.
  A refused PKCE verifier, client or redirect no longer uses up an authorization code. A code still works only once.
  New signing keys are RSA 3072 instead of 2048 bits. Existing keys stay valid, and you do not need to rotate them.

### Patch Changes

- [#400](https://github.com/lupinum-dev/better-convex/pull/400) [`9746962`](https://github.com/lupinum-dev/better-convex/commit/97469620ff1525a9e0fa99c128fba40ac9fbc18a) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the errors of `better-convex-nuxt convex`, `dev` and `auth init` about `.env.local`: they name the file, the wrong setting and the next step. Before, a missing file, a duplicate setting and a wrong key gave the same message.

- [#399](https://github.com/lupinum-dev/better-convex/pull/399) [`e8e614a`](https://github.com/lupinum-dev/better-convex/commit/e8e614af3ac0ce935ea4ff5c4cb72d06cd02ce77) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the tested Nuxt 5 version from a nightly build to the first alpha, 5.0.0-alpha.0.
- Updated dependencies []:
  - @lupinum/better-convex-vue@1.3.0

## 1.2.0

### Minor Changes

- [#394](https://github.com/lupinum-dev/better-convex/pull/394) [`9db22a4`](https://github.com/lupinum-dev/better-convex/commit/9db22a484fa2d4aa6a2e3bda44911a77c86a7932) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the minimum Convex version from 1.42.2 to 1.46.0.
  
  The Nuxt module needs it for `convex-helpers` 0.1.132, which fixes GHSA-g5c8-w9fp-h5vm and GHSA-wpxp-gqx6-4p5w. Update `convex` in your app first if it is older.

### Patch Changes

- Updated dependencies [[`9db22a4`](https://github.com/lupinum-dev/better-convex/commit/9db22a484fa2d4aa6a2e3bda44911a77c86a7932)]:
  - @lupinum/better-convex-vue@1.2.0

## 1.1.0

### Minor Changes

- [#376](https://github.com/lupinum-dev/better-convex/pull/376) [`76961c5`](https://github.com/lupinum-dev/better-convex/commit/76961c5250f945d5e9cdc567a61c9317e8113905) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add `auth.deleteUser(ctx, userId)` to delete another user from a Convex mutation or action.
  
  It runs Better Auth's own user deletion with the app's `onDelete` triggers, so a user projection erases the app user. It checks no permission: call it from an internal function after your own check.

- [#374](https://github.com/lupinum-dev/better-convex/pull/374) [`fe8b862`](https://github.com/lupinum-dev/better-convex/commit/fe8b862928117cf0cbf0aa869092ba89dd328fd5) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add the `#convex/dataModel` alias for the generated data model types.
  
  App and Nitro code can write `import type { Id } from '#convex/dataModel'` instead of `~~/convex/_generated/dataModel`.

- [#375](https://github.com/lupinum-dev/better-convex/pull/375) [`9fc2fb6`](https://github.com/lupinum-dev/better-convex/commit/9fc2fb6ffb0cd963353248a999337c236ebe8ebb) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the dev outbox to also log auth email when the `email` hook is set, on a loopback `SITE_URL`.
  
  The library writes the log line first and then calls the hook, so local work shows the code even when the hook has no provider key. On any other `SITE_URL` nothing is logged, as before.

- [#361](https://github.com/lupinum-dev/better-convex/pull/361) [`9913cb8`](https://github.com/lupinum-dev/better-convex/commit/9913cb855a15df679fb25b5c7e12bfcdbd0dc017) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add `why` and `fix` to failures, and the Convex request ID to `ConvexCallError`.
  
  `fail(code, message, { why, fix })` tells the caller why a call failed and what to do; `NOT_FOUND` and `FAILED` take no help.
  `ConvexCallError` has `why`, `fix` and `requestId`. The request ID matches the Convex logs, so a user can quote it.
  MCP tool failures carry the same `why` and `fix`.

- [#373](https://github.com/lupinum-dev/better-convex/pull/373) [`1008545`](https://github.com/lupinum-dev/better-convex/commit/100854593f31194678aae7fa3b37d796c165e9a8) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add a limit for new guests: a bucket of 10 per client address that refills one every 6 minutes, by default.
  
  Set it with `experimental.anonymous.rateLimit: { window, max }` (`window` 60 to 86,400 seconds, `max` 1 to 1,000).
  An IPv6 address counts by its /64 network, as in Better Auth's own limits.

- [#371](https://github.com/lupinum-dev/better-convex/pull/371) [`9832a9d`](https://github.com/lupinum-dev/better-convex/commit/9832a9d2ef8f878ff076bf0aff345631c6ee233d) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add `user.isAnonymous` to the `beforeUserCreate` callback, so an invite-only app can let guests from `experimental.anonymous` through and still check everyone else. It is always `false` without that option.

- [#372](https://github.com/lupinum-dev/better-convex/pull/372) [`68bde06`](https://github.com/lupinum-dev/better-convex/commit/68bde06b081360522571e36042b994a5a130dd09) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add `serverConvex(event).fetch(path)`, which reads one of your Convex HTTP actions as the caller and returns the upstream `Response` with its body as a stream, for private file downloads from your own origin.
  
  It accepts only a path on the deployment's HTTP actions host and only `GET` or `HEAD`, follows the `auth` option like `query`, aborts with the request, and does not follow redirects. The body is not capped by `server.maxResponseBytes`.

### Patch Changes

- Updated dependencies [[`9913cb8`](https://github.com/lupinum-dev/better-convex/commit/9913cb855a15df679fb25b5c7e12bfcdbd0dc017)]:
  - @lupinum/better-convex-vue@1.1.0

## 1.0.2

### Patch Changes

- [#354](https://github.com/lupinum-dev/better-convex/pull/354) [`350aa36`](https://github.com/lupinum-dev/better-convex/commit/350aa365796c03ef80e3bd651317b63244652d79) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix `nuxt prepare` and `nuxt typecheck` failing with "auth.origin is missing" when `SITE_URL` is not set, for example in a `postinstall` script on a fresh clone. They now warn and generate types; `nuxt dev` and `nuxt build` still require the origin.
- Updated dependencies []:
  - @lupinum/better-convex-vue@1.0.2

## 1.0.1

### Patch Changes

- [#346](https://github.com/lupinum-dev/better-convex/pull/346) [`1d3f4db`](https://github.com/lupinum-dev/better-convex/commit/1d3f4db57e57ecd9c0e1ef6203e287f9837b6368) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix `better-convex-nuxt dev` exiting with status 1 when Nuxt stops first and dev then stops Convex.

- [#350](https://github.com/lupinum-dev/better-convex/pull/350) [`fc30f6b`](https://github.com/lupinum-dev/better-convex/commit/fc30f6b8735e70dfa7d9e3e799da626f76307d13) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix `better-convex-nuxt dev` leaving the local Convex backend running when it stops Convex itself, for example after Nuxt exits. The next `dev` no longer fails with "A local backend is still running".
- Updated dependencies []:
  - @lupinum/better-convex-vue@1.0.1

## 1.0.0

### Minor Changes

- [#260](https://github.com/lupinum-dev/better-convex/pull/260) [`7ade54f`](https://github.com/lupinum-dev/better-convex/commit/7ade54f8cde931056fe983c9d536c7619a91cfd1) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add `await` support to `useConvexQuery` and `useConvexPaginatedQuery` in plain Vue
  
  A page inside `<Suspense>` now waits for the first result or error of each awaited query.
  Both packages return the same awaitable state, typed `ConvexQuery` and `ConvexPaginatedQuery`.
  It is no longer a Promise, so `reactive(useConvexQuery(...))` also works in Nuxt.
  Migration: rename `NuxtConvexQuery` to `ConvexQuery` and `NuxtConvexPaginatedQuery` to `ConvexPaginatedQuery`. Replace `.catch()` or `.finally()` on a query with `await` and read `error`. A Nuxt query stored inside `reactive()`, `ref()` or a Pinia store now unwraps its refs: read `data` there without `.value`.

- [#304](https://github.com/lupinum-dev/better-convex/pull/304) [`4bfa2d1`](https://github.com/lupinum-dev/better-convex/commit/4bfa2d1cb897fbeedb54bd4a67f7c03f8ddc2c72) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add `blockedBy: 'server'` for a query that the server render did not load, so templates can show a skeleton instead of an empty result.
  
  With `server: false`, or without a Convex URL or Convex session token on the server, the server render and hydration report `status: 'idle'` with `blockedBy: 'server'`; before, they reported `blockedBy: null`. The value becomes `null` when the browser starts the query.
  The docs add a "Prefill a form from a query" recipe and show the last value with a notice after a live query error.
  Migration: an exhaustive `switch` on `blockedBy` (`ConvexQueryBlockedBy`) must handle `'server'`.

- [#338](https://github.com/lupinum-dev/better-convex/pull/338) [`cd57aed`](https://github.com/lupinum-dev/better-convex/commit/cd57aed86a10623cca7d42f8220ed2bfc8ca2a0d) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the command from `better-convex` to `better-convex-nuxt`, and add `better-convex-nuxt dev`, which runs Convex and Nuxt together.
  
  `dev` starts a local backend without an account when `.env.local` selects no deployment, and passes the deployment URL to Nuxt.
  `init` is now `auth init`, and it no longer adds the unused `organization()` plugin to the auth schema.
  `convex dashboard` now runs through the command.
  Migration: in `package.json` scripts and CI, replace `better-convex convex` with `better-convex-nuxt convex` and `better-convex init` with `better-convex-nuxt auth init`.

- [#265](https://github.com/lupinum-dev/better-convex/pull/265) [`555e89a`](https://github.com/lupinum-dev/better-convex/commit/555e89ac1ed0f8a669d7e04c8e2b6d6e7fec9296) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add Nuxt 5 support: the module runs on Nuxt `^4.6.0 || ^5.0.0-0` with one server code path, tested on Nuxt 4.6.1 and the Nuxt 5 nightly (pre-release)
  
  Server code uses `nuxt/server` and web `Request`/`Response`. Remove the `h3` dependency: the server helpers take `event: ConvexServerEvent`, which accepts every Nuxt 4.6 and Nuxt 5 server event.
  `toConvexH3Error` returns, and `getConvexUser` and `requireConvexUser` throw, an HTTP error (`NuxtError`); check it with `isNuxtError` from `nuxt/server` and read `error.status`.
  Server helpers (`serverConvex`, `getConvexUser`, `requireConvexUser`) read the server's runtime config, not a per-request copy; on Nuxt 4 with per-request env (Cloudflare module workers) set the Convex config at build or boot time.
  On Nuxt 5, a `routeRules` cache or `headers` rule, or server middleware that sets cache headers, overrides the private cache headers on signed-in pages; the module warns at build about such route rules. Install `@nuxt/devtools` on Nuxt 5 to see the Convex tab.
  Migration: update Nuxt to 4.6 or newer and Node to `^22.22.3 || ^24.15.0 || >=26`, import `defineEventHandler`/`createError`/`readBody`/`useRuntimeConfig` from `nuxt/server`, read `error.status` (not `statusCode`) on `toConvexH3Error` results, and type helper events as `ConvexServerEvent` or let them infer.

- [#296](https://github.com/lupinum-dev/better-convex/pull/296) [`c1ced1c`](https://github.com/lupinum-dev/better-convex/commit/c1ced1ca1cdbfaee08a6f7d9c040a95efea158c4) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add the `oidc` option to `createBetterConvexAuth` to sign in through your company's OpenID Connect identity provider, such as Keycloak.
  
  A user who signs in through the identity provider, or links it, then signs in only through it.
  App sessions end through back-channel logout, and at the next Convex or MCP token when the provider refuses the refresh token.
  `oidc.onSignIn` receives the verified ID-token claims at each sign-in, for roles and access checks; `oidc.scopes` adds scopes such as `offline_access`.
  Add `auth.getOidcAccessToken(ctx)` for Convex actions that call your own services with the user's access token.
  Add `jose` as a dependency.

- [#255](https://github.com/lupinum-dev/better-convex/pull/255) [`43237a6`](https://github.com/lupinum-dev/better-convex/commit/43237a6443d3abc81ade8ef6093f6e39e70ae12f) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the auth factory to safe defaults: password sign-in is off unless you pass `emailAndPassword`, and identity gaps are closed
  
  Password sign-in needs verified addresses and a password reset ends every earlier session. A password change always ends the other sessions (no opt-out), and verifying an address ends earlier sessions.
  Users with an unverified email are created only by password sign-up (and anonymous guests): unverified social users are refused. `beforeUserCreate` can no longer swap the email (letter case only, stored lower case).
  `twoFactor` is rejected with `emailOTP` or `socialProviders`, and `socialProviders.*.overrideUserInfoOnSignIn` is rejected. Email codes are stored hashed, `emailOTP.changeEmail` is rejected, email-code password reset needs `emailAndPassword.passwordReset`, and organization invitations need a verified email.
  Without an `email` hook, a loopback `SITE_URL` logs mail to the Convex log (dev outbox); with another `SITE_URL` set, `createBetterConvexAuth` fails when mail is needed. With `SITE_URL` unset it loads, and sending mail fails with an error that names the `email` hook.
  `convex.auth.origin` accepts `process.env.SITE_URL` as is. `init` writes `emailAndPassword: {}`; docs and starters drop the localhost fallback.
  Migration: pass `emailAndPassword: {}` to keep password sign-in (add `requireEmailVerification: false` to keep sign-in before verification), add an `email` hook before deploying, remove `overrideUserInfoOnSignIn`, drop `twoFactor` from apps with `emailOTP` or social sign-in, and use email codes where access depends on the email.

- [#220](https://github.com/lupinum-dev/better-convex/pull/220) [`7993e31`](https://github.com/lupinum-dev/better-convex/commit/7993e31554dbbe1855019ef52e07f288ee2b9570) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add `siteOrigins` to `createBetterConvexAuth` so one Convex deployment serves sign-in for several Nuxt sites.
  The auth proxy signs its `auth.origin` with `BCN_AUTH_PROXY_IP_SECRET`; Convex runs Better Auth with that origin when it is `SITE_URL` or listed. A wrongly signed or unlisted origin fails.
  Migration: a Nuxt `auth.origin` that differs from the Convex `SITE_URL` now fails auth requests unless `siteOrigins` lists it. Set both to the same origin, or list it.

### Patch Changes

- [#179](https://github.com/lupinum-dev/better-convex/pull/179) [`5b43a1f`](https://github.com/lupinum-dev/better-convex/commit/5b43a1ffec2337476b1f287a4a8732ea6cb5e342) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the packaged agent documentation (`<package>/agent-docs`): it now starts with a task table and the rules agents most often get wrong, lists pages in navigation order, and its links work inside the package.

- [#216](https://github.com/lupinum-dev/better-convex/pull/216) [`509909e`](https://github.com/lupinum-dev/better-convex/commit/509909e90bf74f4a91e94453e4cc9a8fd44d75b4) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix stale rate-limit cleanup, revoked-session counts and test sign-in, legacy account fields, newest OAuth connections, renewal scope limits, incomplete auth initialization, and team browser-check signing keys.
  
  For local auth components, regenerate the schema and export `pruneRateLimits` from the component adapter.

- [#300](https://github.com/lupinum-dev/better-convex/pull/300) [`78e1272`](https://github.com/lupinum-dev/better-convex/commit/78e1272e994079386cb8800c289ed1af0ef01149) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix auth failures being handled differently on the server and in the browser, and a setup error being shown as an outage.
  
  One rule now applies everywhere: 401 and 403 end the session; no answer, a timeout, 408, 429 and 5xx keep it and retry (`AUTH_UNAVAILABLE`); any other answer, such as a redirect, a 404 or a token without `sub`, is the new setup error `AUTH_MISCONFIGURED`, and the route middleware redirects.
  A temporary failure during a session-changing call such as `updateUser()` keeps the session and rejects the call with `AUTH_UNAVAILABLE`.
  A temporary failure of the first session read in the browser now retries on its own with backoff, and a page the server rendered anonymous stays anonymous.
  `useConvexAuth().error.code` is now set (for example `AUTH_UNAVAILABLE` or `SITE_URL_MISSING`); check the code instead of the message.

- [#185](https://github.com/lupinum-dev/better-convex/pull/185) [`a13f74b`](https://github.com/lupinum-dev/better-convex/commit/a13f74b7ff5d0991800e49dd652bc31a8e3a6021) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix server-rendered query data flashing empty or pending after hydration when auth is enabled.
  A page the server rendered anonymously now starts as confirmed anonymous, so the browser's first auth check no longer clears its data, and a query that already has a result for its arguments stays `success` while auth confirms. A session found after an anonymous render still clears the data and runs the query as that user.

- [#339](https://github.com/lupinum-dev/better-convex/pull/339) [`6859314`](https://github.com/lupinum-dev/better-convex/commit/6859314cc40cde9bf8f109ce14b0587562836581) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change `better-convex-nuxt auth init` to keep the auth files when every one of them already exists, instead of stopping.
  
  A rerun after you edited `convex/auth.ts`, or a run in a starter that ships its own auth files, now continues with the schema check, the secrets and the signing key. When some auth files are missing and others differ from their templates, it still stops without changes.

- [#275](https://github.com/lupinum-dev/better-convex/pull/275) [`99cbe1a`](https://github.com/lupinum-dev/better-convex/commit/99cbe1a32fafd8c4bdafa3874980075856e36293) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix a person being sent to the sign-in page when the first session read in the browser fails for a moment
  
  When the server could not tell who the person is and the browser's first session read then fails with a 5xx, a timeout or a network error, the browser now reports `AUTH_UNAVAILABLE` ("Authentication is temporarily unavailable"), so the route middleware leaves the page alone. A 401 still counts as signed out.

- [#270](https://github.com/lupinum-dev/better-convex/pull/270) [`65e0c48`](https://github.com/lupinum-dev/better-convex/commit/65e0c481964db3c18675c3120017de5733d9ea53) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix a signed-in, server-rendered page showing the person as signed out when the first session read in the browser fails temporarily
  
  A 5xx, timeout or network error on that read keeps the server-rendered session; a 401 still signs out.

- [#211](https://github.com/lupinum-dev/better-convex/pull/211) [`17a785a`](https://github.com/lupinum-dev/better-convex/commit/17a785a5826a538208dd836b578cd69632f2de45) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix `useConvexAuth()` showing a user as signed in before Convex accepted the token.
  `status` now changes only after Convex accepts the session, uses `'pending'` instead of `'loading'`, and `pending` follows `status` as in every other composable. A client that keeps failing to start no longer retries in a loop, and a library authentication error keeps its code.
  
  Migration: replace `status === 'loading'` with `status === 'pending'`. To disable a button while a sign-in or sign-out runs, keep your own `ref` around the call; `pending` no longer covers it. Plain Vue auth adapters report `'pending'` instead of `'loading'`.

- [#270](https://github.com/lupinum-dev/better-convex/pull/270) [`65e0c48`](https://github.com/lupinum-dev/better-convex/commit/65e0c481964db3c18675c3120017de5733d9ea53) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix signed-in people being shown as signed out when the token exchange fails for a moment
  
  A 429, a 5xx, a network error or a timeout from `/api/auth/convex/token` no longer ends in a sign-out: the browser waits and asks again (1 s up to 30 s, with jitter) for at least 30 seconds, and at a scheduled refresh for as long as the current token still works.
  After that it reports `AUTH_UNAVAILABLE` ("Authentication is temporarily unavailable") instead of "Convex rejected the authentication token".
  Convex now refreshes Better Auth tokens 60 seconds before they expire, and its 10-second confirmation deadline starts only after a token is fetched.
  Add the optional `tokenRefreshLeewaySeconds` to `BetterConvexAuthAdapter` for the same choice in a custom adapter.

- [#270](https://github.com/lupinum-dev/better-convex/pull/270) [`65e0c48`](https://github.com/lupinum-dev/better-convex/commit/65e0c481964db3c18675c3120017de5733d9ea53) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix the browser retrying the token exchange on every focus and tab event after an auth outage
  
  When authentication is reported temporarily unavailable, the browser now tries again on its own, after 2 s and then up to 60 s apart (never sooner than Retry-After), until it gets a token.
  Better Auth's re-reads of the unchanged session (window focus, reconnect, other tabs) no longer start another full token attempt in every tab; a changed session still applies at once.

- [#234](https://github.com/lupinum-dev/better-convex/pull/234) [`6fc997d`](https://github.com/lupinum-dev/better-convex/commit/6fc997d8d463e6ff89cc66b37b50497378d60baf) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix `beforeUserCreate`: the pending user no longer claims an `id` it never has, and a hook that throws or returns an invalid identity is now logged as `AUTH_USER_CREATE_REJECTED`. The docs now say that a rejected sign-up gets Better Auth's generic sign-up response, so the browser cannot tell who may sign up.

- [#325](https://github.com/lupinum-dev/better-convex/pull/325) [`6486f8e`](https://github.com/lupinum-dev/better-convex/commit/6486f8eff2e6fa84046cb6c902e346523e76b97e) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the Better Auth peers to 1.7.12 (stricter JWT key checks, RFC 6265bis cookies, OAuth client errors, safer password reset)
  
  Migration: install `better-auth`, `@better-auth/core` and `@better-auth/oauth-provider` at exactly `1.7.12`.
  
  Local auth components: regenerate the schema. `id` is now sortable, and with `oauthProvider()` the `oauthConsent` table gains a `clientId_userId_id` index. Better Auth 1.7.12 looks up OAuth consent by `id`; an old schema makes that lookup fail.
  
  A profile that wires `oauthProvider` itself: add `/oauth2/client/rotate-keys` (new in 1.7.12) to `disabledPaths`. Without it, the factory refuses to start with `AUTH_OAUTH_CONFIG_INVALID`.
  
  The token endpoint now answers a wrong client secret with `401 invalid_client` before it reads the authorization code, so the code is not spent; it still mints nothing and stays single-use. A wrong PKCE verifier is now `invalid_grant` (RFC 7636), not `invalid_request`.
  
  MCP access tokens are now checked with `jose` and the keys from the auth component. Better Auth 1.7.12's own verifier uses a timer, and Convex queries and mutations do not allow timers.

- [#329](https://github.com/lupinum-dev/better-convex/pull/329) [`27e68f7`](https://github.com/lupinum-dev/better-convex/commit/27e68f7f5f02605b14bc89071ea8394940bbdbe5) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the Better Auth peers to 1.7.16, the security release of 2026-11-03
  
  Better Auth 1.7.16 fixes 12 advisories, among them revoked sessions that stayed valid with the cookie cache, OAuth sign-in that read a string `email_verified` as verified, and email-change and verification links that worked for another account. See https://better-auth.com/blog/security-release-2026-11-03.
  
  Migration: install `better-auth`, `@better-auth/core` and `@better-auth/oauth-provider` at exactly `1.7.16`. With pnpm's 24-hour quarantine, add those exact versions to `minimumReleaseAgeExclude` until 2026-11-05, or install after that date.
  
  The module now depends on `@nuxt/kit` 4.6.4 and `jose` 6.2.15, and is tested on Nuxt 4.6.4 (with nitropack 2.13.6, which fixes Nuxt and Nitro advisories).

- [#258](https://github.com/lupinum-dev/better-convex/pull/258) [`996bede`](https://github.com/lupinum-dev/better-convex/commit/996bede786ceff83782bbe016760b887b0810b18) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the Better Auth peers to 1.7.7 (critical Magic Link account-takeover fix)
  
  Migration: install `better-auth`, `@better-auth/core` and `@better-auth/oauth-provider` at exactly `1.7.7`.

- [#223](https://github.com/lupinum-dev/better-convex/pull/223) [`c8847b6`](https://github.com/lupinum-dev/better-convex/commit/c8847b6bb1b0d6eb2306f44542bf418da2e4ce9e) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add `convex logs` and `convex data` to the `better-convex convex` runner, and `--yes` and `--site-url` to `better-convex init`.
  `init` also reads every piped answer now; before, answers after the first were lost.

- [#163](https://github.com/lupinum-dev/better-convex/pull/163) [`9d41154`](https://github.com/lupinum-dev/better-convex/commit/9d41154bb453e507ff2830708ed368531592beef) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix `reactive(useConvexQuery(...))` and `reactive()` around every other composable: results are no longer frozen, so `reactive()` unwraps their refs.

- [#215](https://github.com/lupinum-dev/better-convex/pull/215) [`bbab1b6`](https://github.com/lupinum-dev/better-convex/commit/bbab1b618aa340ae82e337f67a1662788cb823fe) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix a deploy-time `NUXT_PUBLIC_CONVEX_URL` keeping the build's Convex site URL, which sent auth requests to a different deployment than the WebSocket.
  The module now stores only an explicit `siteUrl` and derives it from the effective URL at runtime. Runtime config is normalized once per config object instead of on every read, and an environment override that disables `convex.auth` in an auth build now fails with a message that names the cause.

- [#271](https://github.com/lupinum-dev/better-convex/pull/271) [`696b338`](https://github.com/lupinum-dev/better-convex/commit/696b3380de0d63179a101789bcdbffe020697122) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix deleting a user with 128 or more sessions failing with `AUTH_BULK_OPERATION_LIMIT_EXCEEDED`
  
  A user with more than 64 sessions is now deleted without its sessions. They stop working at once, because every session check reads the user, and the scheduled `expireSession` function deletes them right after, 128 per run. Session `onDelete` triggers do not run for those sessions, as for expired ones.

- [#181](https://github.com/lupinum-dev/better-convex/pull/181) [`0a2e17d`](https://github.com/lupinum-dev/better-convex/commit/0a2e17d37a95c1199bb765bf4638390d56b51598) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix errors without a cause: in development, an error that becomes `Unknown Convex error` is now logged once with its original cause.
  Production output and the public `ConvexCallError` stay the same.

- [#271](https://github.com/lupinum-dev/better-convex/pull/271) [`696b338`](https://github.com/lupinum-dev/better-convex/commit/696b3380de0d63179a101789bcdbffe020697122) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add a limit per email address for email codes, so requests from many IP addresses cannot flood one inbox
  
  Each address gets the same limit as each client IP (`emailOTP.rateLimit`, three per minute by default), counted across `/email-otp/send-verification-otp` and the code-based password reset routes. A blocked request returns `429` with `X-Retry-After`. The counter stores a hash of the address.

- [#275](https://github.com/lupinum-dev/better-convex/pull/275) [`99cbe1a`](https://github.com/lupinum-dev/better-convex/commit/99cbe1a32fafd8c4bdafa3874980075856e36293) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix email-code and auth rate limits that refused too much
  
  Count email-code requests per address and code purpose, so verification requests for a verified address no longer block sign-in codes.
  Fix the leaky-bucket limit so a client that waits exactly `retryAfter` seconds is admitted, also when the window does not divide evenly by `max`.

- [#213](https://github.com/lupinum-dev/better-convex/pull/213) [`5e87683`](https://github.com/lupinum-dev/better-convex/commit/5e87683d5006a6567c4fd0da8584127951dbccee) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change `useConvexOperation` to an experimental API: import it from `@lupinum/better-convex-nuxt/experimental` or `@lupinum/better-convex-vue/experimental`.
  
  Migration: add `import { useConvexOperation } from '@lupinum/better-convex-nuxt/experimental'`; Nuxt no longer auto-imports it.

- [#271](https://github.com/lupinum-dev/better-convex/pull/271) [`696b338`](https://github.com/lupinum-dev/better-convex/commit/696b3380de0d63179a101789bcdbffe020697122) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix creating a session or verification row that expires more than 5 years ahead
  
  Convex refuses to schedule a job that far ahead, so the write failed. The expiry job now runs within a year and schedules itself again until the row expires.

- [#176](https://github.com/lupinum-dev/better-convex/pull/176) [`b6b7815`](https://github.com/lupinum-dev/better-convex/commit/b6b7815aad6c8c8c9785d84eb7b62c99099831ba) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix `better-convex --help` and other CLI commands crashing when the optional Better Auth packages are not installed.

- [#219](https://github.com/lupinum-dev/better-convex/pull/219) [`85dd37f`](https://github.com/lupinum-dev/better-convex/commit/85dd37f905d10a5b68087d75a49d95411b2033e4) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix DevTools showing no queries after a user change and an outdated token expiry.
  
  Local auth components: regenerate the schema (metadata no longer has `selectable` and `required`).

- [#201](https://github.com/lupinum-dev/better-convex/pull/201) [`45863eb`](https://github.com/lupinum-dev/better-convex/commit/45863eb65b6a422cc725513473ae65faf9d4f6aa) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change session reads (`GET /api/auth/get-session`) to skip the database rate limiter. They run on every page load and reconnect, and the counter cost one Convex write each; a missing or forged session cookie still fails before any database read.

- [#248](https://github.com/lupinum-dev/better-convex/pull/248) [`bb6188a`](https://github.com/lupinum-dev/better-convex/commit/bb6188a146a2003631b5acfa612242b76517a0a8) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add `grantMcp(t, authId, scopes)` to `better-auth/test`: it gives a person a live MCP grant in `convex-test` and returns the principal that tools receive. It shares the user and session with `signInAs`, in either order.
  
  `signInAs` and `grantMcp` now refuse to run outside a test runner (`AUTH_TEST_RUNNER_REQUIRED` unless `VITEST` is set or `NODE_ENV` is `test`), so a wrapper deployed by mistake cannot create sessions or grants.

- [#224](https://github.com/lupinum-dev/better-convex/pull/224) [`c182783`](https://github.com/lupinum-dev/better-convex/commit/c1827834a263f27d872ee1f911928a6a6813c623) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add experimental guest sessions through Better Auth's anonymous plugin.

- [#256](https://github.com/lupinum-dev/better-convex/pull/256) [`ae71c68`](https://github.com/lupinum-dev/better-convex/commit/ae71c68c86d5a82d6f4c94d35af46362cfc0f25d) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix the auth transport defaults: server helpers set cache headers themselves, duplicate auth cookies are dropped, and the client IP header and OAuth admin routes are no longer exposed.
  
  - `serverConvex(event)` and `getConvexUser(event)` add `Vary: Cookie` and `Cache-Control: private, no-store` when they read the session cookie.
  - `convex.auth.trustedClientIpHeader` moves from the public to the server-only runtime config (`runtimeConfig.convex.trustedClientIpHeader`).
  - A production build with a loopback `convex.auth.origin` now logs a warning.
  - With the OAuth provider, `BCN_AUTH_PROXY_IP_SECRET` must be at least 32 characters whenever it is set, and it is required unless `SITE_URL` is a loopback origin. `NODE_ENV` no longer decides this.
  - `/oauth2/end-session/confirm` and the `/admin/oauth2` provisioning routes are now listed as disabled over HTTP. The provider only calls them from server code and never routed them, so this is defence in depth, not a behavior change.
  
  Migration: read the trusted client IP header from `useRuntimeConfig().convex` on the server if you read it from `public.convex.auth`, and set a `BCN_AUTH_PROXY_IP_SECRET` of at least 32 characters on every non-loopback deployment that uses the OAuth provider.

- [#228](https://github.com/lupinum-dev/better-convex/pull/228) [`4647e8c`](https://github.com/lupinum-dev/better-convex/commit/4647e8c7dc1e8b0d53ba63bce39149df7c8373db) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the test kit to fail when a mutation passes an optimistic update and keep cached query values and errors scoped to their client.

- [#314](https://github.com/lupinum-dev/better-convex/pull/314) [`4b67269`](https://github.com/lupinum-dev/better-convex/commit/4b67269e121d582dfe2ddcd632c9c1854ee5850e) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix `better-convex init` leaving `.env.local` readable by other local users after it adds the proxy secret. The file is now mode 600.

- [#197](https://github.com/lupinum-dev/better-convex/pull/197) [`7797ec6`](https://github.com/lupinum-dev/better-convex/commit/7797ec6d4b4e9d89256c26ffab5dcbf48856c99f) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix `better-convex init` setting `SITE_URL` only in Convex. It now also writes it to `.env.local` when the file has none, so `convex.auth.origin` matches on ports other than 3000. An existing value is kept and offered as the default.

- [#312](https://github.com/lupinum-dev/better-convex/pull/312) [`1a96a6a`](https://github.com/lupinum-dev/better-convex/commit/1a96a6a4eba9a68b546635bf06d748ff1f44dd0d) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix `organization.requireEmailVerificationOnInvitation: undefined` turning off the rule that an invitation needs a verified address. Only `false` turns it off.

- [#248](https://github.com/lupinum-dev/better-convex/pull/248) [`bb6188a`](https://github.com/lupinum-dev/better-convex/commit/bb6188a146a2003631b5acfa612242b76517a0a8) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix declaration emit for apps that export the functions of `jwksOperatorFunctions()`: `./better-auth/server` now exports `SigningKeyRotationMetadata`, the type they return.

- [#226](https://github.com/lupinum-dev/better-convex/pull/226) [`18ff1d4`](https://github.com/lupinum-dev/better-convex/commit/18ff1d4583e764224704d1d7c0a8d9b8d630d89b) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add experimental `keepAlive` to keep query subscriptions open for a while after the last component leaves, so going back shows data at once.

- [#311](https://github.com/lupinum-dev/better-convex/pull/311) [`b705b9c`](https://github.com/lupinum-dev/better-convex/commit/b705b9c256e26447502437910bad61c9d1018df0) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix a provider in `account.accountLinking.trustedProviders` linking to a user whose address nobody verified. The link now fails with `AUTH_LINK_UNVERIFIED_EMAIL` until the address is verified.

- [#248](https://github.com/lupinum-dev/better-convex/pull/248) [`bb6188a`](https://github.com/lupinum-dev/better-convex/commit/bb6188a146a2003631b5acfa612242b76517a0a8) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add `allowExpiredToken` to `auth.requireMcpPrincipal`: it skips only the access token's own expiry, so work a person approves after the agent's 10-minute token expired can still run. The session, client, resource and consent must still be live.

- [#248](https://github.com/lupinum-dev/better-convex/pull/248) [`bb6188a`](https://github.com/lupinum-dev/better-convex/commit/bb6188a146a2003631b5acfa612242b76517a0a8) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add `auth.mcpAuthorization(ctx)`: the MCP door's resource, issuer, scopes and token verifier from the `oauth.mcp` profile in one call.
  Pass `auth` to `createMcpServer` from `@lupinum/better-convex-agents/mcp`, or spread the result into the `handleMcpRequest` options.

- [#203](https://github.com/lupinum-dev/better-convex/pull/203) [`09f38bd`](https://github.com/lupinum-dev/better-convex/commit/09f38bd1f1883de046b3de8b4ffa25cb33a05fe5) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix the MCP Inspector example in "Connect ChatGPT and Claude" and in the packaged agent docs. Inspector requests `offline_access` by default, and the example client now allows it. Before, authorization failed with `invalid_scope`.

- [#196](https://github.com/lupinum-dev/better-convex/pull/196) [`588e512`](https://github.com/lupinum-dev/better-convex/commit/588e51272e3a3dae8f1ae4f6b8da22f2d8eb3fed) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix a missing Convex URL giving no hint. The build now warns, and the browser logs which environment variable to set, instead of only failing later with "plugin is not installed".

- [#265](https://github.com/lupinum-dev/better-convex/pull/265) [`555e89a`](https://github.com/lupinum-dev/better-convex/commit/555e89ac1ed0f8a669d7e04c8e2b6d6e7fec9296) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix server-rendered pages that answer 500 "Cannot find module .../convex/dist/esm/index.js" on Nuxt 4.6.0 and 4.6.1
  
  The module now adds `convex` to `build.transpile`, so Nitro no longer copies a broken import path into the server bundle. Remove any `nitro.externals` workaround you added for this.
  `@nuxt/kit` moves to 4.6.1.

- [#305](https://github.com/lupinum-dev/better-convex/pull/305) [`9ea1c89`](https://github.com/lupinum-dev/better-convex/commit/9ea1c890e23427e01a3380ab64d2879bdd357410) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix the OAuth operator accepting a query context, and refusing an MCP resource on the IPv6 loopback address `http://[::1]`.
  
  `auth.oauthOperator.createPublicClient` and `deleteClient` now take a mutation or action context, like `createHostClient` and `setClientDisabled`. A query context is a type error, and every operator call throws `AUTH_WRITE_REQUIRES_MUTATION_OR_ACTION` at entry when it gets one. Such calls already failed later at runtime.

- [#312](https://github.com/lupinum-dev/better-convex/pull/312) [`1a96a6a`](https://github.com/lupinum-dev/better-convex/commit/1a96a6a4eba9a68b546635bf06d748ff1f44dd0d) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix `/oauth2/public-client-prelogin` showing the name and contacts of any client to a visitor who holds the signed query of another client.
  
  Also refuse a `loginPage` or `consentPage` that contains a backslash, and run the authorize, token and revoke checks for a path with a trailing slash too.

- [#217](https://github.com/lupinum-dev/better-convex/pull/217) [`13dd5af`](https://github.com/lupinum-dev/better-convex/commit/13dd5afa5866e5854e837bbf18ec22ad78951992) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add `client.connect: 'on-demand'` and `useConvexActivation()` to start the browser runtime only when a page needs it.
  Public pages then load no Convex or Better Auth client and open no WebSocket. `activate()` starts it; the auth route middleware starts it for pages with `convexAuth` metadata.

- [#214](https://github.com/lupinum-dev/better-convex/pull/214) [`719f58c`](https://github.com/lupinum-dev/better-convex/commit/719f58cfdc6be87884e6f6aa487f46e08caa6926) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix upload and operation arguments being read after the wait for authentication.
  `upload()` args and context and every `op.query`, `op.mutation` and `op.action` call now copy their arguments when called, with the same rules as `mutate()`. Write state publishes `status` last, a form can no longer be submitted twice from a `pending` watcher, and a form cancelled during validation returns `CANCELLED`.

- [#248](https://github.com/lupinum-dev/better-convex/pull/248) [`bb6188a`](https://github.com/lupinum-dev/better-convex/commit/bb6188a146a2003631b5acfa612242b76517a0a8) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Remove `auth.mcp`: `auth.mcpAuthorization(ctx)` is the one source of the MCP resource, issuer and supported scopes.
  `auth.oauthOperator.createPublicClient` binds a client to the `oauth.mcp` resource when you leave out `resource`.
  
  Migration: spread `auth.mcpAuthorization(ctx)` into the `handleMcpRequest` options instead of `auth.mcp.resource()`, `auth.mcp.issuer()` and `auth.mcp.scopesSupported()`, and drop `resource: { identifier: auth.mcp.resource().href, … }` from `createPublicClient`.

- [#218](https://github.com/lupinum-dev/better-convex/pull/218) [`7e94263`](https://github.com/lupinum-dev/better-convex/commit/7e94263fb6a80d6c10f4773535ad3d3d4463453e) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix shared auth rules, OAuth redirect checks, environment values and proxy diagnostics.

- [#221](https://github.com/lupinum-dev/better-convex/pull/221) [`71d983d`](https://github.com/lupinum-dev/better-convex/commit/71d983df4abe75ee55f126d2d4c8ffd14c78d153) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add experimental `insertAtTop` and `optimisticallyUpdateValueInPaginatedQuery` for optimistic updates to paginated lists.

- [#275](https://github.com/lupinum-dev/better-convex/pull/275) [`99cbe1a`](https://github.com/lupinum-dev/better-convex/commit/99cbe1a32fafd8c4bdafa3874980075856e36293) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix rows loaded with `loadMore()` disappearing while a hydrated first page was still being split.

- [#311](https://github.com/lupinum-dev/better-convex/pull/311) [`b705b9c`](https://github.com/lupinum-dev/better-convex/commit/b705b9c256e26447502437910bad61c9d1018df0) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix a password reset, an address verification or an OIDC logout failing for a person with more than 128 sessions, which left every session alive.

- [#314](https://github.com/lupinum-dev/better-convex/pull/314) [`4b67269`](https://github.com/lupinum-dev/better-convex/commit/4b67269e121d582dfe2ddcd632c9c1854ee5850e) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change `defu` and `ohash` to exact versions, like the other runtime dependencies.

- [#312](https://github.com/lupinum-dev/better-convex/pull/312) [`1a96a6a`](https://github.com/lupinum-dev/better-convex/commit/1a96a6a4eba9a68b546635bf06d748ff1f44dd0d) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the auth proxy to refuse every Better Auth cookie without `HttpOnly` or with `SameSite=None`, not only the session cookie. A deletion cookie is checked only for `Secure`.
  
  The refusal of a query on a fixed metadata route now carries the code `BCN_AUTH_PROXY_METADATA_QUERY_REJECTED`.

- [#193](https://github.com/lupinum-dev/better-convex/pull/193) [`c453c58`](https://github.com/lupinum-dev/better-convex/commit/c453c58a8cae09cfc566d32b140665af3bbb50c3) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix a missing or too short `BCN_AUTH_PROXY_IP_SECRET` being reported as "Auth proxy could not reach the configured Convex auth server". The auth proxy now rejects with code `BCN_AUTH_PROXY_IP_SECRET_INVALID` before contacting Convex.

- [#206](https://github.com/lupinum-dev/better-convex/pull/206) [`81b2dd2`](https://github.com/lupinum-dev/better-convex/commit/81b2dd278902c36442f1ca6e5ebd3c03bd949ef2) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix `/api/auth/jwks` and the OAuth authorization-server metadata answering 403 in a browser. The proxy rejected every request that carried a cookie, but browsers attach cookies to every same-origin visit: the signed-in session, or a platform cookie such as Vercel's. These public routes now ignore cookies and never forward them. They still reject `Authorization`, `DPoP` and `Proxy-Authorization`.

- [#163](https://github.com/lupinum-dev/better-convex/pull/163) [`9d41154`](https://github.com/lupinum-dev/better-convex/commit/9d41154bb453e507ff2830708ed368531592beef) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add refs as individual query arguments: `useConvexQuery(api.projects.get, { projectId })` with `projectId` from `toRefs(props)` now type-checks, also in `useConvexPaginatedQuery`.

- [#243](https://github.com/lupinum-dev/better-convex/pull/243) [`8b29312`](https://github.com/lupinum-dev/better-convex/commit/8b29312ad11c3439be6af9b249fc4bdc6ba74cb1) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix `useConvexAuth().ready()` returning `'pending'` during a sign-in while `status` still showed the previous value. `ready()` now returns the same status as `useConvexAuth().status`.

- [#183](https://github.com/lupinum-dev/better-convex/pull/183) [`8f2a4a2`](https://github.com/lupinum-dev/better-convex/commit/8f2a4a2f33744b04b97e3a1b15c72e98a2355fcd) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix a loading flash when a component mounts a query that is already live elsewhere on the page.
  The query now starts with the result the client already holds, in the same render, instead of showing `pending` for one frame.

- [#186](https://github.com/lupinum-dev/better-convex/pull/186) [`d1a4f20`](https://github.com/lupinum-dev/better-convex/commit/d1a4f20b6bd78798ed0e6d06238b0ca44db972cd) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Remove `refresh()` from `useConvexQuery` and `useConvexPaginatedQuery`; it never re-ran a live query.
  
  Migration: Delete `refresh()` calls. Convex re-runs queries when their data changes. Use `loadMore()` to retry a failed later page.

- [#200](https://github.com/lupinum-dev/better-convex/pull/200) [`4cad9d8`](https://github.com/lupinum-dev/better-convex/commit/4cad9d8f58f3582d846d91c41c2316776cf51bda) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the paginated query's `reset()` to `restart()`; it restarts the list.
  
  Migration: Rename `reset(` to `restart(` on results of `useConvexPaginatedQuery`.

- [#190](https://github.com/lupinum-dev/better-convex/pull/190) [`fe86e5c`](https://github.com/lupinum-dev/better-convex/commit/fe86e5c7bbf8a0eaebf696a53bb1252c128c213c) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix `useConvexAuth()` reporting `status: 'error'` for a moment during a normal sign-out. A session the server ended is now reported as signed out once Better Auth confirms it; a session Better Auth still holds stays an authentication error.

- [#248](https://github.com/lupinum-dev/better-convex/pull/248) [`bb6188a`](https://github.com/lupinum-dev/better-convex/commit/bb6188a146a2003631b5acfa612242b76517a0a8) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix signed-in users losing their Convex auth when Better Auth extends their session.
  The token route now issues a token while it renews the session the request presented, and an SSR page or Nitro helper passes the renewed session cookie on to the browser, so the cookie keeps the stored expiry. A token response without a usable lifetime now signs the browser out instead of reusing the previous token.

- [#171](https://github.com/lupinum-dev/better-convex/pull/171) [`d84df98`](https://github.com/lupinum-dev/better-convex/commit/d84df9899bb4a2bfd7a71c09076f43095aa5806c) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix optimistic updates showing values that were never sent when a reactive object is passed to `mutate()`.

- [#184](https://github.com/lupinum-dev/better-convex/pull/184) [`55a90d6`](https://github.com/lupinum-dev/better-convex/commit/55a90d60cea9f3523b00f7593156ba75f102cc13) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix `await useConvexQuery()` and `useConvexPaginatedQuery()` on the first load of an `ssr: false` page.
  The query now starts at once and the await waits for its first result. Before, it returned at once with `status: 'idle'` and no data, because Nuxt reports `isHydrating` on that render too.

- [#217](https://github.com/lupinum-dev/better-convex/pull/217) [`13dd5af`](https://github.com/lupinum-dev/better-convex/commit/13dd5afa5866e5854e837bbf18ec22ad78951992) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add `auth.ssr` and the `convex: { ssrAuth }` route rule to render pages without the session.
  Such pages ignore session cookies on the server, call no token exchange, and get no `Vary: Cookie` or `private` header, so a shared cache or ISR can store them.

- [#270](https://github.com/lupinum-dev/better-convex/pull/270) [`65e0c48`](https://github.com/lupinum-dev/better-convex/commit/65e0c481964db3c18675c3120017de5733d9ea53) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix signed-in people being sent to the sign-in page when the token exchange fails for a moment
  
  A 429, a 5xx, a network error or a timeout from `/api/auth/convex/token` now renders the protected page with `useConvexAuth().status === 'error'` ("Authentication is temporarily unavailable") instead of redirecting, on the server, on hydration and on later navigation.
  The browser waits out the failure and recovers on its own.
  No session cookie, a 401 or 403 answer, or any other auth error still redirects as before.

- [#188](https://github.com/lupinum-dev/better-convex/pull/188) [`a6d9c5f`](https://github.com/lupinum-dev/better-convex/commit/a6d9c5fa34028f4f0d03be6cf7b192862125e32d) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix one Convex call per component during SSR when several components request the same query and arguments at the same time; they now share one call.

- [#269](https://github.com/lupinum-dev/better-convex/pull/269) [`ebfd233`](https://github.com/lupinum-dev/better-convex/commit/ebfd233ecaaf7bae665c148adf718f46bb1c6163) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix server rendering of a paginated first page that Convex marks `SplitRequired`
  
  The server splits the page once into two bounded pages and renders their rows instead of a `PAGINATION_SPLIT_REQUIRED` error.
  When a half still needs a split, the list renders as not fetched and the browser loads it.
  After hydration the rows stay on screen while the live list splits the page.
  After hydration, a `loadMore()` issued while the first page splits no longer drifts: if live inserts moved the first page's boundary, the page loaded from the server cursor is dropped when the split finishes, so rows are neither duplicated nor skipped.

- [#269](https://github.com/lupinum-dev/better-convex/pull/269) [`ebfd233`](https://github.com/lupinum-dev/better-convex/commit/ebfd233ecaaf7bae665c148adf718f46bb1c6163) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix a query that a layout and its page both use calling Convex again during one server render
  
  The page reads the layout's result, so the payload matches the rendered HTML and the layout's status no longer turns `pending`.

- [#189](https://github.com/lupinum-dev/better-convex/pull/189) [`4496521`](https://github.com/lupinum-dev/better-convex/commit/4496521a88f1939cd791c259dc9e0bad598877ec) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix the signed-in user's Convex token appearing in the SSR page payload. The server keeps it for its own queries; the browser already fetched its own token.

- [#248](https://github.com/lupinum-dev/better-convex/pull/248) [`bb6188a`](https://github.com/lupinum-dev/better-convex/commit/bb6188a146a2003631b5acfa612242b76517a0a8) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change `createBetterConvexTestAuth` from `better-auth/test` to refuse to run outside a test runner (`AUTH_TEST_RUNNER_REQUIRED` unless `VITEST` is set or `NODE_ENV` is `test`), like `signInAs` and `grantMcp`. Before, a local development backend on `localhost` passed its loopback check and installed Better Auth's test helpers.
  
  Tests: this change can make a wrong app test fail, for example a script that calls `createBetterConvexTestAuth` outside Vitest. Run it under your test runner. A change to a test entry that only makes a wrong test fail ships in a normal release with a line like this one.

- [#248](https://github.com/lupinum-dev/better-convex/pull/248) [`bb6188a`](https://github.com/lupinum-dev/better-convex/commit/bb6188a146a2003631b5acfa612242b76517a0a8) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix the `better-auth/test` helpers after a revoke or an expiry. `grantMcp` gives
  a consent it makes again a fresh ID, so a principal from before the revoke stays
  refused, as after a real reconnect. `signInAs` no longer reuses an expired
  session; it signs in with a fresh one.

- [#207](https://github.com/lupinum-dev/better-convex/pull/207) [`f5c0753`](https://github.com/lupinum-dev/better-convex/commit/f5c0753bc5c354f536055b5c920cdcf1163d131d) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix signed-in users with a fast system clock losing Convex auth. When the browser's clock ran about 15 minutes or more ahead, every fresh session token looked expired, so the page dropped from signed in to an auth error after hydration and its queries failed. A fetched token is now judged by its own lifetime (`exp` minus `iat`); Convex already corrects for clock differences.

- [#270](https://github.com/lupinum-dev/better-convex/pull/270) [`65e0c48`](https://github.com/lupinum-dev/better-convex/commit/65e0c481964db3c18675c3120017de5733d9ea53) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix signed-in clients being sent to the sign-in page by the `/convex/token` rate limit
  
  The auth rate limit now drains steadily (a leaky bucket with the same long-run rate per rule), so steady traffic below the limit is never refused. A full burst of `max` is admitted at once, then one request every `window / max`.
  The browser no longer treats a 429 from the token exchange as a sign-out: it waits for Retry-After, with exponential backoff and jitter, while the session is still valid.
  Retries after other transient token failures now back off instead of repeating at once.

- [#312](https://github.com/lupinum-dev/better-convex/pull/312) [`1a96a6a`](https://github.com/lupinum-dev/better-convex/commit/1a96a6a4eba9a68b546635bf06d748ff1f44dd0d) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix turning on two-factor leaving the person's other sessions signed in. A session that signed in with a stolen password before then never had to pass the second factor.

- [#194](https://github.com/lupinum-dev/better-convex/pull/194) [`03a4279`](https://github.com/lupinum-dev/better-convex/commit/03a4279c6c51f6861d8f6ca929a0ca3b2f6f22cf) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix the Convex client skipping its proactive token refresh. Two session tokens minted in the same second were identical, and Convex schedules a refresh only after it receives a new token, so the first update after the token expired needed a reconnect. Each token now has a unique `jti`.
  
  The client now keeps its first confirmed token until the scheduled refresh (Convex `initialAuthTokenReuse`). Before, it fetched a second token right after connecting, which cost one more token request per page load and re-ran every authenticated query.

- [#271](https://github.com/lupinum-dev/better-convex/pull/271) [`696b338`](https://github.com/lupinum-dev/better-convex/commit/696b3380de0d63179a101789bcdbffe020697122) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix email codes being mailed when nothing can use them
  
  A `forget-password` code is mailed only when `emailAndPassword.passwordReset` is `true`, and an `email-verification` code only to an address that is not verified yet. Before, anyone could make the app mail such codes to any existing user. The request still answers with success, so it does not show whether an account exists.

- [#182](https://github.com/lupinum-dev/better-convex/pull/182) [`572cc15`](https://github.com/lupinum-dev/better-convex/commit/572cc15a825f67e81bed645d766a3e107a222d35) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change `mutate()` and `run()` to accept a ref for each argument, like query arguments.
  The call reads the ref's value once, when you call it, and sends that value.

- [#257](https://github.com/lupinum-dev/better-convex/pull/257) [`f10f4b2`](https://github.com/lupinum-dev/better-convex/commit/f10f4b2861266df2a65173e4167773f51686c4a9) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the dependencies to convex-helpers 0.1.120, ohash 2.0.12 and the MCP SDK 2.3.1

- [#212](https://github.com/lupinum-dev/better-convex/pull/212) [`4e33b64`](https://github.com/lupinum-dev/better-convex/commit/4e33b64edfa7f7c10a05a6b80fe0efc204342c10) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change `upload()` to take one options object: `upload(file, { args, context })`.
  
  Migration: replace `upload(file, args, { context })` with `upload(file, { args, context })`, and `upload(file, {}, { context })` with `upload(file, { context })`.

- [#271](https://github.com/lupinum-dev/better-convex/pull/271) [`696b338`](https://github.com/lupinum-dev/better-convex/commit/696b3380de0d63179a101789bcdbffe020697122) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix email-code sign-in failing with a 500 for everyone once more than 128 expired codes exist
  
  Anyone could cause this without an account by asking for 129 codes, and it stayed until an operator deleted rows. Better Auth no longer deletes expired rows during a request (`verification.disableCleanup`). The auth component deletes each code, link and OAuth state at its expiry with a new scheduled function, `expireVerification`, which also deletes older expired rows in batches of 128, so a blocked deployment recovers after the upgrade.
  Using a code no longer fails when one address has more than 128 codes.
  Migration: with a local auth component, export `expireVerification` from `convex/betterAuth/adapter.ts`. The schema and its indexes do not change.

- [#337](https://github.com/lupinum-dev/better-convex/pull/337) [`f75decc`](https://github.com/lupinum-dev/better-convex/commit/f75deccfd3484a28b10ecc37a2d118964c48a247) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix every Convex composable failing with "plugin is not installed" in `nuxt dev` when the module comes from npm.
  
  Vite loaded two copies of the Vue package in the browser. The module now keeps it out of Vite's dependency pre-bundling.
  The error now also names a second copy of the package as a possible cause.
- Updated dependencies [[`5b43a1f`](https://github.com/lupinum-dev/better-convex/commit/5b43a1ffec2337476b1f287a4a8732ea6cb5e342), [`78e1272`](https://github.com/lupinum-dev/better-convex/commit/78e1272e994079386cb8800c289ed1af0ef01149), [`a13f74b`](https://github.com/lupinum-dev/better-convex/commit/a13f74b7ff5d0991800e49dd652bc31a8e3a6021), [`17a785a`](https://github.com/lupinum-dev/better-convex/commit/17a785a5826a538208dd836b578cd69632f2de45), [`65e0c48`](https://github.com/lupinum-dev/better-convex/commit/65e0c481964db3c18675c3120017de5733d9ea53), [`7ade54f`](https://github.com/lupinum-dev/better-convex/commit/7ade54f8cde931056fe983c9d536c7619a91cfd1), [`6486f8e`](https://github.com/lupinum-dev/better-convex/commit/6486f8eff2e6fa84046cb6c902e346523e76b97e), [`27e68f7`](https://github.com/lupinum-dev/better-convex/commit/27e68f7f5f02605b14bc89071ea8394940bbdbe5), [`996bede`](https://github.com/lupinum-dev/better-convex/commit/996bede786ceff83782bbe016760b887b0810b18), [`4bfa2d1`](https://github.com/lupinum-dev/better-convex/commit/4bfa2d1cb897fbeedb54bd4a67f7c03f8ddc2c72), [`9d41154`](https://github.com/lupinum-dev/better-convex/commit/9d41154bb453e507ff2830708ed368531592beef), [`6486f8e`](https://github.com/lupinum-dev/better-convex/commit/6486f8eff2e6fa84046cb6c902e346523e76b97e), [`0a2e17d`](https://github.com/lupinum-dev/better-convex/commit/0a2e17d37a95c1199bb765bf4638390d56b51598), [`5e87683`](https://github.com/lupinum-dev/better-convex/commit/5e87683d5006a6567c4fd0da8584127951dbccee), [`ae71c68`](https://github.com/lupinum-dev/better-convex/commit/ae71c68c86d5a82d6f4c94d35af46362cfc0f25d), [`4647e8c`](https://github.com/lupinum-dev/better-convex/commit/4647e8c7dc1e8b0d53ba63bce39149df7c8373db), [`4b67269`](https://github.com/lupinum-dev/better-convex/commit/4b67269e121d582dfe2ddcd632c9c1854ee5850e), [`1a96a6a`](https://github.com/lupinum-dev/better-convex/commit/1a96a6a4eba9a68b546635bf06d748ff1f44dd0d), [`18ff1d4`](https://github.com/lupinum-dev/better-convex/commit/18ff1d4583e764224704d1d7c0a8d9b8d630d89b), [`b705b9c`](https://github.com/lupinum-dev/better-convex/commit/b705b9c256e26447502437910bad61c9d1018df0), [`bb6188a`](https://github.com/lupinum-dev/better-convex/commit/bb6188a146a2003631b5acfa612242b76517a0a8), [`09f38bd`](https://github.com/lupinum-dev/better-convex/commit/09f38bd1f1883de046b3de8b4ffa25cb33a05fe5), [`555e89a`](https://github.com/lupinum-dev/better-convex/commit/555e89ac1ed0f8a669d7e04c8e2b6d6e7fec9296), [`555e89a`](https://github.com/lupinum-dev/better-convex/commit/555e89ac1ed0f8a669d7e04c8e2b6d6e7fec9296), [`9ea1c89`](https://github.com/lupinum-dev/better-convex/commit/9ea1c890e23427e01a3380ab64d2879bdd357410), [`1a96a6a`](https://github.com/lupinum-dev/better-convex/commit/1a96a6a4eba9a68b546635bf06d748ff1f44dd0d), [`719f58c`](https://github.com/lupinum-dev/better-convex/commit/719f58cfdc6be87884e6f6aa487f46e08caa6926), [`bb6188a`](https://github.com/lupinum-dev/better-convex/commit/bb6188a146a2003631b5acfa612242b76517a0a8), [`7e94263`](https://github.com/lupinum-dev/better-convex/commit/7e94263fb6a80d6c10f4773535ad3d3d4463453e), [`211fbdc`](https://github.com/lupinum-dev/better-convex/commit/211fbdc80267cfe12c9214672af1530961eb73df), [`71d983d`](https://github.com/lupinum-dev/better-convex/commit/71d983df4abe75ee55f126d2d4c8ffd14c78d153), [`99cbe1a`](https://github.com/lupinum-dev/better-convex/commit/99cbe1a32fafd8c4bdafa3874980075856e36293), [`b705b9c`](https://github.com/lupinum-dev/better-convex/commit/b705b9c256e26447502437910bad61c9d1018df0), [`4b67269`](https://github.com/lupinum-dev/better-convex/commit/4b67269e121d582dfe2ddcd632c9c1854ee5850e), [`1a96a6a`](https://github.com/lupinum-dev/better-convex/commit/1a96a6a4eba9a68b546635bf06d748ff1f44dd0d), [`9d41154`](https://github.com/lupinum-dev/better-convex/commit/9d41154bb453e507ff2830708ed368531592beef), [`8f2a4a2`](https://github.com/lupinum-dev/better-convex/commit/8f2a4a2f33744b04b97e3a1b15c72e98a2355fcd), [`d1a4f20`](https://github.com/lupinum-dev/better-convex/commit/d1a4f20b6bd78798ed0e6d06238b0ca44db972cd), [`4cad9d8`](https://github.com/lupinum-dev/better-convex/commit/4cad9d8f58f3582d846d91c41c2316776cf51bda), [`43237a6`](https://github.com/lupinum-dev/better-convex/commit/43237a6443d3abc81ade8ef6093f6e39e70ae12f), [`d84df98`](https://github.com/lupinum-dev/better-convex/commit/d84df9899bb4a2bfd7a71c09076f43095aa5806c), [`55a90d6`](https://github.com/lupinum-dev/better-convex/commit/55a90d60cea9f3523b00f7593156ba75f102cc13), [`ebfd233`](https://github.com/lupinum-dev/better-convex/commit/ebfd233ecaaf7bae665c148adf718f46bb1c6163), [`73df34d`](https://github.com/lupinum-dev/better-convex/commit/73df34d74442797b31e85e17e7df62381b0a2a4b), [`1a96a6a`](https://github.com/lupinum-dev/better-convex/commit/1a96a6a4eba9a68b546635bf06d748ff1f44dd0d), [`03a4279`](https://github.com/lupinum-dev/better-convex/commit/03a4279c6c51f6861d8f6ca929a0ca3b2f6f22cf), [`572cc15`](https://github.com/lupinum-dev/better-convex/commit/572cc15a825f67e81bed645d766a3e107a222d35), [`f10f4b2`](https://github.com/lupinum-dev/better-convex/commit/f10f4b2861266df2a65173e4167773f51686c4a9), [`4e33b64`](https://github.com/lupinum-dev/better-convex/commit/4e33b64edfa7f7c10a05a6b80fe0efc204342c10), [`555e89a`](https://github.com/lupinum-dev/better-convex/commit/555e89ac1ed0f8a669d7e04c8e2b6d6e7fec9296), [`1b164ac`](https://github.com/lupinum-dev/better-convex/commit/1b164acacad4ddcc03cbbb9bc9431c9f2a3425b9), [`f75decc`](https://github.com/lupinum-dev/better-convex/commit/f75deccfd3484a28b10ecc37a2d118964c48a247)]:
  - @lupinum/better-convex-vue@1.0.0

## 1.0.0-rc.10

### Minor Changes

- [#338](https://github.com/lupinum-dev/better-convex/pull/338) [`cd57aed`](https://github.com/lupinum-dev/better-convex/commit/cd57aed86a10623cca7d42f8220ed2bfc8ca2a0d) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the command from `better-convex` to `better-convex-nuxt`, and add `better-convex-nuxt dev`, which runs Convex and Nuxt together.
  
  `dev` starts a local backend without an account when `.env.local` selects no deployment, and passes the deployment URL to Nuxt.
  `init` is now `auth init`, and it no longer adds the unused `organization()` plugin to the auth schema.
  `convex dashboard` now runs through the command.
  Migration: in `package.json` scripts and CI, replace `better-convex convex` with `better-convex-nuxt convex` and `better-convex init` with `better-convex-nuxt auth init`.

### Patch Changes

- [#339](https://github.com/lupinum-dev/better-convex/pull/339) [`6859314`](https://github.com/lupinum-dev/better-convex/commit/6859314cc40cde9bf8f109ce14b0587562836581) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change `better-convex-nuxt auth init` to keep the auth files when every one of them already exists, instead of stopping.
  
  A rerun after you edited `convex/auth.ts`, or a run in a starter that ships its own auth files, now continues with the schema check, the secrets and the signing key. When some auth files are missing and others differ from their templates, it still stops without changes.

- [#337](https://github.com/lupinum-dev/better-convex/pull/337) [`f75decc`](https://github.com/lupinum-dev/better-convex/commit/f75deccfd3484a28b10ecc37a2d118964c48a247) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix every Convex composable failing with "plugin is not installed" in `nuxt dev` when the module comes from npm.
  
  Vite loaded two copies of the Vue package in the browser. The module now keeps it out of Vite's dependency pre-bundling.
  The error now also names a second copy of the package as a possible cause.
- Updated dependencies [[`f75decc`](https://github.com/lupinum-dev/better-convex/commit/f75deccfd3484a28b10ecc37a2d118964c48a247)]:
  - @lupinum/better-convex-vue@1.0.0-rc.10

## 1.0.0-rc.9

### Patch Changes

- [#329](https://github.com/lupinum-dev/better-convex/pull/329) [`27e68f7`](https://github.com/lupinum-dev/better-convex/commit/27e68f7f5f02605b14bc89071ea8394940bbdbe5) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the Better Auth peers to 1.7.16, the security release of 2026-11-03
  
  Better Auth 1.7.16 fixes 12 advisories, among them revoked sessions that stayed valid with the cookie cache, OAuth sign-in that read a string `email_verified` as verified, and email-change and verification links that worked for another account. See https://better-auth.com/blog/security-release-2026-11-03.
  
  Migration: install `better-auth`, `@better-auth/core` and `@better-auth/oauth-provider` at exactly `1.7.16`. With pnpm's 24-hour quarantine, add those exact versions to `minimumReleaseAgeExclude` until 2026-11-05, or install after that date.
  
  The module now depends on `@nuxt/kit` 4.6.4 and `jose` 6.2.15, and is tested on Nuxt 4.6.4 (with nitropack 2.13.6, which fixes Nuxt and Nitro advisories).
- Updated dependencies [[`27e68f7`](https://github.com/lupinum-dev/better-convex/commit/27e68f7f5f02605b14bc89071ea8394940bbdbe5)]:
  - @lupinum/better-convex-vue@1.0.0-rc.9

## 1.0.0-rc.8

### Patch Changes

- [#325](https://github.com/lupinum-dev/better-convex/pull/325) [`6486f8e`](https://github.com/lupinum-dev/better-convex/commit/6486f8eff2e6fa84046cb6c902e346523e76b97e) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the Better Auth peers to 1.7.12 (stricter JWT key checks, RFC 6265bis cookies, OAuth client errors, safer password reset)
  
  Migration: install `better-auth`, `@better-auth/core` and `@better-auth/oauth-provider` at exactly `1.7.12`.
  
  Local auth components: regenerate the schema. `id` is now sortable, and with `oauthProvider()` the `oauthConsent` table gains a `clientId_userId_id` index. Better Auth 1.7.12 looks up OAuth consent by `id`; an old schema makes that lookup fail.
  
  A profile that wires `oauthProvider` itself: add `/oauth2/client/rotate-keys` (new in 1.7.12) to `disabledPaths`. Without it, the factory refuses to start with `AUTH_OAUTH_CONFIG_INVALID`.
  
  The token endpoint now answers a wrong client secret with `401 invalid_client` before it reads the authorization code, so the code is not spent; it still mints nothing and stays single-use. A wrong PKCE verifier is now `invalid_grant` (RFC 7636), not `invalid_request`.
  
  MCP access tokens are now checked with `jose` and the keys from the auth component. Better Auth 1.7.12's own verifier uses a timer, and Convex queries and mutations do not allow timers.
- Updated dependencies [[`6486f8e`](https://github.com/lupinum-dev/better-convex/commit/6486f8eff2e6fa84046cb6c902e346523e76b97e), [`6486f8e`](https://github.com/lupinum-dev/better-convex/commit/6486f8eff2e6fa84046cb6c902e346523e76b97e)]:
  - @lupinum/better-convex-vue@1.0.0-rc.8

## 1.0.0-rc.7

### Minor Changes

- [#304](https://github.com/lupinum-dev/better-convex/pull/304) [`4bfa2d1`](https://github.com/lupinum-dev/better-convex/commit/4bfa2d1cb897fbeedb54bd4a67f7c03f8ddc2c72) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add `blockedBy: 'server'` for a query that the server render did not load, so templates can show a skeleton instead of an empty result.
  
  With `server: false`, or without a Convex URL or Convex session token on the server, the server render and hydration report `status: 'idle'` with `blockedBy: 'server'`; before, they reported `blockedBy: null`. The value becomes `null` when the browser starts the query.
  The docs add a "Prefill a form from a query" recipe and show the last value with a notice after a live query error.
  Migration: an exhaustive `switch` on `blockedBy` (`ConvexQueryBlockedBy`) must handle `'server'`.

- [#296](https://github.com/lupinum-dev/better-convex/pull/296) [`c1ced1c`](https://github.com/lupinum-dev/better-convex/commit/c1ced1ca1cdbfaee08a6f7d9c040a95efea158c4) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add the `oidc` option to `createBetterConvexAuth` to sign in through your company's OpenID Connect identity provider, such as Keycloak.
  
  A user who signs in through the identity provider, or links it, then signs in only through it.
  App sessions end through back-channel logout, and at the next Convex or MCP token when the provider refuses the refresh token.
  `oidc.onSignIn` receives the verified ID-token claims at each sign-in, for roles and access checks; `oidc.scopes` adds scopes such as `offline_access`.
  Add `auth.getOidcAccessToken(ctx)` for Convex actions that call your own services with the user's access token.
  Add `jose` as a dependency.

### Patch Changes

- [#300](https://github.com/lupinum-dev/better-convex/pull/300) [`78e1272`](https://github.com/lupinum-dev/better-convex/commit/78e1272e994079386cb8800c289ed1af0ef01149) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix auth failures being handled differently on the server and in the browser, and a setup error being shown as an outage.
  
  One rule now applies everywhere: 401 and 403 end the session; no answer, a timeout, 408, 429 and 5xx keep it and retry (`AUTH_UNAVAILABLE`); any other answer, such as a redirect, a 404 or a token without `sub`, is the new setup error `AUTH_MISCONFIGURED`, and the route middleware redirects.
  A temporary failure during a session-changing call such as `updateUser()` keeps the session and rejects the call with `AUTH_UNAVAILABLE`.
  A temporary failure of the first session read in the browser now retries on its own with backoff, and a page the server rendered anonymous stays anonymous.
  `useConvexAuth().error.code` is now set (for example `AUTH_UNAVAILABLE` or `SITE_URL_MISSING`); check the code instead of the message.

- [#314](https://github.com/lupinum-dev/better-convex/pull/314) [`4b67269`](https://github.com/lupinum-dev/better-convex/commit/4b67269e121d582dfe2ddcd632c9c1854ee5850e) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix `better-convex init` leaving `.env.local` readable by other local users after it adds the proxy secret. The file is now mode 600.

- [#312](https://github.com/lupinum-dev/better-convex/pull/312) [`1a96a6a`](https://github.com/lupinum-dev/better-convex/commit/1a96a6a4eba9a68b546635bf06d748ff1f44dd0d) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix `organization.requireEmailVerificationOnInvitation: undefined` turning off the rule that an invitation needs a verified address. Only `false` turns it off.

- [#311](https://github.com/lupinum-dev/better-convex/pull/311) [`b705b9c`](https://github.com/lupinum-dev/better-convex/commit/b705b9c256e26447502437910bad61c9d1018df0) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix a provider in `account.accountLinking.trustedProviders` linking to a user whose address nobody verified. The link now fails with `AUTH_LINK_UNVERIFIED_EMAIL` until the address is verified.

- [#305](https://github.com/lupinum-dev/better-convex/pull/305) [`9ea1c89`](https://github.com/lupinum-dev/better-convex/commit/9ea1c890e23427e01a3380ab64d2879bdd357410) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix the OAuth operator accepting a query context, and refusing an MCP resource on the IPv6 loopback address `http://[::1]`.
  
  `auth.oauthOperator.createPublicClient` and `deleteClient` now take a mutation or action context, like `createHostClient` and `setClientDisabled`. A query context is a type error, and every operator call throws `AUTH_WRITE_REQUIRES_MUTATION_OR_ACTION` at entry when it gets one. Such calls already failed later at runtime.

- [#312](https://github.com/lupinum-dev/better-convex/pull/312) [`1a96a6a`](https://github.com/lupinum-dev/better-convex/commit/1a96a6a4eba9a68b546635bf06d748ff1f44dd0d) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix `/oauth2/public-client-prelogin` showing the name and contacts of any client to a visitor who holds the signed query of another client.
  
  Also refuse a `loginPage` or `consentPage` that contains a backslash, and run the authorize, token and revoke checks for a path with a trailing slash too.

- [#311](https://github.com/lupinum-dev/better-convex/pull/311) [`b705b9c`](https://github.com/lupinum-dev/better-convex/commit/b705b9c256e26447502437910bad61c9d1018df0) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix a password reset, an address verification or an OIDC logout failing for a person with more than 128 sessions, which left every session alive.

- [#314](https://github.com/lupinum-dev/better-convex/pull/314) [`4b67269`](https://github.com/lupinum-dev/better-convex/commit/4b67269e121d582dfe2ddcd632c9c1854ee5850e) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change `defu` and `ohash` to exact versions, like the other runtime dependencies.

- [#312](https://github.com/lupinum-dev/better-convex/pull/312) [`1a96a6a`](https://github.com/lupinum-dev/better-convex/commit/1a96a6a4eba9a68b546635bf06d748ff1f44dd0d) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the auth proxy to refuse every Better Auth cookie without `HttpOnly` or with `SameSite=None`, not only the session cookie. A deletion cookie is checked only for `Secure`.
  
  The refusal of a query on a fixed metadata route now carries the code `BCN_AUTH_PROXY_METADATA_QUERY_REJECTED`.

- [#312](https://github.com/lupinum-dev/better-convex/pull/312) [`1a96a6a`](https://github.com/lupinum-dev/better-convex/commit/1a96a6a4eba9a68b546635bf06d748ff1f44dd0d) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix turning on two-factor leaving the person's other sessions signed in. A session that signed in with a stolen password before then never had to pass the second factor.
- Updated dependencies [[`78e1272`](https://github.com/lupinum-dev/better-convex/commit/78e1272e994079386cb8800c289ed1af0ef01149), [`4bfa2d1`](https://github.com/lupinum-dev/better-convex/commit/4bfa2d1cb897fbeedb54bd4a67f7c03f8ddc2c72), [`4b67269`](https://github.com/lupinum-dev/better-convex/commit/4b67269e121d582dfe2ddcd632c9c1854ee5850e), [`1a96a6a`](https://github.com/lupinum-dev/better-convex/commit/1a96a6a4eba9a68b546635bf06d748ff1f44dd0d), [`b705b9c`](https://github.com/lupinum-dev/better-convex/commit/b705b9c256e26447502437910bad61c9d1018df0), [`9ea1c89`](https://github.com/lupinum-dev/better-convex/commit/9ea1c890e23427e01a3380ab64d2879bdd357410), [`1a96a6a`](https://github.com/lupinum-dev/better-convex/commit/1a96a6a4eba9a68b546635bf06d748ff1f44dd0d), [`b705b9c`](https://github.com/lupinum-dev/better-convex/commit/b705b9c256e26447502437910bad61c9d1018df0), [`4b67269`](https://github.com/lupinum-dev/better-convex/commit/4b67269e121d582dfe2ddcd632c9c1854ee5850e), [`1a96a6a`](https://github.com/lupinum-dev/better-convex/commit/1a96a6a4eba9a68b546635bf06d748ff1f44dd0d), [`1a96a6a`](https://github.com/lupinum-dev/better-convex/commit/1a96a6a4eba9a68b546635bf06d748ff1f44dd0d)]:
  - @lupinum/better-convex-vue@1.0.0-rc.7

## 1.0.0-rc.6

### Patch Changes

- [#275](https://github.com/lupinum-dev/better-convex/pull/275) [`99cbe1a`](https://github.com/lupinum-dev/better-convex/commit/99cbe1a32fafd8c4bdafa3874980075856e36293) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix a person being sent to the sign-in page when the first session read in the browser fails for a moment
  
  When the server could not tell who the person is and the browser's first session read then fails with a 5xx, a timeout or a network error, the browser now reports `AUTH_UNAVAILABLE` ("Authentication is temporarily unavailable"), so the route middleware leaves the page alone. A 401 still counts as signed out.

- [#275](https://github.com/lupinum-dev/better-convex/pull/275) [`99cbe1a`](https://github.com/lupinum-dev/better-convex/commit/99cbe1a32fafd8c4bdafa3874980075856e36293) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix email-code and auth rate limits that refused too much
  
  Count email-code requests per address and code purpose, so verification requests for a verified address no longer block sign-in codes.
  Fix the leaky-bucket limit so a client that waits exactly `retryAfter` seconds is admitted, also when the window does not divide evenly by `max`.

- [#275](https://github.com/lupinum-dev/better-convex/pull/275) [`99cbe1a`](https://github.com/lupinum-dev/better-convex/commit/99cbe1a32fafd8c4bdafa3874980075856e36293) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix rows loaded with `loadMore()` disappearing while a hydrated first page was still being split.
- Updated dependencies [[`99cbe1a`](https://github.com/lupinum-dev/better-convex/commit/99cbe1a32fafd8c4bdafa3874980075856e36293)]:
  - @lupinum/better-convex-vue@1.0.0-rc.6

## 1.0.0-rc.5

### Patch Changes

- [#270](https://github.com/lupinum-dev/better-convex/pull/270) [`65e0c48`](https://github.com/lupinum-dev/better-convex/commit/65e0c481964db3c18675c3120017de5733d9ea53) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix a signed-in, server-rendered page showing the person as signed out when the first session read in the browser fails temporarily
  
  A 5xx, timeout or network error on that read keeps the server-rendered session; a 401 still signs out.

- [#270](https://github.com/lupinum-dev/better-convex/pull/270) [`65e0c48`](https://github.com/lupinum-dev/better-convex/commit/65e0c481964db3c18675c3120017de5733d9ea53) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix signed-in people being shown as signed out when the token exchange fails for a moment
  
  A 429, a 5xx, a network error or a timeout from `/api/auth/convex/token` no longer ends in a sign-out: the browser waits and asks again (1 s up to 30 s, with jitter) for at least 30 seconds, and at a scheduled refresh for as long as the current token still works.
  After that it reports `AUTH_UNAVAILABLE` ("Authentication is temporarily unavailable") instead of "Convex rejected the authentication token".
  Convex now refreshes Better Auth tokens 60 seconds before they expire, and its 10-second confirmation deadline starts only after a token is fetched.
  Add the optional `tokenRefreshLeewaySeconds` to `BetterConvexAuthAdapter` for the same choice in a custom adapter.

- [#270](https://github.com/lupinum-dev/better-convex/pull/270) [`65e0c48`](https://github.com/lupinum-dev/better-convex/commit/65e0c481964db3c18675c3120017de5733d9ea53) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix the browser retrying the token exchange on every focus and tab event after an auth outage
  
  When authentication is reported temporarily unavailable, the browser now tries again on its own, after 2 s and then up to 60 s apart (never sooner than Retry-After), until it gets a token.
  Better Auth's re-reads of the unchanged session (window focus, reconnect, other tabs) no longer start another full token attempt in every tab; a changed session still applies at once.

- [#271](https://github.com/lupinum-dev/better-convex/pull/271) [`696b338`](https://github.com/lupinum-dev/better-convex/commit/696b3380de0d63179a101789bcdbffe020697122) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix deleting a user with 128 or more sessions failing with `AUTH_BULK_OPERATION_LIMIT_EXCEEDED`
  
  A user with more than 64 sessions is now deleted without its sessions. They stop working at once, because every session check reads the user, and the scheduled `expireSession` function deletes them right after, 128 per run. Session `onDelete` triggers do not run for those sessions, as for expired ones.

- [#271](https://github.com/lupinum-dev/better-convex/pull/271) [`696b338`](https://github.com/lupinum-dev/better-convex/commit/696b3380de0d63179a101789bcdbffe020697122) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add a limit per email address for email codes, so requests from many IP addresses cannot flood one inbox
  
  Each address gets the same limit as each client IP (`emailOTP.rateLimit`, three per minute by default), counted across `/email-otp/send-verification-otp` and the code-based password reset routes. A blocked request returns `429` with `X-Retry-After`. The counter stores a hash of the address.

- [#271](https://github.com/lupinum-dev/better-convex/pull/271) [`696b338`](https://github.com/lupinum-dev/better-convex/commit/696b3380de0d63179a101789bcdbffe020697122) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix creating a session or verification row that expires more than 5 years ahead
  
  Convex refuses to schedule a job that far ahead, so the write failed. The expiry job now runs within a year and schedules itself again until the row expires.

- [#270](https://github.com/lupinum-dev/better-convex/pull/270) [`65e0c48`](https://github.com/lupinum-dev/better-convex/commit/65e0c481964db3c18675c3120017de5733d9ea53) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix signed-in people being sent to the sign-in page when the token exchange fails for a moment
  
  A 429, a 5xx, a network error or a timeout from `/api/auth/convex/token` now renders the protected page with `useConvexAuth().status === 'error'` ("Authentication is temporarily unavailable") instead of redirecting, on the server, on hydration and on later navigation.
  The browser waits out the failure and recovers on its own.
  No session cookie, a 401 or 403 answer, or any other auth error still redirects as before.

- [#269](https://github.com/lupinum-dev/better-convex/pull/269) [`ebfd233`](https://github.com/lupinum-dev/better-convex/commit/ebfd233ecaaf7bae665c148adf718f46bb1c6163) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix server rendering of a paginated first page that Convex marks `SplitRequired`
  
  The server splits the page once into two bounded pages and renders their rows instead of a `PAGINATION_SPLIT_REQUIRED` error.
  When a half still needs a split, the list renders as not fetched and the browser loads it.
  After hydration the rows stay on screen while the live list splits the page.
  After hydration, a `loadMore()` issued while the first page splits no longer drifts: if live inserts moved the first page's boundary, the page loaded from the server cursor is dropped when the split finishes, so rows are neither duplicated nor skipped.

- [#269](https://github.com/lupinum-dev/better-convex/pull/269) [`ebfd233`](https://github.com/lupinum-dev/better-convex/commit/ebfd233ecaaf7bae665c148adf718f46bb1c6163) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix a query that a layout and its page both use calling Convex again during one server render
  
  The page reads the layout's result, so the payload matches the rendered HTML and the layout's status no longer turns `pending`.

- [#270](https://github.com/lupinum-dev/better-convex/pull/270) [`65e0c48`](https://github.com/lupinum-dev/better-convex/commit/65e0c481964db3c18675c3120017de5733d9ea53) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix signed-in clients being sent to the sign-in page by the `/convex/token` rate limit
  
  The auth rate limit now drains steadily (a leaky bucket with the same long-run rate per rule), so steady traffic below the limit is never refused. A full burst of `max` is admitted at once, then one request every `window / max`.
  The browser no longer treats a 429 from the token exchange as a sign-out: it waits for Retry-After, with exponential backoff and jitter, while the session is still valid.
  Retries after other transient token failures now back off instead of repeating at once.

- [#271](https://github.com/lupinum-dev/better-convex/pull/271) [`696b338`](https://github.com/lupinum-dev/better-convex/commit/696b3380de0d63179a101789bcdbffe020697122) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix email codes being mailed when nothing can use them
  
  A `forget-password` code is mailed only when `emailAndPassword.passwordReset` is `true`, and an `email-verification` code only to an address that is not verified yet. Before, anyone could make the app mail such codes to any existing user. The request still answers with success, so it does not show whether an account exists.

- [#271](https://github.com/lupinum-dev/better-convex/pull/271) [`696b338`](https://github.com/lupinum-dev/better-convex/commit/696b3380de0d63179a101789bcdbffe020697122) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix email-code sign-in failing with a 500 for everyone once more than 128 expired codes exist
  
  Anyone could cause this without an account by asking for 129 codes, and it stayed until an operator deleted rows. Better Auth no longer deletes expired rows during a request (`verification.disableCleanup`). The auth component deletes each code, link and OAuth state at its expiry with a new scheduled function, `expireVerification`, which also deletes older expired rows in batches of 128, so a blocked deployment recovers after the upgrade.
  Using a code no longer fails when one address has more than 128 codes.
  Migration: with a local auth component, export `expireVerification` from `convex/betterAuth/adapter.ts`. The schema and its indexes do not change.
- Updated dependencies [[`65e0c48`](https://github.com/lupinum-dev/better-convex/commit/65e0c481964db3c18675c3120017de5733d9ea53), [`ebfd233`](https://github.com/lupinum-dev/better-convex/commit/ebfd233ecaaf7bae665c148adf718f46bb1c6163)]:
  - @lupinum/better-convex-vue@1.0.0-rc.5

## 1.0.0-rc.4

### Minor Changes

- [#260](https://github.com/lupinum-dev/better-convex/pull/260) [`7ade54f`](https://github.com/lupinum-dev/better-convex/commit/7ade54f8cde931056fe983c9d536c7619a91cfd1) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add `await` support to `useConvexQuery` and `useConvexPaginatedQuery` in plain Vue
  
  A page inside `<Suspense>` now waits for the first result or error of each awaited query.
  Both packages return the same awaitable state, typed `ConvexQuery` and `ConvexPaginatedQuery`.
  It is no longer a Promise, so `reactive(useConvexQuery(...))` also works in Nuxt.
  Migration: rename `NuxtConvexQuery` to `ConvexQuery` and `NuxtConvexPaginatedQuery` to `ConvexPaginatedQuery`. Replace `.catch()` or `.finally()` on a query with `await` and read `error`. A Nuxt query stored inside `reactive()`, `ref()` or a Pinia store now unwraps its refs: read `data` there without `.value`.

- [#265](https://github.com/lupinum-dev/better-convex/pull/265) [`555e89a`](https://github.com/lupinum-dev/better-convex/commit/555e89ac1ed0f8a669d7e04c8e2b6d6e7fec9296) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add Nuxt 5 support: the module runs on Nuxt `^4.6.0 || ^5.0.0-0` with one server code path, tested on Nuxt 4.6.1 and the Nuxt 5 nightly (pre-release)
  
  Server code uses `nuxt/server` and web `Request`/`Response`. Remove the `h3` dependency: the server helpers take `event: ConvexServerEvent`, which accepts every Nuxt 4.6 and Nuxt 5 server event.
  `toConvexH3Error` returns, and `getConvexUser` and `requireConvexUser` throw, an HTTP error (`NuxtError`); check it with `isNuxtError` from `nuxt/server` and read `error.status`.
  Server helpers (`serverConvex`, `getConvexUser`, `requireConvexUser`) read the server's runtime config, not a per-request copy; on Nuxt 4 with per-request env (Cloudflare module workers) set the Convex config at build or boot time.
  On Nuxt 5, a `routeRules` cache or `headers` rule, or server middleware that sets cache headers, overrides the private cache headers on signed-in pages; the module warns at build about such route rules. Install `@nuxt/devtools` on Nuxt 5 to see the Convex tab.
  Migration: update Nuxt to 4.6 or newer and Node to `^22.22.3 || ^24.15.0 || >=26`, import `defineEventHandler`/`createError`/`readBody`/`useRuntimeConfig` from `nuxt/server`, read `error.status` (not `statusCode`) on `toConvexH3Error` results, and type helper events as `ConvexServerEvent` or let them infer.

### Patch Changes

- [#265](https://github.com/lupinum-dev/better-convex/pull/265) [`555e89a`](https://github.com/lupinum-dev/better-convex/commit/555e89ac1ed0f8a669d7e04c8e2b6d6e7fec9296) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix server-rendered pages that answer 500 "Cannot find module .../convex/dist/esm/index.js" on Nuxt 4.6.0 and 4.6.1
  
  The module now adds `convex` to `build.transpile`, so Nitro no longer copies a broken import path into the server bundle. Remove any `nitro.externals` workaround you added for this.
  `@nuxt/kit` moves to 4.6.1.
- Updated dependencies [[`7ade54f`](https://github.com/lupinum-dev/better-convex/commit/7ade54f8cde931056fe983c9d536c7619a91cfd1), [`555e89a`](https://github.com/lupinum-dev/better-convex/commit/555e89ac1ed0f8a669d7e04c8e2b6d6e7fec9296), [`555e89a`](https://github.com/lupinum-dev/better-convex/commit/555e89ac1ed0f8a669d7e04c8e2b6d6e7fec9296), [`555e89a`](https://github.com/lupinum-dev/better-convex/commit/555e89ac1ed0f8a669d7e04c8e2b6d6e7fec9296), [`1b164ac`](https://github.com/lupinum-dev/better-convex/commit/1b164acacad4ddcc03cbbb9bc9431c9f2a3425b9)]:
  - @lupinum/better-convex-vue@1.0.0-rc.4

## 1.0.0-rc.3

### Minor Changes

- [#255](https://github.com/lupinum-dev/better-convex/pull/255) [`43237a6`](https://github.com/lupinum-dev/better-convex/commit/43237a6443d3abc81ade8ef6093f6e39e70ae12f) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the auth factory to safe defaults: password sign-in is off unless you pass `emailAndPassword`, and identity gaps are closed
  
  Password sign-in needs verified addresses and a password reset ends every earlier session. A password change always ends the other sessions (no opt-out), and verifying an address ends earlier sessions.
  Users with an unverified email are created only by password sign-up (and anonymous guests): unverified social users are refused. `beforeUserCreate` can no longer swap the email (letter case only, stored lower case).
  `twoFactor` is rejected with `emailOTP` or `socialProviders`, and `socialProviders.*.overrideUserInfoOnSignIn` is rejected. Email codes are stored hashed, `emailOTP.changeEmail` is rejected, email-code password reset needs `emailAndPassword.passwordReset`, and organization invitations need a verified email.
  Without an `email` hook, a loopback `SITE_URL` logs mail to the Convex log (dev outbox); with another `SITE_URL` set, `createBetterConvexAuth` fails when mail is needed. With `SITE_URL` unset it loads, and sending mail fails with an error that names the `email` hook.
  `convex.auth.origin` accepts `process.env.SITE_URL` as is. `init` writes `emailAndPassword: {}`; docs and starters drop the localhost fallback.
  Migration: pass `emailAndPassword: {}` to keep password sign-in (add `requireEmailVerification: false` to keep sign-in before verification), add an `email` hook before deploying, remove `overrideUserInfoOnSignIn`, drop `twoFactor` from apps with `emailOTP` or social sign-in, and use email codes where access depends on the email.

### Patch Changes

- [#258](https://github.com/lupinum-dev/better-convex/pull/258) [`996bede`](https://github.com/lupinum-dev/better-convex/commit/996bede786ceff83782bbe016760b887b0810b18) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the Better Auth peers to 1.7.7 (critical Magic Link account-takeover fix)
  
  Migration: install `better-auth`, `@better-auth/core` and `@better-auth/oauth-provider` at exactly `1.7.7`.

- [#256](https://github.com/lupinum-dev/better-convex/pull/256) [`ae71c68`](https://github.com/lupinum-dev/better-convex/commit/ae71c68c86d5a82d6f4c94d35af46362cfc0f25d) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix the auth transport defaults: server helpers set cache headers themselves, duplicate auth cookies are dropped, and the client IP header and OAuth admin routes are no longer exposed.
  
  - `serverConvex(event)` and `getConvexUser(event)` add `Vary: Cookie` and `Cache-Control: private, no-store` when they read the session cookie.
  - `convex.auth.trustedClientIpHeader` moves from the public to the server-only runtime config (`runtimeConfig.convex.trustedClientIpHeader`).
  - A production build with a loopback `convex.auth.origin` now logs a warning.
  - With the OAuth provider, `BCN_AUTH_PROXY_IP_SECRET` must be at least 32 characters whenever it is set, and it is required unless `SITE_URL` is a loopback origin. `NODE_ENV` no longer decides this.
  - `/oauth2/end-session/confirm` and the `/admin/oauth2` provisioning routes are now listed as disabled over HTTP. The provider only calls them from server code and never routed them, so this is defence in depth, not a behavior change.
  
  Migration: read the trusted client IP header from `useRuntimeConfig().convex` on the server if you read it from `public.convex.auth`, and set a `BCN_AUTH_PROXY_IP_SECRET` of at least 32 characters on every non-loopback deployment that uses the OAuth provider.

- [#257](https://github.com/lupinum-dev/better-convex/pull/257) [`f10f4b2`](https://github.com/lupinum-dev/better-convex/commit/f10f4b2861266df2a65173e4167773f51686c4a9) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the dependencies to convex-helpers 0.1.120, ohash 2.0.12 and the MCP SDK 2.3.1
- Updated dependencies [[`996bede`](https://github.com/lupinum-dev/better-convex/commit/996bede786ceff83782bbe016760b887b0810b18), [`ae71c68`](https://github.com/lupinum-dev/better-convex/commit/ae71c68c86d5a82d6f4c94d35af46362cfc0f25d), [`43237a6`](https://github.com/lupinum-dev/better-convex/commit/43237a6443d3abc81ade8ef6093f6e39e70ae12f), [`f10f4b2`](https://github.com/lupinum-dev/better-convex/commit/f10f4b2861266df2a65173e4167773f51686c4a9)]:
  - @lupinum/better-convex-vue@1.0.0-rc.3

## 1.0.0-rc.2

### Minor Changes

- [#220](https://github.com/lupinum-dev/better-convex/pull/220) [`7993e31`](https://github.com/lupinum-dev/better-convex/commit/7993e31554dbbe1855019ef52e07f288ee2b9570) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add `siteOrigins` to `createBetterConvexAuth` so one Convex deployment serves sign-in for several Nuxt sites.
  The auth proxy signs its `auth.origin` with `BCN_AUTH_PROXY_IP_SECRET`; Convex runs Better Auth with that origin when it is `SITE_URL` or listed. A wrongly signed or unlisted origin fails.
  Migration: a Nuxt `auth.origin` that differs from the Convex `SITE_URL` now fails auth requests unless `siteOrigins` lists it. Set both to the same origin, or list it.

### Patch Changes

- [#179](https://github.com/lupinum-dev/better-convex/pull/179) [`5b43a1f`](https://github.com/lupinum-dev/better-convex/commit/5b43a1ffec2337476b1f287a4a8732ea6cb5e342) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the packaged agent documentation (`<package>/agent-docs`): it now starts with a task table and the rules agents most often get wrong, lists pages in navigation order, and its links work inside the package.

- [#216](https://github.com/lupinum-dev/better-convex/pull/216) [`509909e`](https://github.com/lupinum-dev/better-convex/commit/509909e90bf74f4a91e94453e4cc9a8fd44d75b4) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix stale rate-limit cleanup, revoked-session counts and test sign-in, legacy account fields, newest OAuth connections, renewal scope limits, incomplete auth initialization, and team browser-check signing keys.

  For local auth components, regenerate the schema and export `pruneRateLimits` from the component adapter.

- [#185](https://github.com/lupinum-dev/better-convex/pull/185) [`a13f74b`](https://github.com/lupinum-dev/better-convex/commit/a13f74b7ff5d0991800e49dd652bc31a8e3a6021) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix server-rendered query data flashing empty or pending after hydration when auth is enabled.
  A page the server rendered anonymously now starts as confirmed anonymous, so the browser's first auth check no longer clears its data, and a query that already has a result for its arguments stays `success` while auth confirms. A session found after an anonymous render still clears the data and runs the query as that user.

- [#211](https://github.com/lupinum-dev/better-convex/pull/211) [`17a785a`](https://github.com/lupinum-dev/better-convex/commit/17a785a5826a538208dd836b578cd69632f2de45) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix `useConvexAuth()` showing a user as signed in before Convex accepted the token.
  `status` now changes only after Convex accepts the session, uses `'pending'` instead of `'loading'`, and `pending` follows `status` as in every other composable. A client that keeps failing to start no longer retries in a loop, and a library authentication error keeps its code.

  Migration: replace `status === 'loading'` with `status === 'pending'`. To disable a button while a sign-in or sign-out runs, keep your own `ref` around the call; `pending` no longer covers it. Plain Vue auth adapters report `'pending'` instead of `'loading'`.

- [#234](https://github.com/lupinum-dev/better-convex/pull/234) [`6fc997d`](https://github.com/lupinum-dev/better-convex/commit/6fc997d8d463e6ff89cc66b37b50497378d60baf) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix `beforeUserCreate`: the pending user no longer claims an `id` it never has, and a hook that throws or returns an invalid identity is now logged as `AUTH_USER_CREATE_REJECTED`. The docs now say that a rejected sign-up gets Better Auth's generic sign-up response, so the browser cannot tell who may sign up.

- [#223](https://github.com/lupinum-dev/better-convex/pull/223) [`c8847b6`](https://github.com/lupinum-dev/better-convex/commit/c8847b6bb1b0d6eb2306f44542bf418da2e4ce9e) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add `convex logs` and `convex data` to the `better-convex convex` runner, and `--yes` and `--site-url` to `better-convex init`.
  `init` also reads every piped answer now; before, answers after the first were lost.

- [#215](https://github.com/lupinum-dev/better-convex/pull/215) [`bbab1b6`](https://github.com/lupinum-dev/better-convex/commit/bbab1b618aa340ae82e337f67a1662788cb823fe) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix a deploy-time `NUXT_PUBLIC_CONVEX_URL` keeping the build's Convex site URL, which sent auth requests to a different deployment than the WebSocket.
  The module now stores only an explicit `siteUrl` and derives it from the effective URL at runtime. Runtime config is normalized once per config object instead of on every read, and an environment override that disables `convex.auth` in an auth build now fails with a message that names the cause.

- [#181](https://github.com/lupinum-dev/better-convex/pull/181) [`0a2e17d`](https://github.com/lupinum-dev/better-convex/commit/0a2e17d37a95c1199bb765bf4638390d56b51598) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix errors without a cause: in development, an error that becomes `Unknown Convex error` is now logged once with its original cause.
  Production output and the public `ConvexCallError` stay the same.

- [#213](https://github.com/lupinum-dev/better-convex/pull/213) [`5e87683`](https://github.com/lupinum-dev/better-convex/commit/5e87683d5006a6567c4fd0da8584127951dbccee) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change `useConvexOperation` to an experimental API: import it from `@lupinum/better-convex-nuxt/experimental` or `@lupinum/better-convex-vue/experimental`.

  Migration: add `import { useConvexOperation } from '@lupinum/better-convex-nuxt/experimental'`; Nuxt no longer auto-imports it.

- [#176](https://github.com/lupinum-dev/better-convex/pull/176) [`b6b7815`](https://github.com/lupinum-dev/better-convex/commit/b6b7815aad6c8c8c9785d84eb7b62c99099831ba) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix `better-convex --help` and other CLI commands crashing when the optional Better Auth packages are not installed.

- [#219](https://github.com/lupinum-dev/better-convex/pull/219) [`85dd37f`](https://github.com/lupinum-dev/better-convex/commit/85dd37f905d10a5b68087d75a49d95411b2033e4) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix DevTools showing no queries after a user change and an outdated token expiry.

  Local auth components: regenerate the schema (metadata no longer has `selectable` and `required`).

- [#201](https://github.com/lupinum-dev/better-convex/pull/201) [`45863eb`](https://github.com/lupinum-dev/better-convex/commit/45863eb65b6a422cc725513473ae65faf9d4f6aa) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change session reads (`GET /api/auth/get-session`) to skip the database rate limiter. They run on every page load and reconnect, and the counter cost one Convex write each; a missing or forged session cookie still fails before any database read.

- [#248](https://github.com/lupinum-dev/better-convex/pull/248) [`bb6188a`](https://github.com/lupinum-dev/better-convex/commit/bb6188a146a2003631b5acfa612242b76517a0a8) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add `grantMcp(t, authId, scopes)` to `better-auth/test`: it gives a person a live MCP grant in `convex-test` and returns the principal that tools receive. It shares the user and session with `signInAs`, in either order.

  `signInAs` and `grantMcp` now refuse to run outside a test runner (`AUTH_TEST_RUNNER_REQUIRED` unless `VITEST` is set or `NODE_ENV` is `test`), so a wrapper deployed by mistake cannot create sessions or grants.

- [#224](https://github.com/lupinum-dev/better-convex/pull/224) [`c182783`](https://github.com/lupinum-dev/better-convex/commit/c1827834a263f27d872ee1f911928a6a6813c623) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add experimental guest sessions through Better Auth's anonymous plugin.

- [#228](https://github.com/lupinum-dev/better-convex/pull/228) [`4647e8c`](https://github.com/lupinum-dev/better-convex/commit/4647e8c7dc1e8b0d53ba63bce39149df7c8373db) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the test kit to fail when a mutation passes an optimistic update and keep cached query values and errors scoped to their client.

- [#197](https://github.com/lupinum-dev/better-convex/pull/197) [`7797ec6`](https://github.com/lupinum-dev/better-convex/commit/7797ec6d4b4e9d89256c26ffab5dcbf48856c99f) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix `better-convex init` setting `SITE_URL` only in Convex. It now also writes it to `.env.local` when the file has none, so `convex.auth.origin` matches on ports other than 3000. An existing value is kept and offered as the default.

- [#248](https://github.com/lupinum-dev/better-convex/pull/248) [`bb6188a`](https://github.com/lupinum-dev/better-convex/commit/bb6188a146a2003631b5acfa612242b76517a0a8) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix declaration emit for apps that export the functions of `jwksOperatorFunctions()`: `./better-auth/server` now exports `SigningKeyRotationMetadata`, the type they return.

- [#226](https://github.com/lupinum-dev/better-convex/pull/226) [`18ff1d4`](https://github.com/lupinum-dev/better-convex/commit/18ff1d4583e764224704d1d7c0a8d9b8d630d89b) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add experimental `keepAlive` to keep query subscriptions open for a while after the last component leaves, so going back shows data at once.

- [#248](https://github.com/lupinum-dev/better-convex/pull/248) [`bb6188a`](https://github.com/lupinum-dev/better-convex/commit/bb6188a146a2003631b5acfa612242b76517a0a8) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add `allowExpiredToken` to `auth.requireMcpPrincipal`: it skips only the access token's own expiry, so work a person approves after the agent's 10-minute token expired can still run. The session, client, resource and consent must still be live.

- [#248](https://github.com/lupinum-dev/better-convex/pull/248) [`bb6188a`](https://github.com/lupinum-dev/better-convex/commit/bb6188a146a2003631b5acfa612242b76517a0a8) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add `auth.mcpAuthorization(ctx)`: the MCP door's resource, issuer, scopes and token verifier from the `oauth.mcp` profile in one call.
  Pass `auth` to `createMcpServer` from `@lupinum/better-convex-agents/mcp`, or spread the result into the `handleMcpRequest` options.

- [#203](https://github.com/lupinum-dev/better-convex/pull/203) [`09f38bd`](https://github.com/lupinum-dev/better-convex/commit/09f38bd1f1883de046b3de8b4ffa25cb33a05fe5) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix the MCP Inspector example in "Connect ChatGPT and Claude" and in the packaged agent docs. Inspector requests `offline_access` by default, and the example client now allows it. Before, authorization failed with `invalid_scope`.

- [#196](https://github.com/lupinum-dev/better-convex/pull/196) [`588e512`](https://github.com/lupinum-dev/better-convex/commit/588e51272e3a3dae8f1ae4f6b8da22f2d8eb3fed) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix a missing Convex URL giving no hint. The build now warns, and the browser logs which environment variable to set, instead of only failing later with "plugin is not installed".

- [#217](https://github.com/lupinum-dev/better-convex/pull/217) [`13dd5af`](https://github.com/lupinum-dev/better-convex/commit/13dd5afa5866e5854e837bbf18ec22ad78951992) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add `client.connect: 'on-demand'` and `useConvexActivation()` to start the browser runtime only when a page needs it.
  Public pages then load no Convex or Better Auth client and open no WebSocket. `activate()` starts it; the auth route middleware starts it for pages with `convexAuth` metadata.

- [#214](https://github.com/lupinum-dev/better-convex/pull/214) [`719f58c`](https://github.com/lupinum-dev/better-convex/commit/719f58cfdc6be87884e6f6aa487f46e08caa6926) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix upload and operation arguments being read after the wait for authentication.
  `upload()` args and context and every `op.query`, `op.mutation` and `op.action` call now copy their arguments when called, with the same rules as `mutate()`. Write state publishes `status` last, a form can no longer be submitted twice from a `pending` watcher, and a form cancelled during validation returns `CANCELLED`.

- [#248](https://github.com/lupinum-dev/better-convex/pull/248) [`bb6188a`](https://github.com/lupinum-dev/better-convex/commit/bb6188a146a2003631b5acfa612242b76517a0a8) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Remove `auth.mcp`: `auth.mcpAuthorization(ctx)` is the one source of the MCP resource, issuer and supported scopes.
  `auth.oauthOperator.createPublicClient` binds a client to the `oauth.mcp` resource when you leave out `resource`.

  Migration: spread `auth.mcpAuthorization(ctx)` into the `handleMcpRequest` options instead of `auth.mcp.resource()`, `auth.mcp.issuer()` and `auth.mcp.scopesSupported()`, and drop `resource: { identifier: auth.mcp.resource().href, … }` from `createPublicClient`.

- [#218](https://github.com/lupinum-dev/better-convex/pull/218) [`7e94263`](https://github.com/lupinum-dev/better-convex/commit/7e94263fb6a80d6c10f4773535ad3d3d4463453e) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix shared auth rules, OAuth redirect checks, environment values and proxy diagnostics.

- [#221](https://github.com/lupinum-dev/better-convex/pull/221) [`71d983d`](https://github.com/lupinum-dev/better-convex/commit/71d983df4abe75ee55f126d2d4c8ffd14c78d153) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add experimental `insertAtTop` and `optimisticallyUpdateValueInPaginatedQuery` for optimistic updates to paginated lists.

- [#193](https://github.com/lupinum-dev/better-convex/pull/193) [`c453c58`](https://github.com/lupinum-dev/better-convex/commit/c453c58a8cae09cfc566d32b140665af3bbb50c3) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix a missing or too short `BCN_AUTH_PROXY_IP_SECRET` being reported as "Auth proxy could not reach the configured Convex auth server". The auth proxy now rejects with code `BCN_AUTH_PROXY_IP_SECRET_INVALID` before contacting Convex.

- [#206](https://github.com/lupinum-dev/better-convex/pull/206) [`81b2dd2`](https://github.com/lupinum-dev/better-convex/commit/81b2dd278902c36442f1ca6e5ebd3c03bd949ef2) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix `/api/auth/jwks` and the OAuth authorization-server metadata answering 403 in a browser. The proxy rejected every request that carried a cookie, but browsers attach cookies to every same-origin visit: the signed-in session, or a platform cookie such as Vercel's. These public routes now ignore cookies and never forward them. They still reject `Authorization`, `DPoP` and `Proxy-Authorization`.

- [#243](https://github.com/lupinum-dev/better-convex/pull/243) [`8b29312`](https://github.com/lupinum-dev/better-convex/commit/8b29312ad11c3439be6af9b249fc4bdc6ba74cb1) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix `useConvexAuth().ready()` returning `'pending'` during a sign-in while `status` still showed the previous value. `ready()` now returns the same status as `useConvexAuth().status`.

- [#183](https://github.com/lupinum-dev/better-convex/pull/183) [`8f2a4a2`](https://github.com/lupinum-dev/better-convex/commit/8f2a4a2f33744b04b97e3a1b15c72e98a2355fcd) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix a loading flash when a component mounts a query that is already live elsewhere on the page.
  The query now starts with the result the client already holds, in the same render, instead of showing `pending` for one frame.

- [#186](https://github.com/lupinum-dev/better-convex/pull/186) [`d1a4f20`](https://github.com/lupinum-dev/better-convex/commit/d1a4f20b6bd78798ed0e6d06238b0ca44db972cd) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Remove `refresh()` from `useConvexQuery` and `useConvexPaginatedQuery`; it never re-ran a live query.

  Migration: Delete `refresh()` calls. Convex re-runs queries when their data changes. Use `loadMore()` to retry a failed later page.

- [#200](https://github.com/lupinum-dev/better-convex/pull/200) [`4cad9d8`](https://github.com/lupinum-dev/better-convex/commit/4cad9d8f58f3582d846d91c41c2316776cf51bda) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change the paginated query's `reset()` to `restart()`; it restarts the list.

  Migration: Rename `reset(` to `restart(` on results of `useConvexPaginatedQuery`.

- [#190](https://github.com/lupinum-dev/better-convex/pull/190) [`fe86e5c`](https://github.com/lupinum-dev/better-convex/commit/fe86e5c7bbf8a0eaebf696a53bb1252c128c213c) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix `useConvexAuth()` reporting `status: 'error'` for a moment during a normal sign-out. A session the server ended is now reported as signed out once Better Auth confirms it; a session Better Auth still holds stays an authentication error.

- [#248](https://github.com/lupinum-dev/better-convex/pull/248) [`bb6188a`](https://github.com/lupinum-dev/better-convex/commit/bb6188a146a2003631b5acfa612242b76517a0a8) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix signed-in users losing their Convex auth when Better Auth extends their session.
  The token route now issues a token while it renews the session the request presented, and an SSR page or Nitro helper passes the renewed session cookie on to the browser, so the cookie keeps the stored expiry. A token response without a usable lifetime now signs the browser out instead of reusing the previous token.

- [#171](https://github.com/lupinum-dev/better-convex/pull/171) [`d84df98`](https://github.com/lupinum-dev/better-convex/commit/d84df9899bb4a2bfd7a71c09076f43095aa5806c) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix optimistic updates showing values that were never sent when a reactive object is passed to `mutate()`.

- [#184](https://github.com/lupinum-dev/better-convex/pull/184) [`55a90d6`](https://github.com/lupinum-dev/better-convex/commit/55a90d60cea9f3523b00f7593156ba75f102cc13) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix `await useConvexQuery()` and `useConvexPaginatedQuery()` on the first load of an `ssr: false` page.
  The query now starts at once and the await waits for its first result. Before, it returned at once with `status: 'idle'` and no data, because Nuxt reports `isHydrating` on that render too.

- [#217](https://github.com/lupinum-dev/better-convex/pull/217) [`13dd5af`](https://github.com/lupinum-dev/better-convex/commit/13dd5afa5866e5854e837bbf18ec22ad78951992) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add `auth.ssr` and the `convex: { ssrAuth }` route rule to render pages without the session.
  Such pages ignore session cookies on the server, call no token exchange, and get no `Vary: Cookie` or `private` header, so a shared cache or ISR can store them.

- [#188](https://github.com/lupinum-dev/better-convex/pull/188) [`a6d9c5f`](https://github.com/lupinum-dev/better-convex/commit/a6d9c5fa34028f4f0d03be6cf7b192862125e32d) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix one Convex call per component during SSR when several components request the same query and arguments at the same time; they now share one call.

- [#189](https://github.com/lupinum-dev/better-convex/pull/189) [`4496521`](https://github.com/lupinum-dev/better-convex/commit/4496521a88f1939cd791c259dc9e0bad598877ec) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix the signed-in user's Convex token appearing in the SSR page payload. The server keeps it for its own queries; the browser already fetched its own token.

- [#248](https://github.com/lupinum-dev/better-convex/pull/248) [`bb6188a`](https://github.com/lupinum-dev/better-convex/commit/bb6188a146a2003631b5acfa612242b76517a0a8) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change `createBetterConvexTestAuth` from `better-auth/test` to refuse to run outside a test runner (`AUTH_TEST_RUNNER_REQUIRED` unless `VITEST` is set or `NODE_ENV` is `test`), like `signInAs` and `grantMcp`. Before, a local development backend on `localhost` passed its loopback check and installed Better Auth's test helpers.

  Tests: this change can make a wrong app test fail, for example a script that calls `createBetterConvexTestAuth` outside Vitest. Run it under your test runner. A change to a test entry that only makes a wrong test fail ships in a normal release with a line like this one.

- [#248](https://github.com/lupinum-dev/better-convex/pull/248) [`bb6188a`](https://github.com/lupinum-dev/better-convex/commit/bb6188a146a2003631b5acfa612242b76517a0a8) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix the `better-auth/test` helpers after a revoke or an expiry. `grantMcp` gives
  a consent it makes again a fresh ID, so a principal from before the revoke stays
  refused, as after a real reconnect. `signInAs` no longer reuses an expired
  session; it signs in with a fresh one.

- [#207](https://github.com/lupinum-dev/better-convex/pull/207) [`f5c0753`](https://github.com/lupinum-dev/better-convex/commit/f5c0753bc5c354f536055b5c920cdcf1163d131d) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix signed-in users with a fast system clock losing Convex auth. When the browser's clock ran about 15 minutes or more ahead, every fresh session token looked expired, so the page dropped from signed in to an auth error after hydration and its queries failed. A fetched token is now judged by its own lifetime (`exp` minus `iat`); Convex already corrects for clock differences.

- [#194](https://github.com/lupinum-dev/better-convex/pull/194) [`03a4279`](https://github.com/lupinum-dev/better-convex/commit/03a4279c6c51f6861d8f6ca929a0ca3b2f6f22cf) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix the Convex client skipping its proactive token refresh. Two session tokens minted in the same second were identical, and Convex schedules a refresh only after it receives a new token, so the first update after the token expired needed a reconnect. Each token now has a unique `jti`.

  The client now keeps its first confirmed token until the scheduled refresh (Convex `initialAuthTokenReuse`). Before, it fetched a second token right after connecting, which cost one more token request per page load and re-ran every authenticated query.

- [#182](https://github.com/lupinum-dev/better-convex/pull/182) [`572cc15`](https://github.com/lupinum-dev/better-convex/commit/572cc15a825f67e81bed645d766a3e107a222d35) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change `mutate()` and `run()` to accept a ref for each argument, like query arguments.
  The call reads the ref's value once, when you call it, and sends that value.

- [#212](https://github.com/lupinum-dev/better-convex/pull/212) [`4e33b64`](https://github.com/lupinum-dev/better-convex/commit/4e33b64edfa7f7c10a05a6b80fe0efc204342c10) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Change `upload()` to take one options object: `upload(file, { args, context })`.

  Migration: replace `upload(file, args, { context })` with `upload(file, { args, context })`, and `upload(file, {}, { context })` with `upload(file, { context })`.

- Updated dependencies [[`5b43a1f`](https://github.com/lupinum-dev/better-convex/commit/5b43a1ffec2337476b1f287a4a8732ea6cb5e342), [`a13f74b`](https://github.com/lupinum-dev/better-convex/commit/a13f74b7ff5d0991800e49dd652bc31a8e3a6021), [`17a785a`](https://github.com/lupinum-dev/better-convex/commit/17a785a5826a538208dd836b578cd69632f2de45), [`0a2e17d`](https://github.com/lupinum-dev/better-convex/commit/0a2e17d37a95c1199bb765bf4638390d56b51598), [`5e87683`](https://github.com/lupinum-dev/better-convex/commit/5e87683d5006a6567c4fd0da8584127951dbccee), [`4647e8c`](https://github.com/lupinum-dev/better-convex/commit/4647e8c7dc1e8b0d53ba63bce39149df7c8373db), [`18ff1d4`](https://github.com/lupinum-dev/better-convex/commit/18ff1d4583e764224704d1d7c0a8d9b8d630d89b), [`bb6188a`](https://github.com/lupinum-dev/better-convex/commit/bb6188a146a2003631b5acfa612242b76517a0a8), [`09f38bd`](https://github.com/lupinum-dev/better-convex/commit/09f38bd1f1883de046b3de8b4ffa25cb33a05fe5), [`719f58c`](https://github.com/lupinum-dev/better-convex/commit/719f58cfdc6be87884e6f6aa487f46e08caa6926), [`bb6188a`](https://github.com/lupinum-dev/better-convex/commit/bb6188a146a2003631b5acfa612242b76517a0a8), [`7e94263`](https://github.com/lupinum-dev/better-convex/commit/7e94263fb6a80d6c10f4773535ad3d3d4463453e), [`211fbdc`](https://github.com/lupinum-dev/better-convex/commit/211fbdc80267cfe12c9214672af1530961eb73df), [`71d983d`](https://github.com/lupinum-dev/better-convex/commit/71d983df4abe75ee55f126d2d4c8ffd14c78d153), [`8f2a4a2`](https://github.com/lupinum-dev/better-convex/commit/8f2a4a2f33744b04b97e3a1b15c72e98a2355fcd), [`d1a4f20`](https://github.com/lupinum-dev/better-convex/commit/d1a4f20b6bd78798ed0e6d06238b0ca44db972cd), [`4cad9d8`](https://github.com/lupinum-dev/better-convex/commit/4cad9d8f58f3582d846d91c41c2316776cf51bda), [`d84df98`](https://github.com/lupinum-dev/better-convex/commit/d84df9899bb4a2bfd7a71c09076f43095aa5806c), [`55a90d6`](https://github.com/lupinum-dev/better-convex/commit/55a90d60cea9f3523b00f7593156ba75f102cc13), [`73df34d`](https://github.com/lupinum-dev/better-convex/commit/73df34d74442797b31e85e17e7df62381b0a2a4b), [`03a4279`](https://github.com/lupinum-dev/better-convex/commit/03a4279c6c51f6861d8f6ca929a0ca3b2f6f22cf), [`572cc15`](https://github.com/lupinum-dev/better-convex/commit/572cc15a825f67e81bed645d766a3e107a222d35), [`4e33b64`](https://github.com/lupinum-dev/better-convex/commit/4e33b64edfa7f7c10a05a6b80fe0efc204342c10)]:
  - @lupinum/better-convex-vue@1.0.0-rc.2

## 1.0.0-rc.1

### Patch Changes

- [#163](https://github.com/lupinum-dev/better-convex/pull/163) [`9d41154`](https://github.com/lupinum-dev/better-convex/commit/9d41154bb453e507ff2830708ed368531592beef) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Fix `reactive(useConvexQuery(...))` and `reactive()` around every other composable: results are no longer frozen, so `reactive()` unwraps their refs.

- [#163](https://github.com/lupinum-dev/better-convex/pull/163) [`9d41154`](https://github.com/lupinum-dev/better-convex/commit/9d41154bb453e507ff2830708ed368531592beef) Thanks [@Mat4m0](https://github.com/Mat4m0)! - Add refs as individual query arguments: `useConvexQuery(api.projects.get, { projectId })` with `projectId` from `toRefs(props)` now type-checks, also in `useConvexPaginatedQuery`.
- Updated dependencies [[`9d41154`](https://github.com/lupinum-dev/better-convex/commit/9d41154bb453e507ff2830708ed368531592beef), [`9d41154`](https://github.com/lupinum-dev/better-convex/commit/9d41154bb453e507ff2830708ed368531592beef)]:
  - @lupinum/better-convex-vue@1.0.0-rc.1

## v1.0.0-rc.0

- First 1.0 release candidate of `@lupinum/better-convex-nuxt` and
  `@lupinum/better-convex-vue`. It breaks the 1.0 beta API on purpose and has no
  compatibility layer; follow
  [Upgrade to 1.0](https://better-convex.lupinum.com/docs/operations/upgrade-to-1-0)
  or the short checklist in `MIGRATING.md`.
- Remove the workforce authentication profile, the beta.3 user migration,
  `@lupinum/better-convex-mcp/vue` (`useMcpApp`), `oauthPopupClient()`,
  `verifyOAuthBearerToken`, and `createWorkforceAuthSchemaOptions`.
- Require Better Auth, `@better-auth/core`, and `@better-auth/oauth-provider`
  `1.7.6` for every application with auth. The auth component `account` table
  is keyed by `(providerId, accountId)`. Existing beta account rows are
  preserved: the retired `issuer` stays as an optional column that the adapter
  never reads or writes, and `findAccountKeyCollisions` reports rows that share
  a `(providerId, accountId)` key. The schema push accepts every beta row
  without export, import, or manual clearing. Beta OAuth refresh tokens have no
  consent binding: they stay stored but are answered with `invalid_grant`, so
  MCP hosts and other OAuth clients sign in again. The repository's
  integration suite proves the 1.0.0-beta.7 upgrade on a pinned local Convex
  backend.
- `useConvexMutation` returns `{ mutate, data, status, pending, error, reset }`
  and `useConvexAction` returns `{ run, ... }`. `useConvexForm` rejects a
  concurrent submit with `SUBMIT_IN_PROGRESS`, and never sends a submission
  that an identity change (`IDENTITY_CHANGED`), `reset()`, or disposal
  (`CANCELLED`) retired while it was still validating.
- Pagination matches Convex `usePaginatedQuery`: `canLoadMore`, `isLoadingMore`,
  and `isExhausted` replace the public `pageStatus` and `cursor`; `loadMore()`
  returns a promise that never rejects, and a failed later page keeps the loaded
  items. The server-rendered first page is dropped once live data arrives and on
  every restart, so an invalid cursor or `reset()` never shows it again.
- `ConvexCallError` keeps the message written by your Convex function, carries
  `functionName` and a stable library `code`, and `isConvexCallError(error, code?)`
  checks it. Browser errors record `outcome` (`not-sent` or `unknown`) from the
  real request lifecycle. File upload moves into the Vue package with
  `CANCELLED`, `FILE_TOO_LARGE`, `FILE_TYPE_NOT_ALLOWED`, and
  `UPLOAD_IN_PROGRESS` codes, and runs prepare, upload, and an optional
  `complete` step as one workflow for the signed-in user: `url` selects the URL
  from an object prepare result, `upload()` resolves with
  `{ storageId, prepared, completed }`, and errors carry `phase`.
  `upload(file, args, { context })` passes a per-call context, captured when
  `upload()` is called, to `url` and `complete` as `ctx.context`; its type is
  inferred from the `complete`/`url` annotation and then required.
- Add `useConvexOperation(work)`: several queries, mutations, actions, and
  uploads that run for the user who started them, with `run`, `data`, `status`,
  `pending`, `error`, and `reset` like `useConvexAction`. A step is checked
  immediately before it is sent, every later step stops after an identity
  change, and the state returns to `idle`. Callables, `useConvexForm`, and
  uploads use the same check; `reset()` on a callable stops a call that was not
  sent yet. `op.upload()` accepts `maxSize` and `allowedTypes` and rejects
  with `FILE_TOO_LARGE` / `FILE_TYPE_NOT_ALLOWED` (`outcome: 'not-sent'`)
  before any request.
- The component-test runtime runs the real composables against an in-memory
  Convex connection, from `@lupinum/better-convex-nuxt/test` and the new
  `@lupinum/better-convex-vue/test`. The Nuxt `composables` map is removed.
  `ConvexFormError` is exported from `@lupinum/better-convex-nuxt/errors` and
  `@lupinum/better-convex-vue/errors`.
- `useConvexAuth().client` is never `null`; queries with `server: false` render
  `idle` during SSR and hydration; queries expose `blockedBy`.
- `createBetterConvexAuth` is the only way to build auth. `auth.getUser`,
  `auth.requireUser` (code `UNAUTHENTICATED`), `auth.getAuth`, and
  `auth.sessionHttpAction` replace `auth.authComponent`; `convexAuth`,
  `createAuthComponent`, `createConvexAuthRateLimitStorage`, and
  `requireWritableAuthCtx` are no longer exported.
- One `email(ctx, message)` hook replaces the per-feature email callbacks, and
  password reset is opt-in. Session lifetimes, the cookie cache, and trusted
  account-linking providers are bounded. Session tokens carry only the library
  claims by default; add profile claims such as `name` and `email` with
  `defineSessionClaims`.
- Integrated-client calls to `/organization/get-full-organization` and
  `/account-info` reconcile the session, because Better Auth can change the
  active organization or the account cookie there.
- The local auth adapter exports `expireSession`, `oauthLiveAccess`, and
  `pruneSigningKeys` instead of `assertProfile` and the workforce functions.
  `jwksOperatorFunctions()` adds `pruneSigningKeys`.
- Add guest-only routes, `useConvexAuthReturnTo()`, `normalizeLocalRedirectPath()`,
  the `convex.auth.routes` and `convex.auth.defaultQueryAuth` defaults, the
  `convex.client` and `convex.server` options, and `getConvexUser`,
  `requireConvexUser`, and `toConvexH3Error` for Nitro handlers. `signInAs`
  ships from `@lupinum/better-convex-nuxt/better-auth/test`.
- The Convex MCP side adds the `oauth.mcp` profile with ChatGPT and Claude host
  presets, `auth.createMcpAccessVerifier(ctx)`, `mcpPrincipalValidator`,
  `auth.requireMcpPrincipal(ctx, principal, { scope })`,
  `auth.oauthConnections`, and `auth.oauthOperator.setClientDisabled`. One component
  query checks live MCP access, and the verifier reads signing keys from the
  component, so the `jwksUrl` option is gone. `createBetterAuthMcpAccessVerifier`,
  `auth.validateOAuthAccess`, and the `OAuthLiveAccess` type are removed; use
  `auth.createMcpAccessVerifier(ctx)` and `auth.requireMcpPrincipal`. Every
  OAuth access token, with renewal on or off, is bound to the consent that
  issued it, and disabling an OAuth resource rejects tokens already issued.
- Remove the `/api/_better-convex-nuxt/release-fingerprint` route and the
  `x-bcn-runtime-fingerprint` header on auth responses that beta release builds
  added. They only served the retired release gate.
- `@lupinum/better-convex-mcp` `1.0.0-rc.0` ships in the same release and keeps
  its own version and `mcp-v` tags (see `packages/mcp/CHANGELOG.md`). It
  declares `@modelcontextprotocol/server` `2.1.0` as an exact peer
  dependency that the application installs, passes one
  `{ access, principal, server, tools }` object to `configureServer`, adds
  `defineMcpTool`, `registerMcpTool`, `projectMcpToolError`, `exposeErrorCodes`,
  and `listMcpCatalog` from `/test`, and requires the `MCP-Protocol-Version`
  header.

## mcp-v1.0.0-beta.2

- Ship version-matched `agent-docs` guidance with the MCP package so coding
  agents can follow the installed contract instead of stale web documentation.
- Add package-owned onboarding and a complete exact MCP Apps install command
  without changing transport, authorization, or runtime behavior.

## v1.0.0-beta.7

- Ship version-matched `agent-docs` exports with each Vue and Nuxt package so
  coding agents can follow the installed contract instead of stale web docs.
- Add concise package-owned onboarding guidance without changing application
  authorization, runtime ownership, or installation behavior.

## v1.0.0-beta.6

- Preserve populated beta.3 Better Auth user IDs, accounts, passwords, and
  application identity references during the session-generation schema cutover.
- Provide a bounded user-only migration operator that requires legacy sessions
  to be invalidated and each operator to sign in again.

## v1.0.0-beta.5

- Make Better Auth rate-limit consumption one atomic Convex mutation so
  simultaneous first requests share one counter instead of failing during
  cold-start contention.
- Retry only final uncommitted Convex contention failures with a fixed bound,
  while preserving exact quotas, retry metadata, and independent client keys.

## v1.0.0-beta.4

- Revoke every earlier session after password reset with atomic generation
  invalidation, including accounts with more than the bounded bulk-delete limit.
- Require a current persisted session before approving destructive MCP starter
  operations, instead of trusting a still-valid session JWT alone.
- Bind development initialization to one inspected Convex authority and reject
  production or changed deployment credentials before provisioning.

## v1.0.0-beta.3

- Add an opt-in workforce assurance baseline for business applications with
  verified email, bounded sessions, TOTP, recovery codes, enrollment and
  revocation controls, and replay-safe security operations.
- Add typed Better Auth email hooks for verification, password reset, and
  invitations while keeping delivery in application-owned Convex actions.
- Preserve request-bound authentication continuity across browser, Nuxt, and
  Convex boundaries without exposing credentials to client state or logs.
- Centralize workforce adapter policy so transport handlers remain thin and
  security rules have one source of truth.

## v1.0.0-beta.2

- Prevent the OAuth client deletion operator from exposing a raw
  application-owned profile resolver failure.
- Recreate missing Better Auth user projections from the current update,
  reject ambiguous duplicate rows with a fixed internal error, and leave
  duplicate repair to application-owned migrations.

## mcp-v1.0.0-beta.1

- Release `@lupinum/better-convex-mcp` on its independent 1.0 beta line while
  preserving the coupled Vue/Nuxt version and release history.
- Consolidate MCP server operation on the `better-convex` command with
  provider-neutral request handling, OAuth resource verification, live access
  checks, and sanitized tool-failure hooks.
- Provide the experimental Vue MCP App boundary from the MCP-owned `/vue`
  entrypoint so the Vue runtime remains provider-neutral.

## v1.0.0-beta.1

- Support stable `latest` releases and independent `mcp-v*` releases without
  changing the trusted publishing workflow identity or rebuilding artifacts.
- Align `@lupinum/better-convex-nuxt`, `@lupinum/better-convex-vue`, and
  `@lupinum/better-convex-mcp` on the first 1.0 beta contract.
- Replace the old auth export paths and separate executables with the focused
  `better-auth/*` entries and one `better-convex` command.
- Move the Vue MCP App integration to `@lupinum/better-convex-mcp/vue` so the
  Vue runtime remains identity-safe and provider-neutral.
- Standardize public reactive progress on `pending` and adopt bounded Nuxt,
  Convex, Vue, and Node compatibility ranges backed by exact tested versions.
- Add deferred and lazy query lifecycles, dynamic keyed multi-query state, and
  resumable pagination with generation-safe reset and overlap handling.
- Add one reviewed `createBetterConvexAuth` factory and an idempotent,
  confirmation-gated development initializer that never prints generated secrets.
- Harden cookie forwarding, auth failure classification, serialized error revival,
  OAuth/MCP routing, and request-scoped sanitized MCP tool failure hooks.
- Focus DevTools on query gates, operation timelines, auth/proxy state, and
  sanitized agent boundary diagnostics without polling or editing controls.

## v0.8.0-beta.40

- Move all publishable packages to the `@lupinum` npm scope. This is a hard
  cutover: use `@lupinum/better-convex-nuxt`, `@lupinum/better-convex-vue`, and
  `@lupinum/better-convex-mcp`.
- Hard-cut Better Convex to one Vue-owned client lifecycle, one integrated
  Better Auth client, identity-partitioned SSR/query state, and direct callable
  mutation/action contracts without compatibility shims.
- Make authentication opt-in, keep no-auth installs free of Better Auth, and
  expose an opaque token-free attachment for embedded Vue consumers.
- Ship provider-neutral MCP request handling on the official server, exact
  OAuth resource verification, provider-owned live access checks, and the
  experimental Vue MCP App client boundary.
- Replace repeated release rehearsals with one source certification followed
  by immutable artifact checks, protected npm publication, and exact registry
  byte comparison.
- Refresh every maintained candidate lock against the final package bytes, make
  the local candidate registry compatible with the 24-hour dependency policy,
  and replace the demo's vulnerable `fontless` esbuild version.

## v0.8.0-beta.28

- Bind all three publishable package manifests to the canonical
  `https://github.com/lupinum-dev/better-convex` repository and make that
  provenance identity a release-certification invariant.
- Build the MCP workspace entry directly through the root `unbuild` authority
  during Nuxt prepack so pnpm cannot create a nested package lockfile.
- Preserve the exact Nuxt `4.5.1`, Vite `8.1.5`, Vue `3.5.40`, and experimental
  MCP `2026-07-28` boundaries.

## v0.1.0-beta.16 (`better-convex-mcp`)

- Declare and certify the canonical repository URL required for npm trusted
  publishing and signed provenance.

## v0.8.0-beta.26

- Build the MCP source-test entry through the root workspace's installed
  `unbuild` command and explicit package directory. The source checkout stays
  read-only while the same public MCP entry is compiled before tests.

## v0.6.1

[compare changes](https://github.com/lupinum-dev/better-convex/compare/v0.6.0...v0.6.1)

### 🔒 Dependency and CI hardening

- Updated the exact supported Convex version to `1.42.1` across the package,
  fixtures, demo, and maintained starters.
- Updated the release toolchain, including ESLint 10, Playwright 1.61,
  `@nuxt/eslint-config` 1.16, `@vitejs/plugin-vue` 6.0.8, `convex-test` 0.0.54,
  lint-staged 17, oxfmt 0.59, and the latest compatible stable supporting
  packages.
- Updated pinned GitHub Actions for checkout, Node setup, pnpm setup, and
  TruffleHog; the TruffleHog binary input now matches the pinned action, and
  checkout credentials are not persisted into subsequent job steps.
- Kept TypeScript on the latest compatible 5.9 release because TypeScript 7 is
  outside the current Nuxt, ESLint, and Convex peer ranges.

### ✅ Reliability

- Adapted error construction and local assignments to the stricter ESLint 10
  rules without changing public behavior.
- Made the small Convex backend test corpus run serially, avoiding CPU-contention
  timeouts while preserving the existing per-test failure bound.
- Regenerated and frozen-validated the exact candidate resolution in the demo
  and all five maintained starters.

## v0.6.0

[compare changes](https://github.com/lupinum-dev/better-convex/compare/v0.5.0...v0.6.0)

This is the vNext hard cutover. It replaces the pre-0.6 auth, query-argument,
error, and server-call surfaces outright — there is no compatibility shim and
no deprecation period. Upgrading requires reading the sections below; most
consumers will need source changes.

### 🔒 Security hardening

- Fixed authentication to one same-origin `/api/auth` proxy, GET/POST only,
  with one validated upstream request, no server-side redirect following, and
  no caller-controlled forwarding headers.
- Preserved request bytes and one deadline through complete response
  consumption, including bounded request/response bodies and deterministic
  stream cancellation.
- Made Better Auth's public reactive session the canonical client identity
  source across built-in, raw, and plugin operations, MFA settlement, expiry,
  cross-tab logout, and account switching.
- Serialized complete sign-in, sign-up, and sign-out operations so stale work
  cannot publish a superseded identity.
- Removed cross-origin CORS/trusted-origin configuration, custom proxy routes,
  the cross-request JWT cache, and its public clear helper.
- Hardened maintained demo and starter Convex functions with server-side
  authorization, tenant ownership checks, bounded reads/writes, pagination,
  body limits, and invariant tests.
- Narrowed supported Nuxt versions to `^4.4.0`; Better Auth, its Convex adapter,
  and Convex use exact tested peer versions.

### ✅ Release assurance

- Added deterministic isolated E2E execution, real Nitro proxy probes, seeded
  proxy property tests, browser identity lifecycle coverage, and a two-tab
  session/account-switch matrix.
- Added a machine-checked OWASP ASVS 5.0.0 Level 2 responsibility/evidence
  ledger covering all 253 applicable Level 1/2 controls.
- Added production dependency auditing, CycloneDX SBOM generation, secret
  scanning, CodeQL, pinned CI actions, Dependabot, and exact-tarball release
  gates across the demo and all five maintained starters.
- Release preparation now builds and packs once, verifies that exact immutable
  tarball, records its manifest and SHA-256, and leaves npm publication and Git
  tagging as explicit operator actions.

### 💥 Breaking changes

**Auth installation, config, and runtime topology**

- Removed `auth.enabled` as a separate boolean. Authentication now installs by
  default (or via an options object); pass `auth: false` as the sole
  off-switch. `defaults.auth` no longer exists.
- Removed `auth.cache.enabled` and `auth.unauthorized.enabled`/`auth.unauthorized`.
  The auth cache option is now a plain `false | options` value with no nested
  `enabled` flag, and unauthorized-route recovery no longer exists in module
  options, runtime config, or source.
- Removed `auth: 'auto'`. Query auth modes are exactly `required | optional | none`,
  with identical meaning on client and server. The default mode is `optional`.

**Query modes and cross-identity isolation**

- `optional`/`required` queries now wait for initial auth settlement before
  running, and are partitioned by the caller's stable identity key plus an
  `identityGeneration` counter — no query, paginated page, optimistic update,
  mutation/action result, upload, callback, or seeded-profile state can leak
  across a sign-in/sign-out/user-switch boundary.
- `none` queries always use a dedicated, permanently anonymous transport and
  never observe a Convex identity, even when the app is otherwise signed in.
- Same-user token rotation (refresh) no longer forces query reacquisition.
- Every identity-key change (anonymous↔user, user↔user) retires and closes the
  previous primary `ConvexClient` and replaces it; the public `useConvex()`
  handle and the dedicated anonymous client stay stable across the swap.

**Explicit query arguments; surface removal**

- Queries must always be called with an explicit args object or the literal
  string `'skip'`. Omitted-argument calls (e.g. `useConvexQuery(api.x.y)`) are
  no longer accepted.
- Removed `getQueryKey` and the `better-convex-nuxt/composables` subpath.
  Public types are imported from the package root.

**`ConvexCallError`**

- Introduced `ConvexCallError` as the one public error type for both throwing
  and safe (`{ data, error }`-style) call paths. It survives Nitro/SSR
  serialization with its identity and public fields (`kind`, `code`, `message`,
  `status`, `data`) intact; `cause` is never serialized or logged.
- Unstructured upstream response bodies can no longer reach public errors,
  logs, or payloads.

**Typed Better Auth client**

- Better Auth client plugins are now registered once per Nuxt app through
  `defineConvexAuthClient` in a project's `convex-auth.ts`, using the
  framework-free `better-convex-nuxt/auth-client` entry. Removed
  `createBetterConvexAuthClient`, `resolveBetterConvexAuthBaseURL`, and the
  `BetterConvexAuthClientOptions`/`BetterConvexAuthClientPluginList` types.

**Atomic sign-in/sign-up**

- `signIn`/`signUp` now synchronize the Convex identity automatically as part
  of the call; there is no manual post-sign-in/sign-up refresh step. `refresh()`
  remains available only for advanced raw-client or claim-change flows.
- `useConvexAuth()` is available both when auth is enabled and when it is
  disabled (module option `auth: false`), reporting status `'disabled'` in the
  latter case.

**Server caller and credential exchange**

- `serverConvex` is now the only public server call API. Removed
  `serverConvexQuery`, `serverConvexMutation`, `serverConvexAction`, and
  `useConvexCall`.
- Better Auth cookie credential exchange is bounded, never follows a redirect
  with the credential attached, and never logs secrets. Raw Better Auth session
  tokens are not accepted as public bearer credentials.
- Removed the built-in `permissions` module option (both the `true` and
  `false` states) and the `createPermissions` permissions runtime. Permission
  rules are application/Convex policy, not library machinery. Replace package
  permission helpers with an application-owned UI capability composable backed
  by Convex queries, and continue enforcing authorization inside Convex handlers.

### 🧹 Cleanup

- Deleted `research/` and `experiments/` (concluded Phase 0 exploration,
  distilled into `src/ARCHITECTURE.md` and ADRs where durable; retained only in
  Git history).
- Removed the Phase 0 `test/proofs/auth-races`, `test/proofs/isolation`,
  `test/proofs/onupdate-rebinding`, and `test/proofs/ssr-errors` prototype
  fixtures; their guarantees are now covered by permanent unit, Nuxt, and e2e
  tests (`test/unit/auth-generation-races.test.ts`, `test/unit/client-owner.test.ts`,
  `test/nuxt/auth-two-app-isolation.nuxt.test.ts`,
  `test/e2e/ssr-errors-consumer.e2e.test.ts`, and related identity/anonymous-
  transport Nuxt tests).

### 📖 Documentation

- Rewrote guides and examples onto the final vNext API (explicit query args,
  `optional`-by-default auth modes, `serverConvex`, `defineConvexAuthClient`,
  the replacement-safe `useConvex()` handle, structured error classification,
  and application-owned UI capabilities).

## v0.5.0

[compare changes](https://github.com/lupinum-dev/better-convex/compare/v0.4.0...v0.5.0)

### 🩹 Fixes

- Remove unnecessary override for parent workspace in pnpm configuration ([7f6b2bb0](https://github.com/lupinum-dev/better-convex/commit/7f6b2bb0))

### 💅 Refactors

- Simplify landing feature syntax in documentation ([eef25d41](https://github.com/lupinum-dev/better-convex/commit/eef25d41))

### ❤️ Contributors

- Mat4m0 <matthias.amon@me.com>

## v0.4.0

[compare changes](https://github.com/lupinum-dev/better-convex/compare/v0.3.4...v0.4.0)

Reconstructed from the tagged commit range and the published `0.4.0` npm
release; this section was missing from the changelog until the vNext Phase 6
repair. No new facts beyond what the commit range and the release itself
show — see the [`v0.4.0` GitHub release](https://github.com/lupinum-dev/better-convex/releases/tag/v0.4.0)
and the [published package](https://www.npmjs.com/package/better-convex-nuxt/v/0.4.0)
for the authoritative record if this summary is ever in question.

### 🚀 Enhancements

- Export `ConvexUser` from the module entrypoint ([c78b6926](https://github.com/lupinum-dev/better-convex/commit/c78b6926))
- Harden starters and add the MCP approval flow, including Convex Nuxt runtime
  contract hardening, SSR-safe mutation callables, extracted server auth
  snapshot/shared-query/upload-queue/paginated-query internals, unified live
  query subscriptions, and a Better Auth Organization-backed team starter
  ([6fbf0bd5](https://github.com/lupinum-dev/better-convex/commit/6fbf0bd5))

### 🩹 Fixes

- Prepare starters and demo for the `0.4.0` release ([d18763fb](https://github.com/lupinum-dev/better-convex/commit/d18763fb))

### ❤️ Contributors

- Mat4m0 <matthias.amon@me.com>

## v0.3.4

[compare changes](https://github.com/lupinum-dev/better-convex/compare/v0.3.0...v0.3.4)

### 🏡 Chore

- **release:** V0.3.1 ([134fbdc](https://github.com/lupinum-dev/better-convex/commit/134fbdc))
- Update .npmignore and nuxt.config.ts ([5133e3e](https://github.com/lupinum-dev/better-convex/commit/5133e3e))
- Refine .npmignore to exclude additional unnecessary files ([1ad761a](https://github.com/lupinum-dev/better-convex/commit/1ad761a))
- Bump version to v0.3.3 to fix npm release pipeline ([638c188](https://github.com/lupinum-dev/better-convex/commit/638c188))

### ❤️ Contributors

- Mat4m0 <matthias.amon@me.com>

## v0.3.1

[compare changes](https://github.com/lupinum-dev/better-convex/compare/v0.3.0...v0.3.1)

## v0.3.0

[compare changes](https://github.com/lupinum-dev/better-convex/compare/v0.2.12...v0.3.0)

### 🚀 Enhancements

- Enhance permissions handling and DevTools integration ([2c3ec80](https://github.com/lupinum-dev/better-convex/commit/2c3ec80))
- Add guard pages for pending authentication and enhance query handling ([8fd90d9](https://github.com/lupinum-dev/better-convex/commit/8fd90d9))
- Enhance defineSharedConvexQuery with fingerprinting and duplicate key handling ([5b8e339](https://github.com/lupinum-dev/better-convex/commit/5b8e339))
- Api polish, prepare for release ([a9fb1c3](https://github.com/lupinum-dev/better-convex/commit/a9fb1c3))
- Api polish ([83728a5](https://github.com/lupinum-dev/better-convex/commit/83728a5))
- Add consumer smoke test setup ([5cacd7c](https://github.com/lupinum-dev/better-convex/commit/5cacd7c))

### 🩹 Fixes

- Enhance testing commands and improve local environment setup ([b0c2a09](https://github.com/lupinum-dev/better-convex/commit/b0c2a09))
- Update TypeScript comment in nuxt.config.ts for clarity ([1eabe82](https://github.com/lupinum-dev/better-convex/commit/1eabe82))
- Update CI workflow for module packing and verification ([55323c0](https://github.com/lupinum-dev/better-convex/commit/55323c0))

### 💅 Refactors

- Auth ([157fd65](https://github.com/lupinum-dev/better-convex/commit/157fd65))
- Enhance authentication configuration and documentation ([d09c42a](https://github.com/lupinum-dev/better-convex/commit/d09c42a))
- Streamline Convex configuration and enhance authentication handling ([2d09cdb](https://github.com/lupinum-dev/better-convex/commit/2d09cdb))
- Unify Convex configuration access across composables ([b78a514](https://github.com/lupinum-dev/better-convex/commit/b78a514))
- ⚠️ Modernize Nuxt 4/Vue 3.5 runtime, harden auth proxy, and add cache-reuse recipe/demo ([7e7eb57](https://github.com/lupinum-dev/better-convex/commit/7e7eb57))
- Update error handling and improve component structure ([6cefde9](https://github.com/lupinum-dev/better-convex/commit/6cefde9))
- Migrate to useConvexAuth for authentication handling ([16f82c7](https://github.com/lupinum-dev/better-convex/commit/16f82c7))
- Finish release Candidate ([a50ea1d](https://github.com/lupinum-dev/better-convex/commit/a50ea1d))
- Split useConvexQuery => useConvexQueryLazy ([03852a9](https://github.com/lupinum-dev/better-convex/commit/03852a9))
- Streamline Convex URL handling and improve site URL derivation ([0ff5c2f](https://github.com/lupinum-dev/better-convex/commit/0ff5c2f))
- Update mutation handling and query arguments in playground components ([4f1c399](https://github.com/lupinum-dev/better-convex/commit/4f1c399))
- Improve runtime configuration handling for Convex ([4d10fdc](https://github.com/lupinum-dev/better-convex/commit/4d10fdc))

### 📖 Documentation

- Enhance documentation for HTTP-only mode in Convex queries ([b15f832](https://github.com/lupinum-dev/better-convex/commit/b15f832))
- Update data fetching and pagination examples for reactive arguments ([d0fadb9](https://github.com/lupinum-dev/better-convex/commit/d0fadb9))
- Enhance permissions setup and introduce upload queue functionality ([4228ae4](https://github.com/lupinum-dev/better-convex/commit/4228ae4))
- Update import paths and enhance documentation for file storage and query handling ([6e17d3e](https://github.com/lupinum-dev/better-convex/commit/6e17d3e))
- Enhance authentication and data fetching documentation ([1e35508](https://github.com/lupinum-dev/better-convex/commit/1e35508))
- Update API surface documentation and generation script ([252ac6d](https://github.com/lupinum-dev/better-convex/commit/252ac6d))
- Update query/mutation handling ([5b657bc](https://github.com/lupinum-dev/better-convex/commit/5b657bc))
- Update mutation handling to use `execute()` instead of `mutate()` ([ae179a9](https://github.com/lupinum-dev/better-convex/commit/ae179a9))

### 🏡 Chore

- **release:** V0.2.12 ([df71928](https://github.com/lupinum-dev/better-convex/commit/df71928))
- Bump deps ([d8bbdbd](https://github.com/lupinum-dev/better-convex/commit/d8bbdbd))
- Add Nuxt test-utils configuration and update dependencies ([e7c5f5c](https://github.com/lupinum-dev/better-convex/commit/e7c5f5c))
- Update testing configurations and enhance test scripts ([78c5f0f](https://github.com/lupinum-dev/better-convex/commit/78c5f0f))
- Polish and prepare beta ([5c03668](https://github.com/lupinum-dev/better-convex/commit/5c03668))
- Update pnpm-lock.yaml to include @vitejs/plugin-vue ([3a95bd9](https://github.com/lupinum-dev/better-convex/commit/3a95bd9))
- Add Playwright browser installation step in CI workflow ([d979e22](https://github.com/lupinum-dev/better-convex/commit/d979e22))
- Update playground for new API ([3746396](https://github.com/lupinum-dev/better-convex/commit/3746396))
- Enhance playground configuration and logging ([a288f22](https://github.com/lupinum-dev/better-convex/commit/a288f22))
- Update project configuration and improve mutation handling ([96645b1](https://github.com/lupinum-dev/better-convex/commit/96645b1))
- Clean up nuxt.config.ts by removing unnecessary whitespace ([62dc1d1](https://github.com/lupinum-dev/better-convex/commit/62dc1d1))
- Update deps & format ([16e0b8f](https://github.com/lupinum-dev/better-convex/commit/16e0b8f))
- Update dependencies and Renovate configuration ([1e7e9e0](https://github.com/lupinum-dev/better-convex/commit/1e7e9e0))
- Prepare package version for release ([7dd3ee7](https://github.com/lupinum-dev/better-convex/commit/7dd3ee7))

### ✅ Tests

- Improve selector logic in useConvexConnectionState behavior tests ([e7fddb2](https://github.com/lupinum-dev/better-convex/commit/e7fddb2))
- Enhance connection state behavior tests with improved waiting logic ([b3285a7](https://github.com/lupinum-dev/better-convex/commit/b3285a7))
- Harden dedup, permission guard, and optimistic update coverage ([6a33a8a](https://github.com/lupinum-dev/better-convex/commit/6a33a8a))
- Add end-to-end test for plugin server misconfiguration overlay ([b33601e](https://github.com/lupinum-dev/better-convex/commit/b33601e))

#### ⚠️ Breaking Changes

- ⚠️ Modernize Nuxt 4/Vue 3.5 runtime, harden auth proxy, and add cache-reuse recipe/demo ([7e7eb57](https://github.com/lupinum-dev/better-convex/commit/7e7eb57))

### ❤️ Contributors

- Mat4m0 <matthias.amon@me.com>
