---
'@sanity/sdk': patch
'@sanity/sdk-react': patch
---

Hooks that read through the fetcher cache, like `useApplications`, no longer refetch on a re-render once their data is more than 30 seconds old. They keep one subscription while the instance and options are unchanged, including when the options are passed as a new but equal object on each render. A preference that names no organization still follows the Dashboard's current one.
