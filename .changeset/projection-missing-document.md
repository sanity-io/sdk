---
'@sanity/sdk': patch
'@sanity/sdk-react': patch
---

`useDocumentProjection` and `useDocumentPreview` now return `data: null` for a document that doesn't exist, as `useDocument` does. Before, they suspended forever. `data` is now typed as nullable, so check for `null` before reading its fields.
