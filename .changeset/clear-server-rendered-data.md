---
'@lupinum/better-convex-nuxt': patch
---

Fix data of the previous user that stayed in the page source after a sign-out or a user switch without a page load. The module now also empties the Nuxt payload element (`__NUXT_DATA__`), which held the user and the query results of the server render.
