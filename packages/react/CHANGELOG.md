# Changelog

## 3.23.0

[Compare changes](https://github.com/sanity-io/sdk/compare/sdk-v3.22.0...sdk-v3.23.0)

_2026-12-23_

### Features

- Add `getQueryStatus` and `retryQuery` to `@sanity/sdk`, and `useQueryStatus` to `@sanity/sdk-react`. They report a query's last result next to its fetch status (the failed fetch, how it is retried, the retry count and when the next retry is sent) and the state of the live connection, without throwing or suspending, and refetch a query on demand. A query read through them is also refetched when the live connection restarts. `getQueryState`, `useQuery` and the other hooks behave as before. ([#1781](https://github.com/sanity-io/sdk/pull/1781)) ([c5c1aff](https://github.com/sanity-io/sdk/commit/c5c1affba35437e516365e96d36d5920fb81bd8d)) by [@ryanbonial](https://github.com/ryanbonial)
- Add internal `useDocumentHistory` hook to `@sanity/sdk-react/_internal` for reading a document's milestone history timeline with author resolution, content release support, pagination, and live updates. ([#1786](https://github.com/sanity-io/sdk/pull/1786)) ([c36fd80](https://github.com/sanity-io/sdk/commit/c36fd80171b94a891d5bcb3146d3abc2353543c1)) by [@cngonzalez](https://github.com/cngonzalez)

### Bug Fixes

- **react:** `useDocuments` and `usePaginatedDocuments` now honor the `nulls` option of each `orderings` item. Before, `nulls: 'first'` and `nulls: 'last'` were ignored. ([#1777](https://github.com/sanity-io/sdk/pull/1777)) ([1050ab5](https://github.com/sanity-io/sdk/commit/1050ab5195d66608af4ae7df84bc5dd2062eef61)) by [@ryanbonial](https://github.com/ryanbonial)

### Dependencies

- The following workspace dependencies were updated
  - dependencies
    - @sanity/sdk bumped to 3.23.0

## 3.22.0

[Compare changes](https://github.com/sanity-io/sdk/compare/sdk-v3.21.0...sdk-v3.22.0)

_2026-12-17_

### Bug Fixes

- **dev-deps:** Update dependencies: `@pandacss/dev@2.7.0`, `@pandacss/vite@2.7.0`, `@sanity/pandacss-tsdown-plugin@0.4.2`, `@storybook/addon-docs@11.0.5`, `@storybook/react-vite@11.0.5`, `chromatic@18.19.1`, `storybook@11.0.5`, `xstate@5.33.5` ([#1761](https://github.com/sanity-io/sdk/pull/1761)) ([30991b2](https://github.com/sanity-io/sdk/commit/30991b2a79fc393640e610d63db7576a0cae009e)) by [@squiggler-app](https://github.com/apps/squiggler-app)
- **deps:** Update dependencies: `jsdom@31.3.0` ([#1768](https://github.com/sanity-io/sdk/pull/1768)) ([e49c98d](https://github.com/sanity-io/sdk/commit/e49c98da6cc3378335dace67b08b360e0b54241d)) by [@squiggler-app](https://github.com/apps/squiggler-app)
- **deps:** Update dependencies: `@types/node@26.6.12` ([#1764](https://github.com/sanity-io/sdk/pull/1764)) ([2ac9417](https://github.com/sanity-io/sdk/commit/2ac9417f701292718bb6e3dbb90af6afb1e565a0)) by [@squiggler-app](https://github.com/apps/squiggler-app)
- **deps:** Update dependencies: `react-error-boundary@6.1.7` ([#1765](https://github.com/sanity-io/sdk/pull/1765)) ([c4a1c5d](https://github.com/sanity-io/sdk/commit/c4a1c5d6dcbc7f6eb60e5d84c9bb759e1a268be4)) by [@squiggler-app](https://github.com/apps/squiggler-app)
- **dev-deps:** Update dependencies: `@types/react@19.3.4` ([#1763](https://github.com/sanity-io/sdk/pull/1763)) ([7b3d098](https://github.com/sanity-io/sdk/commit/7b3d098f189f7ec22e0bab2bb2008482825928fc)) by [@squiggler-app](https://github.com/apps/squiggler-app)
- **deps:** Update dependencies: `@sanity/ui@5.0.0-alpha.34` ([#1750](https://github.com/sanity-io/sdk/pull/1750)) ([ae68a26](https://github.com/sanity-io/sdk/commit/ae68a262c1e0f7e76adbbe1f5b737ab5c04f357c)) by [@squiggler-app](https://github.com/apps/squiggler-app)
- **core:** Apps no longer bundle SDK code they don't use, such as the document store. ([#1774](https://github.com/sanity-io/sdk/pull/1774)) ([8c04e03](https://github.com/sanity-io/sdk/commit/8c04e0315d04e22599a3dfa0c242553db2ae470f)) by [@gu-stav](https://github.com/gu-stav)

### Dependencies

- The following workspace dependencies were updated
  - dependencies
    - @sanity/sdk bumped to 3.22.0

## 3.21.0

[Compare changes](https://github.com/sanity-io/sdk/compare/sdk-v3.20.0...sdk-v3.21.0)

_2026-12-11_

### Features

- **react:** Add `AppPanel` and `AppTile` components, exported from `@sanity/sdk-react/components`. ([#1728](https://github.com/sanity-io/sdk/pull/1728)) ([4417bb6](https://github.com/sanity-io/sdk/commit/4417bb636d445dc6924759ce89c9efbb8eb7e2c2)) by [@gu-stav](https://github.com/gu-stav)

### Bug Fixes

- When the dataset ACL request returns no entries, document hooks now throw a `DatasetAccessError` instead of opening a listener that the API rejects. `AuthBoundary` shows the project access screen for it, saying the signed-in account can't read the dataset, in place of the generic "EventSource connection failed" error. ([#1725](https://github.com/sanity-io/sdk/pull/1725)) ([28d3eb1](https://github.com/sanity-io/sdk/commit/28d3eb1f9235cbf2c84216e2dd3484d53629b5f6)) by [@joshuaellis](https://github.com/joshuaellis)
- **react:** `useUserPreference`, `useUserPreferenceList` and `useUsers` follow the Dashboard's organization when the call names none. When the organization changes, they show the new organization's data even if nothing else re-renders the component. Before, `useUsers` kept showing the first organization's users. ([#1733](https://github.com/sanity-io/sdk/pull/1733)) ([35fc383](https://github.com/sanity-io/sdk/commit/35fc38368ec519db72da4a6b9f64883e92f0341d)) by [@joshuaellis](https://github.com/joshuaellis)

  In the Dashboard, `useOrganizationId` now suspends until the Dashboard publishes its organization, like the other Dashboard hooks, instead of returning `undefined` first.
- After a user signs out of an OAuth app, or Sanity refuses or they decline the sign-in (`invalid_target`, `access_denied`), the next sign-in shows Sanity's login form, so they can sign in with another account. Before, their sanity.io session signed them straight back in with the same account. `logout()` and `revokeOAuthTokens()` take an optional `reason` for a sign-out the user didn't ask for, such as an expired session or retrying a failed sign-in; that one signs them back in as before. ([#1741](https://github.com/sanity-io/sdk/pull/1741)) ([05599a0](https://github.com/sanity-io/sdk/commit/05599a0bc5267bf74b4d367bf0d846ebf5b0da5d)) by [@joshuaellis](https://github.com/joshuaellis)

### Dependencies

- The following workspace dependencies were updated
  - dependencies
    - @sanity/sdk bumped to 3.21.0

## 3.20.0

[Compare changes](https://github.com/sanity-io/sdk/compare/sdk-v3.19.0...sdk-v3.20.0)

_2026-12-09_

### Bug Fixes

- **deps:** Accept v7 of `@sanity/types` and `groq` alongside v6 (`^6.27.0 || ^7.0.0`), so apps and Studios on v7 share one copy of each with the SDK instead of installing a second, v6 copy. ([#1723](https://github.com/sanity-io/sdk/pull/1723)) ([a1eaac3](https://github.com/sanity-io/sdk/commit/a1eaac3a80f4e8ebb13277d26edef290ba0d4d85)) by [@stipsan](https://github.com/stipsan)

  New installs now resolve both packages to v7, which requires Node.js 22.21 or later (v6 required 22.12). On earlier Node.js 22 releases, package managers that enforce `engines`, such as Yarn 1, refuse to install v7, so upgrade Node.js or keep v6 in your lockfile.
- **react:** Hooks that read through the fetcher cache, like `useApplications`, no longer refetch on a re-render once their data is more than 30 seconds old. They keep one subscription while the instance and options are unchanged, including when the options are passed as a new but equal object on each render. A preference that names no organization still follows the Dashboard's current one. ([#1684](https://github.com/sanity-io/sdk/pull/1684)) ([98aac28](https://github.com/sanity-io/sdk/commit/98aac2873ea69326661c355b979bda222fd74018)) by [@annez](https://github.com/annez)
- **deps:** Update dependencies: `@sanity/id-utils@2.0.0` ([#1693](https://github.com/sanity-io/sdk/pull/1693)) ([1556a4e](https://github.com/sanity-io/sdk/commit/1556a4e46bec39244faf3d7e94ad5cb256fa7741)) by [@squiggler-app](https://github.com/apps/squiggler-app)
- **deps:** Update dependencies: `@module-federation/runtime@2.9.7` ([#1695](https://github.com/sanity-io/sdk/pull/1695)) ([0e0ab5c](https://github.com/sanity-io/sdk/commit/0e0ab5cb0420c05a8997c7a754428a71b41e8f87)) by [@squiggler-app](https://github.com/apps/squiggler-app)
- **deps:** Update dependencies: `@sanity/client@8.18.0`, `@sanity/pkg-utils@14.3.4`, `@sanity/types@6.27.0` ([#1668](https://github.com/sanity-io/sdk/pull/1668)) ([426e90d](https://github.com/sanity-io/sdk/commit/426e90de17447ac251f77dc5996981c10b2dcdab)) by [@squiggler-app](https://github.com/apps/squiggler-app)
- **deps:** Update dependencies: `@sentry/browser@11.23.0` ([#1697](https://github.com/sanity-io/sdk/pull/1697)) ([95dab64](https://github.com/sanity-io/sdk/commit/95dab6443fe311d3032ac60422e6fdbbbd9123ee)) by [@squiggler-app](https://github.com/apps/squiggler-app)

### Dependencies

- The following workspace dependencies were updated
  - dependencies
    - @sanity/sdk bumped to 3.20.0

## 3.19.0

[Compare changes](https://github.com/sanity-io/sdk/compare/sdk-v3.18.0...sdk-v3.19.0)

_2026-12-03_

### Features

- **react:** `urlFor.installations(slug)` builds the Dashboard URL of an installed application, and `encodedPath()` on application and installation URLs appends a path that is already encoded, such as a favorite's `metadata.path`, without encoding it again. ([#1677](https://github.com/sanity-io/sdk/pull/1677)) ([b1ccff6](https://github.com/sanity-io/sdk/commit/b1ccff6affcbee57e3357084165044f54a3a616c)) by [@joshuaellis](https://github.com/joshuaellis)
- **users:** `useUsers` and the core `users` fetcher now accept a `userIds` option to resolve a specific list of users instead of paginating the full directory. Unknown or inaccessible IDs are omitted rather than throwing an error. ([#1629](https://github.com/sanity-io/sdk/pull/1629)) ([a100afe](https://github.com/sanity-io/sdk/commit/a100afec6679736b8ab1d678ef5830792eeaeae5)) by [@binoy14](https://github.com/binoy14)
- **react:** `useAllReleases` now accepts an optional `state` option to return only releases in a given lifecycle state, or in any of a list of states, for example `useAllReleases({state: ['published', 'archived']})`. Without it, the hook still returns every release. ([#1685](https://github.com/sanity-io/sdk/pull/1685)) ([fa2cc8a](https://github.com/sanity-io/sdk/commit/fa2cc8a72d497baeb4e4733eab4f5f354e1e732b)) by [@claude](https://github.com/apps/claude)

### Bug Fixes

- **dashboard:** Views and web workers carry their application-qualified `moduleId` again, so hosts can load them. ([#1678](https://github.com/sanity-io/sdk/pull/1678)) ([4ec24f9](https://github.com/sanity-io/sdk/commit/4ec24f97d774bdbf170911ff7d8325b31af58969)) by [@gu-stav](https://github.com/gu-stav)
- **deps:** Update dependencies: `groq@6.27.0`, `sanity@6.27.0` ([#1680](https://github.com/sanity-io/sdk/pull/1680)) ([aada9b6](https://github.com/sanity-io/sdk/commit/aada9b6225d1ab93c1b49f7d14c451fa2a57e9ec)) by [@squiggler-app](https://github.com/apps/squiggler-app)

### Dependencies

- The following workspace dependencies were updated
  - dependencies
    - @sanity/sdk bumped to 3.19.0

## 3.18.0

[Compare changes](https://github.com/sanity-io/sdk/compare/sdk-v3.17.0...sdk-v3.18.0)

_2026-12-01_

### Features

- **dashboard:** Views from `useView`, `usePanel`, `useTile` and `useAssetSource` carry their full `application`, views and web workers carry a flat `entry`, and `useView` also returns window views. `ViewApplication`, `DashboardApplicationBase`, `Dock` and `view.module` are removed from `@sanity/sdk/dashboard`. ([#1652](https://github.com/sanity-io/sdk/pull/1652)) ([f7b87a5](https://github.com/sanity-io/sdk/commit/f7b87a5220512d12c9bc2acd52a0feec8f919b85)) by [@gu-stav](https://github.com/gu-stav)

### Bug Fixes

- **deps:** Update dependencies: `groq-js@2.0.4` ([#1667](https://github.com/sanity-io/sdk/pull/1667)) ([c683cf3](https://github.com/sanity-io/sdk/commit/c683cf3ed20f63f4a19a9714b14d0ad04e8ed574)) by [@squiggler-app](https://github.com/apps/squiggler-app)
- **deps:** Update dependencies: `@module-federation/runtime@2.9.4` ([#1649](https://github.com/sanity-io/sdk/pull/1649)) ([dd4275f](https://github.com/sanity-io/sdk/commit/dd4275fd2fa598793b02692ecf5c49b81ba937ba)) by [@squiggler-app](https://github.com/apps/squiggler-app)
- **deps:** Update dependencies: `@sentry/browser@11.20.0` ([#1650](https://github.com/sanity-io/sdk/pull/1650)) ([c3042a0](https://github.com/sanity-io/sdk/commit/c3042a0455434120bf24d225a5473a472a964f2a)) by [@squiggler-app](https://github.com/apps/squiggler-app)
- The OAuth sign-in APIs (the `auth.oauth` config, the OAuth actions and hooks, and `OAuthTokens`) are now marked beta, so they can change in a minor release. ([#1656](https://github.com/sanity-io/sdk/pull/1656)) ([644b4e6](https://github.com/sanity-io/sdk/commit/644b4e69d7ad8ea0c680d589d798548b20649767)) by [@joshuaellis](https://github.com/joshuaellis)
- When the authorization server refuses an OAuth sign-in, the error in the `ERROR` auth state is now an `OAuthError` whose `code` and `description` hold the server's `error` and `error_description`, so an app can tell an account without access (`invalid_target`) from other failures. `OAuthError` extends the newly exported `AuthError`, which `AuthBoundary` throws for every sign-in failure, so a `LoginErrorComponent` can check for either. Other OAuth sign-in failures in the `ERROR` auth state are now an `AuthError` too, with the original error as `cause`. `LoginError`, the screen `AuthBoundary` shows by default, is exported, so a `LoginErrorComponent` can show its own screen for some errors and the default for the rest. ([#1653](https://github.com/sanity-io/sdk/pull/1653)) ([84b7923](https://github.com/sanity-io/sdk/commit/84b79232b69a64936a8ddb90a073bdd45995a728)) by [@joshuaellis](https://github.com/joshuaellis)

### Dependencies

- The following workspace dependencies were updated
  - dependencies
    - @sanity/sdk bumped to 3.18.0

## 3.17.0

[Compare changes](https://github.com/sanity-io/sdk/compare/sdk-v3.16.0...sdk-v3.17.0)

_2026-11-26_

### Dependencies

- The following workspace dependencies were updated
  - dependencies
    - @sanity/sdk bumped to 3.17.0

## 3.16.0

[Compare changes](https://github.com/sanity-io/sdk/compare/sdk-v3.15.0...sdk-v3.16.0)

_2026-11-25_

### Features

- **preferences:** `useUserPreference` and `useUserPreferenceList` (and the underlying `userPreference` and `userPreferenceList` fetchers) now accept a `refetchInterval` option to adjust the polling interval in milliseconds or pass `false` to disable polling. Polling continues to default to 60 seconds. ([#1628](https://github.com/sanity-io/sdk/pull/1628)) ([7f79ae4](https://github.com/sanity-io/sdk/commit/7f79ae459a7a823ef1e25768ea8aa908a1018c96)) by [@binoy14](https://github.com/binoy14)
- **dashboard:** Dashboard views and web workers share one `View` and `WebWorker` type from `@sanity/sdk/dashboard`, replacing `DashboardView` and `DashboardWebWorker`. View hooks return `surface` and `application` instead of `type`. ([#1627](https://github.com/sanity-io/sdk/pull/1627)) ([9e33f8e](https://github.com/sanity-io/sdk/commit/9e33f8e148cc42b7a04e4f283043e0519a906803)) by [@gu-stav](https://github.com/gu-stav)

### Bug Fixes

- **dashboard:** Mark the `@sanity/sdk/dashboard` and `@sanity/sdk-react/dashboard` exports as beta. ([#1635](https://github.com/sanity-io/sdk/pull/1635)) ([4188783](https://github.com/sanity-io/sdk/commit/41887833ad3dc1c5076e2458fae2b6a92e1e4ec3)) by [@gu-stav](https://github.com/gu-stav)
- **deps:** Update dependencies: `groq@6.25.0`, `sanity@6.25.0` ([#1632](https://github.com/sanity-io/sdk/pull/1632)) ([1afa4a4](https://github.com/sanity-io/sdk/commit/1afa4a4f42f0fea6390715255ed41048425fbef8)) by [@squiggler-app](https://github.com/apps/squiggler-app)
- **deps:** Update dependencies: `@sanity/mutate@0.18.4`, `@sanity/types@6.25.0` ([#1613](https://github.com/sanity-io/sdk/pull/1613)) ([165da89](https://github.com/sanity-io/sdk/commit/165da896cd1800df82e627205b4f5545b2a5ae41)) by [@squiggler-app](https://github.com/apps/squiggler-app)

### Dependencies

- The following workspace dependencies were updated
  - dependencies
    - @sanity/sdk bumped to 3.16.0

## 3.15.0

### Minor Changes

- [#1606](https://github.com/sanity-io/sdk/pull/1606) [`f5812db`](https://github.com/sanity-io/sdk/commit/f5812db48623b6a808a137fa7054dba3d30553c9) Thanks [@joshuaellis](https://github.com/joshuaellis)! - `usePanel` returns `setMode` to change the panel's mode.

- [#1606](https://github.com/sanity-io/sdk/pull/1606) [`f5812db`](https://github.com/sanity-io/sdk/commit/f5812db48623b6a808a137fa7054dba3d30553c9) Thanks [@joshuaellis](https://github.com/joshuaellis)! - Dashboard panels can tell what kind of document an app has open: `document.type` is now required on the application context. Pass the document's `_type` alongside its `id` to `useApplicationContext`. `useAgentResourceContext` takes a new `documentType` option, and in a federated app it sends no document without one.

- [#1606](https://github.com/sanity-io/sdk/pull/1606) [`f5812db`](https://github.com/sanity-io/sdk/commit/f5812db48623b6a808a137fa7054dba3d30553c9) Thanks [@joshuaellis](https://github.com/joshuaellis)! - Export `WebWorkerProps` from the `dashboard` entries.

### Patch Changes

- [#1601](https://github.com/sanity-io/sdk/pull/1601) [`78ffd13`](https://github.com/sanity-io/sdk/commit/78ffd137086de1cdb3029c71747facd4ffdd8cb7) Thanks [@squiggler-app](https://github.com/apps/squiggler-app)! - Update dependencies: `groq-js@2.0.3`

- [#1606](https://github.com/sanity-io/sdk/pull/1606) [`f5812db`](https://github.com/sanity-io/sdk/commit/f5812db48623b6a808a137fa7054dba3d30553c9) Thanks [@joshuaellis](https://github.com/joshuaellis)! - Update dependencies: `groq@6.24.0`, `sanity@6.24.0`

- [#1606](https://github.com/sanity-io/sdk/pull/1606) [`f5812db`](https://github.com/sanity-io/sdk/commit/f5812db48623b6a808a137fa7054dba3d30553c9) Thanks [@joshuaellis](https://github.com/joshuaellis)! - Update dependencies: `@sanity/types@6.24.0`
- Updated dependencies [[`f5812db`](https://github.com/sanity-io/sdk/commit/f5812db48623b6a808a137fa7054dba3d30553c9), [`78ffd13`](https://github.com/sanity-io/sdk/commit/78ffd137086de1cdb3029c71747facd4ffdd8cb7), [`f5812db`](https://github.com/sanity-io/sdk/commit/f5812db48623b6a808a137fa7054dba3d30553c9), [`f5812db`](https://github.com/sanity-io/sdk/commit/f5812db48623b6a808a137fa7054dba3d30553c9), [`f5812db`](https://github.com/sanity-io/sdk/commit/f5812db48623b6a808a137fa7054dba3d30553c9), [`f5812db`](https://github.com/sanity-io/sdk/commit/f5812db48623b6a808a137fa7054dba3d30553c9), [`f5812db`](https://github.com/sanity-io/sdk/commit/f5812db48623b6a808a137fa7054dba3d30553c9), [`f5812db`](https://github.com/sanity-io/sdk/commit/f5812db48623b6a808a137fa7054dba3d30553c9), [`f5812db`](https://github.com/sanity-io/sdk/commit/f5812db48623b6a808a137fa7054dba3d30553c9), [`f5812db`](https://github.com/sanity-io/sdk/commit/f5812db48623b6a808a137fa7054dba3d30553c9)]:
  - @sanity/sdk@3.15.0

## 3.14.0

### Minor Changes

- [#1585](https://github.com/sanity-io/sdk/pull/1585) [`ca0be05`](https://github.com/sanity-io/sdk/commit/ca0be058155c7e4fc0ac3f6513b49fe526afabf2) Thanks [@joshuaellis](https://github.com/joshuaellis)! - Dashboard apps hosted on sanity.run load from their new address, `<slug>--apps--<organization-id>.sanity.run`.

### Patch Changes

- Updated dependencies [[`8a66d6a`](https://github.com/sanity-io/sdk/commit/8a66d6a3eeeee35dded6e14d3b2a31abc193ffc9), [`ca0be05`](https://github.com/sanity-io/sdk/commit/ca0be058155c7e4fc0ac3f6513b49fe526afabf2), [`b47dfbb`](https://github.com/sanity-io/sdk/commit/b47dfbb20d434019d0fd3f0870c9a7628c5ce066)]:
  - @sanity/sdk@3.14.0

## 3.13.0

### Minor Changes

- [#1477](https://github.com/sanity-io/sdk/pull/1477) [`bb54558`](https://github.com/sanity-io/sdk/commit/bb54558fe20794a9f465f212c9f623d24a30e910) Thanks [@stipsan](https://github.com/stipsan)! - Your `.groq` files now type your queries. `useQuery`, `getQueryState` and `resolveQuery` read the result and params types straight off a query imported through [`@sanity-labs/groq-content-mapper`](https://github.com/sanity-labs/groq-content-mapper): no generic to keep in sync, no registry entry, and params are checked too. This is experimental, and builds on `@sanity/client@8.11.0`.
  
  Before, you either wrote the type yourself or registered the query:
  
  ```tsx
  const {data} = useQuery<Movie | null>({query: '*[_type == "movie" && _id == $id][0]', params: {id}})
  ```
  
  After:
  
  ```tsx
  import movieById from './movieById.groq' with {type: 'text'}
  
  const {data} = useQuery({query: movieById, params: {id}})
  //     ^? Movie | null, and params that don't match the query are a type error
  ```
  
  Plain strings, `defineQuery`, explicit generics, Typegen registrations and a query typed `any` resolve exactly as before. The brand carries no project or dataset and overrides the handle, like an explicit generic, so keep each dataset's `.groq` files in that dataset's `schemas` folder.

- [#1559](https://github.com/sanity-io/sdk/pull/1559) [`58c8478`](https://github.com/sanity-io/sdk/commit/58c8478a85ae455e2469ebe3ed4a3edd72174a11) Thanks [@gu-stav](https://github.com/gu-stav)! - `useApplication` from `@sanity/sdk-react/dashboard` finds an application by id or slug.

- [#1509](https://github.com/sanity-io/sdk/pull/1509) [`e513a93`](https://github.com/sanity-io/sdk/commit/e513a93ccad172cbb3aec7c6df48696f788e6228) Thanks [@ryanbonial](https://github.com/ryanbonial)! - Apps built with the SDK now send unexpected SDK errors to Sanity's error tracking, through the `api.sanity.io` intake tunnel. This applies whether the app bundles the SDK or loads it with auto-updates. `@sanity/sdk` adds `@sentry/browser` as a dependency, loaded lazily the first time an SDK error boundary catches an unexpected error.
  
  Only errors thrown by SDK code that reach the `SDKProvider` or `AuthBoundary` error boundaries are reported. Errors from your own components are not, unless they wrap an SDK error as their `cause`. In that case the event includes your error's message and stack along with the SDK error. Expected SDK errors (document actions, message bus, Sanity API 4xx and 5xx responses, network failures, aborted requests), authentication and configuration errors, and CORS errors are not reported.
  
  Each event carries the error message and stack trace as they are, which includes the URLs of your app's script files. It also carries the SDK version, the name of the boundary that caught the error, and whether the app loads the SDK with auto-updates. The SDK adds no cookies, headers, request bodies, user details, or IP address. A page sends at most 10 events.
  
  Nothing is sent from local or development hosts (`localhost`, loopback and private network addresses, `*.localhost` and `*.local` names, and `file://` pages), from tests that render in jsdom or happy-dom, or from browsers driven by test automation such as Playwright or Cypress. To turn reporting on in those places while debugging, set `localStorage.SANITY_DEBUG_ERROR_REPORTING`.

- [#1527](https://github.com/sanity-io/sdk/pull/1527) [`4a32181`](https://github.com/sanity-io/sdk/commit/4a3218152c9f5d4234256dff58b4da17e57b0888) Thanks [@joshuaellis](https://github.com/joshuaellis)! - `useUserPreference` reads a signed-in user's preference, like a list's layout, and `useUpdateUserPreference` changes it: pass a value, a function of the value on screen, or `undefined` to go back to the default. A change shows at once, sticks across reloads and browsers, and goes back if the API refuses it.

- [#1528](https://github.com/sanity-io/sdk/pull/1528) [`481f36d`](https://github.com/sanity-io/sdk/commit/481f36d4e4708428583dfd87614cbe78c64c198a) Thanks [@joshuaellis](https://github.com/joshuaellis)! - `useUpdateUserPreference` changes a list preference, like starring and unstarring a project, by sending only the items added and removed, so a change made in another tab or browser is kept. A change shows at once, and goes back if the API refuses it, like when the list already holds 100 items.

- [#1530](https://github.com/sanity-io/sdk/pull/1530) [`875db09`](https://github.com/sanity-io/sdk/commit/875db0990710f4b6dad8c78d7f563a0a2e83002b) Thanks [@joshuaellis](https://github.com/joshuaellis)! - Preference hooks take `shared: true` to read and change the value everyone in a project or organization shares, for keys that have one, and `resourceType` to pick a project or an organization for a key stored in both. A preference says whether its value is the default (`isDefault`), shared (`shared`) or stored in a `resourceType`, and `canEdit` says whether the signed-in user can change it.

- [#1532](https://github.com/sanity-io/sdk/pull/1532) [`125f0b0`](https://github.com/sanity-io/sdk/commit/125f0b0139cfb902f3b4069f074ea4c2322d4761) Thanks [@joshuaellis](https://github.com/joshuaellis)! - `useUserPreferenceList` reads a long personal preference list, like Vision's saved queries, a page at a time with `loadMore`, and `useUpdateUserPreferenceList` saves or removes one item at a time. Outside React, `userPreferenceList` and `updateUserPreferenceListItem` do the same.

- [#1566](https://github.com/sanity-io/sdk/pull/1566) [`0669da8`](https://github.com/sanity-io/sdk/commit/0669da810ad3bb6abb28b594d4cda5858293951c) Thanks [@gu-stav](https://github.com/gu-stav)! - `usePanel` and `useView` from `@sanity/sdk-react/dashboard` return the view a component renders in. `usePanel` also returns `onClose`, which closes the panel.

- [#1568](https://github.com/sanity-io/sdk/pull/1568) [`d8df154`](https://github.com/sanity-io/sdk/commit/d8df154bcd47d7a1ab7535b068d3f6caaa89b1ef) Thanks [@gu-stav](https://github.com/gu-stav)! - `useTile` and `useAssetSource` from `@sanity/sdk-react/dashboard` return the tile or asset source view a component renders in.

- [#1572](https://github.com/sanity-io/sdk/pull/1572) [`fae6e5a`](https://github.com/sanity-io/sdk/commit/fae6e5a75857dfbcba91efa12b766efd2e9e7c56) Thanks [@joshuaellis](https://github.com/joshuaellis)! - When `useUsers` can't load the next page, the users already shown stay on screen and the failure is on its new `error` field, so the app can call `loadMore` again. The beta `getUsersState`, `resolveUsers` and `loadMoreUsers` in `@sanity/sdk` are deprecated, as is the `userId` option of `useUsers`: read a list of users with `useUsers`, and one user with `useUser`. They're removed in the next major.

- [#1570](https://github.com/sanity-io/sdk/pull/1570) [`827c11f`](https://github.com/sanity-io/sdk/commit/827c11fc18746d8f35ecc3bc55ce1d4e2afa7087) Thanks [@joshuaellis](https://github.com/joshuaellis)! - `useApplications` reads an organization's applications a page at a time: `loadMore` adds the next page to `data.data`, `hasMore` says whether there is one, and `isPending` is true while it loads. A failed `loadMore` keeps the applications already shown and sets `error`. The `cursor` option is deprecated.

- [#1571](https://github.com/sanity-io/sdk/pull/1571) [`9ecad2e`](https://github.com/sanity-io/sdk/commit/9ecad2ebdae335946ff2b9d8665205c56aee8089) Thanks [@joshuaellis](https://github.com/joshuaellis)! - `useInstallations` reads an organization's installations a page at a time: `loadMore` adds the next page to `data.data`, `hasMore` says whether there is one, and `isPending` is true while it loads. A failed `loadMore` keeps the installations already shown and sets `error`. The `cursor` option is deprecated.

- [#1560](https://github.com/sanity-io/sdk/pull/1560) [`e307c7e`](https://github.com/sanity-io/sdk/commit/e307c7e69a913679f735824f994eae56098c98ea) Thanks [@gu-stav](https://github.com/gu-stav)! - Add `useApplicationId` to `@sanity/sdk-react/dashboard`, which returns the app's own id.

### Patch Changes

- [#1525](https://github.com/sanity-io/sdk/pull/1525) [`3fbddd7`](https://github.com/sanity-io/sdk/commit/3fbddd79735416d310eff5a57ceaa04bb94fa44d) Thanks [@squiggler-app](https://github.com/apps/squiggler-app)! - Update dependencies: `@module-federation/runtime@2.9.3`

- [#1523](https://github.com/sanity-io/sdk/pull/1523) [`76cf050`](https://github.com/sanity-io/sdk/commit/76cf0501844def8f5c5e705d172bf34438570a9b) Thanks [@squiggler-app](https://github.com/apps/squiggler-app)! - Update dependencies: `groq@6.23.0`, `sanity@6.23.0`

- [#1512](https://github.com/sanity-io/sdk/pull/1512) [`8a9995f`](https://github.com/sanity-io/sdk/commit/8a9995f88100b6f5e91c6d262932b07a7c9b35b4) Thanks [@squiggler-app](https://github.com/apps/squiggler-app)! - Update dependencies: `@sanity/client@8.15.1`, `@sanity/types@6.23.0`

- [#1546](https://github.com/sanity-io/sdk/pull/1546) [`431f5a9`](https://github.com/sanity-io/sdk/commit/431f5a909298f64fb0e7459d4851435b9b06db62) Thanks [@squiggler-app](https://github.com/apps/squiggler-app)! - Update dependencies: `zustand@5.1.0`
- Updated dependencies [[`bb54558`](https://github.com/sanity-io/sdk/commit/bb54558fe20794a9f465f212c9f623d24a30e910), [`3fbddd7`](https://github.com/sanity-io/sdk/commit/3fbddd79735416d310eff5a57ceaa04bb94fa44d), [`76cf050`](https://github.com/sanity-io/sdk/commit/76cf0501844def8f5c5e705d172bf34438570a9b), [`8a9995f`](https://github.com/sanity-io/sdk/commit/8a9995f88100b6f5e91c6d262932b07a7c9b35b4), [`431f5a9`](https://github.com/sanity-io/sdk/commit/431f5a909298f64fb0e7459d4851435b9b06db62), [`f01c79f`](https://github.com/sanity-io/sdk/commit/f01c79f72737d735bec469ac58da08680a3cdfff), [`e513a93`](https://github.com/sanity-io/sdk/commit/e513a93ccad172cbb3aec7c6df48696f788e6228), [`4a32181`](https://github.com/sanity-io/sdk/commit/4a3218152c9f5d4234256dff58b4da17e57b0888), [`4a32181`](https://github.com/sanity-io/sdk/commit/4a3218152c9f5d4234256dff58b4da17e57b0888), [`481f36d`](https://github.com/sanity-io/sdk/commit/481f36d4e4708428583dfd87614cbe78c64c198a), [`875db09`](https://github.com/sanity-io/sdk/commit/875db0990710f4b6dad8c78d7f563a0a2e83002b), [`125f0b0`](https://github.com/sanity-io/sdk/commit/125f0b0139cfb902f3b4069f074ea4c2322d4761), [`7518e43`](https://github.com/sanity-io/sdk/commit/7518e431f68458814fb1f6ade5b585f782e477fc), [`b450a60`](https://github.com/sanity-io/sdk/commit/b450a609697d28c2c591278a30ae0e0eab7afc22), [`c21d7da`](https://github.com/sanity-io/sdk/commit/c21d7da704808f814a68307891bed9157d8d3a67), [`e00e43f`](https://github.com/sanity-io/sdk/commit/e00e43f7e90f5e086494be1c9de3b7dbe1f93fbc), [`a268013`](https://github.com/sanity-io/sdk/commit/a268013cc9920afff4d09dfab42a3ff0a9d82fcc), [`fae6e5a`](https://github.com/sanity-io/sdk/commit/fae6e5a75857dfbcba91efa12b766efd2e9e7c56), [`827c11f`](https://github.com/sanity-io/sdk/commit/827c11fc18746d8f35ecc3bc55ce1d4e2afa7087), [`9ecad2e`](https://github.com/sanity-io/sdk/commit/9ecad2ebdae335946ff2b9d8665205c56aee8089), [`205a45f`](https://github.com/sanity-io/sdk/commit/205a45fc89ccea2bfb4edd4eff109ece76281812)]:
  - @sanity/sdk@3.13.0

## 3.12.0

### Minor Changes

- [#1503](https://github.com/sanity-io/sdk/pull/1503) [`db8fa49`](https://github.com/sanity-io/sdk/commit/db8fa49ba31241710c8f4d33c246f2e4110a42ad) Thanks [@joshuaellis](https://github.com/joshuaellis)! - Each message bus connection has a `key`, sent with every message, and can name the key of the connection that rendered it as its `parentKey`. When the Dashboard renders an app inside another app, the app connects with that parent, and the Dashboard hears it only while it hears the parent.
  
  The SDK now reads an app's module id from the root context the Sanity CLI provides, not the separate module context. Update the Sanity CLI and the SDK together: with only one of them updated, an app connects with its app id instead of its module id.

### Patch Changes

- [#1506](https://github.com/sanity-io/sdk/pull/1506) [`fc337f6`](https://github.com/sanity-io/sdk/commit/fc337f62c8a4031cbbea7359e6ab9442d6c0af62) Thanks [@gu-stav](https://github.com/gu-stav)! - `useNavigate` keeps the app's router at the location the Dashboard committed for it. The app now also follows back and forward navigations, and navigations the Dashboard made while the app was in the background.

- [#1501](https://github.com/sanity-io/sdk/pull/1501) [`aea75c5`](https://github.com/sanity-io/sdk/commit/aea75c53e47023ca96e3e8b104a4c256854192cc) Thanks [@squiggler-app](https://github.com/apps/squiggler-app)! - Update dependencies: `groq@6.21.0`, `sanity@6.21.0`

- [#1500](https://github.com/sanity-io/sdk/pull/1500) [`f39479f`](https://github.com/sanity-io/sdk/commit/f39479f1c0986f1df358302cfcfddc6750150568) Thanks [@squiggler-app](https://github.com/apps/squiggler-app)! - Update dependencies: `@sanity/client@8.14.1`
- Updated dependencies [[`aea75c5`](https://github.com/sanity-io/sdk/commit/aea75c53e47023ca96e3e8b104a4c256854192cc), [`f39479f`](https://github.com/sanity-io/sdk/commit/f39479f1c0986f1df358302cfcfddc6750150568), [`db8fa49`](https://github.com/sanity-io/sdk/commit/db8fa49ba31241710c8f4d33c246f2e4110a42ad)]:
  - @sanity/sdk@3.12.0

## 3.11.0

### Minor Changes

- [#1181](https://github.com/sanity-io/sdk/pull/1181) [`1ce1a00`](https://github.com/sanity-io/sdk/commit/1ce1a0059fa01e928fabafef1e784cf28619dca2) Thanks [@pepahlavacek](https://github.com/pepahlavacek)! - Add comments backed by the organization Comments API under `@sanity/sdk/collaboration` and `@sanity/sdk-react/collaboration`, in beta. The hooks keep the root names (`useComments`, `useCommentThreads`, `useCommentActions`) and add `useCommentsQuery` and `buildCommentThreads` for comments across documents, reactions, `updateCommentAnchor`, and comments on a whole document. See the [Collaboration guide](https://github.com/sanity-io/sdk/blob/main/packages/react/guides/Collaboration.md).
  
  The comment APIs on the package roots, which read the add-on dataset, are deprecated and will be removed in the next major. Don't switch until your Studio reads the Comments API and your existing comments are migrated, or your app and your Studio will show different comments. See the [Migration guide](https://github.com/sanity-io/sdk/blob/main/packages/react/guides/0-Migration-Guide.md).

- [#1181](https://github.com/sanity-io/sdk/pull/1181) [`1ce1a00`](https://github.com/sanity-io/sdk/commit/1ce1a0059fa01e928fabafef1e784cf28619dca2) Thanks [@pepahlavacek](https://github.com/pepahlavacek)! - Add `organizationId` to the Sanity config for apps running outside the Dashboard. Organization user lists use it, and `AuthBoundary` checks it against each project's organization the way it already checks the Dashboard's.

- [#1492](https://github.com/sanity-io/sdk/pull/1492) [`02495b5`](https://github.com/sanity-io/sdk/commit/02495b524fa0c4776c023aa692c87ff622c21965) Thanks [@joshuaellis](https://github.com/joshuaellis)! - When the Dashboard removes an app it rendered, `ResourceProvider` disposes the Sanity instance it created, which closes the app's message bus connection. An app the Dashboard only hides keeps its instance and connection. An SDK action that reaches the message bus after the app was removed now throws instead of opening a connection that never closes.

- [#1489](https://github.com/sanity-io/sdk/pull/1489) [`9aa8763`](https://github.com/sanity-io/sdk/commit/9aa8763a041fc407bd7c8a1ed3d20b8ed51e361d) Thanks [@joshuaellis](https://github.com/joshuaellis)! - A message bus refusal can say how to fix it. `message.reject` and `MessageBusClient.reject` take an optional `{fix, docsUrl}`, and the `MessageBusError` an `emit()` or `query()` rejects with carries them as `fix` and `docsUrl`.

### Patch Changes

- [#1488](https://github.com/sanity-io/sdk/pull/1488) [`dd01d63`](https://github.com/sanity-io/sdk/commit/dd01d633bb3a773789e3cb3c4e2affd6827b605c) Thanks [@squiggler-app](https://github.com/apps/squiggler-app)! - Update dependencies: `@sanity/client@8.13.0`, `@sanity/types@6.21.0`

- [#1493](https://github.com/sanity-io/sdk/pull/1493) [`17d127a`](https://github.com/sanity-io/sdk/commit/17d127add5ee859eb0ea580b0db71a10d5ec5475) Thanks [@squiggler-app](https://github.com/apps/squiggler-app)! - Update dependencies: `zustand@5.0.16`
- Updated dependencies [[`1ce1a00`](https://github.com/sanity-io/sdk/commit/1ce1a0059fa01e928fabafef1e784cf28619dca2), [`1ce1a00`](https://github.com/sanity-io/sdk/commit/1ce1a0059fa01e928fabafef1e784cf28619dca2), [`dd01d63`](https://github.com/sanity-io/sdk/commit/dd01d633bb3a773789e3cb3c4e2affd6827b605c), [`17d127a`](https://github.com/sanity-io/sdk/commit/17d127add5ee859eb0ea580b0db71a10d5ec5475), [`8cf17ca`](https://github.com/sanity-io/sdk/commit/8cf17cacc64b53c8423d4345aa77ee4955349f05), [`02495b5`](https://github.com/sanity-io/sdk/commit/02495b524fa0c4776c023aa692c87ff622c21965), [`9aa8763`](https://github.com/sanity-io/sdk/commit/9aa8763a041fc407bd7c8a1ed3d20b8ed51e361d)]:
  - @sanity/sdk@3.11.0

## 3.10.0

### Minor Changes

- [#1413](https://github.com/sanity-io/sdk/pull/1413) [`8fab095`](https://github.com/sanity-io/sdk/commit/8fab095b9ccfde6cdc19e59f32ffc20780b73887) Thanks [@gu-stav](https://github.com/gu-stav)! - `createRemoteInstance`'s `registerRemotes` accepts `{force: true}` to replace a registered remote, so a host can load an application's latest code without reloading the page.

- [#1406](https://github.com/sanity-io/sdk/pull/1406) [`4f6e947`](https://github.com/sanity-io/sdk/commit/4f6e9473e73f0aec7365233d1175d6e1b2bf9756) Thanks [@joshuaellis](https://github.com/joshuaellis)! - The `application` fetcher and `useApplication` accept an `organizationId`, so an application can be looked up by its slug, which is only unique within an organization.

- [#1416](https://github.com/sanity-io/sdk/pull/1416) [`dd2a1ae`](https://github.com/sanity-io/sdk/commit/dd2a1ae6a6e49a321f3b06e0bc066f6d4b06365f) Thanks [@joshuaellis](https://github.com/joshuaellis)! - A dashboard view can post to its application's workers and listen to their messages with `useWorker`. On a topic only the dashboard can answer, an application now receives only its own application's events.

- [#1427](https://github.com/sanity-io/sdk/pull/1427) [`357a04d`](https://github.com/sanity-io/sdk/commit/357a04d8f3b8771cb4cfc59d97ca217ce315328f) Thanks [@gu-stav](https://github.com/gu-stav)! - `urlFor.studios(id).workspace()` takes the workspace and links to its `basePath` instead of its name, so a workspace whose base path differs from its name, such as `default` at `/`, links to the right path.

- [#1435](https://github.com/sanity-io/sdk/pull/1435) [`6c5f3ee`](https://github.com/sanity-io/sdk/commit/6c5f3ee2730f815e58af785ef659adadd8bb1dc6) Thanks [@gu-stav](https://github.com/gu-stav)! - `useNavigateToStudioDocument` opens the studio at its slug in the Dashboard.

### Patch Changes

- [#1430](https://github.com/sanity-io/sdk/pull/1430) [`510874b`](https://github.com/sanity-io/sdk/commit/510874b4cb53152f52a4e5ddf31f5de23298cd9d) Thanks [@ryanbonial](https://github.com/ryanbonial)! - Projection results from `useDocumentProjection`, `getProjectionState`, and `resolveProjection` now type the `_status` field the SDK adds to every result. `DocumentStatus` is exported for typing it.

- [#1479](https://github.com/sanity-io/sdk/pull/1479) [`ddf390b`](https://github.com/sanity-io/sdk/commit/ddf390ba6e63ba3f87ecf41af58762379f42a42b) Thanks [@squiggler-app](https://github.com/apps/squiggler-app)! - Update dependencies: `groq-js@2.0.1`

- [#1448](https://github.com/sanity-io/sdk/pull/1448) [`0ce5d32`](https://github.com/sanity-io/sdk/commit/0ce5d32d11b64b94f3bb5dab606d82316a3a131e) Thanks [@squiggler-app](https://github.com/apps/squiggler-app)! - Update dependencies: `@sanity/bifur-client@2.0.2`

- [#1441](https://github.com/sanity-io/sdk/pull/1441) [`852404b`](https://github.com/sanity-io/sdk/commit/852404b6c3f5060b9d866a8b9c9fbe7d69e5c1cc) Thanks [@squiggler-app](https://github.com/apps/squiggler-app)! - Update dependencies: `@sanity/diff-patch@7.0.0`

- [#1375](https://github.com/sanity-io/sdk/pull/1375) [`8cf8c0e`](https://github.com/sanity-io/sdk/commit/8cf8c0ecfeefafb171611050e3f41c072af81903) Thanks [@squiggler-app](https://github.com/apps/squiggler-app)! - Update dependencies: `groq@6.20.0`, `sanity@6.20.0`

- [#1451](https://github.com/sanity-io/sdk/pull/1451) [`7287d11`](https://github.com/sanity-io/sdk/commit/7287d11e7150f36b42f4dc93fb3957885b68c8b2) Thanks [@squiggler-app](https://github.com/apps/squiggler-app)! - Update dependencies: `@sanity/client@8.11.0`

- [#1432](https://github.com/sanity-io/sdk/pull/1432) [`ccb67c6`](https://github.com/sanity-io/sdk/commit/ccb67c6a12df0bde98c8d54675077b63c01c2b62) Thanks [@joshuaellis](https://github.com/joshuaellis)! - Checking permissions on a document the user cannot read now fails with the read error instead of loading forever.

- [#1419](https://github.com/sanity-io/sdk/pull/1419) [`dbaee66`](https://github.com/sanity-io/sdk/commit/dbaee668d5458c8a247d39a05f76ffcb96d89ba5) Thanks [@joshuaellis](https://github.com/joshuaellis)! - `useApplication` and the `application` fetcher find an application by its slug again when given an `organizationId`.

- [#1431](https://github.com/sanity-io/sdk/pull/1431) [`dc2c984`](https://github.com/sanity-io/sdk/commit/dc2c9846a74037908abdbcae54de3e2be19efc28) Thanks [@joshuaellis](https://github.com/joshuaellis)! - `useWorker` returns the same client when a component's first render suspends, so a view that suspends on a worker's reply no longer posts to the worker again on every retry.

- [#1475](https://github.com/sanity-io/sdk/pull/1475) [`f0cb568`](https://github.com/sanity-io/sdk/commit/f0cb568ab1ece1bb3650190ad1f2aa82dd0055fc) Thanks [@gu-stav](https://github.com/gu-stav)! - Auto-updating apps can load `@sanity/sdk` and `@sanity/sdk-react` subpaths from the module CDN again.

- [#1305](https://github.com/sanity-io/sdk/pull/1305) [`560e927`](https://github.com/sanity-io/sdk/commit/560e9278702259b481f5ca26d5207ccc8a671b74) Thanks [@ryanbonial](https://github.com/ryanbonial)! - `useDocumentProjection` keeps its subscription when a component re-renders with a handle that has the same values, such as handles from a refetched `useDocuments` list.
- Updated dependencies [[`7c3bf20`](https://github.com/sanity-io/sdk/commit/7c3bf206667386a21943088c749aabe2938dd359), [`907d914`](https://github.com/sanity-io/sdk/commit/907d9147d8f06b7d8913f1a7e93d4c0e43d5286e), [`510874b`](https://github.com/sanity-io/sdk/commit/510874b4cb53152f52a4e5ddf31f5de23298cd9d), [`ddf390b`](https://github.com/sanity-io/sdk/commit/ddf390ba6e63ba3f87ecf41af58762379f42a42b), [`0ce5d32`](https://github.com/sanity-io/sdk/commit/0ce5d32d11b64b94f3bb5dab606d82316a3a131e), [`852404b`](https://github.com/sanity-io/sdk/commit/852404b6c3f5060b9d866a8b9c9fbe7d69e5c1cc), [`8cf8c0e`](https://github.com/sanity-io/sdk/commit/8cf8c0ecfeefafb171611050e3f41c072af81903), [`7287d11`](https://github.com/sanity-io/sdk/commit/7287d11e7150f36b42f4dc93fb3957885b68c8b2), [`ccb67c6`](https://github.com/sanity-io/sdk/commit/ccb67c6a12df0bde98c8d54675077b63c01c2b62), [`dbaee66`](https://github.com/sanity-io/sdk/commit/dbaee668d5458c8a247d39a05f76ffcb96d89ba5), [`4f6e947`](https://github.com/sanity-io/sdk/commit/4f6e9473e73f0aec7365233d1175d6e1b2bf9756), [`dd2a1ae`](https://github.com/sanity-io/sdk/commit/dd2a1ae6a6e49a321f3b06e0bc066f6d4b06365f), [`85a87d9`](https://github.com/sanity-io/sdk/commit/85a87d99db0d7b0ec311f5c13e79b3beb85bf5e3), [`ea0c3bc`](https://github.com/sanity-io/sdk/commit/ea0c3bca0f8a3d1316c168197f5a5b02ff3e1dd6), [`f944cc9`](https://github.com/sanity-io/sdk/commit/f944cc956984d861eed81cd2353464357c1bf78f), [`dc2c984`](https://github.com/sanity-io/sdk/commit/dc2c9846a74037908abdbcae54de3e2be19efc28), [`f0cb568`](https://github.com/sanity-io/sdk/commit/f0cb568ab1ece1bb3650190ad1f2aa82dd0055fc), [`97da49f`](https://github.com/sanity-io/sdk/commit/97da49f139d6e3f38913d7678d02fd5b91c96ad4), [`9fa66b1`](https://github.com/sanity-io/sdk/commit/9fa66b102cee4cf8ebb12ac733c4e3639f239953)]:
  - @sanity/sdk@3.10.0

## 3.9.1

### Patch Changes

- [#1394](https://github.com/sanity-io/sdk/pull/1394) [`3423b24`](https://github.com/sanity-io/sdk/commit/3423b243b0c923a317230f5b43e0a4796f86c9a3) Thanks [@ryanbonial](https://github.com/ryanbonial)! - `createDocumentHandle`, `createDocumentTypeHandle`, and `createDatasetHandle` keep `projectId` and `dataset` as literal types when called inline where a typed handle is expected, such as a prop typed `DocumentHandle<'movie', 'production', 'abc123'>`, a variable annotated with that type, or `useState<DocumentHandle<…>>(createDocumentHandle(…))`. In 3.9.0 these inferred `string` and failed to compile.
- Updated dependencies [[`3423b24`](https://github.com/sanity-io/sdk/commit/3423b243b0c923a317230f5b43e0a4796f86c9a3)]:
  - @sanity/sdk@3.9.1

## 3.9.0

### Minor Changes

- [#1377](https://github.com/sanity-io/sdk/pull/1377) [`78858a0`](https://github.com/sanity-io/sdk/commit/78858a0c69814402bfcf4c3a32a8671c9c53c1c5) Thanks [@ryanbonial](https://github.com/ryanbonial)! - `defineProjection` accepts the document type as an optional first argument, as in
  `defineProjection('book', '{title}')`, and still returns the projection string unchanged.
  Typegen evaluates a projection that names its document type for that type only, instead of for
  every document type in the schema. `useDocumentProjection` with a handle whose document type is
  only known as `string`, such as one from `useDocuments` called without a literal document type,
  now resolves to the projection's result across the document types it was generated for, instead
  of `never`.

- [#1384](https://github.com/sanity-io/sdk/pull/1384) [`091a5aa`](https://github.com/sanity-io/sdk/commit/091a5aa4659de48c1e789c7578fc0382d49975e1) Thanks [@ryanbonial](https://github.com/ryanbonial)! - `createDocumentHandle`, `createDocumentTypeHandle`, and `createDatasetHandle` return `projectId`
  and `dataset` as required when both are passed as strings. Reading
  `createDocumentHandle({projectId: 'abc123', dataset: 'production', ...}).projectId` is now typed
  `'abc123'` instead of `'abc123' | undefined`. Handles that omit either field, or pass one typed
  `string | undefined`, return the same type as before.
  
  A variable, `useState` value, or React context whose type is inferred from one of these handles
  now requires both fields. Assigning, comparing, or providing a handle whose `projectId` and
  `dataset` are optional, such as a `DocumentHandle` prop or a `useDocuments` result, no longer
  compiles, and neither does setting either field to `undefined`. Annotate the type with the
  project and dataset to accept those handles and keep Typegen inference, for example
  `useState<DocumentHandle<'author', 'production', 'abc123'>>(createDocumentHandle(...))`.

- [#1391](https://github.com/sanity-io/sdk/pull/1391) [`85e0390`](https://github.com/sanity-io/sdk/commit/85e0390f72203035ff76e46f552e9a8c92d8da95) Thanks [@ryanbonial](https://github.com/ryanbonial)! - Explain what to do when the signed-in account isn't a member of the project a request was made
  against. `useQuery`, `useDocuments`, and `usePaginatedDocuments` now throw this
  `projectUserNotFoundError` with a message that names the sign-in method, such as Google or SSO,
  and tells the user to sign in with the account that has access. It replaces the API's
  `project user not found for user ID ...` message, so error boundaries that render
  `error.message` show the explanation. When no app error boundary catches the error, the SDK's
  error screen shows the signed-in account, explains that each sign-in method is a separate
  account, and offers to sign out and switch accounts in standalone apps.
  
  Call `getProjectAccessErrorProjectId(error)` in an app error boundary to read the ID of the
  project that rejected the request, and rethrow the error when the app can't work without that
  project to show the SDK's error screen instead.

- [#1282](https://github.com/sanity-io/sdk/pull/1282) [`8c9a88b`](https://github.com/sanity-io/sdk/commit/8c9a88b1bb7372552bcf03c023c982880fe15d72) Thanks [@ryanbonial](https://github.com/ryanbonial)! - Resolve document, query, and projection types from the client's resource registries.
  Keep project and dataset types when `useDocument` selects a field, and support document
  registrations declared as interfaces or type aliases. Saved experimental Typegen output
  continues to use the legacy resolvers for resources without a new registration.

### Patch Changes

- [#1358](https://github.com/sanity-io/sdk/pull/1358) [`555f489`](https://github.com/sanity-io/sdk/commit/555f48995bed8fcf4e866c1cae1e5dd04f7e20e1) Thanks [@gu-stav](https://github.com/gu-stav)! - Ask the dashboard for access to the project that rejected the request, so apps configured with `resources` get the access prompt too.

- [#1392](https://github.com/sanity-io/sdk/pull/1392) [`01fa21d`](https://github.com/sanity-io/sdk/commit/01fa21d32227a4248f4d0c90dfc4a3abb4871d7d) Thanks [@ryanbonial](https://github.com/ryanbonial)! - Hovers and type errors for document hooks show a document type that Typegen generated by its own name, such as `Movie`, instead of `DocumentRecord<Movie>`. The type itself is unchanged.

- [#1387](https://github.com/sanity-io/sdk/pull/1387) [`4c85aed`](https://github.com/sanity-io/sdk/commit/4c85aedddef2d03c26d9ff69537db85902a71b6b) Thanks [@joshuaellis](https://github.com/joshuaellis)! - `useNavigate` from `@sanity/sdk-react/dashboard` no longer needs a callback. Call `useNavigate()` when your app only sends the user somewhere, and pass a callback when your app has its own router that must follow navigations from the Dashboard.
- Updated dependencies [[`78858a0`](https://github.com/sanity-io/sdk/commit/78858a0c69814402bfcf4c3a32a8671c9c53c1c5), [`091a5aa`](https://github.com/sanity-io/sdk/commit/091a5aa4659de48c1e789c7578fc0382d49975e1), [`85e0390`](https://github.com/sanity-io/sdk/commit/85e0390f72203035ff76e46f552e9a8c92d8da95), [`01fa21d`](https://github.com/sanity-io/sdk/commit/01fa21d32227a4248f4d0c90dfc4a3abb4871d7d), [`8c9a88b`](https://github.com/sanity-io/sdk/commit/8c9a88b1bb7372552bcf03c023c982880fe15d72)]:
  - @sanity/sdk@3.9.0

## 3.8.0

### Minor Changes

- [#1349](https://github.com/sanity-io/sdk/pull/1349) [`5d54e86`](https://github.com/sanity-io/sdk/commit/5d54e864646f90f0ccdba9973c865eee5833d95c) Thanks [@gu-stav](https://github.com/gu-stav)! - Ask the dashboard for project access over the message bus, and don't log out on other 401s when a bus is installed.

- [#1361](https://github.com/sanity-io/sdk/pull/1361) [`7182edc`](https://github.com/sanity-io/sdk/commit/7182edc83117b7be9a5f330389fdb1359b917111) Thanks [@joshuaellis](https://github.com/joshuaellis)! - `useUsers` now returns `totalCount`, the number of users the resource has, including those not fetched yet.

### Patch Changes

- [#1367](https://github.com/sanity-io/sdk/pull/1367) [`f0dc3d6`](https://github.com/sanity-io/sdk/commit/f0dc3d69cea192585681ba0d4f5946fa60f75dc7) Thanks [@squiggler-app](https://github.com/apps/squiggler-app)! - Update dependencies: `@module-federation/runtime@2.9.2`

- [#1372](https://github.com/sanity-io/sdk/pull/1372) [`1d9cc7d`](https://github.com/sanity-io/sdk/commit/1d9cc7d8d7ad0cc3fc837937b0b8f03b336bd1a7) Thanks [@squiggler-app](https://github.com/apps/squiggler-app)! - Update dependencies: `reselect@5.3.0`

- [#1346](https://github.com/sanity-io/sdk/pull/1346) [`6dce406`](https://github.com/sanity-io/sdk/commit/6dce406127025b649028425b22ac20a8a197ddec) Thanks [@squiggler-app](https://github.com/apps/squiggler-app)! - Update dependencies: `@sanity/client@8.9.0`, `@sanity/diff-match-patch@3.2.1`, `@sanity/pkg-utils@13.0.4`, `@sanity/types@6.17.0`
- Updated dependencies [[`8f6f9ab`](https://github.com/sanity-io/sdk/commit/8f6f9ab54c5fcfeed775cdf03d18ee6312cb9427), [`c1f6fce`](https://github.com/sanity-io/sdk/commit/c1f6fce7f64e8f78ce6f53525e07c498703f7cc9), [`2a5c3ba`](https://github.com/sanity-io/sdk/commit/2a5c3badb54f31181d5ccccdd85fcd5b32d71ddc), [`f0dc3d6`](https://github.com/sanity-io/sdk/commit/f0dc3d69cea192585681ba0d4f5946fa60f75dc7), [`1d9cc7d`](https://github.com/sanity-io/sdk/commit/1d9cc7d8d7ad0cc3fc837937b0b8f03b336bd1a7), [`6dce406`](https://github.com/sanity-io/sdk/commit/6dce406127025b649028425b22ac20a8a197ddec)]:
  - @sanity/sdk@3.8.0

## 3.7.0

### Patch Changes

- Updated dependencies [[`46ec927`](https://github.com/sanity-io/sdk/commit/46ec9278d44f5a9b75b48401df8c2131b322da88)]:
  - @sanity/sdk@3.7.0

## 3.6.0

### Minor Changes

> [!NOTE]
> `SanityApp` and `ResourceProvider` no longer dispose their Sanity instance when they unmount. The instance and the stores it created now live until the page reloads. This fixes SDK apps crashing when React `<Activity>` hides and shows them, since React runs the same cleanup for a hidden tree as for an unmounted one. Tests that relied on unmounting to clean up now need to dispose the instance themselves, see [#1322](https://github.com/sanity-io/sdk/pull/1322) below.

- [#1319](https://github.com/sanity-io/sdk/pull/1319) [`c307818`](https://github.com/sanity-io/sdk/commit/c3078180d24b5001c49c8e1108d421b6bb166435) Thanks [@gu-stav](https://github.com/gu-stav)! - `useFavorite` and `useUpdateFavorite` work under the message bus through the new `favorites.documents` and `favorites.update` topics.

- [#1326](https://github.com/sanity-io/sdk/pull/1326) [`e83f11c`](https://github.com/sanity-io/sdk/commit/e83f11c0ffdf287eef092094ce558341eaceb04d) Thanks [@joshuaellis](https://github.com/joshuaellis)! - Hidden or unmounted SDK apps close their live connections and presence session about a second after nothing uses them, and reopen them when shown again. `reportPresence` from `@sanity/sdk` now only announces while something subscribes to `getPresence` or `getDocumentPresence`. `useReportPresence` does this for you.

### Patch Changes

- [#1316](https://github.com/sanity-io/sdk/pull/1316) [`8feb564`](https://github.com/sanity-io/sdk/commit/8feb564f9382d7406e4396d2897062f0ba84b125) Thanks [@gu-stav](https://github.com/gu-stav)! - Preload only the chunks a federated expose needs to render. Warming async chunks downloaded every lazily imported chunk of a remote, such as syntax highlighting grammars, before anything asked for them.

- [#1322](https://github.com/sanity-io/sdk/pull/1322) [`5805f05`](https://github.com/sanity-io/sdk/commit/5805f05329a286ef71effd3a2521b04076f9c43d) Thanks [@joshuaellis](https://github.com/joshuaellis)! - SDK apps hidden by React `<Activity>` keep working when shown again, instead of crashing on a disposed Sanity instance. Unmounting `SanityApp` no longer disposes its Sanity instance. To dispose it yourself, for example between tests, create the instance with the same config and render `SanityApp` inside `<SanityInstanceProvider instance={instance}>`, then call `instance.dispose()` when you are done.
- Updated dependencies [[`59a24ed`](https://github.com/sanity-io/sdk/commit/59a24ed138868846d551311ced6eddb71c14995a), [`d7dbd5e`](https://github.com/sanity-io/sdk/commit/d7dbd5efef057b301935497236bbc6a323840586), [`83ecb66`](https://github.com/sanity-io/sdk/commit/83ecb66fcba81e1dd271e2db52a3494b817b6f59), [`c307818`](https://github.com/sanity-io/sdk/commit/c3078180d24b5001c49c8e1108d421b6bb166435), [`ee458fc`](https://github.com/sanity-io/sdk/commit/ee458fc064de7e38692fea15a074946a245f41b3), [`e83f11c`](https://github.com/sanity-io/sdk/commit/e83f11c0ffdf287eef092094ce558341eaceb04d)]:
  - @sanity/sdk@3.6.0

## 3.5.0

### Minor Changes

- [#1307](https://github.com/sanity-io/sdk/pull/1307) [`6aaac93`](https://github.com/sanity-io/sdk/commit/6aaac9398bd9b10ecb2f5839a624fdfa696e41c5) Thanks [@gu-stav](https://github.com/gu-stav)! - Add a `scope` option to the `useNavigate` report function so federated apps can navigate to any Dashboard URL

- [#1223](https://github.com/sanity-io/sdk/pull/1223) [`50c3918`](https://github.com/sanity-io/sdk/commit/50c39184d43409ae887d469a7bb09e576cbc8302) Thanks [@joshuaellis](https://github.com/joshuaellis)! - Drive the OAuth login flow from `AuthBoundary` ([#1223](https://github.com/sanity-io/sdk/pull/1223))

- [#1271](https://github.com/sanity-io/sdk/pull/1271) [`b4bf2b9`](https://github.com/sanity-io/sdk/commit/b4bf2b9b631d92129e9752df42e411c05571d1b7) Thanks [@joshuaellis](https://github.com/joshuaellis)! - Make the OAuth `organizationId` optional ([#1271](https://github.com/sanity-io/sdk/pull/1271))

- [#1236](https://github.com/sanity-io/sdk/pull/1236) [`f2bce91`](https://github.com/sanity-io/sdk/commit/f2bce91d0d603450dced13e624ebd442f29cce72) Thanks [@joshuaellis](https://github.com/joshuaellis)! - Return to the pre-login location after the OAuth callback ([#1236](https://github.com/sanity-io/sdk/pull/1236))

- [#1217](https://github.com/sanity-io/sdk/pull/1217) [`3c783f7`](https://github.com/sanity-io/sdk/commit/3c783f71cd8f587dae27e0a18a406ded8a58b749) Thanks [@joshuaellis](https://github.com/joshuaellis)! - Add the `useOAuthAuthorize` hook to start the OAuth authorization-code + PKCE flow ([#1217](https://github.com/sanity-io/sdk/pull/1217))

- [#1216](https://github.com/sanity-io/sdk/pull/1216) [`0217b88`](https://github.com/sanity-io/sdk/commit/0217b8868b8cbd455ac821009327f74cc42b39ef) Thanks [@joshuaellis](https://github.com/joshuaellis)! - Add the `useHandleOAuthCallback` hook to complete the OAuth authorization-code callback ([#1216](https://github.com/sanity-io/sdk/pull/1216))

- [#1213](https://github.com/sanity-io/sdk/pull/1213) [`13c4166`](https://github.com/sanity-io/sdk/commit/13c4166a69dec422c4fe672d0d12cb7631670745) Thanks [@joshuaellis](https://github.com/joshuaellis)! - Add the `useOAuthTokens` hook exposing stored OAuth token state with `refresh` and `revoke`. The public OAuth token surface (`getOAuthTokensState`, `refreshOAuthTokens`, and the hook) now omits the refresh token, which core retains internally for refreshing. ([#1213](https://github.com/sanity-io/sdk/pull/1213))

- [#1295](https://github.com/sanity-io/sdk/pull/1295) [`304643a`](https://github.com/sanity-io/sdk/commit/304643ae4646e80639d5bc7a19da948af273b243) Thanks [@joshuaellis](https://github.com/joshuaellis)! - `useApplications` now lists installations and local dev-server applications alongside studios and core apps in one shape: `type` distinguishes `'studio' | 'coreApp' | 'installation'`, `isLocal` marks dev-server applications, and installations keep their raw record under `installation`. The `applications.list` topic carries `Application | LocalApplication | Installation` records, so code reading the topic directly must narrow on `'type' in record`, and code reading `activeDeployment` or `config` off `useApplications()` entries must narrow on `type !== 'installation'` first.

### Patch Changes

- [#1235](https://github.com/sanity-io/sdk/pull/1235) [`553a867`](https://github.com/sanity-io/sdk/commit/553a867e131b8796067af6db2db2d06e9636ade0) Thanks [@joshuaellis](https://github.com/joshuaellis)! - Ignore stale OAuth callbacks once a session is established ([#1235](https://github.com/sanity-io/sdk/pull/1235))

- [#1234](https://github.com/sanity-io/sdk/pull/1234) [`3f6bc0a`](https://github.com/sanity-io/sdk/commit/3f6bc0ac664f9396759c6485bf2467f95b6bd2c2) Thanks [@joshuaellis](https://github.com/joshuaellis)! - Reject persisted OAuth tokens with an unparseable `expiresAt`, and refresh persisted tokens that expired while the app was closed instead of starting with a dead access token ([#1234](https://github.com/sanity-io/sdk/pull/1234))

- [#1302](https://github.com/sanity-io/sdk/pull/1302) [`91fb18d`](https://github.com/sanity-io/sdk/commit/91fb18d2bcb582579fef733b57b632f59ef7fed3) Thanks [@gu-stav](https://github.com/gu-stav)! - Stop `SanityApp` from redirecting to sanity.io/welcome when a message bus is installed, so apps render in workbench.
- Updated dependencies [[`50c3918`](https://github.com/sanity-io/sdk/commit/50c39184d43409ae887d469a7bb09e576cbc8302), [`553a867`](https://github.com/sanity-io/sdk/commit/553a867e131b8796067af6db2db2d06e9636ade0), [`b4bf2b9`](https://github.com/sanity-io/sdk/commit/b4bf2b9b631d92129e9752df42e411c05571d1b7), [`3f6bc0a`](https://github.com/sanity-io/sdk/commit/3f6bc0ac664f9396759c6485bf2467f95b6bd2c2), [`f2bce91`](https://github.com/sanity-io/sdk/commit/f2bce91d0d603450dced13e624ebd442f29cce72), [`3c783f7`](https://github.com/sanity-io/sdk/commit/3c783f71cd8f587dae27e0a18a406ded8a58b749), [`0217b88`](https://github.com/sanity-io/sdk/commit/0217b8868b8cbd455ac821009327f74cc42b39ef), [`13c4166`](https://github.com/sanity-io/sdk/commit/13c4166a69dec422c4fe672d0d12cb7631670745), [`304643a`](https://github.com/sanity-io/sdk/commit/304643ae4646e80639d5bc7a19da948af273b243)]:
  - @sanity/sdk@3.5.0

## 3.4.0

### Minor Changes

- [#1288](https://github.com/sanity-io/sdk/pull/1288) [`9c2104a`](https://github.com/sanity-io/sdk/commit/9c2104a799f7b00b18b287b8735ef11b352d676b) Thanks [@joshuaellis](https://github.com/joshuaellis)! - `useAgentResourceContext` works in both Dashboard runtimes. Under the message bus it publishes the new `applications.context.update` topic instead of the Comlink event. A new `useApplicationContext` hook publishes what an application is currently showing, and new `applications.context` and `applications.context.update` topics carry it.

- [#1274](https://github.com/sanity-io/sdk/pull/1274) [`efad8fe`](https://github.com/sanity-io/sdk/commit/efad8fe1e719e865120feb19bcacece9e86b14ec) Thanks [@joshuaellis](https://github.com/joshuaellis)! - `useNavigate` and `useNavigateToStudioDocument` work in both Dashboard runtimes. Under the message bus, `useNavigate` follows the `navigation.location` topic and its returned function reports in-app navigation back to the Dashboard; `useNavigateToStudioDocument` requests the studio edit intent over `navigation.location.update`. `MessageBusConnection` exposes `appId`.

- [#1279](https://github.com/sanity-io/sdk/pull/1279) [`73a24d6`](https://github.com/sanity-io/sdk/commit/73a24d681375b8294f8660b2eaa501d8c589545b) Thanks [@joshuaellis](https://github.com/joshuaellis)! - Add the `applications.capabilities` state topic, the `Capability`, `CapabilityRecord`, and `capabilities` exports on `@sanity/sdk/dashboard`, and the `useCapabilities()` hook on `@sanity/sdk-react/dashboard` so an application can read the capabilities the host provides and hide its own implementation of anything the host provides.

- [#1287](https://github.com/sanity-io/sdk/pull/1287) [`1ea6b4a`](https://github.com/sanity-io/sdk/commit/1ea6b4a251f4ec701e7044c9043613368440048a) Thanks [@joshuaellis](https://github.com/joshuaellis)! - `useRecordDocumentHistoryEvent` works in both Dashboard runtimes. Under the message bus it reports document activity over the new `applications.activity` topic, requires `resourceId`, and no-ops when the host does not provide the `history` capability. The Comlink behaviour and the public signature are unchanged.

### Patch Changes

- [#1292](https://github.com/sanity-io/sdk/pull/1292) [`fe0d62b`](https://github.com/sanity-io/sdk/commit/fe0d62b51660204583bfda5dbf054ef5c2abbb4c) Thanks [@squiggler-app](https://github.com/apps/squiggler-app)! - Update dependencies: `react-error-boundary@6.1.6`

- [#1284](https://github.com/sanity-io/sdk/pull/1284) [`36889e2`](https://github.com/sanity-io/sdk/commit/36889e2d61adb8ea04265d9c2c5d2d13b434fe33) Thanks [@squiggler-app](https://github.com/apps/squiggler-app)! - Update dependencies: `groq@6.15.0`, `sanity@6.15.0`

- [#1277](https://github.com/sanity-io/sdk/pull/1277) [`04e1723`](https://github.com/sanity-io/sdk/commit/04e17230f26c53156d57815f38939af713f43e12) Thanks [@squiggler-app](https://github.com/apps/squiggler-app)! - Update dependencies: `@sanity/types@6.15.0`
- Updated dependencies [[`9c2104a`](https://github.com/sanity-io/sdk/commit/9c2104a799f7b00b18b287b8735ef11b352d676b), [`73a24d6`](https://github.com/sanity-io/sdk/commit/73a24d681375b8294f8660b2eaa501d8c589545b), [`1ea6b4a`](https://github.com/sanity-io/sdk/commit/1ea6b4a251f4ec701e7044c9043613368440048a), [`eaaa7fb`](https://github.com/sanity-io/sdk/commit/eaaa7fb37c670aaa04b70e0eb597329f7f736ea0), [`fe0d62b`](https://github.com/sanity-io/sdk/commit/fe0d62b51660204583bfda5dbf054ef5c2abbb4c), [`36889e2`](https://github.com/sanity-io/sdk/commit/36889e2d61adb8ea04265d9c2c5d2d13b434fe33), [`04e1723`](https://github.com/sanity-io/sdk/commit/04e17230f26c53156d57815f38939af713f43e12), [`d764d35`](https://github.com/sanity-io/sdk/commit/d764d354fc85b8ffcdd41cf86f280294a28c1d71)]:
  - @sanity/sdk@3.4.0

## 3.3.0 (2026-09-17)


### Features

* **dashboard:** add new topic `applications.base-path` ([#1265](https://github.com/sanity-io/sdk/issues/1265)) ([7168c5f](https://github.com/sanity-io/sdk/commit/7168c5f8d800822301702eaaea313a9ba2411014))
* **dashboard:** add new topic `applications.status.update` ([#1266](https://github.com/sanity-io/sdk/issues/1266)) ([336e854](https://github.com/sanity-io/sdk/commit/336e8543e93755923386a95a692cd9b591562896))
* **installations:** expose federated manifests in application config ([#1256](https://github.com/sanity-io/sdk/issues/1256)) ([bbabcb8](https://github.com/sanity-io/sdk/commit/bbabcb8fe27e4bc50c18f6bbeb9f59043f05d775))
* **react:** add useAuthToken and useCurrentUser to the dashboard entry ([#1263](https://github.com/sanity-io/sdk/issues/1263)) ([7bd6253](https://github.com/sanity-io/sdk/commit/7bd6253b3645f1a65c21e89b0524c148c535ceb2))
* **react:** make useOrganizationId and useWindowTitle work under the message bus ([#1264](https://github.com/sanity-io/sdk/issues/1264)) ([341b63d](https://github.com/sanity-io/sdk/commit/341b63d815d509d3d6e90837427a71a973d01f10))
* **react:** make useStudioWorkspacesByProjectIdDataset work under the message bus ([#1270](https://github.com/sanity-io/sdk/issues/1270)) ([ad3e2fa](https://github.com/sanity-io/sdk/commit/ad3e2fac41d0e74208a766fd9c8c5578f7fedfd8))


### Bug Fixes

* **react:** preserve full applications in useApplications (SDK-2591) ([#1269](https://github.com/sanity-io/sdk/issues/1269)) ([b649384](https://github.com/sanity-io/sdk/commit/b6493845a8223d0c3e2ed7f940528118183c56fc))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @sanity/sdk bumped to 3.3.0

## [3.2.0](https://github.com/sanity-io/sdk/compare/sdk-react-v3.1.0...sdk-react-v3.2.0) (2026-09-15)


### Features

* **core:** connect one message bus per SanityInstance with module identity ([#1200](https://github.com/sanity-io/sdk/issues/1200)) ([c17f440](https://github.com/sanity-io/sdk/commit/c17f4409e0699e27a4e6f8306401794a21a41f94))
* **core:** give each message bus connection its own state ([#1251](https://github.com/sanity-io/sdk/issues/1251)) ([911ff88](https://github.com/sanity-io/sdk/commit/911ff8861d35fd1a75e45d6af6da2fc283e4fa16))
* **core:** stamp moduleId on message bus meta and add per-connection disconnect ([#1199](https://github.com/sanity-io/sdk/issues/1199)) ([a265484](https://github.com/sanity-io/sdk/commit/a265484f24a01e4e9760636491a2c7c04857fc93))
* **react:** `useApplicationConfig` ([#1148](https://github.com/sanity-io/sdk/issues/1148)) ([456d3fc](https://github.com/sanity-io/sdk/commit/456d3fc38e04288490e372100d638fdb9fba3537))
* **react:** add `useApplicationForegroundId` ([#1128](https://github.com/sanity-io/sdk/issues/1128)) ([f50ecf0](https://github.com/sanity-io/sdk/commit/f50ecf0757211a850411ac7a43c17f621130c0c5))
* **react:** add `useApplications` and `useApplication` ([#1144](https://github.com/sanity-io/sdk/issues/1144)) ([263c7b0](https://github.com/sanity-io/sdk/commit/263c7b00e27208a7c7ebe96c9fa6485348c4f49b))
* **react:** add `useEmit` ([#1146](https://github.com/sanity-io/sdk/issues/1146)) ([3a788c9](https://github.com/sanity-io/sdk/commit/3a788c9c3b3496f609f6f2c1836910c059a409fe))
* **react:** add `useTopic` ([#1212](https://github.com/sanity-io/sdk/issues/1212)) ([13c3e25](https://github.com/sanity-io/sdk/commit/13c3e2588fb9c7adf1ffc410d6fe0db18e2587c2))
* **react:** add typed dashboard URL builder ([#1125](https://github.com/sanity-io/sdk/issues/1125)) ([f520604](https://github.com/sanity-io/sdk/commit/f5206042932cf0821cdb6daf259530dc34dd2c81))
* **react:** port message bus ([#1126](https://github.com/sanity-io/sdk/issues/1126)) ([d3519ee](https://github.com/sanity-io/sdk/commit/d3519eec069a1ad4e6714dc61823e5e1a8e4aac4))
* **sdk-react:** add lazy instance-scoped useRemoteClient ([#1248](https://github.com/sanity-io/sdk/issues/1248)) ([a8cef14](https://github.com/sanity-io/sdk/commit/a8cef144777acf4ec5f4364d1b47023c497cf515))
* **sdk-react:** expose federation setup through dashboard ([#1247](https://github.com/sanity-io/sdk/issues/1247)) ([8dcb416](https://github.com/sanity-io/sdk/commit/8dcb41603452317fa0343ebe1ea189166d5cbe30))
* **typegen:** drop the experimental groq fork behind a compatibility shim ([#1179](https://github.com/sanity-io/sdk/issues/1179)) ([f19d95f](https://github.com/sanity-io/sdk/commit/f19d95f1c7e14bb5cc8f5fa71586d4d1d4713b82))


### Bug Fixes

* **core:** align application types with brett ([#1160](https://github.com/sanity-io/sdk/issues/1160)) ([115e74e](https://github.com/sanity-io/sdk/commit/115e74e0d7e3d1743699502dd1a15d1ac44d8926))
* **react:** resolve fallow unused-export on SanityDocument ([#1219](https://github.com/sanity-io/sdk/issues/1219)) ([1db8f9a](https://github.com/sanity-io/sdk/commit/1db8f9ac8fe0f372bf6bccb2db4ecec3a422c04d))


### Documentation

* **react:** correct editDocument patch shape in useApplyDocumentActions example ([#1158](https://github.com/sanity-io/sdk/issues/1158)) ([e410ce5](https://github.com/sanity-io/sdk/commit/e410ce55dad9291377b841881f944f9a5ed9f8eb))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @sanity/sdk bumped to 3.2.0

## [3.1.0](https://github.com/sanity-io/sdk/compare/sdk-react-v3.0.0...sdk-react-v3.1.0) (2026-09-03)


### Features

* **react:** export DashboardTokenRefreshProvider ([#1145](https://github.com/sanity-io/sdk/issues/1145)) ([7f9f59e](https://github.com/sanity-io/sdk/commit/7f9f59e9ca7bc97d19eccbc6acc413cc17f2295b))


### Bug Fixes

* allow insecure random IDs, shorten where possible ([#1149](https://github.com/sanity-io/sdk/issues/1149)) ([d8c8eaf](https://github.com/sanity-io/sdk/commit/d8c8eaf94f8d4cf46a9c130f1529f30281019ede))
* **deps:** align workspace on @sanity/client v8 ([#1130](https://github.com/sanity-io/sdk/issues/1130)) ([bedc960](https://github.com/sanity-io/sdk/commit/bedc960bd02d2acbe6c32bc958c40cf2b2d6727a))
* **deps:** update @sanity/workbench to 0.1.0-alpha.45 ([d0b8bad](https://github.com/sanity-io/sdk/commit/d0b8badc7d5c2cd97df9e3db22a078ca0b195823))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @sanity/sdk bumped to 3.1.0

## [3.0.0](https://github.com/sanity-io/sdk/compare/sdk-react-v2.20.2...sdk-react-v3.0.0) (2026-08-27)


### ⚠ BREAKING CHANGES

* **react:** split useManageFavorite into useFavorite and useUpdateFavorite ([#1116](https://github.com/sanity-io/sdk/issues/1116))
* **react:** move dashboard-only Comlink hooks to dashboard entrypoint ([#1114](https://github.com/sanity-io/sdk/issues/1114))
* **react:** scope useNavigate to the dashboard entrypoint ([#1112](https://github.com/sanity-io/sdk/issues/1112))
* **react:** scope useOrganizationId to the dashboard entrypoint ([#1111](https://github.com/sanity-io/sdk/issues/1111))
* migrate favorites and datasets to new fetcher, remove old fetcher ([#1110](https://github.com/sanity-io/sdk/issues/1110))
* **react:** require React 19.2 baseline ([#1115](https://github.com/sanity-io/sdk/issues/1115))
* remove deprecated user-application stores and hooks ([#1102](https://github.com/sanity-io/sdk/issues/1102))
* remove deprecated utils ([#1100](https://github.com/sanity-io/sdk/issues/1100))
* split other utils into subdomain and internal exports ([#1098](https://github.com/sanity-io/sdk/issues/1098))
* remove the unimplemented intent system ([#1073](https://github.com/sanity-io/sdk/issues/1073))
* **react:** return fetch state and refetch from resource hooks ([#1048](https://github.com/sanity-io/sdk/issues/1048))
* **core:** add global resource stores ([#1045](https://github.com/sanity-io/sdk/issues/1045))

### refactor

* **react:** split useManageFavorite into useFavorite and useUpdateFavorite ([#1116](https://github.com/sanity-io/sdk/issues/1116)) ([f32551d](https://github.com/sanity-io/sdk/commit/f32551d33f51b1de8c7904fca5f188bf97c3916b))


### Features

* **core:** add global resource stores ([#1045](https://github.com/sanity-io/sdk/issues/1045)) ([7eeea70](https://github.com/sanity-io/sdk/commit/7eeea70f9138bba6945835d95fa389e329c6637c))
* **react:** add mutation hook layer ([#1049](https://github.com/sanity-io/sdk/issues/1049)) ([884aae0](https://github.com/sanity-io/sdk/commit/884aae0f42ddfd9e9207dc09aacdae30d217cd1c))
* **react:** authenticate AuthBoundary from the workbench OS ([#1039](https://github.com/sanity-io/sdk/issues/1039)) ([1f5c57f](https://github.com/sanity-io/sdk/commit/1f5c57f6e67e8b2aa3425ce11f8750f689396d5e))
* **react:** move dashboard-only Comlink hooks to dashboard entrypoint ([#1114](https://github.com/sanity-io/sdk/issues/1114)) ([c494538](https://github.com/sanity-io/sdk/commit/c494538b8e8e0e09e7744be88c419e5772cfb65f))
* **react:** require React 19.2 baseline ([#1115](https://github.com/sanity-io/sdk/issues/1115)) ([0ea64c2](https://github.com/sanity-io/sdk/commit/0ea64c28b5b98eea0d1db6360274cdc9d6b22545))
* **react:** return fetch state and refetch from resource hooks ([#1048](https://github.com/sanity-io/sdk/issues/1048)) ([f18daea](https://github.com/sanity-io/sdk/commit/f18daeab4019eefccc1675efc40105d1517ce82d))
* **react:** scope useNavigate to the dashboard entrypoint ([#1112](https://github.com/sanity-io/sdk/issues/1112)) ([d029f3d](https://github.com/sanity-io/sdk/commit/d029f3d6a78d2d96df4e92f94228585a5f79ed81))
* **react:** scope useOrganizationId to the dashboard entrypoint ([#1111](https://github.com/sanity-io/sdk/issues/1111)) ([d62f0e2](https://github.com/sanity-io/sdk/commit/d62f0e273f181bfecf4bd547087f5eae0a802d16))


### Bug Fixes

* remove deprecated user-application stores and hooks ([#1102](https://github.com/sanity-io/sdk/issues/1102)) ([5f7f1b1](https://github.com/sanity-io/sdk/commit/5f7f1b1939cacf8956ca2c1a55ca877d603d854d))
* remove deprecated utils ([#1100](https://github.com/sanity-io/sdk/issues/1100)) ([943124a](https://github.com/sanity-io/sdk/commit/943124a578dda7cfca78baeaf975354d03770f06))
* split other utils into subdomain and internal exports ([#1098](https://github.com/sanity-io/sdk/issues/1098)) ([aadbaaa](https://github.com/sanity-io/sdk/commit/aadbaaa470b74c1a4e68003bc18ebd0f5a146004))
* workbench requires xstate dep ([cb363a9](https://github.com/sanity-io/sdk/commit/cb363a993989e93f3a18325268f4ea2d082944a0))


### Miscellaneous

* migrate favorites and datasets to new fetcher, remove old fetcher ([#1110](https://github.com/sanity-io/sdk/issues/1110)) ([6c43ac9](https://github.com/sanity-io/sdk/commit/6c43ac914a08b4bf3f4c4ed6381d1d13a07f53ff))
* remove the unimplemented intent system ([#1073](https://github.com/sanity-io/sdk/issues/1073)) ([fd02862](https://github.com/sanity-io/sdk/commit/fd02862890d947fd65ed0b0d77243355e3ac67b8))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @sanity/sdk bumped to 3.0.0

## [2.20.2](https://github.com/sanity-io/sdk/compare/sdk-react-v2.20.1...sdk-react-v2.20.2) (2026-08-26)


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @sanity/sdk bumped to 2.20.2

## [2.20.1](https://github.com/sanity-io/sdk/compare/sdk-react-v2.20.0...sdk-react-v2.20.1) (2026-08-21)


### Bug Fixes

* **react:** transpile JSX in the published bundle ([#1106](https://github.com/sanity-io/sdk/issues/1106)) ([5f4ec7f](https://github.com/sanity-io/sdk/commit/5f4ec7ff22a3cd3728838007dd084f5e0922d8ac))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @sanity/sdk bumped to 2.20.1

## [2.20.0](https://github.com/sanity-io/sdk/compare/sdk-react-v2.19.0...sdk-react-v2.20.0) (2026-08-20)


### Features

* **react:** add comment hooks ([#1087](https://github.com/sanity-io/sdk/issues/1087)) ([2507e0a](https://github.com/sanity-io/sdk/commit/2507e0a4303400a0fa866598e3d8e2b449b10363))


### Bug Fixes

* **react:** allow `null` as fallback for `ResourceProvider` ([#1083](https://github.com/sanity-io/sdk/issues/1083)) ([3c06ab7](https://github.com/sanity-io/sdk/commit/3c06ab70d0f8711b78e4a90b1525219f29c7ed46))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @sanity/sdk bumped to 2.20.0

## [2.19.0](https://github.com/sanity-io/sdk/compare/sdk-react-v2.18.0...sdk-react-v2.19.0) (2026-08-03)


### Features

* **react:** add presence reporting and per-document presence hooks ([#1081](https://github.com/sanity-io/sdk/issues/1081)) ([d2345ff](https://github.com/sanity-io/sdk/commit/d2345ff7ff972e72bcc22dc21b286a79355cba3c))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @sanity/sdk bumped to 2.19.0

## [2.18.0](https://github.com/sanity-io/sdk/compare/sdk-react-v2.17.0...sdk-react-v2.18.0) (2026-07-20)


### Bug Fixes

* **react:** fall back to iframe title in local development ([#1054](https://github.com/sanity-io/sdk/issues/1054)) ([62ca65d](https://github.com/sanity-io/sdk/commit/62ca65d8e88ee0356c22d1ee4aba46ee4f104385))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @sanity/sdk bumped to 2.18.0

## [2.17.0](https://github.com/sanity-io/sdk/compare/sdk-react-v2.16.0...sdk-react-v2.17.0) (2026-07-16)


### Miscellaneous

* **sdk-react:** Synchronize sdk versions


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @sanity/sdk bumped to 2.17.0

## [2.16.0](https://github.com/sanity-io/sdk/compare/sdk-react-v2.15.0...sdk-react-v2.16.0) (2026-07-14)


### Features

* expand resource support and restore partial resources ([#1041](https://github.com/sanity-io/sdk/issues/1041)) ([87436a2](https://github.com/sanity-io/sdk/commit/87436a2e081dfe739455845650c2f33ee0e2d507))
* infer organization resources if parameter passed ([#1024](https://github.com/sanity-io/sdk/issues/1024)) ([86879c4](https://github.com/sanity-io/sdk/commit/86879c4d5caa022ad1ac29e67c8563e41ff93996))


### Bug Fixes

* **deps:** update dependency @vitejs/plugin-react to v6 ([#1010](https://github.com/sanity-io/sdk/issues/1010)) ([8e0e223](https://github.com/sanity-io/sdk/commit/8e0e223eafd46f3b56e29361b5022b4942e32fb5))
* **react:** ensure explicit "default" resource is used ([#1029](https://github.com/sanity-io/sdk/issues/1029)) ([dd72e52](https://github.com/sanity-io/sdk/commit/dd72e522c0fec86b1ae19394020e9ea97b48965b))


### Documentation

* update README with viewport-based lazy loading example and event type clarification ([#709](https://github.com/sanity-io/sdk/issues/709)) ([060c945](https://github.com/sanity-io/sdk/commit/060c94518655efdff8d58a4481c055661cb27ae0))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @sanity/sdk bumped to 2.16.0

## [2.15.0](https://github.com/sanity-io/sdk/compare/sdk-react-v2.14.1...sdk-react-v2.15.0) (2026-06-23)


### Features

* **react:** add useCreateDocument hook ([#978](https://github.com/sanity-io/sdk/issues/978)) ([7051def](https://github.com/sanity-io/sdk/commit/7051def3b3b6c83f3e33d80c7bc2d9a5cbdc10bb))


### Bug Fixes

* **react:** auto-recover auth error screen when the session is restored ([#985](https://github.com/sanity-io/sdk/issues/985)) ([00262fe](https://github.com/sanity-io/sdk/commit/00262fe5fe4be056df63c7bd13ac056cdd98e585))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @sanity/sdk bumped to 2.15.0

## [2.14.1](https://github.com/sanity-io/sdk/compare/sdk-react-v2.14.0...sdk-react-v2.14.1) (2026-06-15)


### Miscellaneous

* **sdk-react:** Synchronize sdk versions


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @sanity/sdk bumped to 2.14.1

## [2.14.0](https://github.com/sanity-io/sdk/compare/sdk-react-v2.13.0...sdk-react-v2.14.0) (2026-06-11)


### Miscellaneous

* **sdk-react:** Synchronize sdk versions


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @sanity/sdk bumped to 2.14.0

## [2.13.0](https://github.com/sanity-io/sdk/compare/sdk-react-v2.12.0...sdk-react-v2.13.0) (2026-06-10)


### Features

* **react:** add useApplyReleaseActions ([#903](https://github.com/sanity-io/sdk/issues/903)) ([f337af1](https://github.com/sanity-io/sdk/commit/f337af11889ca0b93c168958dd7400fb865477e5))


### Bug Fixes

* **projection:** notify on intersection re-entry for fresh data ([#942](https://github.com/sanity-io/sdk/issues/942)) ([bfaf1a9](https://github.com/sanity-io/sdk/commit/bfaf1a9c924d4b70db93ab2cdca07803878c4056))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @sanity/sdk bumped to 2.13.0

## [2.12.0](https://github.com/sanity-io/sdk/compare/sdk-react-v2.11.1...sdk-react-v2.12.0) (2026-05-21)


### Features

* **core:** add release actions to document store ([#898](https://github.com/sanity-io/sdk/issues/898)) ([44c22d7](https://github.com/sanity-io/sdk/commit/44c22d73821f56229e516724662667c53c66fd42))
* **releases:** add useAllReleases hook ([#899](https://github.com/sanity-io/sdk/issues/899)) ([57e78a5](https://github.com/sanity-io/sdk/commit/57e78a583040dbdb3936dd144817cc0feb657709))


### Bug Fixes

* **deps:** Update sanity monorepo ([#901](https://github.com/sanity-io/sdk/issues/901)) ([31e95f0](https://github.com/sanity-io/sdk/commit/31e95f028efa3223578fcac7a50e3c85a897b3d2))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @sanity/sdk bumped to 2.12.0

## [2.11.1](https://github.com/sanity-io/sdk/compare/sdk-react-v2.11.0...sdk-react-v2.11.1) (2026-05-12)


### Bug Fixes

* **deps:** update dependency react-error-boundary to v6 ([#874](https://github.com/sanity-io/sdk/issues/874)) ([c6ab1bd](https://github.com/sanity-io/sdk/commit/c6ab1bd5d2466ed2d1d081c316073d54c7c7f043))
* **deps:** Update sanity monorepo ([#881](https://github.com/sanity-io/sdk/issues/881)) ([639061d](https://github.com/sanity-io/sdk/commit/639061de13401fd49baf75c2c6eb1f4838a8afdc))
* **dev-deps:** update dependency @sanity/comlink to v4 ([#875](https://github.com/sanity-io/sdk/issues/875)) ([e1dc041](https://github.com/sanity-io/sdk/commit/e1dc041acbfaf6d49ff1da4049ea3b4782b50edf))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @sanity/sdk bumped to 2.11.1

## [2.11.0](https://github.com/sanity-io/sdk/compare/sdk-react-v2.10.0...sdk-react-v2.11.0) (2026-05-07)


### Features

* add organization stores to the sdk ([#866](https://github.com/sanity-io/sdk/issues/866)) ([1d642f0](https://github.com/sanity-io/sdk/commit/1d642f09bebb483d944956038179867a6c98ed0c))
* **core:** add other param options to projectsStore ([#865](https://github.com/sanity-io/sdk/issues/865)) ([12cd510](https://github.com/sanity-io/sdk/commit/12cd510983a1abd0690e4760e12fa127f764023c))
* use single sanity instance ([#828](https://github.com/sanity-io/sdk/issues/828)) ([ec047a7](https://github.com/sanity-io/sdk/commit/ec047a7a20c2d6623afc4c58b36dfa07767f8f88))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @sanity/sdk bumped to 2.11.0

## [2.10.0](https://github.com/sanity-io/sdk/compare/sdk-react-v2.9.0...sdk-react-v2.10.0) (2026-05-01)


### Features

* handle chunk-load errors with automatic reload ([#819](https://github.com/sanity-io/sdk/issues/819)) ([5f95741](https://github.com/sanity-io/sdk/commit/5f95741522664c2de0aabf4f7aaf4034755d7a2f))
* **react:** add SanityInstanceProvider for externally-created instances ([#826](https://github.com/sanity-io/sdk/issues/826)) ([9723413](https://github.com/sanity-io/sdk/commit/9723413fff78cd1a82fe72dcef6f5ab7d69fe9b9))


### Bug Fixes

* **deps:** update dependency @sanity/client to ^7.22.0 ([#818](https://github.com/sanity-io/sdk/issues/818)) ([aefe0f1](https://github.com/sanity-io/sdk/commit/aefe0f1aae21f861b4f107df6589208183f53fde))
* **deps:** update dependency @sanity/message-protocol to ^0.23.0 ([#833](https://github.com/sanity-io/sdk/issues/833)) ([a7f95a4](https://github.com/sanity-io/sdk/commit/a7f95a4842b7929309415470d11c0f13f5e69cf9))
* keep LoginError synchronous in standalone apps ([#810](https://github.com/sanity-io/sdk/issues/810)) ([9e88a08](https://github.com/sanity-io/sdk/commit/9e88a089df85c9761cf5ccaac05eb617abacca5e))
* **react:** guard LoginError auto-logout against re-entry ([#814](https://github.com/sanity-io/sdk/issues/814)) ([07161d1](https://github.com/sanity-io/sdk/commit/07161d10405dfc47fbd3f9612f4bf5e017b7ac9e))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @sanity/sdk bumped to 2.10.0

## [2.9.0](https://github.com/sanity-io/sdk/compare/sdk-react-v2.8.0...sdk-react-v2.9.0) (2026-04-20)


### Features

* **core:** add dev-mode telemetry with consent-gated event tracking ([#792](https://github.com/sanity-io/sdk/issues/792)) ([26a61e7](https://github.com/sanity-io/sdk/commit/26a61e717d75e948db6d14deea31fe3111ec476f))
* **document:** update document store to accept sources ([#730](https://github.com/sanity-io/sdk/issues/730)) ([b7b727b](https://github.com/sanity-io/sdk/commit/b7b727b9cfc70d0c1e0486121ce8a55e33cbfd40))
* **preview:** update preview to use perspective and source ([#731](https://github.com/sanity-io/sdk/issues/731)) ([9702f45](https://github.com/sanity-io/sdk/commit/9702f45fa11f368593fe741872b5bc4ae501183f))
* **react:** add useWindowTitle hook for browser tab title management ([#781](https://github.com/sanity-io/sdk/issues/781)) ([8757a16](https://github.com/sanity-io/sdk/commit/8757a1667b7ec010cb165263d425c37ae283fbde))
* **releases:** update releases store to use sources ([#733](https://github.com/sanity-io/sdk/issues/733)) ([3912987](https://github.com/sanity-io/sdk/commit/3912987efd153bc0939b6a89b9639374cfef211b))


### Bug Fixes

* **auth:** handle Studio cookie auth when token source emits null ([#743](https://github.com/sanity-io/sdk/issues/743)) ([6323543](https://github.com/sanity-io/sdk/commit/632354343e4fa3c7f0d63ed26953532b80889812))
* **document:** ensure document store works for version and source ([#754](https://github.com/sanity-io/sdk/issues/754)) ([#802](https://github.com/sanity-io/sdk/issues/802)) ([a8db072](https://github.com/sanity-io/sdk/commit/a8db072d811d44e1c2f92850c12d93bc9e1db135))


### Documentation

* add internal SDK developer onboarding guide ([#780](https://github.com/sanity-io/sdk/issues/780)) ([#798](https://github.com/sanity-io/sdk/issues/798)) ([aa56b38](https://github.com/sanity-io/sdk/commit/aa56b38d4251bf35f1a12bc98b3dac44c2552cd4))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @sanity/sdk bumped to 2.9.0

## [2.8.0](https://github.com/sanity-io/sdk/compare/sdk-react-v2.7.0...sdk-react-v2.8.0) (2026-02-19)

### Features

- **access:** if a project user can't be found envoke dashboard request-access flow ([#655](https://github.com/sanity-io/sdk/issues/655)) ([d1eb7bc](https://github.com/sanity-io/sdk/commit/d1eb7bc12a6dac6d04340918bdf546db3b89fa02))

### Dependencies

- The following workspace dependencies were updated
  - dependencies
    - @sanity/sdk bumped to 2.8.0

## [2.7.0](https://github.com/sanity-io/sdk/compare/sdk-react-v2.6.0...sdk-react-v2.7.0) (2026-02-12)

### Features

- **auth:** add SDKStudioContext and workspace-based auth for zero-config Studio integration ([#738](https://github.com/sanity-io/sdk/issues/738)) ([ec89adc](https://github.com/sanity-io/sdk/commit/ec89adcb1c849fac684e2511cbee42066811934d))
- **projection:** update projection store to use source and perspective ([#723](https://github.com/sanity-io/sdk/issues/723)) ([332f741](https://github.com/sanity-io/sdk/commit/332f7412981be5fd214d1d96088b95ae76b0e002))

### Bug Fixes

- correct useAgentPatch TSDoc examples to match PatchDocument API ([#736](https://github.com/sanity-io/sdk/issues/736)) ([c9905be](https://github.com/sanity-io/sdk/commit/c9905be2b64562989f7139191c17e68cc9778c8d))
- **deps:** update dependency @sanity/client ([#717](https://github.com/sanity-io/sdk/issues/717)) ([24fb157](https://github.com/sanity-io/sdk/commit/24fb157a0fbc97a625a7c7ad3045e502ec818af1))
- prevent sourceName from reaching sdk core ([#720](https://github.com/sanity-io/sdk/issues/720)) ([b8cf408](https://github.com/sanity-io/sdk/commit/b8cf4080d63b7d933cae630d1118d3ca4b127e07))

### Documentation

- provide examples to Agent Action hooks ([#729](https://github.com/sanity-io/sdk/issues/729)) ([ac7b348](https://github.com/sanity-io/sdk/commit/ac7b348687a8b6a834c3c28f8c96c4164e352e82))
- update SDK documentation for Studio integration ([#741](https://github.com/sanity-io/sdk/issues/741)) ([18d1adc](https://github.com/sanity-io/sdk/commit/18d1adcfefc2e315d0ac262fa913bc03fcaaa4a8))

### Dependencies

- The following workspace dependencies were updated
  - dependencies
    - @sanity/sdk bumped to 2.7.0

## [2.6.0](https://github.com/sanity-io/sdk/compare/sdk-react-v2.5.0...sdk-react-v2.6.0) (2026-01-22)

### Features

- add renderSanityApp helper ([#704](https://github.com/sanity-io/sdk/issues/704)) ([49f4cb2](https://github.com/sanity-io/sdk/commit/49f4cb2182dfb66333604872373330e8538aab1d))
- **logging:** enhance createSanityInstance with logging capabilities ([#707](https://github.com/sanity-io/sdk/issues/707)) ([1af2df0](https://github.com/sanity-io/sdk/commit/1af2df095ea93d8c81c420f8a864d061d1d8914d))

### Bug Fixes

- **deps:** Update sanity monorepo to v5 (major) ([#715](https://github.com/sanity-io/sdk/issues/715)) ([204bae1](https://github.com/sanity-io/sdk/commit/204bae1c03987fb9780c7151a45737ac3babc8a2))

### Documentation

- enhance README with LiveEdit mode and multi-project access examples ([#706](https://github.com/sanity-io/sdk/issues/706)) ([233096b](https://github.com/sanity-io/sdk/commit/233096b024803916437d1c9ef21dcbbd7a01d0d1))

### Dependencies

- The following workspace dependencies were updated
  - dependencies
    - @sanity/sdk bumped to 2.6.0

## [2.5.0](https://github.com/sanity-io/sdk/compare/sdk-react-v2.4.0...sdk-react-v2.5.0) (2025-12-31)

### Features

- add useAgentResourceContext hook ([#690](https://github.com/sanity-io/sdk/issues/690)) ([ffe4e88](https://github.com/sanity-io/sdk/commit/ffe4e88a92ba45d251cd5fc94211ab2b2ab52dc0))
- make applyDocumentActions more similar to the rest ([#630](https://github.com/sanity-io/sdk/issues/630)) ([440ce84](https://github.com/sanity-io/sdk/commit/440ce84959712e30501ecc9d119d89436c5396ec))
- support using the same instance for different datasets ([#632](https://github.com/sanity-io/sdk/issues/632)) ([1e22eed](https://github.com/sanity-io/sdk/commit/1e22eed070def852aa9c305379299f647bab03f1))

### Documentation

- update README and package documentation with quickstart , examples, and package descriptions ([#675](https://github.com/sanity-io/sdk/issues/675)) ([93018bb](https://github.com/sanity-io/sdk/commit/93018bbfad1969d5230166850e6df4d1c7955aa3))

### Dependencies

- The following workspace dependencies were updated
  - dependencies
    - @sanity/sdk bumped to 2.5.0

## [2.4.0](https://github.com/sanity-io/sdk/compare/sdk-react-v2.3.1...sdk-react-v2.4.0) (2025-12-15)

### Features

- add agent actions ([#654](https://github.com/sanity-io/sdk/issues/654)) ([cb70f89](https://github.com/sanity-io/sdk/commit/cb70f89ebc3ffb90b36d04a959341643860c9fb6))
- add canvas as a source for useQuery and useDispatchIntent ([#665](https://github.com/sanity-io/sdk/issues/665)) ([60de2d1](https://github.com/sanity-io/sdk/commit/60de2d1767558ca7ba88bc59b6b84f8b4a0a3658))
- **document:** add support for initial values in document creation actions ([#676](https://github.com/sanity-io/sdk/issues/676)) ([6329f69](https://github.com/sanity-io/sdk/commit/6329f69dacc0437a83799585a9f2062be16f47b0))
- **react:** create useDispatchIntent hook ([#595](https://github.com/sanity-io/sdk/issues/595)) ([3d5f45c](https://github.com/sanity-io/sdk/commit/3d5f45c76f4f53ba68ed6d6f68dffd4bce791b16))

### Bug Fixes

- **client:** improve error handling for missing or invalid options in getClient and useClient ([#677](https://github.com/sanity-io/sdk/issues/677)) ([61eaf6b](https://github.com/sanity-io/sdk/commit/61eaf6bb4adeb6df3f13524091ee4fc915192c37))
- handle projectUserNotFoundErrors and display the error message ([#651](https://github.com/sanity-io/sdk/issues/651)) ([1668657](https://github.com/sanity-io/sdk/commit/1668657109833971aacde582c32fbacd6f1f7085))
- **react:** ensure useDocumentProjection reuses state source for all strings ([#669](https://github.com/sanity-io/sdk/issues/669)) ([474ff5d](https://github.com/sanity-io/sdk/commit/474ff5d75e324c2c413bfcddc2432a78d21bb53a))

### Dependencies

- The following workspace dependencies were updated
  - dependencies
    - @sanity/sdk bumped to 2.4.0

## [2.3.1](https://github.com/sanity-io/sdk/compare/sdk-react-v2.3.0...sdk-react-v2.3.1) (2025-10-17)

### Bug Fixes

- auth race condition when using the SDK in the Studio structure ([#646](https://github.com/sanity-io/sdk/issues/646)) ([a5d0875](https://github.com/sanity-io/sdk/commit/a5d08752cf24661afdedb8470a3cae11a2e11945))

### Dependencies

- The following workspace dependencies were updated
  - dependencies
    - @sanity/sdk bumped to 2.3.1

## [2.3.0](https://github.com/sanity-io/sdk/compare/sdk-react-v2.2.0...sdk-react-v2.3.0) (2025-10-15)

### Features

- present a link to add CORS Manage setting when a CORS error occurs ([#625](https://github.com/sanity-io/sdk/issues/625)) ([7610ec2](https://github.com/sanity-io/sdk/commit/7610ec255c87dc95f27653c8064f63f0b7100f4b))
- upgrade groq-js with support for synchronous evaluation ([#637](https://github.com/sanity-io/sdk/issues/637)) ([60996a7](https://github.com/sanity-io/sdk/commit/60996a7c61695ced7c0d37f3c3ee6eff5d772f63))

### Bug Fixes

- **core:** change ValidProjection to string type ([#627](https://github.com/sanity-io/sdk/issues/627)) ([2079b36](https://github.com/sanity-io/sdk/commit/2079b36572be0ac15a77a02369048cb077520b45))
- **deps:** update dependency @sanity/client to ^7.12.0 ([#649](https://github.com/sanity-io/sdk/issues/649)) ([eec856f](https://github.com/sanity-io/sdk/commit/eec856f84c1621785e4f5244c29714a7e05298c3))
- styling for error messaging ([#647](https://github.com/sanity-io/sdk/issues/647)) ([3bf96f2](https://github.com/sanity-io/sdk/commit/3bf96f23c9dbb580707c3071ec5045f9d20c66b4))

### Dependencies

- The following workspace dependencies were updated
  - dependencies
    - @sanity/sdk bumped to 2.3.0

## [2.2.0](https://github.com/sanity-io/sdk/compare/sdk-react-v2.1.2...sdk-react-v2.2.0) (2025-09-03)

### Features

- **projects:** add organizationId and includeMembers parameters to useProjects hook ([#607](https://github.com/sanity-io/sdk/issues/607)) ([df4f69c](https://github.com/sanity-io/sdk/commit/df4f69cc62d59cf159d4ab8811f994ba84e712d7))

### Bug Fixes

- **deps:** update dependency @sanity/client to v7.10.0 ([#605](https://github.com/sanity-io/sdk/issues/605)) ([6ef5b6c](https://github.com/sanity-io/sdk/commit/6ef5b6c711d48f8a922c132e2d77442acebb61d7))
- error message display when a ResourceProvider is missing ([#602](https://github.com/sanity-io/sdk/issues/602)) ([3d7e1fe](https://github.com/sanity-io/sdk/commit/3d7e1fe617b7ad2a0384d731356bfbf894fdea61))
- **projects:** properly type the includeMembers option ([#610](https://github.com/sanity-io/sdk/issues/610)) ([f8d9369](https://github.com/sanity-io/sdk/commit/f8d93695200ff004c7dc14ed5b0034af1450b7cc))
- **react:** find correct instance for hooks that use config ([#598](https://github.com/sanity-io/sdk/issues/598)) ([3183c23](https://github.com/sanity-io/sdk/commit/3183c234ade23b6f5623a11bae3fa75c418ed657))

### Dependencies

- The following workspace dependencies were updated
  - dependencies
    - @sanity/sdk bumped to 2.2.0

## [2.1.2](https://github.com/sanity-io/sdk/compare/sdk-react-v2.1.1...sdk-react-v2.1.2) (2025-08-05)

### Miscellaneous

- **sdk-react:** Synchronize sdk versions

### Dependencies

- The following workspace dependencies were updated
  - dependencies
    - @sanity/sdk bumped to 2.1.2

## [2.1.1](https://github.com/sanity-io/sdk/compare/sdk-react-v2.1.0...sdk-react-v2.1.1) (2025-07-24)

### Features

- **hook:** add getUser hook ([#581](https://github.com/sanity-io/sdk/issues/581)) ([8c36794](https://github.com/sanity-io/sdk/commit/8c36794ee41d0934d9337d32c46cb87c5c3445de))
- **presence:** add user presence events ([#583](https://github.com/sanity-io/sdk/issues/583)) ([9ed405c](https://github.com/sanity-io/sdk/commit/9ed405c8d2d551d53d4e72b79b159d9496407fc3))

### Bug Fixes

- **deps:** update dependency react-compiler-runtime to v19.1.0-rc.2 ([#536](https://github.com/sanity-io/sdk/issues/536)) ([27df27b](https://github.com/sanity-io/sdk/commit/27df27b7fae387d6b00b4773ce8402524c36e3e5))
- do not redirect to the Dashboard if studioMode is specified ([#588](https://github.com/sanity-io/sdk/issues/588)) ([731b146](https://github.com/sanity-io/sdk/commit/731b146c35ca3becd40255c86db4b10c9bc2a4a9))

### Dependencies

- The following workspace dependencies were updated
  - dependencies
    - @sanity/sdk bumped to 2.1.1

## [2.1.0](https://github.com/sanity-io/sdk/compare/sdk-react-v2.0.2...sdk-react-v2.1.0) (2025-06-30)

### Miscellaneous

- release 2.1.0 ([bbc53ee](https://github.com/sanity-io/sdk/commit/bbc53ee9bf9707d82a89657f35a2114a3245cadf))

### Dependencies

- The following workspace dependencies were updated
  - dependencies
    - @sanity/sdk bumped to 2.1.0

## [2.0.2](https://github.com/sanity-io/sdk/compare/sdk-react-v2.0.1...sdk-react-v2.0.2) (2025-06-27)

### Bug Fixes

- clear error overlay on successful comlink token creation ([#572](https://github.com/sanity-io/sdk/issues/572)) ([32eca80](https://github.com/sanity-io/sdk/commit/32eca804d9397d4b45de5fb86833de22cbc0920b))

### Documentation

- update useDocumentPreview reference doc ([#566](https://github.com/sanity-io/sdk/issues/566)) ([4c6afb2](https://github.com/sanity-io/sdk/commit/4c6afb2fb619e2b0868a837a5683ad84a811d597))

### Dependencies

- The following workspace dependencies were updated
  - dependencies
    - @sanity/sdk bumped to 2.0.2

## [2.0.1](https://github.com/sanity-io/sdk/compare/sdk-react-v2.0.0...sdk-react-v2.0.1) (2025-06-20)

### Features

- add new token fetching via comlink ([#475](https://github.com/sanity-io/sdk/issues/475)) ([f646d53](https://github.com/sanity-io/sdk/commit/f646d5309deabec57ebb9bc561ed1849987db5b7))

### Documentation

- update readme logos ([#549](https://github.com/sanity-io/sdk/issues/549)) ([857f8ee](https://github.com/sanity-io/sdk/commit/857f8eec2811f411e7ff21668ef12853730c4368))

### Dependencies

- The following workspace dependencies were updated
  - dependencies
    - @sanity/sdk bumped to 2.0.1

## [2.0.0](https://github.com/sanity-io/sdk/compare/sdk-react-v1.0.0...sdk-react-v2.0.0) (2025-05-23)

### ⚠ BREAKING CHANGES

- change `status` to `_status` in projection and preview ([#527](https://github.com/sanity-io/sdk/issues/527))

### Features

- **react:** add navigate function ([#529](https://github.com/sanity-io/sdk/issues/529)) ([8a5bcfc](https://github.com/sanity-io/sdk/commit/8a5bcfc570cf59c73579d3be16f5bef5abc65da7))

### Bug Fixes

- change `status` to `_status` in projection and preview ([#527](https://github.com/sanity-io/sdk/issues/527)) ([79f6df6](https://github.com/sanity-io/sdk/commit/79f6df6fcf5479bb144447c246e093551ed8c865))
- **deps:** update dependency @sanity/client to ^7.2.1 ([#526](https://github.com/sanity-io/sdk/issues/526)) ([34b4f26](https://github.com/sanity-io/sdk/commit/34b4f260c1d639414908dd2f1dd8f375e7d1b73e))
- **deps:** update dependency @sanity/comlink to ^3.0.4 ([#543](https://github.com/sanity-io/sdk/issues/543)) ([e9672a8](https://github.com/sanity-io/sdk/commit/e9672a8747db70715e9547da50791b6135264046))
- **docs:** use correct hook in TS doc ([#523](https://github.com/sanity-io/sdk/issues/523)) ([fe25a11](https://github.com/sanity-io/sdk/commit/fe25a1109a5a4c6a271645ce5cd978572a09b685))

### Documentation

- **react:** fix isConnected mentions in comink hook docs ([#521](https://github.com/sanity-io/sdk/issues/521)) ([2cc1bf1](https://github.com/sanity-io/sdk/commit/2cc1bf141cecba6ee6757e472ed65a73ad590cce))

### Miscellaneous

- release 2.0.0 ([#544](https://github.com/sanity-io/sdk/issues/544)) ([048cb50](https://github.com/sanity-io/sdk/commit/048cb503ea2e7852c984c376e48ff74d2a7023be))

### Dependencies

- The following workspace dependencies were updated
  - dependencies
    - @sanity/sdk bumped to 2.0.0

## [1.0.0](https://github.com/sanity-io/sdk/compare/sdk-react-v1.0.0...sdk-react-v1.0.0) (2025-05-07)

### Miscellaneous

- release 1.0.0 ([#517](https://github.com/sanity-io/sdk/issues/517)) ([52c00a1](https://github.com/sanity-io/sdk/commit/52c00a1eb99a6a34681bba363207ebcf4a9b5371))

### Dependencies

- The following workspace dependencies were updated
  - dependencies
    - @sanity/sdk bumped to 1.0.0

## [0.0.3](https://github.com/sanity-io/sdk/compare/sdk-react-v0.0.2...sdk-react-v0.0.3) (2025-05-07)

### ⚠ BREAKING CHANGES

- bump versions ([#516](https://github.com/sanity-io/sdk/issues/516))
- remove redundant guides: ([#511](https://github.com/sanity-io/sdk/issues/511))
- rename useProjection to useDocumentProjection & rename usePreview to useDocumentPreview ([#508](https://github.com/sanity-io/sdk/issues/508))

### Bug Fixes

- bump versions ([#516](https://github.com/sanity-io/sdk/issues/516)) ([3601ade](https://github.com/sanity-io/sdk/commit/3601adeebe986af4102f639500a754d585694d9e))

### Documentation

- remove redundant guides: ([#511](https://github.com/sanity-io/sdk/issues/511)) ([c7be7ac](https://github.com/sanity-io/sdk/commit/c7be7ac1170727496fdb725265bd3d51e02101f3))
- update package readmes ([#513](https://github.com/sanity-io/sdk/issues/513)) ([aa79bc7](https://github.com/sanity-io/sdk/commit/aa79bc74e904cfcac119be415d871fc71fe17277))

### Miscellaneous

- rename useProjection to useDocumentProjection & rename usePreview to useDocumentPreview ([#508](https://github.com/sanity-io/sdk/issues/508)) ([324aec7](https://github.com/sanity-io/sdk/commit/324aec74f69b42bfca3b44934130eeb91f013528))

### Dependencies

- The following workspace dependencies were updated
  - dependencies
    - @sanity/sdk bumped to 0.0.3

## [0.0.2](https://github.com/sanity-io/sdk/compare/sdk-react-v0.0.1...sdk-react-v0.0.2) (2025-05-06)

### ⚠ BREAKING CHANGES

- make all comlink hooks suspend ([#504](https://github.com/sanity-io/sdk/issues/504))

### Features

- make all comlink hooks suspend ([#504](https://github.com/sanity-io/sdk/issues/504)) ([d49bf0e](https://github.com/sanity-io/sdk/commit/d49bf0e4be9268d68dbec186ed3ba6afc075bedb))

### Bug Fixes

- **deps:** move react compiler to RC ([#505](https://github.com/sanity-io/sdk/issues/505)) ([217e0a2](https://github.com/sanity-io/sdk/commit/217e0a2fb31731c4f485a2d8eba9f7ebacedcba5))

### Dependencies

- The following workspace dependencies were updated
  - dependencies
    - @sanity/sdk bumped to 0.0.2

## [0.0.1](https://github.com/sanity-io/sdk/compare/sdk-react-v0.0.0...sdk-react-v0.0.1) (2025-05-02)

### Bug Fixes

- **docs:** remove custom docs entrypoint names ([#498](https://github.com/sanity-io/sdk/issues/498)) ([4499e85](https://github.com/sanity-io/sdk/commit/4499e85a3a30a5086bceb164c19cb18c71376471))

### Dependencies

- The following workspace dependencies were updated
  - dependencies
    - @sanity/sdk bumped to 0.0.1

## 0.0.0 (2025-05-02)

### ⚠ BREAKING CHANGES

- remove reference to SDKProvider and ResourceProvider in migration guide ([#493](https://github.com/sanity-io/sdk/issues/493))

### Bug Fixes

- **deps:** update dependency @sanity/message-protocol to ^0.12.0 ([#484](https://github.com/sanity-io/sdk/issues/484)) ([f3beb42](https://github.com/sanity-io/sdk/commit/f3beb42ddad7ad9bf7826783602d57be006c15ee))

### Documentation

- correct categories for new hooks ([#494](https://github.com/sanity-io/sdk/issues/494)) ([96da771](https://github.com/sanity-io/sdk/commit/96da771e061df6fef1570907275c6c7d1d760269))
- remove reference to SDKProvider and ResourceProvider in migration guide ([#493](https://github.com/sanity-io/sdk/issues/493)) ([0c1bb0e](https://github.com/sanity-io/sdk/commit/0c1bb0e385f177ced9350c927617b0e37d8743fe))

### Miscellaneous

- release 0.0.0 ([08c9acc](https://github.com/sanity-io/sdk/commit/08c9acc0a34954cd611a53753fac2b788b61da9b))

### Dependencies

- The following workspace dependencies were updated
  - dependencies
    - @sanity/sdk bumped to 0.0.0

## [0.0.0-alpha.31](https://github.com/sanity-io/sdk/compare/sdk-react-v0.0.0-alpha.30...sdk-react-v0.0.0-alpha.31) (2025-05-01)

### Miscellaneous

- **sdk-react:** Synchronize sdk versions

### Dependencies

- The following workspace dependencies were updated
  - dependencies
    - @sanity/sdk bumped to 0.0.0-alpha.31

## [0.0.0-alpha.30](https://github.com/sanity-io/sdk/compare/sdk-react-v0.0.0-alpha.29...sdk-react-v0.0.0-alpha.30) (2025-05-01)

### ⚠ BREAKING CHANGES

- fetch favorites from dashboard ([#437](https://github.com/sanity-io/sdk/issues/437))

### Features

- add releases store ([#420](https://github.com/sanity-io/sdk/issues/420)) ([b5a376c](https://github.com/sanity-io/sdk/commit/b5a376c86e700031fe1700fb55b7f0d1236aaea3))
- fetch favorites from dashboard ([#437](https://github.com/sanity-io/sdk/issues/437)) ([1a8ecb8](https://github.com/sanity-io/sdk/commit/1a8ecb89217b05c6ed90699c7ee162592cedb896))
- integrate typegen ([#452](https://github.com/sanity-io/sdk/issues/452)) ([8416864](https://github.com/sanity-io/sdk/commit/8416864533f0f14851e8e71c15be4a1596711b52))
- verify projects match current org for dashboard apps ([#464](https://github.com/sanity-io/sdk/issues/464)) ([52c8c76](https://github.com/sanity-io/sdk/commit/52c8c7668f09b119d6ca618381e1a44d134612a3))

### Bug Fixes

- **deps:** update dependency @sanity/client to ^6.29.1 ([#466](https://github.com/sanity-io/sdk/issues/466)) ([f25ba2b](https://github.com/sanity-io/sdk/commit/f25ba2b2aa32e3c010a6adf5658367c6fa3e149e))
- **deps:** update dependency @sanity/client to v7 ([#478](https://github.com/sanity-io/sdk/issues/478)) ([e5ed504](https://github.com/sanity-io/sdk/commit/e5ed5047c84c3864cdbebd2c158184d57dfdaff9))
- fix useProjection example (results -&gt; data) ([#460](https://github.com/sanity-io/sdk/issues/460)) ([46d7d51](https://github.com/sanity-io/sdk/commit/46d7d513cedaada7bd19df6f5e813e28f5976c8a))

### Documentation

- cleanup for Apr 30 ([#479](https://github.com/sanity-io/sdk/issues/479)) ([8793c1e](https://github.com/sanity-io/sdk/commit/8793c1e0d93bc9184d9a65f6e11d35dc148e4ac5))
- update readmes ([#474](https://github.com/sanity-io/sdk/issues/474)) ([042a853](https://github.com/sanity-io/sdk/commit/042a85316c8179b8a135abbae4d66a4e467f5ee0))

### Dependencies

- The following workspace dependencies were updated
  - dependencies
    - @sanity/sdk bumped to 0.0.0-alpha.30

## [0.0.0-alpha.29](https://github.com/sanity-io/sdk/compare/sdk-react-v0.0.0-alpha.28...sdk-react-v0.0.0-alpha.29) (2025-04-23)

### Bug Fixes

- **build:** fixes build to not include node libraries ([#456](https://github.com/sanity-io/sdk/issues/456)) ([11a8d8a](https://github.com/sanity-io/sdk/commit/11a8d8a6c35dcfd0eeba3f5ca926b5e263aa56e8))

### Documentation

- mark useDocumentPermissions as public ([#449](https://github.com/sanity-io/sdk/issues/449)) ([089798b](https://github.com/sanity-io/sdk/commit/089798bc5f714279ba6148ed8eb5f9ee116b6af4))
- mark useProjection as public ([#447](https://github.com/sanity-io/sdk/issues/447)) ([ae0661b](https://github.com/sanity-io/sdk/commit/ae0661b1ae4d04d1dac3044e730c36066cc06094))

### Dependencies

- The following workspace dependencies were updated
  - dependencies
    - @sanity/sdk bumped to 0.0.0-alpha.29

## [0.0.0-alpha.28](https://github.com/sanity-io/sdk/compare/sdk-react-v0.0.0-alpha.27...sdk-react-v0.0.0-alpha.28) (2025-04-22)

### Bug Fixes

- **core:** refactor calculatePermissions to fix initialization error ([#443](https://github.com/sanity-io/sdk/issues/443)) ([e59d6e5](https://github.com/sanity-io/sdk/commit/e59d6e54b1da22194446ffffc747ddbf0711f134))
- update useNavigateToStudioDocument for new dashboard context ([#436](https://github.com/sanity-io/sdk/issues/436)) ([7d7bbd4](https://github.com/sanity-io/sdk/commit/7d7bbd401942aa2839479f5698be53c0af178017))

### Dependencies

- The following workspace dependencies were updated
  - dependencies
    - @sanity/sdk bumped to 0.0.0-alpha.28

## [0.0.0-alpha.27](https://github.com/sanity-io/sdk/compare/sdk-react-v0.0.0-alpha.26...sdk-react-v0.0.0-alpha.27) (2025-04-22)

### Bug Fixes

- **react:** allow sdk-react to work in react 18 ([#389](https://github.com/sanity-io/sdk/issues/389)) ([783b2f9](https://github.com/sanity-io/sdk/commit/783b2f9bce5bf2731e2518bf6a21ccdd3a4a6749))

### Dependencies

- The following workspace dependencies were updated
  - dependencies
    - @sanity/sdk bumped to 0.0.0-alpha.27

## [0.0.0-alpha.26](https://github.com/sanity-io/sdk/compare/sdk-react-v0.0.0-alpha.25...sdk-react-v0.0.0-alpha.26) (2025-04-21)

### Bug Fixes

- **auth:** ensure initial url does not contain an sid and improve error handling ([#418](https://github.com/sanity-io/sdk/issues/418)) ([4d76bfc](https://github.com/sanity-io/sdk/commit/4d76bfc52542896128efd7cbd6d5342f1c275cd5))
- **deps:** update dependency @sanity/types to ^3.83.0 ([#412](https://github.com/sanity-io/sdk/issues/412)) ([b40b289](https://github.com/sanity-io/sdk/commit/b40b289ea67026e7f0a0b7a2f95486e7a27a71c1))
- **deps:** update dependency rxjs to ^7.8.2 ([#427](https://github.com/sanity-io/sdk/issues/427)) ([cbbf964](https://github.com/sanity-io/sdk/commit/cbbf9645eb2b4d43746d6283e237fbdfd5068080))
- **docs:** fix navigateToStudioDocument doc & type ([#417](https://github.com/sanity-io/sdk/issues/417)) ([e49e799](https://github.com/sanity-io/sdk/commit/e49e799632f0d569a126ed9f7986d6b51f829da3))
- prevent bridge script addition if already loaded ([#428](https://github.com/sanity-io/sdk/issues/428)) ([7425a97](https://github.com/sanity-io/sdk/commit/7425a9794d357074ff433b051871dd9eaf454572))

### Documentation

- fix duplication/entrypoints; add SDK Core note ([#430](https://github.com/sanity-io/sdk/issues/430)) ([f1046fa](https://github.com/sanity-io/sdk/commit/f1046faec1c70d3690ddc9b4d4f92d7c433178a2))

### Dependencies

- The following workspace dependencies were updated
  - dependencies
    - @sanity/sdk bumped to 0.0.0-alpha.26

## [0.0.0-alpha.25](https://github.com/sanity-io/sdk/compare/v0.0.0-alpha.24...v0.0.0-alpha.25) (2025-04-09)

### Features

- **core, react:** introduce createGroqSearchFilter utility for search ([#407](https://github.com/sanity-io/sdk/issues/407)) ([77766bb](https://github.com/sanity-io/sdk/commit/77766bbf3fdc7efef4cd8a24f0ca206bef3179ec))

### Dependencies

- The following workspace dependencies were updated
  - dependencies
    - @sanity/sdk bumped to 0.0.0-alpha.25

## [0.0.0-alpha.24](https://github.com/sanity-io/sdk/compare/v0.0.0-alpha.23...v0.0.0-alpha.24) (2025-04-09)

### ⚠ BREAKING CHANGES

- use hosted login for standalone apps ([#386](https://github.com/sanity-io/sdk/issues/386))
- replace `sanityConfigs` prop with `config` prop in `<SanityApp />` and `<SDKProvider />`
- replace `resourceId` concept with explicit `projectId` and `dataset` fields in handles
- rename `_type` to `documentType` in DocumentHandle interface and related usages
- rename `_id` to `documentId` in DocumentHandle interface and related usages
- update document hooks and actions to expect `DocumentHandle` props
- update project and dataset hooks to use `ProjectHandle` or `DatasetHandle`
- remove `<SanityProvider />`, introduce `<ResourceProvider />` for configuration
- update `useManageFavorite` signature ([#360](https://github.com/sanity-io/sdk/issues/360))
- rename usePermissions → useDocumentPermissions ([#365](https://github.com/sanity-io/sdk/issues/365))
- rename useInfiniteList → useDocuments ([#363](https://github.com/sanity-io/sdk/issues/363))
- rename usePaginatedList → usePaginatedDocuments ([#364](https://github.com/sanity-io/sdk/issues/364))
- rename useActions → useDocumentActions and useActions → useDocumentActions ([#362](https://github.com/sanity-io/sdk/issues/362))
- rename useHandleCallback → useHandleAuthCallback and HandleCallback → HandleAuthCallback ([#358](https://github.com/sanity-io/sdk/issues/358))
- rename `results` to `data` for useProjection hook ([#335](https://github.com/sanity-io/sdk/issues/335))
- rename `result` to `data` for usePreview hook ([#325](https://github.com/sanity-io/sdk/issues/325))
- **react:** flatten sdk-react imports ([#319](https://github.com/sanity-io/sdk/issues/319))
- remove `schema` from sanity config
- remove schema state and schema manager
- remove `useDocuments` and `useSearch` hooks
- allow multiple resources via instances ([#271](https://github.com/sanity-io/sdk/issues/271))
- renames `org` auth scope to `global` ([#187](https://github.com/sanity-io/sdk/issues/187))

### Features

- `useProjects`, `useProject`, `useDatasets` ([#235](https://github.com/sanity-io/sdk/issues/235)) ([cc95dfd](https://github.com/sanity-io/sdk/commit/cc95dfd45a82171fa7ccf05a8ca331e8de97fbee))
- add `useQuery`, `useInfiniteList`, `usePaginatedList` hooks ([1a3f4ad](https://github.com/sanity-io/sdk/commit/1a3f4ad98abf2ab68c552fea20d60639462f3aac))
- add authorization ([#52](https://github.com/sanity-io/sdk/issues/52)) ([59501f1](https://github.com/sanity-io/sdk/commit/59501f1525e271e8d724c4eb69a27f01726bb64e))
- add hooks for AuthStore ([#91](https://github.com/sanity-io/sdk/issues/91)) ([4367719](https://github.com/sanity-io/sdk/commit/43677193fccc08fcf7074f906edf2acdfc440e1c))
- add initial SanityInstance provider ([#63](https://github.com/sanity-io/sdk/issues/63)) ([2e816b9](https://github.com/sanity-io/sdk/commit/2e816b94c6a706de7792907e7e593970d1570256))
- add preview store ([#62](https://github.com/sanity-io/sdk/issues/62)) ([c343f1e](https://github.com/sanity-io/sdk/commit/c343f1e15f30afd66dbd4c0309b9152600ceb1be))
- add React and Vitest ([#3](https://github.com/sanity-io/sdk/issues/3)) ([e55dc32](https://github.com/sanity-io/sdk/commit/e55dc32f080ffaa7470bdcb2ed97f992cfcbe584))
- add sdk-react-internal package and remove @sanity/ui package ([#193](https://github.com/sanity-io/sdk/issues/193)) ([7fa201e](https://github.com/sanity-io/sdk/commit/7fa201ee49b75bbc71a741503ed0336f94785201))
- add session hooks and store ([#59](https://github.com/sanity-io/sdk/issues/59)) ([65ac911](https://github.com/sanity-io/sdk/commit/65ac9111d79211aee621f7bfed47bb5cfcf565e1))
- add storybook and dev affordances ([#6](https://github.com/sanity-io/sdk/issues/6)) ([15b45e8](https://github.com/sanity-io/sdk/commit/15b45e8d7821ec7abc1852998143e19553c06f1e))
- add suspense boundary to prevent recreating instances ([d92e38d](https://github.com/sanity-io/sdk/commit/d92e38d64dfe5c0a35d8de35faa7ecbe5425f023))
- add turborepo ([#2](https://github.com/sanity-io/sdk/issues/2)) ([19c53e1](https://github.com/sanity-io/sdk/commit/19c53e1408edacbda4105c75c6fa5c4fe0a6b744))
- add TypeDoc ([#43](https://github.com/sanity-io/sdk/issues/43)) ([2274873](https://github.com/sanity-io/sdk/commit/227487372c1d04799f7c2ed06839dae06113887c))
- add useClient hook ([#96](https://github.com/sanity-io/sdk/issues/96)) ([c50883b](https://github.com/sanity-io/sdk/commit/c50883bbf3eed32977a1033615582690234154fc))
- add useDashboardOrganizationId hook ([#339](https://github.com/sanity-io/sdk/issues/339)) ([401468e](https://github.com/sanity-io/sdk/commit/401468e07b8c74deb02d4b7df78af808bddd9242))
- add useProjection hook ([#257](https://github.com/sanity-io/sdk/issues/257)) ([fbaafe0](https://github.com/sanity-io/sdk/commit/fbaafe031e235f61b9d60bf5938f18a4683aafe5))
- add useUsers hook ([#239](https://github.com/sanity-io/sdk/issues/239)) ([b89bcf0](https://github.com/sanity-io/sdk/commit/b89bcf00bc4a849409ae80f45b1917cb1e51c66e))
- add versions information to all packages ([#275](https://github.com/sanity-io/sdk/issues/275)) ([afb2fec](https://github.com/sanity-io/sdk/commit/afb2fec63ea3bae53cab9d8f05081daf2f3c2733))
- allow multiple resources via instances ([#271](https://github.com/sanity-io/sdk/issues/271)) ([6f4d541](https://github.com/sanity-io/sdk/commit/6f4d5410671e8b75759e33380464656a8c961ad6))
- allow useEditDocument to take an updater function ([#218](https://github.com/sanity-io/sdk/issues/218)) ([85b3440](https://github.com/sanity-io/sdk/commit/85b344007df3fd66ce7dae94df8f6b8a81f54574))
- **auth:** fetch current user when token is present ([#92](https://github.com/sanity-io/sdk/issues/92)) ([f38008c](https://github.com/sanity-io/sdk/commit/f38008c71d55bb3b54bbf5318045a52a918084c2))
- **auth:** refresh stamped tokens ([#225](https://github.com/sanity-io/sdk/issues/225)) ([10b2745](https://github.com/sanity-io/sdk/commit/10b2745c62f9169b8cd1c66d7fb641d7fda37429))
- **components:** add initial presentational components ([#44](https://github.com/sanity-io/sdk/issues/44)) ([9d7cf51](https://github.com/sanity-io/sdk/commit/9d7cf517186ee274fe3bd9ea32b36b590ddb7150))
- **components:** DocumentList & Storybook upgrades ([#54](https://github.com/sanity-io/sdk/issues/54)) ([71e8eca](https://github.com/sanity-io/sdk/commit/71e8eca3da0995f3a8dd4f6eb5b606fdfa139b6c))
- **components:** swap Sanity UI w/ CSS (doc collection) ([#114](https://github.com/sanity-io/sdk/issues/114)) ([36dcd35](https://github.com/sanity-io/sdk/commit/36dcd3595bd09eba3cd5e6bac57d9dfcd4fee035))
- **components:** update DocumentList & DocumentPreview ([#61](https://github.com/sanity-io/sdk/issues/61)) ([c00b292](https://github.com/sanity-io/sdk/commit/c00b292dd99bdc6c5b4ee1615b0f3e49106d09c5))
- **core:** add README and npm keywords ([#115](https://github.com/sanity-io/sdk/issues/115)) ([8a3c492](https://github.com/sanity-io/sdk/commit/8a3c4928647f6e8c4a8fe3f43da9cb8e904af522))
- **core:** create client store ([#38](https://github.com/sanity-io/sdk/issues/38)) ([8545333](https://github.com/sanity-io/sdk/commit/8545333c02c5691674e90be19951458ab3abbd6a))
- **core:** use separate client for auth and refresh client store with token ([#64](https://github.com/sanity-io/sdk/issues/64)) ([9d18fbf](https://github.com/sanity-io/sdk/commit/9d18fbfd2fc2708e0f9505617343720c5d7fafb0))
- **docs:** add a migration guide ([#357](https://github.com/sanity-io/sdk/issues/357)) ([47ef529](https://github.com/sanity-io/sdk/commit/47ef529e7d4c9f4453451ac6141d28a81a1dfbfe))
- **document hooks:** update the documentation for the Document hook s an optional resourceId ([#280](https://github.com/sanity-io/sdk/issues/280)) ([eb65378](https://github.com/sanity-io/sdk/commit/eb65378c884f3aaf9b2c0dbc95dd86075c76f9e0))
- document permissions ([#226](https://github.com/sanity-io/sdk/issues/226)) ([107f434](https://github.com/sanity-io/sdk/commit/107f4349d7defab04d1282ee1ab20766d157eab7))
- document store ([#197](https://github.com/sanity-io/sdk/issues/197)) ([497bb26](https://github.com/sanity-io/sdk/commit/497bb2641d5766128dfca4db8247f2f9555b83b1))
- export useClient ([#213](https://github.com/sanity-io/sdk/issues/213)) ([0e79002](https://github.com/sanity-io/sdk/commit/0e790020ee0f688e6f07243c5605b5cbffe4b1c5))
- introduce consistent Handle pattern (`ProjectHandle`, `DatasetHandle`, `DocumentHandle`) across the SDK ([969d70e](https://github.com/sanity-io/sdk/commit/969d70e41f6987234323f99753f5cf937469532b))
- **kitchen-sink:** add routing to kitchen-sink ([#99](https://github.com/sanity-io/sdk/issues/99)) ([50483ea](https://github.com/sanity-io/sdk/commit/50483ea66073bfccdc28e51f7606673eb213bebe))
- make packages public ([#320](https://github.com/sanity-io/sdk/issues/320)) ([8c94c29](https://github.com/sanity-io/sdk/commit/8c94c29b0aadd86273db59da1b0577aad682d6e9))
- **react:** add AuthBoundary ([#102](https://github.com/sanity-io/sdk/issues/102)) ([bd657a0](https://github.com/sanity-io/sdk/commit/bd657a058c4ae0989018503fe2fafa319fcdbc7d))
- **react:** add comlink fetch hook ([#338](https://github.com/sanity-io/sdk/issues/338)) ([1a78882](https://github.com/sanity-io/sdk/commit/1a788824a2c83126c1b39318aa05f8c3964cad8e))
- **react:** add interaction history and favorite hooks ([#236](https://github.com/sanity-io/sdk/issues/236)) ([b7cdbd6](https://github.com/sanity-io/sdk/commit/b7cdbd648b81dc46054de0e4c1b864471f2daa30))
- **react:** add react compiler to the build process ([#298](https://github.com/sanity-io/sdk/issues/298)) ([bfb74eb](https://github.com/sanity-io/sdk/commit/bfb74ebe538b1218a980b03493890b70dc1311d2))
- **react:** add sanity os bridge script to AuthBoundary ([#196](https://github.com/sanity-io/sdk/issues/196)) ([1fb064d](https://github.com/sanity-io/sdk/commit/1fb064d111541bf93c8933920d7bce00a9c454ef))
- **react:** add SDKProvider app to use SDK without core ([#263](https://github.com/sanity-io/sdk/issues/263)) ([51e84fc](https://github.com/sanity-io/sdk/commit/51e84fcd7b64558bc108f00d3fb5a98aade25d29))
- **react:** add useDocuments hook ([#98](https://github.com/sanity-io/sdk/issues/98)) ([d0f0c1a](https://github.com/sanity-io/sdk/commit/d0f0c1ad753b56b7e7cc6ff0830682d4fc6be0d1))
- **react:** add useNavigateToStudioDocument hook ([#352](https://github.com/sanity-io/sdk/issues/352)) ([a00b9fa](https://github.com/sanity-io/sdk/commit/a00b9fa381bd89f42da4ef95d01f6e5e7c5f0511))
- **react:** add useSearch hook ([#258](https://github.com/sanity-io/sdk/issues/258)) ([488317a](https://github.com/sanity-io/sdk/commit/488317a72987daf88385f757a60ffdc191333218))
- **react:** create React hooks for comlink store ([#153](https://github.com/sanity-io/sdk/issues/153)) ([7055347](https://github.com/sanity-io/sdk/commit/7055347160f7d3734c361d182b686e2f835e1846))
- **react:** create useStudioWorkspaceById hook ([#343](https://github.com/sanity-io/sdk/issues/343)) ([83feb21](https://github.com/sanity-io/sdk/commit/83feb216e13b903a312a5cffd63f793b29570b30))
- **react:** flatten sdk-react imports ([#319](https://github.com/sanity-io/sdk/issues/319)) ([3922025](https://github.com/sanity-io/sdk/commit/3922025569abfa4cd824e81222495913875246d7))
- **react:** re-export core sdk and update kitchensink ([#393](https://github.com/sanity-io/sdk/issues/393)) ([a27b850](https://github.com/sanity-io/sdk/commit/a27b850e4ea2779360868009f7646445e36c092f))
- **react:** use refs for nodes and channels ([#341](https://github.com/sanity-io/sdk/issues/341)) ([4a0b763](https://github.com/sanity-io/sdk/commit/4a0b7637463e8808180a2abe091795e1c3bcef1d))
- redirect to core if app opened without core ([#268](https://github.com/sanity-io/sdk/issues/268)) ([3f6bb83](https://github.com/sanity-io/sdk/commit/3f6bb8344cee6d582aaee0d7ba64b9cb3035469f))
- refactor to internal auth store ([#95](https://github.com/sanity-io/sdk/issues/95)) ([5807a2b](https://github.com/sanity-io/sdk/commit/5807a2b0b823f9187c25ab82233ad6d30df664f1))
- remove `<SanityProvider />`, introduce `<ResourceProvider />` for configuration ([969d70e](https://github.com/sanity-io/sdk/commit/969d70e41f6987234323f99753f5cf937469532b))
- remove `schema` from sanity config ([6257fe3](https://github.com/sanity-io/sdk/commit/6257fe39b4521ace71db54f1d0d173a6019db38d))
- remove `useDocuments` and `useSearch` hooks ([9f37daf](https://github.com/sanity-io/sdk/commit/9f37daf1243ee0fda558ffd7259c45da9e4ba259))
- remove schema state and schema manager ([6257fe3](https://github.com/sanity-io/sdk/commit/6257fe39b4521ace71db54f1d0d173a6019db38d))
- rename `_id` to `documentId` in DocumentHandle interface and related usages ([969d70e](https://github.com/sanity-io/sdk/commit/969d70e41f6987234323f99753f5cf937469532b))
- rename `_type` to `documentType` in DocumentHandle interface and related usages ([969d70e](https://github.com/sanity-io/sdk/commit/969d70e41f6987234323f99753f5cf937469532b))
- rename `result` to `data` for usePreview hook ([#325](https://github.com/sanity-io/sdk/issues/325)) ([1e5813e](https://github.com/sanity-io/sdk/commit/1e5813e2e26a72c463cafa8c5502043176930a5b))
- rename `results` to `data` for useProjection hook ([#335](https://github.com/sanity-io/sdk/issues/335)) ([026dd26](https://github.com/sanity-io/sdk/commit/026dd26bffb9fc2a03801ef05a8d075a2968c725))
- rename useActions → useDocumentActions and useActions → useDocumentActions ([#362](https://github.com/sanity-io/sdk/issues/362)) ([c753897](https://github.com/sanity-io/sdk/commit/c75389759a57c6da5ad306dbac46c6d58b4f8dda))
- rename useInfiniteList → useDocuments ([#363](https://github.com/sanity-io/sdk/issues/363)) ([8e51dcc](https://github.com/sanity-io/sdk/commit/8e51dcc99bfcb84f59dd43f3b7d877daba158fa3))
- rename usePaginatedList → usePaginatedDocuments ([#364](https://github.com/sanity-io/sdk/issues/364)) ([544019d](https://github.com/sanity-io/sdk/commit/544019d5c85d2c695848dcb6ea089cc84b7fbbcd))
- rename usePermissions → useDocumentPermissions ([#365](https://github.com/sanity-io/sdk/issues/365)) ([6ca2ada](https://github.com/sanity-io/sdk/commit/6ca2ada0b0d9a0633d46ccf8c0170c1712a3afb4))
- render AuthProvider components w/ Sanity UI ([#189](https://github.com/sanity-io/sdk/issues/189)) ([a4ab4c3](https://github.com/sanity-io/sdk/commit/a4ab4c35519417bdd92c75f935479fb834f9af18))
- replace `resourceId` concept with explicit `projectId` and `dataset` fields in handles ([969d70e](https://github.com/sanity-io/sdk/commit/969d70e41f6987234323f99753f5cf937469532b))
- replace `sanityConfigs` prop with `config` prop in `<SanityApp />` and `<SDKProvider />` ([969d70e](https://github.com/sanity-io/sdk/commit/969d70e41f6987234323f99753f5cf937469532b))
- replace jsdoc with tsdoc ([#75](https://github.com/sanity-io/sdk/issues/75)) ([7074a38](https://github.com/sanity-io/sdk/commit/7074a383b58de66fe2a9badc7122d0345e354b2a))
- resolve preview projections ([#130](https://github.com/sanity-io/sdk/issues/130)) ([d30997e](https://github.com/sanity-io/sdk/commit/d30997e4a3d40c0edd1b3f31f48934bf846ab56a))
- update `useManageFavorite` signature ([#360](https://github.com/sanity-io/sdk/issues/360)) ([f1617da](https://github.com/sanity-io/sdk/commit/f1617da31ddcb2d0595877f402a6a1ec82c1d0ab))
- update document hooks and actions to expect `DocumentHandle` props ([969d70e](https://github.com/sanity-io/sdk/commit/969d70e41f6987234323f99753f5cf937469532b))
- update project and dataset hooks to use `ProjectHandle` or `DatasetHandle` ([969d70e](https://github.com/sanity-io/sdk/commit/969d70e41f6987234323f99753f5cf937469532b))
- update query and list hooks to accept optional `DatasetHandle` for configuration ([969d70e](https://github.com/sanity-io/sdk/commit/969d70e41f6987234323f99753f5cf937469532b))
- use hosted login for standalone apps ([#386](https://github.com/sanity-io/sdk/issues/386)) ([9c1ad58](https://github.com/sanity-io/sdk/commit/9c1ad58bc0b302073c90dd6e584f566eba3d0d17))
- use projection for previews and remove schema usage ([6257fe3](https://github.com/sanity-io/sdk/commit/6257fe39b4521ace71db54f1d0d173a6019db38d))

### Bug Fixes

- add access api types inside the SDK ([#261](https://github.com/sanity-io/sdk/issues/261)) ([ff53123](https://github.com/sanity-io/sdk/commit/ff53123f2e01a242c22df22b9dc109d2cbc3b1d4))
- add lint to turbo.json and run prettier ([909f0d3](https://github.com/sanity-io/sdk/commit/909f0d34339c9c8ff8c013dfa13e5d607a2012fc))
- adjust incorrect release back to alpha.6 ([#212](https://github.com/sanity-io/sdk/issues/212)) ([a946853](https://github.com/sanity-io/sdk/commit/a9468530e16ee056d972d913e4f046ceb0610134))
- **auth:** do not perform multiple sid token exchanges ([#308](https://github.com/sanity-io/sdk/issues/308)) ([18461c6](https://github.com/sanity-io/sdk/commit/18461c6837bf532fb7a303efe3f2a279e8fce26f))
- **comlink:** expose statuses and destroy unused resources ([#233](https://github.com/sanity-io/sdk/issues/233)) ([8b8a40c](https://github.com/sanity-io/sdk/commit/8b8a40c5ac0b5ba76cda043ffc9bc3b740bce5bd))
- correct the React SDK quickstart ([#317](https://github.com/sanity-io/sdk/issues/317)) ([df5474f](https://github.com/sanity-io/sdk/commit/df5474f478ca6bbde8b471d1beea34f5916470a5))
- **deps:** update dependency @sanity/comlink to v3 ([#296](https://github.com/sanity-io/sdk/issues/296)) ([14fbe1b](https://github.com/sanity-io/sdk/commit/14fbe1b89a79d2532e8735a58abbe4a5cff6d635))
- **deps:** update dependency react-error-boundary to v5 ([#334](https://github.com/sanity-io/sdk/issues/334)) ([a128d7c](https://github.com/sanity-io/sdk/commit/a128d7c7a64f0e724028e0a6f0e0e2f17a399f82))
- **deps:** Update eslint-tooling ([#69](https://github.com/sanity-io/sdk/issues/69)) ([d9d8e09](https://github.com/sanity-io/sdk/commit/d9d8e099e4711bb6ae90e926ce804715f56ef5d3))
- **deps:** update message-protocol to 0.7.0 ([#379](https://github.com/sanity-io/sdk/issues/379)) ([553b2f5](https://github.com/sanity-io/sdk/commit/553b2f5249432773c8b0d05b6704a9f17b26137c))
- **deps:** update pkg-utils to v7 ([#384](https://github.com/sanity-io/sdk/issues/384)) ([ce9a952](https://github.com/sanity-io/sdk/commit/ce9a952a295a32ec86c12cbf9b967128ba5eaf4f))
- **deps:** Update sanity monorepo to ^3.78.1 ([#297](https://github.com/sanity-io/sdk/issues/297)) ([835b594](https://github.com/sanity-io/sdk/commit/835b5942d3870a92e0fd1387ab9baa5e555a3ee5))
- **deps:** upgrade `@sanity/client`, do not use `withCredentials` ([#368](https://github.com/sanity-io/sdk/issues/368)) ([8e1cbd9](https://github.com/sanity-io/sdk/commit/8e1cbd92501892bf116c3a3473ae693062518f89))
- **docs:** rename infiniteList pageSize -&gt; batchSize, update reference docs ([#303](https://github.com/sanity-io/sdk/issues/303)) ([953d111](https://github.com/sanity-io/sdk/commit/953d1117d680acf5fc2e4f74350fb8f9fd8a9b1d))
- ensure usePreview and useProjection hooks subscribe if no ref is passed ([#366](https://github.com/sanity-io/sdk/issues/366)) ([6da3fd1](https://github.com/sanity-io/sdk/commit/6da3fd158de23956b5f1aa732e31be7a6f312c64))
- fix typedoc annotations for hooks ([#361](https://github.com/sanity-io/sdk/issues/361)) ([778a63a](https://github.com/sanity-io/sdk/commit/778a63ac5cb52ed6c1e28b1ff22605caad54db33))
- handle env variable for react and react-internal ([#294](https://github.com/sanity-io/sdk/issues/294)) ([0b733ff](https://github.com/sanity-io/sdk/commit/0b733ffbe00bbcb8c29fbee6628ba53c704e1c11))
- mark packages as private for now ([#11](https://github.com/sanity-io/sdk/issues/11)) ([a103825](https://github.com/sanity-io/sdk/commit/a1038257192e2c493132b96233d461bdd9a31744))
- package access and version ([#89](https://github.com/sanity-io/sdk/issues/89)) ([c4eb26d](https://github.com/sanity-io/sdk/commit/c4eb26dac12ec56c5a569c8edc895ffcd46a63a7))
- **react:** remove react compiler runtime package ([#311](https://github.com/sanity-io/sdk/issues/311)) ([08046b5](https://github.com/sanity-io/sdk/commit/08046b565b187cad00f45f8790940e5735a77d5a))
- **react:** update app redirect url to new dashboard ([#377](https://github.com/sanity-io/sdk/issues/377)) ([86ec07e](https://github.com/sanity-io/sdk/commit/86ec07e86c194a38f59f2f0f6ee80c0b0b0d0356))
- **react:** update bridge script import for AuthBoundary ([#234](https://github.com/sanity-io/sdk/issues/234)) ([fe69106](https://github.com/sanity-io/sdk/commit/fe69106d35f5e1dee9f901ec21424042d7f9dc18))
- route Document edit actions to correct resource instance ([#300](https://github.com/sanity-io/sdk/issues/300)) ([9e8f2ac](https://github.com/sanity-io/sdk/commit/9e8f2ac7de3fa1ec6f9af3cc79e3ec9ab45b3e59))
- styled is not a function in Remix apps ([#169](https://github.com/sanity-io/sdk/issues/169)) ([7a8cfbf](https://github.com/sanity-io/sdk/commit/7a8cfbfedb60c5877cc4edae0caf92dfb6adf388))
- trigger release ([#210](https://github.com/sanity-io/sdk/issues/210)) ([2b36c98](https://github.com/sanity-io/sdk/commit/2b36c985a91d44be95a9e6c8446e9a11ffa59d61))
- update the react README to use the updated app template ([#354](https://github.com/sanity-io/sdk/issues/354)) ([a2a41d0](https://github.com/sanity-io/sdk/commit/a2a41d0bee9128317a0ee4de59008c75988daa74))
- update typedoc to use package mode ([#117](https://github.com/sanity-io/sdk/issues/117)) ([7f4e0e1](https://github.com/sanity-io/sdk/commit/7f4e0e1f08610fb3861e5dc8eb67fb1556b4d965))

### Miscellaneous Chores

- renames `org` auth scope to `global` ([#187](https://github.com/sanity-io/sdk/issues/187)) ([3220d57](https://github.com/sanity-io/sdk/commit/3220d5729c8012ffc47bfa2d75bfca1f2642df76))

### Code Refactoring

- rename useHandleCallback → useHandleAuthCallback and HandleCallback → HandleAuthCallback ([#358](https://github.com/sanity-io/sdk/issues/358)) ([014dc69](https://github.com/sanity-io/sdk/commit/014dc695320273b4e166d946753e851c9701d159))

### Dependencies

- The following workspace dependencies were updated
  - dependencies
    - @sanity/sdk bumped to 0.0.0-alpha.24

## [0.0.0-alpha.23](https://github.com/sanity-io/sdk/compare/sdk-react-v0.0.0-alpha.22...sdk-react-v0.0.0-alpha.23) (2025-04-03)

### ⚠ BREAKING CHANGES

- use hosted login for standalone apps ([#386](https://github.com/sanity-io/sdk/issues/386))
- replace `sanityConfigs` prop with `config` prop in `<SanityApp />` and `<SDKProvider />`
- replace `resourceId` concept with explicit `projectId` and `dataset` fields in handles
- rename `_type` to `documentType` in DocumentHandle interface and related usages
- rename `_id` to `documentId` in DocumentHandle interface and related usages
- update document hooks and actions to expect `DocumentHandle` props
- update project and dataset hooks to use `ProjectHandle` or `DatasetHandle`
- remove `<SanityProvider />`, introduce `<ResourceProvider />` for configuration

### Features

- introduce consistent Handle pattern (`ProjectHandle`, `DatasetHandle`, `DocumentHandle`) across the SDK ([969d70e](https://github.com/sanity-io/sdk/commit/969d70e41f6987234323f99753f5cf937469532b))
- remove `<SanityProvider />`, introduce `<ResourceProvider />` for configuration ([969d70e](https://github.com/sanity-io/sdk/commit/969d70e41f6987234323f99753f5cf937469532b))
- rename `_id` to `documentId` in DocumentHandle interface and related usages ([969d70e](https://github.com/sanity-io/sdk/commit/969d70e41f6987234323f99753f5cf937469532b))
- rename `_type` to `documentType` in DocumentHandle interface and related usages ([969d70e](https://github.com/sanity-io/sdk/commit/969d70e41f6987234323f99753f5cf937469532b))
- replace `resourceId` concept with explicit `projectId` and `dataset` fields in handles ([969d70e](https://github.com/sanity-io/sdk/commit/969d70e41f6987234323f99753f5cf937469532b))
- replace `sanityConfigs` prop with `config` prop in `<SanityApp />` and `<SDKProvider />` ([969d70e](https://github.com/sanity-io/sdk/commit/969d70e41f6987234323f99753f5cf937469532b))
- update document hooks and actions to expect `DocumentHandle` props ([969d70e](https://github.com/sanity-io/sdk/commit/969d70e41f6987234323f99753f5cf937469532b))
- update project and dataset hooks to use `ProjectHandle` or `DatasetHandle` ([969d70e](https://github.com/sanity-io/sdk/commit/969d70e41f6987234323f99753f5cf937469532b))
- update query and list hooks to accept optional `DatasetHandle` for configuration ([969d70e](https://github.com/sanity-io/sdk/commit/969d70e41f6987234323f99753f5cf937469532b))
- use hosted login for standalone apps ([#386](https://github.com/sanity-io/sdk/issues/386)) ([9c1ad58](https://github.com/sanity-io/sdk/commit/9c1ad58bc0b302073c90dd6e584f566eba3d0d17))

### Bug Fixes

- **deps:** update message-protocol to 0.7.0 ([#379](https://github.com/sanity-io/sdk/issues/379)) ([553b2f5](https://github.com/sanity-io/sdk/commit/553b2f5249432773c8b0d05b6704a9f17b26137c))
- **deps:** update pkg-utils to v7 ([#384](https://github.com/sanity-io/sdk/issues/384)) ([ce9a952](https://github.com/sanity-io/sdk/commit/ce9a952a295a32ec86c12cbf9b967128ba5eaf4f))
- ensure usePreview and useProjection hooks subscribe if no ref is passed ([#366](https://github.com/sanity-io/sdk/issues/366)) ([6da3fd1](https://github.com/sanity-io/sdk/commit/6da3fd158de23956b5f1aa732e31be7a6f312c64))
- **react:** update app redirect url to new dashboard ([#377](https://github.com/sanity-io/sdk/issues/377)) ([86ec07e](https://github.com/sanity-io/sdk/commit/86ec07e86c194a38f59f2f0f6ee80c0b0b0d0356))

## [0.0.0-alpha.22](https://github.com/sanity-io/sdk/compare/sdk-react-v0.0.0-alpha.21...sdk-react-v0.0.0-alpha.22) (2025-03-27)

### Bug Fixes

- **deps:** upgrade `@sanity/client`, do not use `withCredentials` ([#368](https://github.com/sanity-io/sdk/issues/368)) ([8e1cbd9](https://github.com/sanity-io/sdk/commit/8e1cbd92501892bf116c3a3473ae693062518f89))

## [0.0.0-alpha.21](https://github.com/sanity-io/sdk/compare/sdk-react-v0.0.0-alpha.20...sdk-react-v0.0.0-alpha.21) (2025-03-25)

### ⚠ BREAKING CHANGES

- update `useManageFavorite` signature ([#360](https://github.com/sanity-io/sdk/issues/360))
- rename usePermissions → useDocumentPermissions ([#365](https://github.com/sanity-io/sdk/issues/365))
- rename useInfiniteList → useDocuments ([#363](https://github.com/sanity-io/sdk/issues/363))
- rename usePaginatedList → usePaginatedDocuments ([#364](https://github.com/sanity-io/sdk/issues/364))
- rename useActions → useDocumentActions and useActions → useDocumentActions ([#362](https://github.com/sanity-io/sdk/issues/362))
- rename useHandleCallback → useHandleAuthCallback and HandleCallback → HandleAuthCallback ([#358](https://github.com/sanity-io/sdk/issues/358))

### Features

- **docs:** add a migration guide ([#357](https://github.com/sanity-io/sdk/issues/357)) ([47ef529](https://github.com/sanity-io/sdk/commit/47ef529e7d4c9f4453451ac6141d28a81a1dfbfe))
- rename useActions → useDocumentActions and useActions → useDocumentActions ([#362](https://github.com/sanity-io/sdk/issues/362)) ([c753897](https://github.com/sanity-io/sdk/commit/c75389759a57c6da5ad306dbac46c6d58b4f8dda))
- rename useInfiniteList → useDocuments ([#363](https://github.com/sanity-io/sdk/issues/363)) ([8e51dcc](https://github.com/sanity-io/sdk/commit/8e51dcc99bfcb84f59dd43f3b7d877daba158fa3))
- rename usePaginatedList → usePaginatedDocuments ([#364](https://github.com/sanity-io/sdk/issues/364)) ([544019d](https://github.com/sanity-io/sdk/commit/544019d5c85d2c695848dcb6ea089cc84b7fbbcd))
- rename usePermissions → useDocumentPermissions ([#365](https://github.com/sanity-io/sdk/issues/365)) ([6ca2ada](https://github.com/sanity-io/sdk/commit/6ca2ada0b0d9a0633d46ccf8c0170c1712a3afb4))
- update `useManageFavorite` signature ([#360](https://github.com/sanity-io/sdk/issues/360)) ([f1617da](https://github.com/sanity-io/sdk/commit/f1617da31ddcb2d0595877f402a6a1ec82c1d0ab))

### Bug Fixes

- fix typedoc annotations for hooks ([#361](https://github.com/sanity-io/sdk/issues/361)) ([778a63a](https://github.com/sanity-io/sdk/commit/778a63ac5cb52ed6c1e28b1ff22605caad54db33))

### Code Refactoring

- rename useHandleCallback → useHandleAuthCallback and HandleCallback → HandleAuthCallback ([#358](https://github.com/sanity-io/sdk/issues/358)) ([014dc69](https://github.com/sanity-io/sdk/commit/014dc695320273b4e166d946753e851c9701d159))

## [0.0.0-alpha.20](https://github.com/sanity-io/sdk/compare/sdk-react-v0.0.0-alpha.19...sdk-react-v0.0.0-alpha.20) (2025-03-21)

### ⚠ BREAKING CHANGES

- rename `results` to `data` for useProjection hook ([#335](https://github.com/sanity-io/sdk/issues/335))
- rename `result` to `data` for usePreview hook ([#325](https://github.com/sanity-io/sdk/issues/325))

### Features

- add useDashboardOrganizationId hook ([#339](https://github.com/sanity-io/sdk/issues/339)) ([401468e](https://github.com/sanity-io/sdk/commit/401468e07b8c74deb02d4b7df78af808bddd9242))
- make packages public ([#320](https://github.com/sanity-io/sdk/issues/320)) ([8c94c29](https://github.com/sanity-io/sdk/commit/8c94c29b0aadd86273db59da1b0577aad682d6e9))
- **react:** add comlink fetch hook ([#338](https://github.com/sanity-io/sdk/issues/338)) ([1a78882](https://github.com/sanity-io/sdk/commit/1a788824a2c83126c1b39318aa05f8c3964cad8e))
- **react:** add useNavigateToStudioDocument hook ([#352](https://github.com/sanity-io/sdk/issues/352)) ([a00b9fa](https://github.com/sanity-io/sdk/commit/a00b9fa381bd89f42da4ef95d01f6e5e7c5f0511))
- **react:** create useStudioWorkspaceById hook ([#343](https://github.com/sanity-io/sdk/issues/343)) ([83feb21](https://github.com/sanity-io/sdk/commit/83feb216e13b903a312a5cffd63f793b29570b30))
- **react:** use refs for nodes and channels ([#341](https://github.com/sanity-io/sdk/issues/341)) ([4a0b763](https://github.com/sanity-io/sdk/commit/4a0b7637463e8808180a2abe091795e1c3bcef1d))
- rename `result` to `data` for usePreview hook ([#325](https://github.com/sanity-io/sdk/issues/325)) ([1e5813e](https://github.com/sanity-io/sdk/commit/1e5813e2e26a72c463cafa8c5502043176930a5b))
- rename `results` to `data` for useProjection hook ([#335](https://github.com/sanity-io/sdk/issues/335)) ([026dd26](https://github.com/sanity-io/sdk/commit/026dd26bffb9fc2a03801ef05a8d075a2968c725))

### Bug Fixes

- **deps:** update dependency react-error-boundary to v5 ([#334](https://github.com/sanity-io/sdk/issues/334)) ([a128d7c](https://github.com/sanity-io/sdk/commit/a128d7c7a64f0e724028e0a6f0e0e2f17a399f82))
- update the react README to use the updated app template ([#354](https://github.com/sanity-io/sdk/issues/354)) ([a2a41d0](https://github.com/sanity-io/sdk/commit/a2a41d0bee9128317a0ee4de59008c75988daa74))

## [0.0.0-alpha.19](https://github.com/sanity-io/sdk/compare/sdk-react-v0.0.0-alpha.18...sdk-react-v0.0.0-alpha.19) (2025-03-14)

### ⚠ BREAKING CHANGES

- **react:** flatten sdk-react imports ([#319](https://github.com/sanity-io/sdk/issues/319))

### Features

- **react:** flatten sdk-react imports ([#319](https://github.com/sanity-io/sdk/issues/319)) ([3922025](https://github.com/sanity-io/sdk/commit/3922025569abfa4cd824e81222495913875246d7))

### Bug Fixes

- correct the React SDK quickstart ([#317](https://github.com/sanity-io/sdk/issues/317)) ([df5474f](https://github.com/sanity-io/sdk/commit/df5474f478ca6bbde8b471d1beea34f5916470a5))

## [0.0.0-alpha.18](https://github.com/sanity-io/sdk/compare/sdk-react-v0.0.0-alpha.17...sdk-react-v0.0.0-alpha.18) (2025-03-14)

### ⚠ BREAKING CHANGES

- remove `schema` from sanity config
- remove schema state and schema manager

### Features

- **react:** add interaction history and favorite hooks ([#236](https://github.com/sanity-io/sdk/issues/236)) ([b7cdbd6](https://github.com/sanity-io/sdk/commit/b7cdbd648b81dc46054de0e4c1b864471f2daa30))
- remove `schema` from sanity config ([6257fe3](https://github.com/sanity-io/sdk/commit/6257fe39b4521ace71db54f1d0d173a6019db38d))
- remove schema state and schema manager ([6257fe3](https://github.com/sanity-io/sdk/commit/6257fe39b4521ace71db54f1d0d173a6019db38d))
- use projection for previews and remove schema usage ([6257fe3](https://github.com/sanity-io/sdk/commit/6257fe39b4521ace71db54f1d0d173a6019db38d))

### Bug Fixes

- **react:** remove react compiler runtime package ([#311](https://github.com/sanity-io/sdk/issues/311)) ([08046b5](https://github.com/sanity-io/sdk/commit/08046b565b187cad00f45f8790940e5735a77d5a))

## [0.0.0-alpha.17](https://github.com/sanity-io/sdk/compare/sdk-react-v0.0.0-alpha.16...sdk-react-v0.0.0-alpha.17) (2025-03-12)

### Features

- **react:** add react compiler to the build process ([#298](https://github.com/sanity-io/sdk/issues/298)) ([bfb74eb](https://github.com/sanity-io/sdk/commit/bfb74ebe538b1218a980b03493890b70dc1311d2))

### Bug Fixes

- **auth:** do not perform multiple sid token exchanges ([#308](https://github.com/sanity-io/sdk/issues/308)) ([18461c6](https://github.com/sanity-io/sdk/commit/18461c6837bf532fb7a303efe3f2a279e8fce26f))
- **docs:** rename infiniteList pageSize -&gt; batchSize, update reference docs ([#303](https://github.com/sanity-io/sdk/issues/303)) ([953d111](https://github.com/sanity-io/sdk/commit/953d1117d680acf5fc2e4f74350fb8f9fd8a9b1d))
- route Document edit actions to correct resource instance ([#300](https://github.com/sanity-io/sdk/issues/300)) ([9e8f2ac](https://github.com/sanity-io/sdk/commit/9e8f2ac7de3fa1ec6f9af3cc79e3ec9ab45b3e59))

## [0.0.0-alpha.16](https://github.com/sanity-io/sdk/compare/sdk-react-v0.0.0-alpha.15...sdk-react-v0.0.0-alpha.16) (2025-03-10)

### ⚠ BREAKING CHANGES

- remove `useDocuments` and `useSearch` hooks

### Features

- add `useQuery`, `useInfiniteList`, `usePaginatedList` hooks ([1a3f4ad](https://github.com/sanity-io/sdk/commit/1a3f4ad98abf2ab68c552fea20d60639462f3aac))
- add suspense boundary to prevent recreating instances ([d92e38d](https://github.com/sanity-io/sdk/commit/d92e38d64dfe5c0a35d8de35faa7ecbe5425f023))
- add versions information to all packages ([#275](https://github.com/sanity-io/sdk/issues/275)) ([afb2fec](https://github.com/sanity-io/sdk/commit/afb2fec63ea3bae53cab9d8f05081daf2f3c2733))
- **document hooks:** update the documentation for the Document hook s an optional resourceId ([#280](https://github.com/sanity-io/sdk/issues/280)) ([eb65378](https://github.com/sanity-io/sdk/commit/eb65378c884f3aaf9b2c0dbc95dd86075c76f9e0))
- remove `useDocuments` and `useSearch` hooks ([9f37daf](https://github.com/sanity-io/sdk/commit/9f37daf1243ee0fda558ffd7259c45da9e4ba259))

### Bug Fixes

- **deps:** update dependency @sanity/comlink to v3 ([#296](https://github.com/sanity-io/sdk/issues/296)) ([14fbe1b](https://github.com/sanity-io/sdk/commit/14fbe1b89a79d2532e8735a58abbe4a5cff6d635))
- **deps:** Update sanity monorepo to ^3.78.1 ([#297](https://github.com/sanity-io/sdk/issues/297)) ([835b594](https://github.com/sanity-io/sdk/commit/835b5942d3870a92e0fd1387ab9baa5e555a3ee5))
- handle env variable for react and react-internal ([#294](https://github.com/sanity-io/sdk/issues/294)) ([0b733ff](https://github.com/sanity-io/sdk/commit/0b733ffbe00bbcb8c29fbee6628ba53c704e1c11))

## [0.0.0-alpha.15](https://github.com/sanity-io/sdk/compare/sdk-react-v0.0.0-alpha.14...sdk-react-v0.0.0-alpha.15) (2025-03-07)

### ⚠ BREAKING CHANGES

- allow multiple resources via instances ([#271](https://github.com/sanity-io/sdk/issues/271))

### Features

- add useProjection hook ([#257](https://github.com/sanity-io/sdk/issues/257)) ([fbaafe0](https://github.com/sanity-io/sdk/commit/fbaafe031e235f61b9d60bf5938f18a4683aafe5))
- allow multiple resources via instances ([#271](https://github.com/sanity-io/sdk/issues/271)) ([6f4d541](https://github.com/sanity-io/sdk/commit/6f4d5410671e8b75759e33380464656a8c961ad6))
- redirect to core if app opened without core ([#268](https://github.com/sanity-io/sdk/issues/268)) ([3f6bb83](https://github.com/sanity-io/sdk/commit/3f6bb8344cee6d582aaee0d7ba64b9cb3035469f))

## [0.0.0-alpha.14](https://github.com/sanity-io/sdk/compare/sdk-react-v0.0.0-alpha.13...sdk-react-v0.0.0-alpha.14) (2025-03-05)

### Features

- `useProjects`, `useProject`, `useDatasets` ([#235](https://github.com/sanity-io/sdk/issues/235)) ([cc95dfd](https://github.com/sanity-io/sdk/commit/cc95dfd45a82171fa7ccf05a8ca331e8de97fbee))
- **react:** add SDKProvider app to use SDK without core ([#263](https://github.com/sanity-io/sdk/issues/263)) ([51e84fc](https://github.com/sanity-io/sdk/commit/51e84fcd7b64558bc108f00d3fb5a98aade25d29))
- **react:** add useSearch hook ([#258](https://github.com/sanity-io/sdk/issues/258)) ([488317a](https://github.com/sanity-io/sdk/commit/488317a72987daf88385f757a60ffdc191333218))

### Bug Fixes

- add access api types inside the SDK ([#261](https://github.com/sanity-io/sdk/issues/261)) ([ff53123](https://github.com/sanity-io/sdk/commit/ff53123f2e01a242c22df22b9dc109d2cbc3b1d4))

## [0.0.0-alpha.13](https://github.com/sanity-io/sdk/compare/sdk-react-v0.0.0-alpha.12...sdk-react-v0.0.0-alpha.13) (2025-02-28)

### Features

- add useUsers hook ([#239](https://github.com/sanity-io/sdk/issues/239)) ([b89bcf0](https://github.com/sanity-io/sdk/commit/b89bcf00bc4a849409ae80f45b1917cb1e51c66e))

### Bug Fixes

- **react:** update bridge script import for AuthBoundary ([#234](https://github.com/sanity-io/sdk/issues/234)) ([fe69106](https://github.com/sanity-io/sdk/commit/fe69106d35f5e1dee9f901ec21424042d7f9dc18))

## [0.0.0-alpha.12](https://github.com/sanity-io/sdk/compare/sdk-react-v0.0.0-alpha.11...sdk-react-v0.0.0-alpha.12) (2025-02-28)

### Features

- **auth:** refresh stamped tokens ([#225](https://github.com/sanity-io/sdk/issues/225)) ([10b2745](https://github.com/sanity-io/sdk/commit/10b2745c62f9169b8cd1c66d7fb641d7fda37429))
- document permissions ([#226](https://github.com/sanity-io/sdk/issues/226)) ([107f434](https://github.com/sanity-io/sdk/commit/107f4349d7defab04d1282ee1ab20766d157eab7))

### Bug Fixes

- **comlink:** expose statuses and destroy unused resources ([#233](https://github.com/sanity-io/sdk/issues/233)) ([8b8a40c](https://github.com/sanity-io/sdk/commit/8b8a40c5ac0b5ba76cda043ffc9bc3b740bce5bd))

## [0.0.0-alpha.11](https://github.com/sanity-io/sdk/compare/sdk-react-v0.0.0-alpha.10...sdk-react-v0.0.0-alpha.11) (2025-02-13)

### Features

- add sdk-react-internal package and remove @sanity/ui package ([#193](https://github.com/sanity-io/sdk/issues/193)) ([7fa201e](https://github.com/sanity-io/sdk/commit/7fa201ee49b75bbc71a741503ed0336f94785201))

## [0.0.0-alpha.10](https://github.com/sanity-io/sdk/compare/sdk-react-v0.0.0-alpha.9...sdk-react-v0.0.0-alpha.10) (2025-02-12)

### Features

- allow useEditDocument to take an updater function ([#218](https://github.com/sanity-io/sdk/issues/218)) ([85b3440](https://github.com/sanity-io/sdk/commit/85b344007df3fd66ce7dae94df8f6b8a81f54574))

## [0.0.0-alpha.9](https://github.com/sanity-io/sdk/compare/sdk-react-v0.0.0-alpha.8...sdk-react-v0.0.0-alpha.9) (2025-02-11)

### Features

- document store ([#197](https://github.com/sanity-io/sdk/issues/197)) ([497bb26](https://github.com/sanity-io/sdk/commit/497bb2641d5766128dfca4db8247f2f9555b83b1))

## [0.0.0-alpha.8](https://github.com/sanity-io/sdk/compare/sdk-react-v0.0.0-alpha.7...sdk-react-v0.0.0-alpha.8) (2025-02-06)

### Features

- export useClient ([#213](https://github.com/sanity-io/sdk/issues/213)) ([0e79002](https://github.com/sanity-io/sdk/commit/0e790020ee0f688e6f07243c5605b5cbffe4b1c5))

## [0.0.0-alpha.7](https://github.com/sanity-io/sdk/compare/sdk-react-v0.0.0-alpha.6...sdk-react-v0.0.0-alpha.7) (2025-02-05)

### Features

- **react:** add sanity os bridge script to AuthBoundary ([#196](https://github.com/sanity-io/sdk/issues/196)) ([1fb064d](https://github.com/sanity-io/sdk/commit/1fb064d111541bf93c8933920d7bce00a9c454ef))

### Bug Fixes

- adjust incorrect release back to alpha.6 ([#212](https://github.com/sanity-io/sdk/issues/212)) ([a946853](https://github.com/sanity-io/sdk/commit/a9468530e16ee056d972d913e4f046ceb0610134))
- trigger release ([#210](https://github.com/sanity-io/sdk/issues/210)) ([2b36c98](https://github.com/sanity-io/sdk/commit/2b36c985a91d44be95a9e6c8446e9a11ffa59d61))

## [0.0.0-alpha.6](https://github.com/sanity-io/sdk/compare/sdk-react-v0.0.0-alpha.5...sdk-react-v0.0.0-alpha.6) (2025-01-30)

### ⚠ BREAKING CHANGES

- renames `org` auth scope to `global` ([#187](https://github.com/sanity-io/sdk/issues/187))

### Miscellaneous Chores

- renames `org` auth scope to `global` ([#187](https://github.com/sanity-io/sdk/issues/187)) ([3220d57](https://github.com/sanity-io/sdk/commit/3220d5729c8012ffc47bfa2d75bfca1f2642df76))

## [0.0.0-alpha.5](https://github.com/sanity-io/sdk/compare/sdk-react-v0.0.0-alpha.4...sdk-react-v0.0.0-alpha.5) (2025-01-28)

### Features

- render AuthProvider components w/ Sanity UI ([#189](https://github.com/sanity-io/sdk/issues/189)) ([a4ab4c3](https://github.com/sanity-io/sdk/commit/a4ab4c35519417bdd92c75f935479fb834f9af18))

## [0.0.0-alpha.4](https://github.com/sanity-io/sdk/compare/sdk-react-v0.0.0-alpha.3...sdk-react-v0.0.0-alpha.4) (2025-01-23)

### Features

- **react:** create React hooks for comlink store ([#153](https://github.com/sanity-io/sdk/issues/153)) ([7055347](https://github.com/sanity-io/sdk/commit/7055347160f7d3734c361d182b686e2f835e1846))

## [0.0.0-alpha.3](https://github.com/sanity-io/sdk/compare/sdk-react-v0.0.0-alpha.2...sdk-react-v0.0.0-alpha.3) (2025-01-09)

### Bug Fixes

- styled is not a function in Remix apps ([#169](https://github.com/sanity-io/sdk/issues/169)) ([7a8cfbf](https://github.com/sanity-io/sdk/commit/7a8cfbfedb60c5877cc4edae0caf92dfb6adf388))

## [0.0.0-alpha.2](https://github.com/sanity-io/sdk/compare/sdk-react-v0.0.0-alpha.1...sdk-react-v0.0.0-alpha.2) (2025-01-06)

### Features

- add preview store ([#62](https://github.com/sanity-io/sdk/issues/62)) ([c343f1e](https://github.com/sanity-io/sdk/commit/c343f1e15f30afd66dbd4c0309b9152600ceb1be))
- **components:** swap Sanity UI w/ CSS (doc collection) ([#114](https://github.com/sanity-io/sdk/issues/114)) ([36dcd35](https://github.com/sanity-io/sdk/commit/36dcd3595bd09eba3cd5e6bac57d9dfcd4fee035))
- **core:** add README and npm keywords ([#115](https://github.com/sanity-io/sdk/issues/115)) ([8a3c492](https://github.com/sanity-io/sdk/commit/8a3c4928647f6e8c4a8fe3f43da9cb8e904af522))
- **kitchen-sink:** add routing to kitchen-sink ([#99](https://github.com/sanity-io/sdk/issues/99)) ([50483ea](https://github.com/sanity-io/sdk/commit/50483ea66073bfccdc28e51f7606673eb213bebe))
- **react:** add useDocuments hook ([#98](https://github.com/sanity-io/sdk/issues/98)) ([d0f0c1a](https://github.com/sanity-io/sdk/commit/d0f0c1ad753b56b7e7cc6ff0830682d4fc6be0d1))
- resolve preview projections ([#130](https://github.com/sanity-io/sdk/issues/130)) ([d30997e](https://github.com/sanity-io/sdk/commit/d30997e4a3d40c0edd1b3f31f48934bf846ab56a))

### Bug Fixes

- update typedoc to use package mode ([#117](https://github.com/sanity-io/sdk/issues/117)) ([7f4e0e1](https://github.com/sanity-io/sdk/commit/7f4e0e1f08610fb3861e5dc8eb67fb1556b4d965))

## [0.0.0-alpha.1](https://github.com/sanity-io/sdk/compare/sdk-react-v0.0.0-alpha.0...sdk-react-v0.0.0-alpha.1) (2024-12-11)

### Features

- add authorization ([#52](https://github.com/sanity-io/sdk/issues/52)) ([59501f1](https://github.com/sanity-io/sdk/commit/59501f1525e271e8d724c4eb69a27f01726bb64e))
- add hooks for AuthStore ([#91](https://github.com/sanity-io/sdk/issues/91)) ([4367719](https://github.com/sanity-io/sdk/commit/43677193fccc08fcf7074f906edf2acdfc440e1c))
- add initial SanityInstance provider ([#63](https://github.com/sanity-io/sdk/issues/63)) ([2e816b9](https://github.com/sanity-io/sdk/commit/2e816b94c6a706de7792907e7e593970d1570256))
- add React and Vitest ([#3](https://github.com/sanity-io/sdk/issues/3)) ([e55dc32](https://github.com/sanity-io/sdk/commit/e55dc32f080ffaa7470bdcb2ed97f992cfcbe584))
- add session hooks and store ([#59](https://github.com/sanity-io/sdk/issues/59)) ([65ac911](https://github.com/sanity-io/sdk/commit/65ac9111d79211aee621f7bfed47bb5cfcf565e1))
- add storybook and dev affordances ([#6](https://github.com/sanity-io/sdk/issues/6)) ([15b45e8](https://github.com/sanity-io/sdk/commit/15b45e8d7821ec7abc1852998143e19553c06f1e))
- add turborepo ([#2](https://github.com/sanity-io/sdk/issues/2)) ([19c53e1](https://github.com/sanity-io/sdk/commit/19c53e1408edacbda4105c75c6fa5c4fe0a6b744))
- add TypeDoc ([#43](https://github.com/sanity-io/sdk/issues/43)) ([2274873](https://github.com/sanity-io/sdk/commit/227487372c1d04799f7c2ed06839dae06113887c))
- add useClient hook ([#96](https://github.com/sanity-io/sdk/issues/96)) ([c50883b](https://github.com/sanity-io/sdk/commit/c50883bbf3eed32977a1033615582690234154fc))
- **auth:** fetch current user when token is present ([#92](https://github.com/sanity-io/sdk/issues/92)) ([f38008c](https://github.com/sanity-io/sdk/commit/f38008c71d55bb3b54bbf5318045a52a918084c2))
- **components:** add initial presentational components ([#44](https://github.com/sanity-io/sdk/issues/44)) ([9d7cf51](https://github.com/sanity-io/sdk/commit/9d7cf517186ee274fe3bd9ea32b36b590ddb7150))
- **components:** DocumentList & Storybook upgrades ([#54](https://github.com/sanity-io/sdk/issues/54)) ([71e8eca](https://github.com/sanity-io/sdk/commit/71e8eca3da0995f3a8dd4f6eb5b606fdfa139b6c))
- **components:** update DocumentList & DocumentPreview ([#61](https://github.com/sanity-io/sdk/issues/61)) ([c00b292](https://github.com/sanity-io/sdk/commit/c00b292dd99bdc6c5b4ee1615b0f3e49106d09c5))
- **core:** create client store ([#38](https://github.com/sanity-io/sdk/issues/38)) ([8545333](https://github.com/sanity-io/sdk/commit/8545333c02c5691674e90be19951458ab3abbd6a))
- **core:** use separate client for auth and refresh client store with token ([#64](https://github.com/sanity-io/sdk/issues/64)) ([9d18fbf](https://github.com/sanity-io/sdk/commit/9d18fbfd2fc2708e0f9505617343720c5d7fafb0))
- **react:** add AuthBoundary ([#102](https://github.com/sanity-io/sdk/issues/102)) ([bd657a0](https://github.com/sanity-io/sdk/commit/bd657a058c4ae0989018503fe2fafa319fcdbc7d))
- refactor to internal auth store ([#95](https://github.com/sanity-io/sdk/issues/95)) ([5807a2b](https://github.com/sanity-io/sdk/commit/5807a2b0b823f9187c25ab82233ad6d30df664f1))
- replace jsdoc with tsdoc ([#75](https://github.com/sanity-io/sdk/issues/75)) ([7074a38](https://github.com/sanity-io/sdk/commit/7074a383b58de66fe2a9badc7122d0345e354b2a))

### Bug Fixes

- add lint to turbo.json and run prettier ([909f0d3](https://github.com/sanity-io/sdk/commit/909f0d34339c9c8ff8c013dfa13e5d607a2012fc))
- **deps:** Update eslint-tooling ([#69](https://github.com/sanity-io/sdk/issues/69)) ([d9d8e09](https://github.com/sanity-io/sdk/commit/d9d8e099e4711bb6ae90e926ce804715f56ef5d3))
- mark packages as private for now ([#11](https://github.com/sanity-io/sdk/issues/11)) ([a103825](https://github.com/sanity-io/sdk/commit/a1038257192e2c493132b96233d461bdd9a31744))
- package access and version ([#89](https://github.com/sanity-io/sdk/issues/89)) ([c4eb26d](https://github.com/sanity-io/sdk/commit/c4eb26dac12ec56c5a569c8edc895ffcd46a63a7))
