---
'@sanity/sdk': patch
---

Stop retrying reads that fail without a token. From an origin outside the project's CORS list the browser blocks such a read as a network failure, so queries and projections kept retrying it, for example after logout. They now report the error and retry once a token is set.
