---
'@lupinum/better-convex-nuxt': minor
---

Change `auth init` to use the auth component from the package and to offer password or email codes.

New apps no longer get a `convex/betterAuth/` folder. `--sign-in password` or `--sign-in email-codes` answers the new question; `--yes` alone still means password. Email codes also write `convex-auth.ts` in the Nuxt source folder, usually `app/`. For organizations, two-factor or guests, pass `--local-component`. Apps that have a local component keep it. The command now waits until `pnpm dev` has uploaded the new files. It shows the error when Convex refuses a step. A script that pipes answers must pass `--sign-in` and send no answer for the schema.
