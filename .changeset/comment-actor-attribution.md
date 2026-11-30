---
'@sanity/sdk': minor
'@sanity/sdk-react': minor
---

Comments now carry `createdByActorId`, the OAuth actor that wrote the comment on a user's behalf, when the API records one. The new `useOAuthActor(actorId)` hook and `oauthActors` fetcher look that actor up, batching lookups made close together and returning `null` when the response leaves the actor out.
