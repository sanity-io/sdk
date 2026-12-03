---
'@sanity/sdk': patch
---

The projection store now validates a document ID and hashes its projection once per state source instead of on every read. Validating an ID throws and catches two errors internally, so with many projections mounted this used to take most of the CPU time on each store update.
