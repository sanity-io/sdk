---
'@sanity/sdk': patch
'@sanity/sdk-react': patch
---

When the dataset ACL request returns no entries, document hooks now throw a `DatasetAccessError` instead of opening a listener that the API rejects. `AuthBoundary` shows "You don't have access to this dataset" for it, in place of the generic "EventSource connection failed" error.
