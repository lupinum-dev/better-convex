---
'@lupinum/better-convex-nuxt': minor
---

Add production builds to `better-convex-nuxt convex deploy`: without `.env.local`, it uses a production `CONVEX_DEPLOY_KEY` from the environment, so a Vercel project needs no build script.

Before the deploy, one error names every missing or wrong production setting. Vercel preview builds deploy nothing.
With `.env.local`, `deploy` now stops when the environment also has a deploy key of another deployment.
