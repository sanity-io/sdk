---
'@sanity/sdk': patch
'@sanity/sdk-react': patch
---

Accept v7 of `@sanity/types` and `groq` alongside v6 (`^6.27.0 || ^7.0.0`), so apps and Studios on v7 share one copy of each with the SDK instead of installing a second, v6 copy.

New installs now resolve both packages to v7, which requires Node.js 22.21 or later (v6 required 22.12). On earlier Node.js 22 releases, package managers that enforce `engines`, such as Yarn 1, refuse to install v7, so upgrade Node.js or keep v6 in your lockfile.
