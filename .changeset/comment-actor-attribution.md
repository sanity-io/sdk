---
'@sanity/sdk': minor
---

Comments now include `createdByActorId`, the OAuth actor (such as an MCP server or app) that created the comment, when the API records one. `authorId` now prefers the attributed author, falling back to the creator.

Use `getOAuthActorState(instance, actorId)` to get the actor's `displayName`. It's `null` when the actor was deleted or can't be found.
