---
'@lupinum/better-convex-agents': minor
---

Add the full request text to approvals.get.

`approvals.get` returns `details`, the uncut text of the request, and `get` and `pending` return `cut` when the one-line summary is shortened. Show `details` on your approval page before the approve button. An approver who decides only as the other party of a shared row gets `details: null`.
