---
'@sanity/sdk': patch
---

Stop retrying reads after the session ends. Without a token the browser blocks a read as a network failure, so queries and projections kept retrying it. They now wait until the user signs in again, then load.
