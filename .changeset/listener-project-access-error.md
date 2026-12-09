---
'@sanity/sdk': patch
---

For a project-dataset document listener rejected with a 401, surface the API's typed project-access error when a small query returns that error for the same project. Otherwise retain the original listener error.
