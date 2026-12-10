---
'@sanity/sdk': patch
'@sanity/sdk-react': patch
---

When the dataset ACL request returns no entries, document hooks now throw a `DatasetAccessError` instead of opening a listener that the API rejects. `AuthBoundary` shows the project access screen for it, saying the signed-in account can't read the dataset, in place of the generic "EventSource connection failed" error.
