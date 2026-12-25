---
'@lupinum/better-convex-nuxt': minor
---

Add a log warning for `triggers` without `authFunctions`, which never ran.

When a handler should run and has no function to run it, Convex logs `AUTH_TRIGGERS_NOT_CONNECTED` once with the line to add. Sign-in keeps working. The types stay the same.
