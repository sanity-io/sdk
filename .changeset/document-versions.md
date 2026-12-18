---
'@sanity/sdk': minor
'@sanity/sdk-react': minor
---

Add `getDocumentVersionsState` and `useDocumentVersions` (beta). They list every version of a document: the published document, its draft, and each release version with its `releaseName`. Documents read at the same time share one query per resource, and the result updates live.
