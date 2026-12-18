---
'@sanity/sdk': minor
'@sanity/sdk-react': minor
---

Add `getQueryStatus` and `retryQuery` to `@sanity/sdk`, and `useQueryStatus` to `@sanity/sdk-react`. They report a query's last result next to its fetch status (the failed fetch, how it is retried, the retry count and when the next retry is sent) and the state of the live connection, without throwing or suspending, and refetch a query on demand. A query read through them is also refetched when the live connection restarts. `getQueryState`, `useQuery` and the other hooks behave as before.
