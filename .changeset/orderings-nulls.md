---
'@sanity/sdk-react': patch
---

`useDocuments` and `usePaginatedDocuments` now honor the `nulls` option of each `orderings` item. Before, `nulls: 'first'` and `nulls: 'last'` were ignored.
