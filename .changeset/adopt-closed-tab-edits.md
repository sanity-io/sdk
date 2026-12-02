---
'@sanity/sdk': patch
---

With `experimental_documentSync`, a tab sends the unsent edits another tab of the same user left behind when it closed. Each tab holds a Web Lock for its life; a tab whose lock is free is closed, and the first open tab to take its lock adopts its saved edits under their original transaction ids.
