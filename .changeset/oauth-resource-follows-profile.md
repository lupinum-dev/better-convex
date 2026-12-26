---
'@lupinum/better-convex-nuxt': patch
---

Fix creating an MCP client after you turn on renewal, add or remove a scope, or change the app name.

The stored resource now takes its name and scope limit from the current configuration when the operator creates a client. Existing clients and consents gain nothing. After you remove a scope or turn renewal off, create the clients that hold it again.
