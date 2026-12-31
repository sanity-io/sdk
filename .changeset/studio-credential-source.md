---
'@sanity/sdk': minor
'@sanity/sdk-react': minor
---

A Studio can now pass its credential to the SDK as `studio.auth`, in the shape of `@sanity/client`'s reactive `auth` option. SDK clients in a Studio then follow renewals without being rebuilt, and requests made during a renewal wait for it. `studio.auth.token` is deprecated. Since `studio.auth` can now be an `AuthSource`, code that reads `studio.auth.token` has to check which shape it is first.

With an `AuthSource`, `client.config().token` and `withCredentials` are no longer set: read the credential with `client.getAuth()` or `client.observeAuth()`. These clients don't use the CDN. Studios that pass `studio.auth.token` keep their clients as before.
