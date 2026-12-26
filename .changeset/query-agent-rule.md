---
'@lupinum/better-convex-functions': patch
'@lupinum/better-convex-agents': patch
---

Fix query agent rules: only `'allow'`, `'deny'` or no rule are accepted.

Any other value now fails when the query is defined, and a query tool runs only when the decision is `allow`.
