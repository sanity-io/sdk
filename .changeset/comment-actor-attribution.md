---
'@sanity/sdk': minor
'@sanity/sdk-react': minor
---

Comments now carry `createdByActorId`, the OAuth actor that wrote the comment on a user's behalf, when the API records one. The new `useOAuthActor(actorId)` hook and `oauthActor` fetcher look that actor up, batching lookups made close together. A client the response reports as missing or deleted is `null`.
