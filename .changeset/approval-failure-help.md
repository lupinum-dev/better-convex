---
'@lupinum/better-convex-functions': patch
'@lupinum/better-convex-agents': patch
---

Fix `why` and `fix` being lost when approved work fails.

They are stored on the request when there is room, and returned by `approve`, `approvals.get`, `check_approval` and a retry.
