---
'@lupinum/better-convex-nuxt': minor
---

Fix expired OAuth refresh tokens that stayed in the database forever: each new refresh token now starts a cleanup that deletes up to 32 expired ones.

With the packaged auth component you do nothing. With a local component that has OAuth tables, run `better-convex-nuxt auth schema` once with your usual `--config` and `--output`, commit both files and deploy.
Until then the app still deploys and connections still renew, but expired rows stay and `auth schema --check` fails; it now prints the command to run.
