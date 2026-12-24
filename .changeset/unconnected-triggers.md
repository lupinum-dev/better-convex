---
'@lupinum/better-convex-nuxt': minor
---

Add a type error and a log warning for `triggers` without `authFunctions`, which never ran.

TypeScript now asks for `authFunctions` when `createBetterConvexAuth` has trigger handlers. At run time, Convex logs `AUTH_TRIGGERS_NOT_CONNECTED` with the line to add. Sign-in keeps working.

`CreateBetterConvexAuthOptions` is now a union type: an interface cannot extend it, and `Omit` on it loses the rule.
