---
'@sanity/sdk': patch
---

With `experimental_documentSync`, unsent edits are saved in IndexedDB and sent after a reload, under the same transaction ids. Each tab keeps its own saved edits for each signed-in user, and edits saved for one user are never sent as another.
