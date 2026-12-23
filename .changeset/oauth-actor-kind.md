---
'@sanity/sdk': minor
---

`OAuthActor` now carries the optional `kind` field when the API returns it. `kind` is `'studio'` for a Studio's own client and `'application'` for an app or agent. An older response without `kind` gives the same actor as before.
