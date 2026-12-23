# Changelog

## 3.23.0

[Compare changes](https://github.com/sanity-io/sdk/compare/sdk-v3.22.0...sdk-v3.23.0)

_2026-12-23_

### Features

- Preference keys and their value types now match the preferences API. ([#1784](https://github.com/sanity-io/sdk/pull/1784)) ([c239cb6](https://github.com/sanity-io/sdk/commit/c239cb6c8b3b7a62cf72d68912e6eee1d8b5da5e)) by [@squiggler-app](https://github.com/apps/squiggler-app)
- Add `getQueryStatus` and `retryQuery` to `@sanity/sdk`, and `useQueryStatus` to `@sanity/sdk-react`. They report a query's last result next to its fetch status (the failed fetch, how it is retried, the retry count and when the next retry is sent) and the state of the live connection, without throwing or suspending, and refetch a query on demand. A query read through them is also refetched when the live connection restarts. `getQueryState`, `useQuery` and the other hooks behave as before. ([#1781](https://github.com/sanity-io/sdk/pull/1781)) ([c5c1aff](https://github.com/sanity-io/sdk/commit/c5c1affba35437e516365e96d36d5920fb81bd8d)) by [@ryanbonial](https://github.com/ryanbonial)

## 3.22.0

[Compare changes](https://github.com/sanity-io/sdk/compare/sdk-v3.21.0...sdk-v3.22.0)

_2026-12-17_

### Features

- **core:** Legacy studios without deployed workspaces now expose their workspaces on `manifest`, and `useStudioWorkspacesByProjectIdDataset` includes them. ([#1747](https://github.com/sanity-io/sdk/pull/1747)) ([c486eee](https://github.com/sanity-io/sdk/commit/c486eee913b6e8f9d84b1c06543dd7180d650b64)) by [@gu-stav](https://github.com/gu-stav)
- **core:** A `panel` interface's `metadata.dock` now includes `group`, like an `app` interface. ([#1757](https://github.com/sanity-io/sdk/pull/1757)) ([5ccf156](https://github.com/sanity-io/sdk/commit/5ccf156d024e13fd799612c62f218e7ca18f04da)) by [@gu-stav](https://github.com/gu-stav)
- Preference keys and their value types now match the preferences API. ([#1754](https://github.com/sanity-io/sdk/pull/1754)) ([c4c6ccb](https://github.com/sanity-io/sdk/commit/c4c6ccb52a29da2b514b28c9f6ccaabeac23f1ee)) by [@squiggler-app](https://github.com/apps/squiggler-app)

### Bug Fixes

- **deps:** Update dependencies: `@types/node@26.6.12` ([#1764](https://github.com/sanity-io/sdk/pull/1764)) ([2ac9417](https://github.com/sanity-io/sdk/commit/2ac9417f701292718bb6e3dbb90af6afb1e565a0)) by [@squiggler-app](https://github.com/apps/squiggler-app)
- **deps:** Update dependencies: `@sentry/browser@11.27.0` ([#1748](https://github.com/sanity-io/sdk/pull/1748)) ([3387e6a](https://github.com/sanity-io/sdk/commit/3387e6ab648df391cdd0ab152e053034b4e30f8b)) by [@squiggler-app](https://github.com/apps/squiggler-app)
- **core:** Stop retrying reads that fail without a token. From an origin outside the project's CORS list the browser blocks such a read as a network failure, so queries and projections kept retrying it, for example after logout. They now report the error and retry once a token is set. ([#1755](https://github.com/sanity-io/sdk/pull/1755)) ([be04f66](https://github.com/sanity-io/sdk/commit/be04f665bc7fe53be11d4dd367f43cd43392c1e8)) by [@sanity-sdk-wilson](https://github.com/apps/sanity-sdk-wilson)
- **core:** Apps no longer bundle SDK code they don't use, such as the document store. ([#1774](https://github.com/sanity-io/sdk/pull/1774)) ([8c04e03](https://github.com/sanity-io/sdk/commit/8c04e0315d04e22599a3dfa0c242553db2ae470f)) by [@gu-stav](https://github.com/gu-stav)

## 3.21.0

[Compare changes](https://github.com/sanity-io/sdk/compare/sdk-v3.20.0...sdk-v3.21.0)

_2026-12-11_

### Features

- Preference keys and their value types now match the preferences API. ([#1719](https://github.com/sanity-io/sdk/pull/1719)) ([a8b19b8](https://github.com/sanity-io/sdk/commit/a8b19b85b23210a39fcb51513505bc7b218d1a43)) by [@squiggler-app](https://github.com/apps/squiggler-app)
- **core:** In OAuth mode, the SDK's telemetry now reports sign-ins, token renewals, why a session ended and requests sent again after a rejected token, with the same consent rule as its other events. None of it holds a token, an identifier, a URL or text from the server. Events that happen while the user is signed out are kept in the browser's storage, as long as the last user signed in there allowed telemetry, and sent after the next sign-in. ([#1743](https://github.com/sanity-io/sdk/pull/1743)) ([e0eaac7](https://github.com/sanity-io/sdk/commit/e0eaac7f59982d51548920429133c9728cebcb0f)) by [@joshuaellis](https://github.com/joshuaellis)
- **core:** Apps opened in the Dashboard, on `<organization>.sanity.run`, now send the SDK's usage telemetry, with the same consent rule as other Sanity-hosted domains. While the user is signed out, telemetry sends nothing instead of requests the API would refuse. ([#1742](https://github.com/sanity-io/sdk/pull/1742)) ([71eab6c](https://github.com/sanity-io/sdk/commit/71eab6c2dda330cc5fe7516bd2fdf841bbcb8cd8)) by [@joshuaellis](https://github.com/joshuaellis)

### Bug Fixes

- When the dataset ACL request returns no entries, document hooks now throw a `DatasetAccessError` instead of opening a listener that the API rejects. `AuthBoundary` shows the project access screen for it, saying the signed-in account can't read the dataset, in place of the generic "EventSource connection failed" error. ([#1725](https://github.com/sanity-io/sdk/pull/1725)) ([28d3eb1](https://github.com/sanity-io/sdk/commit/28d3eb1f9235cbf2c84216e2dd3484d53629b5f6)) by [@joshuaellis](https://github.com/joshuaellis)
- **react:** `useUserPreference`, `useUserPreferenceList` and `useUsers` follow the Dashboard's organization when the call names none. When the organization changes, they show the new organization's data even if nothing else re-renders the component. Before, `useUsers` kept showing the first organization's users. ([#1733](https://github.com/sanity-io/sdk/pull/1733)) ([35fc383](https://github.com/sanity-io/sdk/commit/35fc38368ec519db72da4a6b9f64883e92f0341d)) by [@joshuaellis](https://github.com/joshuaellis)

  In the Dashboard, `useOrganizationId` now suspends until the Dashboard publishes its organization, like the other Dashboard hooks, instead of returning `undefined` first.
- **core:** A read whose answer is missing a field it's identified by, like an organization without an `id`, now fails with an error instead of waiting for ever. ([#1732](https://github.com/sanity-io/sdk/pull/1732)) ([fa62cb2](https://github.com/sanity-io/sdk/commit/fa62cb2d783d8e6f40f65e2a129ccf5e06a21f54)) by [@joshuaellis](https://github.com/joshuaellis)
- After a user signs out of an OAuth app, or Sanity refuses or they decline the sign-in (`invalid_target`, `access_denied`), the next sign-in shows Sanity's login form, so they can sign in with another account. Before, their sanity.io session signed them straight back in with the same account. `logout()` and `revokeOAuthTokens()` take an optional `reason` for a sign-out the user didn't ask for, such as an expired session or retrying a failed sign-in; that one signs them back in as before. ([#1741](https://github.com/sanity-io/sdk/pull/1741)) ([05599a0](https://github.com/sanity-io/sdk/commit/05599a0bc5267bf74b4d367bf0d846ebf5b0da5d)) by [@joshuaellis](https://github.com/joshuaellis)
- **core:** When the API rejects an OAuth access token before it expires, such as one revoked early, the SDK now refreshes the token and sends the request again once, instead of signing the user out. If the API rejects the refreshed token too, the session ends. Requests that carried their own token, and requests sent before a newer sign-in, are not sent again. `OAuthTokens` has a new optional `signedInAt`, the time the user signed in, which a refresh keeps. ([#1737](https://github.com/sanity-io/sdk/pull/1737)) ([7e17792](https://github.com/sanity-io/sdk/commit/7e177923a54e7a62ca6732145d9fc14d2f825830)) by [@joshuaellis](https://github.com/joshuaellis)
- **core:** OAuth sign-in renews an access token that expired while the computer slept as soon as the tab is shown, before the app's requests use it. A tab left in the background renews once and then waits until it is shown, and the SDK signs the user out without a request once the refresh token has passed the `refresh_token_timeout` the token endpoint gave it. `OAuthTokens` has that time as `refreshTokenExpiresAt`. ([#1740](https://github.com/sanity-io/sdk/pull/1740)) ([bb0588c](https://github.com/sanity-io/sdk/commit/bb0588c4512b2b870acc5e13f90810798c01a7db)) by [@joshuaellis](https://github.com/joshuaellis)
- **core:** An OAuth token renewal now signs the user out only when the token endpoint says the session can't be renewed: the refresh token was refused (`invalid_grant`), the OAuth client was deleted (`invalid_client`), or the client is no longer allowed to renew (`unauthorized_client`). Any other failure, such as a malformed request or a 403 or 404 from a proxy, keeps the user signed in while their access token is still valid, and the next renewal tries again. ([#1736](https://github.com/sanity-io/sdk/pull/1736)) ([eee8e89](https://github.com/sanity-io/sdk/commit/eee8e89710ea16811812cdd49b0e3a56e2c0e3dc)) by [@joshuaellis](https://github.com/joshuaellis)
- **core:** Signing out of an OAuth app now clears the stored tokens straight away, so other tabs sign out at once and a tab closed mid-sign-out leaves no tokens in the browser. The SDK then revokes both the access token and the refresh token in the background. Before, it waited for the revoke request before clearing anything, and revoked only one token. `logout()` and `revokeOAuthTokens()` now resolve without waiting for the revoke requests. A sign-in started right after a sign-out waits up to 2 seconds for them before leaving the page, since leaving would cancel them. ([#1745](https://github.com/sanity-io/sdk/pull/1745)) ([012ad5b](https://github.com/sanity-io/sdk/commit/012ad5be641b2b05f804e0217661cd4c1cc1bae0)) by [@joshuaellis](https://github.com/joshuaellis)

## 3.20.0

[Compare changes](https://github.com/sanity-io/sdk/compare/sdk-v3.19.0...sdk-v3.20.0)

_2026-12-09_

### Features

- **core:** Comments now include `createdByActorId`, the OAuth actor (such as an MCP server or app) that created the comment, when the API records one. `authorId` now prefers the attributed author, falling back to the creator. ([#1664](https://github.com/sanity-io/sdk/pull/1664)) ([ffde111](https://github.com/sanity-io/sdk/commit/ffde1119476284584e5341bb3ca9dcba5e9d25a3)) by [@hermanwikner](https://github.com/hermanwikner)

  Use `getOAuthActorState(instance, actorId)` to get the actor's `displayName`. It's `null` when the actor was deleted or can't be found.

### Bug Fixes

- **deps:** Accept v7 of `@sanity/types` and `groq` alongside v6 (`^6.27.0 || ^7.0.0`), so apps and Studios on v7 share one copy of each with the SDK instead of installing a second, v6 copy. ([#1723](https://github.com/sanity-io/sdk/pull/1723)) ([a1eaac3](https://github.com/sanity-io/sdk/commit/a1eaac3a80f4e8ebb13277d26edef290ba0d4d85)) by [@stipsan](https://github.com/stipsan)

  New installs now resolve both packages to v7, which requires Node.js 22.21 or later (v6 required 22.12). On earlier Node.js 22 releases, package managers that enforce `engines`, such as Yarn 1, refuse to install v7, so upgrade Node.js or keep v6 in your lockfile.
- **react:** Hooks that read through the fetcher cache, like `useApplications`, no longer refetch on a re-render once their data is more than 30 seconds old. They keep one subscription while the instance and options are unchanged, including when the options are passed as a new but equal object on each render. A preference that names no organization still follows the Dashboard's current one. ([#1684](https://github.com/sanity-io/sdk/pull/1684)) ([98aac28](https://github.com/sanity-io/sdk/commit/98aac2873ea69326661c355b979bda222fd74018)) by [@annez](https://github.com/annez)
- **deps:** Update dependencies: `@sanity/id-utils@2.0.0` ([#1693](https://github.com/sanity-io/sdk/pull/1693)) ([1556a4e](https://github.com/sanity-io/sdk/commit/1556a4e46bec39244faf3d7e94ad5cb256fa7741)) by [@squiggler-app](https://github.com/apps/squiggler-app)
- **deps:** Update dependencies: `@module-federation/runtime@2.9.7` ([#1695](https://github.com/sanity-io/sdk/pull/1695)) ([0e0ab5c](https://github.com/sanity-io/sdk/commit/0e0ab5cb0420c05a8997c7a754428a71b41e8f87)) by [@squiggler-app](https://github.com/apps/squiggler-app)
- **deps:** Update dependencies: `@sanity/client@8.18.0`, `@sanity/pkg-utils@14.3.4`, `@sanity/types@6.27.0` ([#1668](https://github.com/sanity-io/sdk/pull/1668)) ([426e90d](https://github.com/sanity-io/sdk/commit/426e90de17447ac251f77dc5996981c10b2dcdab)) by [@squiggler-app](https://github.com/apps/squiggler-app)
- **deps:** Update dependencies: `@sentry/browser@11.23.0` ([#1697](https://github.com/sanity-io/sdk/pull/1697)) ([95dab64](https://github.com/sanity-io/sdk/commit/95dab6443fe311d3032ac60422e6fdbbbd9123ee)) by [@squiggler-app](https://github.com/apps/squiggler-app)
- **core:** In OAuth mode, a sign-in the app started now replaces any session the browser still holds, so signing in again finishes even when Sanity has rejected the older session. Before, the stored session took priority, the new sign-in was never completed, and the app went back to the consent screen in a loop. A refused sign-in still keeps the stored session. ([#1705](https://github.com/sanity-io/sdk/pull/1705)) ([f8c5e06](https://github.com/sanity-io/sdk/commit/f8c5e062382bbbd0b84f37a7cd99f61ab8c72f6a)) by [@joshuaellis](https://github.com/joshuaellis)
- **core:** Logging out while an OAuth token refresh is in progress no longer signs the user back in when the refresh finishes. The refresh now discards the tokens it received and revokes them. ([#1722](https://github.com/sanity-io/sdk/pull/1722)) ([eea3281](https://github.com/sanity-io/sdk/commit/eea3281b4c03c4107eda8af3fe8110debf7ab773)) by [@joshuaellis](https://github.com/joshuaellis)

## 3.19.0

[Compare changes](https://github.com/sanity-io/sdk/compare/sdk-v3.18.0...sdk-v3.19.0)

_2026-12-03_

### Features

- **core:** Export `retryRead`, `retryWithCredential` and `getClientAuthState` from `@sanity/sdk/_internal`, so Dashboard can retry a refused read the same way the SDK does. ([#1690](https://github.com/sanity-io/sdk/pull/1690)) ([be6e7c7](https://github.com/sanity-io/sdk/commit/be6e7c7973cb8172be752f1c82b5589a567b0a21)) by [@joshuaellis](https://github.com/joshuaellis)
- **users:** `useUsers` and the core `users` fetcher now accept a `userIds` option to resolve a specific list of users instead of paginating the full directory. Unknown or inaccessible IDs are omitted rather than throwing an error. ([#1629](https://github.com/sanity-io/sdk/pull/1629)) ([a100afe](https://github.com/sanity-io/sdk/commit/a100afec6679736b8ab1d678ef5830792eeaeae5)) by [@binoy14](https://github.com/binoy14)
- **react:** `useAllReleases` now accepts an optional `state` option to return only releases in a given lifecycle state, or in any of a list of states, for example `useAllReleases({state: ['published', 'archived']})`. Without it, the hook still returns every release. ([#1685](https://github.com/sanity-io/sdk/pull/1685)) ([fa2cc8a](https://github.com/sanity-io/sdk/commit/fa2cc8a72d497baeb4e4733eab4f5f354e1e732b)) by [@claude](https://github.com/apps/claude)

### Bug Fixes

- **dashboard:** Views and web workers carry their application-qualified `moduleId` again, so hosts can load them. ([#1678](https://github.com/sanity-io/sdk/pull/1678)) ([4ec24f9](https://github.com/sanity-io/sdk/commit/4ec24f97d774bdbf170911ff7d8325b31af58969)) by [@gu-stav](https://github.com/gu-stav)
- **core:** The projection store now validates a document ID and hashes its projection once per state source instead of on every read. Validating an ID throws and catches two errors internally, so with many projections mounted this used to take most of the CPU time on each store update. ([#1687](https://github.com/sanity-io/sdk/pull/1687)) ([52bd211](https://github.com/sanity-io/sdk/commit/52bd211f807c1cae3918fd2154e3f01eff6f327c)) by [@claude](https://github.com/apps/claude)
- **deps:** Update dependencies: `groq@6.27.0`, `sanity@6.27.0` ([#1680](https://github.com/sanity-io/sdk/pull/1680)) ([aada9b6](https://github.com/sanity-io/sdk/commit/aada9b6225d1ab93c1b49f7d14c451fa2a57e9ec)) by [@squiggler-app](https://github.com/apps/squiggler-app)

## 3.18.0

[Compare changes](https://github.com/sanity-io/sdk/compare/sdk-v3.17.0...sdk-v3.18.0)

_2026-12-01_

### Features

- **sdk:** Export the `DashboardApplication` types from `@sanity/sdk/dashboard`. ([#1643](https://github.com/sanity-io/sdk/pull/1643)) ([51c2d9b](https://github.com/sanity-io/sdk/commit/51c2d9b51bf82a14fa8ae9df3ee428821a96f42d)) by [@gu-stav](https://github.com/gu-stav)
- **dashboard:** Views from `useView`, `usePanel`, `useTile` and `useAssetSource` carry their full `application`, views and web workers carry a flat `entry`, and `useView` also returns window views. `ViewApplication`, `DashboardApplicationBase`, `Dock` and `view.module` are removed from `@sanity/sdk/dashboard`. ([#1652](https://github.com/sanity-io/sdk/pull/1652)) ([f7b87a5](https://github.com/sanity-io/sdk/commit/f7b87a5220512d12c9bc2acd52a0feec8f919b85)) by [@gu-stav](https://github.com/gu-stav)
- An organization's `slug` is now `null` unless the organization is on a Growth or Enterprise plan and its slug can be used in a URL. ([#1644](https://github.com/sanity-io/sdk/pull/1644)) ([c1fe686](https://github.com/sanity-io/sdk/commit/c1fe68644ff220fe177e89857edb8703cb5005a1)) by [@joshuaellis](https://github.com/joshuaellis)
- Preference keys and their value types now match the preferences API. ([#1663](https://github.com/sanity-io/sdk/pull/1663)) ([6d68d09](https://github.com/sanity-io/sdk/commit/6d68d09d8538296dd658c2c8ca6916e7c728e8ae)) by [@squiggler-app](https://github.com/apps/squiggler-app)
- **core:** A favorite on `favorites.documents` can come from any SDK app, so `FavoriteDocument['application']` is a `studio`, `canvas`, `installation` or `coreApp`. Media Library favorites now come from its `installation`, and the `media-library` type is removed. ([#1673](https://github.com/sanity-io/sdk/pull/1673)) ([04ed81b](https://github.com/sanity-io/sdk/commit/04ed81b3b9b24b7137fd2846ccf709e5d090c9a7)) by [@joshuaellis](https://github.com/joshuaellis)

### Bug Fixes

- **core:** Fix installation and application access resource types to match the Applications API. ([#1661](https://github.com/sanity-io/sdk/pull/1661)) ([c13ccd9](https://github.com/sanity-io/sdk/commit/c13ccd9c95e4d68b30d52fb3a031138c5a0e8c5e)) by [@gu-stav](https://github.com/gu-stav)
- **deps:** Update dependencies: `groq-js@2.0.4` ([#1667](https://github.com/sanity-io/sdk/pull/1667)) ([c683cf3](https://github.com/sanity-io/sdk/commit/c683cf3ed20f63f4a19a9714b14d0ad04e8ed574)) by [@squiggler-app](https://github.com/apps/squiggler-app)
- **deps:** Update dependencies: `@module-federation/runtime@2.9.4` ([#1649](https://github.com/sanity-io/sdk/pull/1649)) ([dd4275f](https://github.com/sanity-io/sdk/commit/dd4275fd2fa598793b02692ecf5c49b81ba937ba)) by [@squiggler-app](https://github.com/apps/squiggler-app)
- **deps:** Update dependencies: `@sentry/browser@11.20.0` ([#1650](https://github.com/sanity-io/sdk/pull/1650)) ([c3042a0](https://github.com/sanity-io/sdk/commit/c3042a0455434120bf24d225a5473a472a964f2a)) by [@squiggler-app](https://github.com/apps/squiggler-app)
- The OAuth sign-in APIs (the `auth.oauth` config, the OAuth actions and hooks, and `OAuthTokens`) are now marked beta, so they can change in a minor release. ([#1656](https://github.com/sanity-io/sdk/pull/1656)) ([644b4e6](https://github.com/sanity-io/sdk/commit/644b4e69d7ad8ea0c680d589d798548b20649767)) by [@joshuaellis](https://github.com/joshuaellis)
- When the authorization server refuses an OAuth sign-in, the error in the `ERROR` auth state is now an `OAuthError` whose `code` and `description` hold the server's `error` and `error_description`, so an app can tell an account without access (`invalid_target`) from other failures. `OAuthError` extends the newly exported `AuthError`, which `AuthBoundary` throws for every sign-in failure, so a `LoginErrorComponent` can check for either. Other OAuth sign-in failures in the `ERROR` auth state are now an `AuthError` too, with the original error as `cause`. `LoginError`, the screen `AuthBoundary` shows by default, is exported, so a `LoginErrorComponent` can show its own screen for some errors and the default for the rest. ([#1653](https://github.com/sanity-io/sdk/pull/1653)) ([84b7923](https://github.com/sanity-io/sdk/commit/84b79232b69a64936a8ddb90a073bdd45995a728)) by [@joshuaellis](https://github.com/joshuaellis)

## 3.17.0

[Compare changes](https://github.com/sanity-io/sdk/compare/sdk-v3.16.0...sdk-v3.17.0)

_2026-11-26_

### Features

- **core:** Add `requestTagPrefix` to `SanityConfig` so apps can append a segment under `sanity.sdk` for all outgoing API requests, including auth and presence. For example, setting `requestTagPrefix: 'workbench'` sends tags like `sanity.sdk.workbench.<tag>` and `sanity.sdk.workbench.auth.<tag>`. ([#1609](https://github.com/sanity-io/sdk/pull/1609)) ([d31fb8d](https://github.com/sanity-io/sdk/commit/d31fb8d25bec3d543538d7e68e0a95d48f727b87)) by [@binoy14](https://github.com/binoy14)
- **core:** Load a custom SDK app's views and workers from its organization address (`<slug>--apps--<organizationId>.sanity.run`) when Dashboard marks it as a non-legacy app. Studios and legacy apps still load from `<slug>.sanity.studio`. ([#1642](https://github.com/sanity-io/sdk/pull/1642)) ([4a460e3](https://github.com/sanity-io/sdk/commit/4a460e376b1b82c36e35b831b39b35048ca95003)) by [@joshuaellis](https://github.com/joshuaellis)

## 3.16.0

[Compare changes](https://github.com/sanity-io/sdk/compare/sdk-v3.15.0...sdk-v3.16.0)

_2026-11-25_

### Features

- When someone comes back to an app's tab, the projects, applications, preferences and other cached API data it shows are fetched again if they're more than 30 seconds old. Set `refetchOnWindowFocus: false` in the app's config to turn this off. ([#1575](https://github.com/sanity-io/sdk/pull/1575)) ([f90b767](https://github.com/sanity-io/sdk/commit/f90b76709c477bef9693117a730b87fab996be12)) by [@joshuaellis](https://github.com/joshuaellis)
- An installation's `application` now has `updatedAt`, when the installed app last changed. Pass `organization` in `include` to also get `application.organization.logoUrl`, the logo of the organization that publishes the app. ([#1608](https://github.com/sanity-io/sdk/pull/1608)) ([9d63774](https://github.com/sanity-io/sdk/commit/9d63774fc19038e4568512aee608cf6a4d8f7112)) by [@joshuaellis](https://github.com/joshuaellis)
- **auth:** `auth.includeUserAttributes` adds the signed-in user's attributes to the current user. ([#1634](https://github.com/sanity-io/sdk/pull/1634)) ([8548949](https://github.com/sanity-io/sdk/commit/854894908e6ef79e846818fc283708d16836e537)) by [@gu-stav](https://github.com/gu-stav)
- **core:** Projects returned by the project and projects APIs include `logoUrl`, the bare CDN URL of the project's logo, or `null` when it has none. ([#1618](https://github.com/sanity-io/sdk/pull/1618)) ([8011cb5](https://github.com/sanity-io/sdk/commit/8011cb512aaec2bef4d25507bff88452d0e4e2d9)) by [@joshuaellis](https://github.com/joshuaellis)
- **preferences:** `useUserPreference` and `useUserPreferenceList` (and the underlying `userPreference` and `userPreferenceList` fetchers) now accept a `refetchInterval` option to adjust the polling interval in milliseconds or pass `false` to disable polling. Polling continues to default to 60 seconds. ([#1628](https://github.com/sanity-io/sdk/pull/1628)) ([7f79ae4](https://github.com/sanity-io/sdk/commit/7f79ae459a7a823ef1e25768ea8aa908a1018c96)) by [@binoy14](https://github.com/binoy14)
- **dashboard:** Dashboard views and web workers share one `View` and `WebWorker` type from `@sanity/sdk/dashboard`, replacing `DashboardView` and `DashboardWebWorker`. View hooks return `surface` and `application` instead of `type`. ([#1627](https://github.com/sanity-io/sdk/pull/1627)) ([9e33f8e](https://github.com/sanity-io/sdk/commit/9e33f8e148cc42b7a04e4f283043e0519a906803)) by [@gu-stav](https://github.com/gu-stav)

### Bug Fixes

- **dashboard:** Mark the `@sanity/sdk/dashboard` and `@sanity/sdk-react/dashboard` exports as beta. ([#1635](https://github.com/sanity-io/sdk/pull/1635)) ([4188783](https://github.com/sanity-io/sdk/commit/41887833ad3dc1c5076e2458fae2b6a92e1e4ec3)) by [@gu-stav](https://github.com/gu-stav)
- **document:** Submit the first ready document transaction without a one-second batching delay. Continue batching repeated edits, and flush pending edits before publish and other non-batchable transactions while preserving submission order. ([#1298](https://github.com/sanity-io/sdk/pull/1298)) ([98bf7ce](https://github.com/sanity-io/sdk/commit/98bf7ceddc300fe2dfc57e6de3f09bee600a0319)) by [@ryanbonial](https://github.com/ryanbonial)
- **deps:** Update dependencies: `groq@6.25.0`, `sanity@6.25.0` ([#1632](https://github.com/sanity-io/sdk/pull/1632)) ([1afa4a4](https://github.com/sanity-io/sdk/commit/1afa4a4f42f0fea6390715255ed41048425fbef8)) by [@squiggler-app](https://github.com/apps/squiggler-app)
- **deps:** Update dependencies: `@sanity/mutate@0.18.4`, `@sanity/types@6.25.0` ([#1613](https://github.com/sanity-io/sdk/pull/1613)) ([165da89](https://github.com/sanity-io/sdk/commit/165da896cd1800df82e627205b4f5545b2a5ae41)) by [@squiggler-app](https://github.com/apps/squiggler-app)
- Hundreds of components suspending on the same cached data, like a row each in a long table, no longer report "Maximum call stack size exceeded" errors when the data arrives, and the data is cleaned up once they unmount. ([#1619](https://github.com/sanity-io/sdk/pull/1619)) ([3c39c45](https://github.com/sanity-io/sdk/commit/3c39c45730b0158902e14d9622b73dcccccd193e)) by [@joshuaellis](https://github.com/joshuaellis)

## 3.15.0

### Minor Changes

- [#1606](https://github.com/sanity-io/sdk/pull/1606) [`f5812db`](https://github.com/sanity-io/sdk/commit/f5812db48623b6a808a137fa7054dba3d30553c9) Thanks [@joshuaellis](https://github.com/joshuaellis)! - `useUserPreference` shows the key's default while the preferences API can't be reached, instead of suspending through its retries and then throwing. The failure shows on `error` once the retries run out, and the next answer replaces the default. A change made with a function, or to a list, waits for the stored value instead of starting from the default.

- [#1606](https://github.com/sanity-io/sdk/pull/1606) [`f5812db`](https://github.com/sanity-io/sdk/commit/f5812db48623b6a808a137fa7054dba3d30553c9) Thanks [@joshuaellis](https://github.com/joshuaellis)! - Organisations returned by the organisation and organisations APIs include `logoUrl`, the bare CDN URL of the organisation's logo, or `null` when it has none.

- [#1606](https://github.com/sanity-io/sdk/pull/1606) [`f5812db`](https://github.com/sanity-io/sdk/commit/f5812db48623b6a808a137fa7054dba3d30553c9) Thanks [@joshuaellis](https://github.com/joshuaellis)! - An application's `icon`, and an installation's `application.icon`, is the URL of an image on `cdn.sanity.io`. The API no longer returns SVG markup, so render it as an `<img>`. Studio workspace `icon` is still SVG markup. `updateApplication` no longer takes `icon`, since the API sets it on deploy. The applications API is experimental, so this change ships in a minor.

- [#1606](https://github.com/sanity-io/sdk/pull/1606) [`f5812db`](https://github.com/sanity-io/sdk/commit/f5812db48623b6a808a137fa7054dba3d30553c9) Thanks [@joshuaellis](https://github.com/joshuaellis)! - Dashboard panels can tell what kind of document an app has open: `document.type` is now required on the application context. Pass the document's `_type` alongside its `id` to `useApplicationContext`. `useAgentResourceContext` takes a new `documentType` option, and in a federated app it sends no document without one.

- [#1606](https://github.com/sanity-io/sdk/pull/1606) [`f5812db`](https://github.com/sanity-io/sdk/commit/f5812db48623b6a808a137fa7054dba3d30553c9) Thanks [@joshuaellis](https://github.com/joshuaellis)! - Export `WebWorkerProps` from the `dashboard` entries.

### Patch Changes

- [#1606](https://github.com/sanity-io/sdk/pull/1606) [`f5812db`](https://github.com/sanity-io/sdk/commit/f5812db48623b6a808a137fa7054dba3d30553c9) Thanks [@joshuaellis](https://github.com/joshuaellis)! - Clear a failed read's error as soon as the token changes, so an error boundary that resets on the new token renders the retried read.

- [#1601](https://github.com/sanity-io/sdk/pull/1601) [`78ffd13`](https://github.com/sanity-io/sdk/commit/78ffd137086de1cdb3029c71747facd4ffdd8cb7) Thanks [@squiggler-app](https://github.com/apps/squiggler-app)! - Update dependencies: `groq-js@2.0.3`

- [#1606](https://github.com/sanity-io/sdk/pull/1606) [`f5812db`](https://github.com/sanity-io/sdk/commit/f5812db48623b6a808a137fa7054dba3d30553c9) Thanks [@joshuaellis](https://github.com/joshuaellis)! - Update dependencies: `groq@6.24.0`, `sanity@6.24.0`

- [#1606](https://github.com/sanity-io/sdk/pull/1606) [`f5812db`](https://github.com/sanity-io/sdk/commit/f5812db48623b6a808a137fa7054dba3d30553c9) Thanks [@joshuaellis](https://github.com/joshuaellis)! - Update dependencies: `@sanity/types@6.24.0`

- [#1606](https://github.com/sanity-io/sdk/pull/1606) [`f5812db`](https://github.com/sanity-io/sdk/commit/f5812db48623b6a808a137fa7054dba3d30553c9) Thanks [@joshuaellis](https://github.com/joshuaellis)! - Report the new user when `setAuthToken` sets a token for another user.

## 3.14.0

### Minor Changes

- [#1585](https://github.com/sanity-io/sdk/pull/1585) [`ca0be05`](https://github.com/sanity-io/sdk/commit/ca0be058155c7e4fc0ac3f6513b49fe526afabf2) Thanks [@joshuaellis](https://github.com/joshuaellis)! - Dashboard apps hosted on sanity.run load from their new address, `<slug>--apps--<organization-id>.sanity.run`.

### Patch Changes

- [#1582](https://github.com/sanity-io/sdk/pull/1582) [`8a66d6a`](https://github.com/sanity-io/sdk/commit/8a66d6a3eeeee35dded6e14d3b2a31abc193ffc9) Thanks [@RostiMelk](https://github.com/RostiMelk)! - `updateUserPreferenceListItem` resolves with `invalidated`, like the SDK's other mutations, which settles once the cached lists show the change. A caller that needs the list to include its change can wait for it instead of reading the list again.

- [#1586](https://github.com/sanity-io/sdk/pull/1586) [`b47dfbb`](https://github.com/sanity-io/sdk/commit/b47dfbb20d434019d0fd3f0870c9a7628c5ce066) Thanks [@ryanbonial](https://github.com/ryanbonial)! - After a login that returns the session ID in the URL hash (`#sid=…`), the `sid` is now removed from the URL along with the other login params. Before, it stayed in the address bar, and reloading the page tried to exchange it again and failed with "The session ID is invalid or expired".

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

- [#1509](https://github.com/sanity-io/sdk/pull/1509) [`e513a93`](https://github.com/sanity-io/sdk/commit/e513a93ccad172cbb3aec7c6df48696f788e6228) Thanks [@ryanbonial](https://github.com/ryanbonial)! - Apps built with the SDK now send unexpected SDK errors to Sanity's error tracking, through the `api.sanity.io` intake tunnel. This applies whether the app bundles the SDK or loads it with auto-updates. `@sanity/sdk` adds `@sentry/browser` as a dependency, loaded lazily the first time an SDK error boundary catches an unexpected error.
  
  Only errors thrown by SDK code that reach the `SDKProvider` or `AuthBoundary` error boundaries are reported. Errors from your own components are not, unless they wrap an SDK error as their `cause`. In that case the event includes your error's message and stack along with the SDK error. Expected SDK errors (document actions, message bus, Sanity API 4xx and 5xx responses, network failures, aborted requests), authentication and configuration errors, and CORS errors are not reported.
  
  Each event carries the error message and stack trace as they are, which includes the URLs of your app's script files. It also carries the SDK version, the name of the boundary that caught the error, and whether the app loads the SDK with auto-updates. The SDK adds no cookies, headers, request bodies, user details, or IP address. A page sends at most 10 events.
  
  Nothing is sent from local or development hosts (`localhost`, loopback and private network addresses, `*.localhost` and `*.local` names, and `file://` pages), from tests that render in jsdom or happy-dom, or from browsers driven by test automation such as Playwright or Cypress. To turn reporting on in those places while debugging, set `localStorage.SANITY_DEBUG_ERROR_REPORTING`.

- [#1527](https://github.com/sanity-io/sdk/pull/1527) [`4a32181`](https://github.com/sanity-io/sdk/commit/4a3218152c9f5d4234256dff58b4da17e57b0888) Thanks [@joshuaellis](https://github.com/joshuaellis)! - `useUserPreference` reads a signed-in user's preference, like a list's layout, and `useUpdateUserPreference` changes it: pass a value, a function of the value on screen, or `undefined` to go back to the default. A change shows at once, sticks across reloads and browsers, and goes back if the API refuses it.

- [#1528](https://github.com/sanity-io/sdk/pull/1528) [`481f36d`](https://github.com/sanity-io/sdk/commit/481f36d4e4708428583dfd87614cbe78c64c198a) Thanks [@joshuaellis](https://github.com/joshuaellis)! - `useUpdateUserPreference` changes a list preference, like starring and unstarring a project, by sending only the items added and removed, so a change made in another tab or browser is kept. A change shows at once, and goes back if the API refuses it, like when the list already holds 100 items.

- [#1530](https://github.com/sanity-io/sdk/pull/1530) [`875db09`](https://github.com/sanity-io/sdk/commit/875db0990710f4b6dad8c78d7f563a0a2e83002b) Thanks [@joshuaellis](https://github.com/joshuaellis)! - Preference hooks take `shared: true` to read and change the value everyone in a project or organization shares, for keys that have one, and `resourceType` to pick a project or an organization for a key stored in both. A preference says whether its value is the default (`isDefault`), shared (`shared`) or stored in a `resourceType`, and `canEdit` says whether the signed-in user can change it.

- [#1532](https://github.com/sanity-io/sdk/pull/1532) [`125f0b0`](https://github.com/sanity-io/sdk/commit/125f0b0139cfb902f3b4069f074ea4c2322d4761) Thanks [@joshuaellis](https://github.com/joshuaellis)! - `useUserPreferenceList` reads a long personal preference list, like Vision's saved queries, a page at a time with `loadMore`, and `useUpdateUserPreferenceList` saves or removes one item at a time. Outside React, `userPreferenceList` and `updateUserPreferenceListItem` do the same.

- [#1572](https://github.com/sanity-io/sdk/pull/1572) [`fae6e5a`](https://github.com/sanity-io/sdk/commit/fae6e5a75857dfbcba91efa12b766efd2e9e7c56) Thanks [@joshuaellis](https://github.com/joshuaellis)! - When `useUsers` can't load the next page, the users already shown stay on screen and the failure is on its new `error` field, so the app can call `loadMore` again. The beta `getUsersState`, `resolveUsers` and `loadMoreUsers` in `@sanity/sdk` are deprecated, as is the `userId` option of `useUsers`: read a list of users with `useUsers`, and one user with `useUser`. They're removed in the next major.

- [#1570](https://github.com/sanity-io/sdk/pull/1570) [`827c11f`](https://github.com/sanity-io/sdk/commit/827c11fc18746d8f35ecc3bc55ce1d4e2afa7087) Thanks [@joshuaellis](https://github.com/joshuaellis)! - `useApplications` reads an organization's applications a page at a time: `loadMore` adds the next page to `data.data`, `hasMore` says whether there is one, and `isPending` is true while it loads. A failed `loadMore` keeps the applications already shown and sets `error`. The `cursor` option is deprecated.

- [#1571](https://github.com/sanity-io/sdk/pull/1571) [`9ecad2e`](https://github.com/sanity-io/sdk/commit/9ecad2ebdae335946ff2b9d8665205c56aee8089) Thanks [@joshuaellis](https://github.com/joshuaellis)! - `useInstallations` reads an organization's installations a page at a time: `loadMore` adds the next page to `data.data`, `hasMore` says whether there is one, and `isPending` is true while it loads. A failed `loadMore` keeps the installations already shown and sets `error`. The `cursor` option is deprecated.

### Patch Changes

- [#1525](https://github.com/sanity-io/sdk/pull/1525) [`3fbddd7`](https://github.com/sanity-io/sdk/commit/3fbddd79735416d310eff5a57ceaa04bb94fa44d) Thanks [@squiggler-app](https://github.com/apps/squiggler-app)! - Update dependencies: `@module-federation/runtime@2.9.3`

- [#1523](https://github.com/sanity-io/sdk/pull/1523) [`76cf050`](https://github.com/sanity-io/sdk/commit/76cf0501844def8f5c5e705d172bf34438570a9b) Thanks [@squiggler-app](https://github.com/apps/squiggler-app)! - Update dependencies: `groq@6.23.0`, `sanity@6.23.0`

- [#1512](https://github.com/sanity-io/sdk/pull/1512) [`8a9995f`](https://github.com/sanity-io/sdk/commit/8a9995f88100b6f5e91c6d262932b07a7c9b35b4) Thanks [@squiggler-app](https://github.com/apps/squiggler-app)! - Update dependencies: `@sanity/client@8.15.1`, `@sanity/types@6.23.0`

- [#1546](https://github.com/sanity-io/sdk/pull/1546) [`431f5a9`](https://github.com/sanity-io/sdk/commit/431f5a909298f64fb0e7459d4851435b9b06db62) Thanks [@squiggler-app](https://github.com/apps/squiggler-app)! - Update dependencies: `zustand@5.1.0`

- [`f01c79f`](https://github.com/sanity-io/sdk/commit/f01c79f72737d735bec469ac58da08680a3cdfff) Thanks [@RostiMelk](https://github.com/RostiMelk)! - A project's preferences now go to the project's API host, `<projectId>.api.sanity.io`, so a Studio or app on its own domain can read and change them: browsers can only call the global host from Sanity's own sites. Set `useProjectHostname: false` in the app's config to keep them on the global host.

- [#1527](https://github.com/sanity-io/sdk/pull/1527) [`4a32181`](https://github.com/sanity-io/sdk/commit/4a3218152c9f5d4234256dff58b4da17e57b0888) Thanks [@joshuaellis](https://github.com/joshuaellis)! - Refreshing an OAuth access token keeps the signed-in user, so `useCurrentUser` no longer returns `null` while `/users/me` is fetched again.

- [#1536](https://github.com/sanity-io/sdk/pull/1536) [`7518e43`](https://github.com/sanity-io/sdk/commit/7518e431f68458814fb1f6ade5b585f782e477fc) Thanks [@joshuaellis](https://github.com/joshuaellis)! - A change that's still saving stays on screen when another change is answered or refused first, or a refetch lands before the server has it. Before, starring two projects quickly or unfavouriting a document straight after favouriting it could hide one of the changes.

- [#1539](https://github.com/sanity-io/sdk/pull/1539) [`b450a60`](https://github.com/sanity-io/sdk/commit/b450a609697d28c2c591278a30ae0e0eab7afc22) Thanks [@joshuaellis](https://github.com/joshuaellis)! - Preferences a page starts reading together are fetched in one request per project, organization or user, with up to 100 keys each, instead of one request per preference.

- [#1555](https://github.com/sanity-io/sdk/pull/1555) [`c21d7da`](https://github.com/sanity-io/sdk/commit/c21d7da704808f814a68307891bed9157d8d3a67) Thanks [@joshuaellis](https://github.com/joshuaellis)! - Saving and then deleting a list item, like a saved query, before the save has answered no longer leaves the item saved. A list item's changes now reach the server in the order they were made, as a preference's already did, and so do an application's updates and deletes and a document's favorite changes over the Dashboard message bus.

- [#1558](https://github.com/sanity-io/sdk/pull/1558) [`e00e43f`](https://github.com/sanity-io/sdk/commit/e00e43f7e90f5e086494be1c9de3b7dbe1f93fbc) Thanks [@joshuaellis](https://github.com/joshuaellis)! - A project, organization, preference or other cached API read that failed with a 401 now reads again once the app gets a new token. These reads also retry network errors and 5xx responses with backoff, as queries and documents do.

- [#1554](https://github.com/sanity-io/sdk/pull/1554) [`a268013`](https://github.com/sanity-io/sdk/commit/a268013cc9920afff4d09dfab42a3ff0a9d82fcc) Thanks [@joshuaellis](https://github.com/joshuaellis)! - Reading a project, organization, preference or other cached API data again after a failed read now sends a new request. Before, it failed with the earlier error until the cache let it go, at least five minutes later, so changing a preference with a function after a dropped connection failed without reaching the API.

- [#1581](https://github.com/sanity-io/sdk/pull/1581) [`205a45f`](https://github.com/sanity-io/sdk/commit/205a45fc89ccea2bfb4edd4eff109ece76281812) Thanks [@joshuaellis](https://github.com/joshuaellis)! - A read that fails for a reason other than the network or the API being unavailable, like a response the read rejects, now shows its error straight away instead of retrying it for good.

## 3.12.0

### Minor Changes

- [#1503](https://github.com/sanity-io/sdk/pull/1503) [`db8fa49`](https://github.com/sanity-io/sdk/commit/db8fa49ba31241710c8f4d33c246f2e4110a42ad) Thanks [@joshuaellis](https://github.com/joshuaellis)! - Each message bus connection has a `key`, sent with every message, and can name the key of the connection that rendered it as its `parentKey`. When the Dashboard renders an app inside another app, the app connects with that parent, and the Dashboard hears it only while it hears the parent.
  
  The SDK now reads an app's module id from the root context the Sanity CLI provides, not the separate module context. Update the Sanity CLI and the SDK together: with only one of them updated, an app connects with its app id instead of its module id.

### Patch Changes

- [#1501](https://github.com/sanity-io/sdk/pull/1501) [`aea75c5`](https://github.com/sanity-io/sdk/commit/aea75c53e47023ca96e3e8b104a4c256854192cc) Thanks [@squiggler-app](https://github.com/apps/squiggler-app)! - Update dependencies: `groq@6.21.0`, `sanity@6.21.0`

- [#1500](https://github.com/sanity-io/sdk/pull/1500) [`f39479f`](https://github.com/sanity-io/sdk/commit/f39479f1c0986f1df358302cfcfddc6750150568) Thanks [@squiggler-app](https://github.com/apps/squiggler-app)! - Update dependencies: `@sanity/client@8.14.1`

## 3.11.0

### Minor Changes

- [#1181](https://github.com/sanity-io/sdk/pull/1181) [`1ce1a00`](https://github.com/sanity-io/sdk/commit/1ce1a0059fa01e928fabafef1e784cf28619dca2) Thanks [@pepahlavacek](https://github.com/pepahlavacek)! - Add comments backed by the organization Comments API under `@sanity/sdk/collaboration` and `@sanity/sdk-react/collaboration`, in beta. The hooks keep the root names (`useComments`, `useCommentThreads`, `useCommentActions`) and add `useCommentsQuery` and `buildCommentThreads` for comments across documents, reactions, `updateCommentAnchor`, and comments on a whole document. See the [Collaboration guide](https://github.com/sanity-io/sdk/blob/main/packages/react/guides/Collaboration.md).
  
  The comment APIs on the package roots, which read the add-on dataset, are deprecated and will be removed in the next major. Don't switch until your Studio reads the Comments API and your existing comments are migrated, or your app and your Studio will show different comments. See the [Migration guide](https://github.com/sanity-io/sdk/blob/main/packages/react/guides/0-Migration-Guide.md).

- [#1181](https://github.com/sanity-io/sdk/pull/1181) [`1ce1a00`](https://github.com/sanity-io/sdk/commit/1ce1a0059fa01e928fabafef1e784cf28619dca2) Thanks [@pepahlavacek](https://github.com/pepahlavacek)! - Add `organizationId` to the Sanity config for apps running outside the Dashboard. Organization user lists use it, and `AuthBoundary` checks it against each project's organization the way it already checks the Dashboard's.

- [#1363](https://github.com/sanity-io/sdk/pull/1363) [`8cf17ca`](https://github.com/sanity-io/sdk/commit/8cf17cacc64b53c8423d4345aa77ee4955349f05) Thanks [@joshuaellis](https://github.com/joshuaellis)! - OAuth sessions now refresh their access token before it expires. In OAuth apps a token change no longer starts listeners over or refetches queries: listeners resume where they left off. Clients in OAuth apps follow the current token, so read it with `await client.getAuth()` rather than `client.config().token`.

- [#1492](https://github.com/sanity-io/sdk/pull/1492) [`02495b5`](https://github.com/sanity-io/sdk/commit/02495b524fa0c4776c023aa692c87ff622c21965) Thanks [@joshuaellis](https://github.com/joshuaellis)! - When the Dashboard removes an app it rendered, `ResourceProvider` disposes the Sanity instance it created, which closes the app's message bus connection. An app the Dashboard only hides keeps its instance and connection. An SDK action that reaches the message bus after the app was removed now throws instead of opening a connection that never closes.

- [#1489](https://github.com/sanity-io/sdk/pull/1489) [`9aa8763`](https://github.com/sanity-io/sdk/commit/9aa8763a041fc407bd7c8a1ed3d20b8ed51e361d) Thanks [@joshuaellis](https://github.com/joshuaellis)! - A message bus refusal can say how to fix it. `message.reject` and `MessageBusClient.reject` take an optional `{fix, docsUrl}`, and the `MessageBusError` an `emit()` or `query()` rejects with carries them as `fix` and `docsUrl`.

### Patch Changes

- [#1488](https://github.com/sanity-io/sdk/pull/1488) [`dd01d63`](https://github.com/sanity-io/sdk/commit/dd01d633bb3a773789e3cb3c4e2affd6827b605c) Thanks [@squiggler-app](https://github.com/apps/squiggler-app)! - Update dependencies: `@sanity/client@8.13.0`, `@sanity/types@6.21.0`

- [#1493](https://github.com/sanity-io/sdk/pull/1493) [`17d127a`](https://github.com/sanity-io/sdk/commit/17d127add5ee859eb0ea580b0db71a10d5ec5475) Thanks [@squiggler-app](https://github.com/apps/squiggler-app)! - Update dependencies: `zustand@5.0.16`

## 3.10.0

### Minor Changes

- [#1412](https://github.com/sanity-io/sdk/pull/1412) [`7c3bf20`](https://github.com/sanity-io/sdk/commit/7c3bf206667386a21943088c749aabe2938dd359) Thanks [@gu-stav](https://github.com/gu-stav)! - Add the `applications.reload` dashboard topic, so an application can ask the dashboard to reload it with its latest code without reloading the dashboard.

- [#1428](https://github.com/sanity-io/sdk/pull/1428) [`907d914`](https://github.com/sanity-io/sdk/commit/907d9147d8f06b7d8913f1a7e93d4c0e43d5286e) Thanks [@gu-stav](https://github.com/gu-stav)! - Each favorite in `favorites.documents` carries the favorite's `id`, `createdAt`, `updatedAt`, `metadata.path` and the `application` it was favorited in (with `workspaceName` for studios), with the document under `document`, addressed like Comlink's favorite messages. A studio document's resource type is `studio` on the bus, as over Comlink.

- [#1406](https://github.com/sanity-io/sdk/pull/1406) [`4f6e947`](https://github.com/sanity-io/sdk/commit/4f6e9473e73f0aec7365233d1175d6e1b2bf9756) Thanks [@joshuaellis](https://github.com/joshuaellis)! - The `application` fetcher and `useApplication` accept an `organizationId`, so an application can be looked up by its slug, which is only unique within an organization.

- [#1416](https://github.com/sanity-io/sdk/pull/1416) [`dd2a1ae`](https://github.com/sanity-io/sdk/commit/dd2a1ae6a6e49a321f3b06e0bc066f6d4b06365f) Thanks [@joshuaellis](https://github.com/joshuaellis)! - A dashboard view can post to its application's workers and listen to their messages with `useWorker`. On a topic only the dashboard can answer, an application now receives only its own application's events.

- [#1467](https://github.com/sanity-io/sdk/pull/1467) [`97da49f`](https://github.com/sanity-io/sdk/commit/97da49f139d6e3f38913d7678d02fd5b91c96ad4) Thanks [@gu-stav](https://github.com/gu-stav)! - Add a `useProjectHostname` option to send project requests to `auth.apiHost` without a project subdomain.

### Patch Changes

- [#1430](https://github.com/sanity-io/sdk/pull/1430) [`510874b`](https://github.com/sanity-io/sdk/commit/510874b4cb53152f52a4e5ddf31f5de23298cd9d) Thanks [@ryanbonial](https://github.com/ryanbonial)! - Projection results from `useDocumentProjection`, `getProjectionState`, and `resolveProjection` now type the `_status` field the SDK adds to every result. `DocumentStatus` is exported for typing it.

- [#1479](https://github.com/sanity-io/sdk/pull/1479) [`ddf390b`](https://github.com/sanity-io/sdk/commit/ddf390ba6e63ba3f87ecf41af58762379f42a42b) Thanks [@squiggler-app](https://github.com/apps/squiggler-app)! - Update dependencies: `groq-js@2.0.1`

- [#1448](https://github.com/sanity-io/sdk/pull/1448) [`0ce5d32`](https://github.com/sanity-io/sdk/commit/0ce5d32d11b64b94f3bb5dab606d82316a3a131e) Thanks [@squiggler-app](https://github.com/apps/squiggler-app)! - Update dependencies: `@sanity/bifur-client@2.0.2`

- [#1441](https://github.com/sanity-io/sdk/pull/1441) [`852404b`](https://github.com/sanity-io/sdk/commit/852404b6c3f5060b9d866a8b9c9fbe7d69e5c1cc) Thanks [@squiggler-app](https://github.com/apps/squiggler-app)! - Update dependencies: `@sanity/diff-patch@7.0.0`

- [#1375](https://github.com/sanity-io/sdk/pull/1375) [`8cf8c0e`](https://github.com/sanity-io/sdk/commit/8cf8c0ecfeefafb171611050e3f41c072af81903) Thanks [@squiggler-app](https://github.com/apps/squiggler-app)! - Update dependencies: `groq@6.20.0`, `sanity@6.20.0`

- [#1451](https://github.com/sanity-io/sdk/pull/1451) [`7287d11`](https://github.com/sanity-io/sdk/commit/7287d11e7150f36b42f4dc93fb3957885b68c8b2) Thanks [@squiggler-app](https://github.com/apps/squiggler-app)! - Update dependencies: `@sanity/client@8.11.0`

- [#1432](https://github.com/sanity-io/sdk/pull/1432) [`ccb67c6`](https://github.com/sanity-io/sdk/commit/ccb67c6a12df0bde98c8d54675077b63c01c2b62) Thanks [@joshuaellis](https://github.com/joshuaellis)! - Checking permissions on a document the user cannot read now fails with the read error instead of loading forever.

- [#1419](https://github.com/sanity-io/sdk/pull/1419) [`dbaee66`](https://github.com/sanity-io/sdk/commit/dbaee668d5458c8a247d39a05f76ffcb96d89ba5) Thanks [@joshuaellis](https://github.com/joshuaellis)! - `useApplication` and the `application` fetcher find an application by its slug again when given an `organizationId`.

- [#1425](https://github.com/sanity-io/sdk/pull/1425) [`85a87d9`](https://github.com/sanity-io/sdk/commit/85a87d99db0d7b0ec311f5c13e79b3beb85bf5e3) Thanks [@gu-stav](https://github.com/gu-stav)! - Retry fetching releases after a 401 once the token changes, instead of failing until reload.

- [#1422](https://github.com/sanity-io/sdk/pull/1422) [`ea0c3bc`](https://github.com/sanity-io/sdk/commit/ea0c3bca0f8a3d1316c168197f5a5b02ff3e1dd6) Thanks [@gu-stav](https://github.com/gu-stav)! - Retry failed user lookups once the token changes, and stop refetching a loaded users list on every token change.

- [#1418](https://github.com/sanity-io/sdk/pull/1418) [`f944cc9`](https://github.com/sanity-io/sdk/commit/f944cc956984d861eed81cd2353464357c1bf78f) Thanks [@gu-stav](https://github.com/gu-stav)! - Retry reads that failed with a 401 once the token changes, and retry network and server errors before reporting them.

- [#1431](https://github.com/sanity-io/sdk/pull/1431) [`dc2c984`](https://github.com/sanity-io/sdk/commit/dc2c9846a74037908abdbcae54de3e2be19efc28) Thanks [@joshuaellis](https://github.com/joshuaellis)! - `useWorker` returns the same client when a component's first render suspends, so a view that suspends on a worker's reply no longer posts to the worker again on every retry.

- [#1475](https://github.com/sanity-io/sdk/pull/1475) [`f0cb568`](https://github.com/sanity-io/sdk/commit/f0cb568ab1ece1bb3650190ad1f2aa82dd0055fc) Thanks [@gu-stav](https://github.com/gu-stav)! - Auto-updating apps can load `@sanity/sdk` and `@sanity/sdk-react` subpaths from the module CDN again.

- [#1468](https://github.com/sanity-io/sdk/pull/1468) [`9fa66b1`](https://github.com/sanity-io/sdk/commit/9fa66b102cee4cf8ebb12ac733c4e3639f239953) Thanks [@gu-stav](https://github.com/gu-stav)! - Retry the current user request after a network error, 408, 429 or 5xx before showing an authentication error.

## 3.9.1

### Patch Changes

- [#1394](https://github.com/sanity-io/sdk/pull/1394) [`3423b24`](https://github.com/sanity-io/sdk/commit/3423b243b0c923a317230f5b43e0a4796f86c9a3) Thanks [@ryanbonial](https://github.com/ryanbonial)! - `createDocumentHandle`, `createDocumentTypeHandle`, and `createDatasetHandle` keep `projectId` and `dataset` as literal types when called inline where a typed handle is expected, such as a prop typed `DocumentHandle<'movie', 'production', 'abc123'>`, a variable annotated with that type, or `useState<DocumentHandle<…>>(createDocumentHandle(…))`. In 3.9.0 these inferred `string` and failed to compile.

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

- [#1392](https://github.com/sanity-io/sdk/pull/1392) [`01fa21d`](https://github.com/sanity-io/sdk/commit/01fa21d32227a4248f4d0c90dfc4a3abb4871d7d) Thanks [@ryanbonial](https://github.com/ryanbonial)! - Hovers and type errors for document hooks show a document type that Typegen generated by its own name, such as `Movie`, instead of `DocumentRecord<Movie>`. The type itself is unchanged.

## 3.8.0

### Minor Changes

- [#1347](https://github.com/sanity-io/sdk/pull/1347) [`8f6f9ab`](https://github.com/sanity-io/sdk/commit/8f6f9ab54c5fcfeed775cdf03d18ee6312cb9427) Thanks [@gu-stav](https://github.com/gu-stav)! - Add the `already-has-access` reason to the `access.request` reply, for a resource the user already has access to.

### Patch Changes

- [#1350](https://github.com/sanity-io/sdk/pull/1350) [`c1f6fce`](https://github.com/sanity-io/sdk/commit/c1f6fce7f64e8f78ce6f53525e07c498703f7cc9) Thanks [@gu-stav](https://github.com/gu-stav)! - Use dashboard auth for apps on a message bus another app installed, so they don't read or write the host's localStorage token.

- [#1357](https://github.com/sanity-io/sdk/pull/1357) [`2a5c3ba`](https://github.com/sanity-io/sdk/commit/2a5c3badb54f31181d5ccccdd85fcd5b32d71ddc) Thanks [@gu-stav](https://github.com/gu-stav)! - Read the dashboard organization ID from the message bus when one is installed.

- [#1367](https://github.com/sanity-io/sdk/pull/1367) [`f0dc3d6`](https://github.com/sanity-io/sdk/commit/f0dc3d69cea192585681ba0d4f5946fa60f75dc7) Thanks [@squiggler-app](https://github.com/apps/squiggler-app)! - Update dependencies: `@module-federation/runtime@2.9.2`

- [#1372](https://github.com/sanity-io/sdk/pull/1372) [`1d9cc7d`](https://github.com/sanity-io/sdk/commit/1d9cc7d8d7ad0cc3fc837937b0b8f03b336bd1a7) Thanks [@squiggler-app](https://github.com/apps/squiggler-app)! - Update dependencies: `reselect@5.3.0`

- [#1346](https://github.com/sanity-io/sdk/pull/1346) [`6dce406`](https://github.com/sanity-io/sdk/commit/6dce406127025b649028425b22ac20a8a197ddec) Thanks [@squiggler-app](https://github.com/apps/squiggler-app)! - Update dependencies: `@sanity/client@8.9.0`, `@sanity/diff-match-patch@3.2.1`, `@sanity/pkg-utils@13.0.4`, `@sanity/types@6.17.0`

## 3.7.0

### Minor Changes

- [#1343](https://github.com/sanity-io/sdk/pull/1343) [`46ec927`](https://github.com/sanity-io/sdk/commit/46ec9278d44f5a9b75b48401df8c2131b322da88) Thanks [@ryanbonial](https://github.com/ryanbonial)! - Keep local edits when saving them fails with a 401 (for example an expired session), a 408, 429 or 5xx response, a 409 transaction conflict from contention while committing, or a dropped connection. The document store now resubmits the same transaction with backoff, and right away when the credentials change, instead of reverting the edits. Each failed attempt emits a `submission-failed` document event, and `getDocumentSyncStatus` reports the document as not in sync until the transaction is saved. Transactions the server rejects, such as a 400, a 403 or a revision conflict, are still reverted.

## 3.6.0

### Minor Changes

- [#1331](https://github.com/sanity-io/sdk/pull/1331) [`59a24ed`](https://github.com/sanity-io/sdk/commit/59a24ed138868846d551311ced6eddb71c14995a) Thanks [@gu-stav](https://github.com/gu-stav)! - Add the `access.request` dashboard topic, so an application can ask the dashboard to show its access request for an organization or project.

- [#1323](https://github.com/sanity-io/sdk/pull/1323) [`d7dbd5e`](https://github.com/sanity-io/sdk/commit/d7dbd5efef057b301935497236bbc6a323840586) Thanks [@gu-stav](https://github.com/gu-stav)! - `getOrCreateNode`, `getNodeState` and `NodeState` accept message type arguments, so apps sharing the SDK's comlink node can type it without a cast.

- [#1319](https://github.com/sanity-io/sdk/pull/1319) [`c307818`](https://github.com/sanity-io/sdk/commit/c3078180d24b5001c49c8e1108d421b6bb166435) Thanks [@gu-stav](https://github.com/gu-stav)! - `useFavorite` and `useUpdateFavorite` work under the message bus through the new `favorites.documents` and `favorites.update` topics.

- [#1326](https://github.com/sanity-io/sdk/pull/1326) [`e83f11c`](https://github.com/sanity-io/sdk/commit/e83f11c0ffdf287eef092094ce558341eaceb04d) Thanks [@joshuaellis](https://github.com/joshuaellis)! - Hidden or unmounted SDK apps close their live connections and presence session about a second after nothing uses them, and reopen them when shown again. `reportPresence` from `@sanity/sdk` now only announces while something subscribes to `getPresence` or `getDocumentPresence`. `useReportPresence` does this for you.

### Patch Changes

- [#1324](https://github.com/sanity-io/sdk/pull/1324) [`83ecb66`](https://github.com/sanity-io/sdk/commit/83ecb66fcba81e1dd271e2db52a3494b817b6f59) Thanks [@gu-stav](https://github.com/gu-stav)! - `useFavorite` reflects a Comlink `useUpdateFavorite` write immediately instead of after the refetch.

- [#1289](https://github.com/sanity-io/sdk/pull/1289) [`ee458fc`](https://github.com/sanity-io/sdk/commit/ee458fc064de7e38692fea15a074946a245f41b3) Thanks [@ryanbonial](https://github.com/ryanbonial)! - Include runtime context in session and hook telemetry, and include the session auth method in hook-mounted and session-ended events. This lets analytics segment Studio and app usage independently of credential source while retaining both populations.

## 3.5.0

### Minor Changes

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

## 3.4.0

### Minor Changes

- [#1288](https://github.com/sanity-io/sdk/pull/1288) [`9c2104a`](https://github.com/sanity-io/sdk/commit/9c2104a799f7b00b18b287b8735ef11b352d676b) Thanks [@joshuaellis](https://github.com/joshuaellis)! - `useAgentResourceContext` works in both Dashboard runtimes. Under the message bus it publishes the new `applications.context.update` topic instead of the Comlink event. A new `useApplicationContext` hook publishes what an application is currently showing, and new `applications.context` and `applications.context.update` topics carry it.

- [#1279](https://github.com/sanity-io/sdk/pull/1279) [`73a24d6`](https://github.com/sanity-io/sdk/commit/73a24d681375b8294f8660b2eaa501d8c589545b) Thanks [@joshuaellis](https://github.com/joshuaellis)! - Add the `applications.capabilities` state topic, the `Capability`, `CapabilityRecord`, and `capabilities` exports on `@sanity/sdk/dashboard`, and the `useCapabilities()` hook on `@sanity/sdk-react/dashboard` so an application can read the capabilities the host provides and hide its own implementation of anything the host provides.

- [#1287](https://github.com/sanity-io/sdk/pull/1287) [`1ea6b4a`](https://github.com/sanity-io/sdk/commit/1ea6b4a251f4ec701e7044c9043613368440048a) Thanks [@joshuaellis](https://github.com/joshuaellis)! - `useRecordDocumentHistoryEvent` works in both Dashboard runtimes. Under the message bus it reports document activity over the new `applications.activity` topic, requires `resourceId`, and no-ops when the host does not provide the `history` capability. The Comlink behaviour and the public signature are unchanged.

- [#1275](https://github.com/sanity-io/sdk/pull/1275) [`eaaa7fb`](https://github.com/sanity-io/sdk/commit/eaaa7fb37c670aaa04b70e0eb597329f7f736ea0) Thanks [@joshuaellis](https://github.com/joshuaellis)! - Add `REFUSED` to `MessageBusErrorCode`, `MessageBusMessage.reject()` so a host responder can refuse an event, and `MessageBusClient.reject()` so a host can refuse a state topic for one connection until it next writes a value.

### Patch Changes

- [#1292](https://github.com/sanity-io/sdk/pull/1292) [`fe0d62b`](https://github.com/sanity-io/sdk/commit/fe0d62b51660204583bfda5dbf054ef5c2abbb4c) Thanks [@squiggler-app](https://github.com/apps/squiggler-app)! - Update dependencies: `react-error-boundary@6.1.6`

- [#1284](https://github.com/sanity-io/sdk/pull/1284) [`36889e2`](https://github.com/sanity-io/sdk/commit/36889e2d61adb8ea04265d9c2c5d2d13b434fe33) Thanks [@squiggler-app](https://github.com/apps/squiggler-app)! - Update dependencies: `groq@6.15.0`, `sanity@6.15.0`

- [#1277](https://github.com/sanity-io/sdk/pull/1277) [`04e1723`](https://github.com/sanity-io/sdk/commit/04e17230f26c53156d57815f38939af713f43e12) Thanks [@squiggler-app](https://github.com/apps/squiggler-app)! - Update dependencies: `@sanity/types@6.15.0`

- [#1280](https://github.com/sanity-io/sdk/pull/1280) [`d764d35`](https://github.com/sanity-io/sdk/commit/d764d354fc85b8ffcdd41cf86f280294a28c1d71) Thanks [@gu-stav](https://github.com/gu-stav)! - Prevent an inaccessible document from breaking reads for other documents in the same dataset, and report an inaccessible draft to the document that reads it. `useDocument` and `useDocumentSyncStatus` now throw for a document the reader cannot read, where they used to load forever or report it as synced.

## 3.3.0 (2026-09-17)


### Features

* **dashboard:** add new topic `applications.base-path` ([#1265](https://github.com/sanity-io/sdk/issues/1265)) ([7168c5f](https://github.com/sanity-io/sdk/commit/7168c5f8d800822301702eaaea313a9ba2411014))
* **dashboard:** add new topic `applications.status.update` ([#1266](https://github.com/sanity-io/sdk/issues/1266)) ([336e854](https://github.com/sanity-io/sdk/commit/336e8543e93755923386a95a692cd9b591562896))
* **installations:** expose federated manifests in application config ([#1256](https://github.com/sanity-io/sdk/issues/1256)) ([bbabcb8](https://github.com/sanity-io/sdk/commit/bbabcb8fe27e4bc50c18f6bbeb9f59043f05d775))
* **react:** add useAuthToken and useCurrentUser to the dashboard entry ([#1263](https://github.com/sanity-io/sdk/issues/1263)) ([7bd6253](https://github.com/sanity-io/sdk/commit/7bd6253b3645f1a65c21e89b0524c148c535ceb2))
* **react:** make useStudioWorkspacesByProjectIdDataset work under the message bus ([#1270](https://github.com/sanity-io/sdk/issues/1270)) ([ad3e2fa](https://github.com/sanity-io/sdk/commit/ad3e2fac41d0e74208a766fd9c8c5578f7fedfd8))


### Bug Fixes

* **deps:** update sanity ([#1245](https://github.com/sanity-io/sdk/issues/1245)) ([362b0f6](https://github.com/sanity-io/sdk/commit/362b0f691be5d5fc623215f12058693fbb5589db))

## [3.2.0](https://github.com/sanity-io/sdk/compare/sdk-v3.1.0...sdk-v3.2.0) (2026-09-15)


### Features

* **core:** add OAuth authorization-code + PKCE auth mode ([#1162](https://github.com/sanity-io/sdk/issues/1162)) ([1513fbf](https://github.com/sanity-io/sdk/commit/1513fbf1497c58634761a94e03b629c278681a7f))
* **core:** connect one message bus per SanityInstance with module identity ([#1200](https://github.com/sanity-io/sdk/issues/1200)) ([c17f440](https://github.com/sanity-io/sdk/commit/c17f4409e0699e27a4e6f8306401794a21a41f94))
* **core:** export internal mutation evaluator ([#1250](https://github.com/sanity-io/sdk/issues/1250)) ([70170a5](https://github.com/sanity-io/sdk/commit/70170a562ae99d126648d1a0e3e9639a82c05794))
* **core:** give each message bus connection its own state ([#1251](https://github.com/sanity-io/sdk/issues/1251)) ([911ff88](https://github.com/sanity-io/sdk/commit/911ff8861d35fd1a75e45d6af6da2fc283e4fa16))
* **core:** stamp moduleId on message bus meta and add per-connection disconnect ([#1199](https://github.com/sanity-io/sdk/issues/1199)) ([a265484](https://github.com/sanity-io/sdk/commit/a265484f24a01e4e9760636491a2c7c04857fc93))
* **react:** `useApplicationConfig` ([#1148](https://github.com/sanity-io/sdk/issues/1148)) ([456d3fc](https://github.com/sanity-io/sdk/commit/456d3fc38e04288490e372100d638fdb9fba3537))
* **react:** add `useApplicationForegroundId` ([#1128](https://github.com/sanity-io/sdk/issues/1128)) ([f50ecf0](https://github.com/sanity-io/sdk/commit/f50ecf0757211a850411ac7a43c17f621130c0c5))
* **react:** add `useEmit` ([#1146](https://github.com/sanity-io/sdk/issues/1146)) ([3a788c9](https://github.com/sanity-io/sdk/commit/3a788c9c3b3496f609f6f2c1836910c059a409fe))
* **react:** add `useTopic` ([#1212](https://github.com/sanity-io/sdk/issues/1212)) ([13c3e25](https://github.com/sanity-io/sdk/commit/13c3e2588fb9c7adf1ffc410d6fe0db18e2587c2))
* **sdk-react:** expose federation setup through dashboard ([#1247](https://github.com/sanity-io/sdk/issues/1247)) ([8dcb416](https://github.com/sanity-io/sdk/commit/8dcb41603452317fa0343ebe1ea189166d5cbe30))
* **typegen:** drop the experimental groq fork behind a compatibility shim ([#1179](https://github.com/sanity-io/sdk/issues/1179)) ([f19d95f](https://github.com/sanity-io/sdk/commit/f19d95f1c7e14bb5cc8f5fa71586d4d1d4713b82))


### Bug Fixes

* **core:** align application types with brett ([#1160](https://github.com/sanity-io/sdk/issues/1160)) ([115e74e](https://github.com/sanity-io/sdk/commit/115e74e0d7e3d1743699502dd1a15d1ac44d8926))
* **core:** escape backslashes in GROQ search filter ([#1188](https://github.com/sanity-io/sdk/issues/1188)) ([90763ac](https://github.com/sanity-io/sdk/commit/90763acbcac18eb58596b74dc6886418a77b0952))
* **deps:** update dependency zustand to ^5.0.15 ([#1237](https://github.com/sanity-io/sdk/issues/1237)) ([ef693ba](https://github.com/sanity-io/sdk/commit/ef693ba6495be152157eee034a0028d4b51e109d))
* **deps:** update sanity ([#1204](https://github.com/sanity-io/sdk/issues/1204)) ([77c4748](https://github.com/sanity-io/sdk/commit/77c4748c490e79bbd8182dc10d55414f6a36b359))

## [3.1.0](https://github.com/sanity-io/sdk/compare/sdk-v3.0.0...sdk-v3.1.0) (2026-09-03)


### Bug Fixes

* allow insecure random IDs, shorten where possible ([#1149](https://github.com/sanity-io/sdk/issues/1149)) ([d8c8eaf](https://github.com/sanity-io/sdk/commit/d8c8eaf94f8d4cf46a9c130f1529f30281019ede))
* **deps:** align workspace on @sanity/client v8 ([#1130](https://github.com/sanity-io/sdk/issues/1130)) ([bedc960](https://github.com/sanity-io/sdk/commit/bedc960bd02d2acbe6c32bc958c40cf2b2d6727a))

## [3.0.0](https://github.com/sanity-io/sdk/compare/sdk-v2.20.2...sdk-v3.0.0) (2026-08-27)


### ⚠ BREAKING CHANGES

* **react:** split useManageFavorite into useFavorite and useUpdateFavorite ([#1116](https://github.com/sanity-io/sdk/issues/1116))
* migrate favorites and datasets to new fetcher, remove old fetcher ([#1110](https://github.com/sanity-io/sdk/issues/1110))
* remove deprecated user-application stores and hooks ([#1102](https://github.com/sanity-io/sdk/issues/1102))
* remove deprecated utils ([#1100](https://github.com/sanity-io/sdk/issues/1100))
* split other utils into subdomain and internal exports ([#1098](https://github.com/sanity-io/sdk/issues/1098))
* remove the unimplemented intent system ([#1073](https://github.com/sanity-io/sdk/issues/1073))
* **core:** add global resource stores ([#1045](https://github.com/sanity-io/sdk/issues/1045))

### refactor

* **react:** split useManageFavorite into useFavorite and useUpdateFavorite ([#1116](https://github.com/sanity-io/sdk/issues/1116)) ([f32551d](https://github.com/sanity-io/sdk/commit/f32551d33f51b1de8c7904fca5f188bf97c3916b))


### Features

* **core:** add global resource stores ([#1045](https://github.com/sanity-io/sdk/issues/1045)) ([7eeea70](https://github.com/sanity-io/sdk/commit/7eeea70f9138bba6945835d95fa389e329c6637c))
* **core:** new fetcher store design with invalidation and optimistic updates ([#1034](https://github.com/sanity-io/sdk/issues/1034)) ([b241002](https://github.com/sanity-io/sdk/commit/b2410024dae2e5c0dde16e915d2e0bf07aed6d34))
* **react:** add mutation hook layer ([#1049](https://github.com/sanity-io/sdk/issues/1049)) ([884aae0](https://github.com/sanity-io/sdk/commit/884aae0f42ddfd9e9207dc09aacdae30d217cd1c))
* surface application name and reference on application and installation types ([#1109](https://github.com/sanity-io/sdk/issues/1109)) ([a3cc734](https://github.com/sanity-io/sdk/commit/a3cc73400184c179fdbfd843aad00a35839910af))


### Bug Fixes

* **core:** sync publishConfig.exports with agent and comlink entrypoints ([98492ee](https://github.com/sanity-io/sdk/commit/98492eedb905343e3a7dfcf48f7602ee5fe77b19))
* fix subscription leak in fetcher store ([#1121](https://github.com/sanity-io/sdk/issues/1121)) ([8ccfdc4](https://github.com/sanity-io/sdk/commit/8ccfdc4ec58c4cf9bc0cccb6106115f1ec8e1597))
* remove deprecated user-application stores and hooks ([#1102](https://github.com/sanity-io/sdk/issues/1102)) ([5f7f1b1](https://github.com/sanity-io/sdk/commit/5f7f1b1939cacf8956ca2c1a55ca877d603d854d))
* remove deprecated utils ([#1100](https://github.com/sanity-io/sdk/issues/1100)) ([943124a](https://github.com/sanity-io/sdk/commit/943124a578dda7cfca78baeaf975354d03770f06))
* split other utils into subdomain and internal exports ([#1098](https://github.com/sanity-io/sdk/issues/1098)) ([aadbaaa](https://github.com/sanity-io/sdk/commit/aadbaaa470b74c1a4e68003bc18ebd0f5a146004))


### Miscellaneous

* migrate favorites and datasets to new fetcher, remove old fetcher ([#1110](https://github.com/sanity-io/sdk/issues/1110)) ([6c43ac9](https://github.com/sanity-io/sdk/commit/6c43ac914a08b4bf3f4c4ed6381d1d13a07f53ff))
* remove the unimplemented intent system ([#1073](https://github.com/sanity-io/sdk/issues/1073)) ([fd02862](https://github.com/sanity-io/sdk/commit/fd02862890d947fd65ed0b0d77243355e3ac67b8))

## [2.20.2](https://github.com/sanity-io/sdk/compare/sdk-v2.20.1...sdk-v2.20.2) (2026-08-26)


### Bug Fixes

* **core:** retain own-transaction memory until echo verification ([#1077](https://github.com/sanity-io/sdk/issues/1077)) ([9234643](https://github.com/sanity-io/sdk/commit/9234643d97b0ec0681eb26876df24d71b9a29e85))


## [2.20.1](https://github.com/sanity-io/sdk/compare/sdk-v2.20.0...sdk-v2.20.1) (2026-08-21)


### Miscellaneous

* **sdk:** Synchronize sdk versions

## [2.20.0](https://github.com/sanity-io/sdk/compare/sdk-v2.19.0...sdk-v2.20.0) (2026-08-20)


### Features

* **core:** add commenting store and write actions ([#1085](https://github.com/sanity-io/sdk/issues/1085)) ([f5d05aa](https://github.com/sanity-io/sdk/commit/f5d05aaaa0b8c7034e5ca4f5ed0a912d81675fd4))
* **react:** add comment hooks ([#1087](https://github.com/sanity-io/sdk/issues/1087)) ([2507e0a](https://github.com/sanity-io/sdk/commit/2507e0a4303400a0fa866598e3d8e2b449b10363))


### Bug Fixes

* **core:** retry transient dataset ACL fetch failures ([#1084](https://github.com/sanity-io/sdk/issues/1084)) ([03a015f](https://github.com/sanity-io/sdk/commit/03a015f5890fc859f579b1bdd0231da850f29737))
* **core:** don't stop saving after an edit with emoji or accented text ([#1104](https://github.com/sanity-io/sdk/issues/1104)) ([3134f73](https://github.com/sanity-io/sdk/commit/3134f735e0285a4d86afeda448198c8f34dba902))
* **core:** unregister subscription ids when reverting outgoing transactions ([#1076](https://github.com/sanity-io/sdk/issues/1076)) ([8c9a2b7](https://github.com/sanity-io/sdk/commit/8c9a2b75f97318a0991278e46a20ab4d9e9552a2))
* **deps:** update dependency @sanity/client to ^7.24.0 ([#1064](https://github.com/sanity-io/sdk/issues/1064)) ([a2ced1b](https://github.com/sanity-io/sdk/commit/a2ced1b39f1f14180b2c67f491241a21dc11d9db))

## [2.19.0](https://github.com/sanity-io/sdk/compare/sdk-v2.18.0...sdk-v2.19.0) (2026-08-03)


### Features

* **core:** report presence at document, field, and cursor level ([#1080](https://github.com/sanity-io/sdk/issues/1080)) ([7baa7c9](https://github.com/sanity-io/sdk/commit/7baa7c95b055c59366180b746c5ddbf8cee62c01))
* **react:** add presence reporting and per-document presence hooks ([#1081](https://github.com/sanity-io/sdk/issues/1081)) ([d2345ff](https://github.com/sanity-io/sdk/commit/d2345ff7ff972e72bcc22dc21b286a79355cba3c))


### Bug Fixes

* **core:** reconnect presence and expire stale sessions ([#1079](https://github.com/sanity-io/sdk/issues/1079)) ([e61cd15](https://github.com/sanity-io/sdk/commit/e61cd15a0d5b75fcf2735a1964ce29de9b3fc5a0))

## [2.18.0](https://github.com/sanity-io/sdk/compare/sdk-v2.17.0...sdk-v2.18.0) (2026-07-20)


### Features

* **core:** harden the shared listener for reconnects and multi-document transactions ([#1058](https://github.com/sanity-io/sdk/issues/1058)) ([7e1e77e](https://github.com/sanity-io/sdk/commit/7e1e77e5cd4218331bd1c6ddf8c266f013c1a711))


### Bug Fixes

* **core:** converge local to server truth on idle fast-forward ([#1057](https://github.com/sanity-io/sdk/issues/1057)) ([d905c7b](https://github.com/sanity-io/sdk/commit/d905c7bbed92635a40edb340f86126c83f044e13))
* **core:** do not send credentials on dataset ACL request ([#1050](https://github.com/sanity-io/sdk/issues/1050)) ([93cf3e9](https://github.com/sanity-io/sdk/commit/93cf3e98426ae475524d7932660805226722643e))
* **core:** preserve inc/dec operational intent through the snapshot diff ([#1056](https://github.com/sanity-io/sdk/issues/1056)) ([1ddee6d](https://github.com/sanity-io/sdk/commit/1ddee6da5c491c993daa4d841615a42793507523))
* **core:** stop fabricating array items for unresolvable keyed set paths ([#1059](https://github.com/sanity-io/sdk/issues/1059)) ([a9cb04f](https://github.com/sanity-io/sdk/commit/a9cb04f28940ab5bda4f75c512c6476853ca711e))

## [2.17.0](https://github.com/sanity-io/sdk/compare/sdk-v2.16.0...sdk-v2.17.0) (2026-07-16)


### Features

* **core:** add operational patch channel for concurrent document edits ([#1046](https://github.com/sanity-io/sdk/issues/1046)) ([0721ee7](https://github.com/sanity-io/sdk/commit/0721ee7640e0c255c95ce19270e0d69441a1f088))

## [2.16.0](https://github.com/sanity-io/sdk/compare/sdk-v2.15.0...sdk-v2.16.0) (2026-07-14)


### Bug Fixes

* **core:** recover queries after fetch, live-connection, and suspense errors ([#1015](https://github.com/sanity-io/sdk/issues/1015)) ([10dd5b8](https://github.com/sanity-io/sdk/commit/10dd5b8b2e24decb3a8741a1290f2bb1270c2faf))
* **deps:** update dependency typescript to v6 ([#1014](https://github.com/sanity-io/sdk/issues/1014)) ([c2ddae4](https://github.com/sanity-io/sdk/commit/c2ddae48366d68d61fb667988b00199807491090))
* **react:** ensure explicit "default" resource is used ([#1029](https://github.com/sanity-io/sdk/issues/1029)) ([dd72e52](https://github.com/sanity-io/sdk/commit/dd72e522c0fec86b1ae19394020e9ea97b48965b))
* **releases:** handle missing metadata ([#998](https://github.com/sanity-io/sdk/issues/998)) ([0864bed](https://github.com/sanity-io/sdk/commit/0864bed6f7111d9c7391f37b7eff809899d4a9b7))
* **releases:** include all versions when listening to documents ([#1020](https://github.com/sanity-io/sdk/issues/1020)) ([074c621](https://github.com/sanity-io/sdk/commit/074c621088b7df771671f56ab5a217635af34abf))
* stop retrying live events connections rejected with a 4xx ([#1035](https://github.com/sanity-io/sdk/issues/1035)) ([e267db7](https://github.com/sanity-io/sdk/commit/e267db7c6a9fe057b00370a0404e5f0e2c8756aa))

## [2.15.0](https://github.com/sanity-io/sdk/compare/sdk-v2.14.1...sdk-v2.15.0) (2026-06-23)


### Miscellaneous

* **sdk:** Synchronize sdk versions

## [2.14.1](https://github.com/sanity-io/sdk/compare/sdk-v2.14.0...sdk-v2.14.1) (2026-06-15)


### Bug Fixes

* **deps:** update dependency @sanity/mutate to ^0.18.1 ([#973](https://github.com/sanity-io/sdk/issues/973)) ([0ecfed0](https://github.com/sanity-io/sdk/commit/0ecfed0b2f4ac349a30167868045e02423cf2ded))

## [2.14.0](https://github.com/sanity-io/sdk/compare/sdk-v2.13.0...sdk-v2.14.0) (2026-06-11)


### Features

* add logging to authentication flows ([#727](https://github.com/sanity-io/sdk/issues/727)) ([73b1269](https://github.com/sanity-io/sdk/commit/73b1269691845eda42bb17f2cebccf50ece9e837))

## [2.13.0](https://github.com/sanity-io/sdk/compare/sdk-v2.12.0...sdk-v2.13.0) (2026-06-10)


### Bug Fixes

* **core:** ignore unknown grants in createGrantsLookup ([#934](https://github.com/sanity-io/sdk/issues/934)) ([75b79cf](https://github.com/sanity-io/sdk/commit/75b79cfc11340725bf2e17894e431b83d9777d06))
* **deps:** update dependency @sanity/mutate to ^0.17.1 ([#900](https://github.com/sanity-io/sdk/issues/900)) ([fbad3ad](https://github.com/sanity-io/sdk/commit/fbad3ad52ba1c9d9f0aaae32866ad6afd19853d6))
* **document:** allow correct editing for non-dataset docs ([#933](https://github.com/sanity-io/sdk/issues/933)) ([ec440e1](https://github.com/sanity-io/sdk/commit/ec440e1785e70bc8bf9e25834c86753fdb1e155a))
* **document:** pass identity to local acl evaluations ([#932](https://github.com/sanity-io/sdk/issues/932)) ([52767c8](https://github.com/sanity-io/sdk/commit/52767c8628e12dd4a5f2689ae1596658a6e8b1ab))
* **document:** return warm listener on a document store retry ([#925](https://github.com/sanity-io/sdk/issues/925)) ([b7c8252](https://github.com/sanity-io/sdk/commit/b7c82529f62d8e6a7dfefd338e31f4c74bfd7e29))

## [2.12.0](https://github.com/sanity-io/sdk/compare/sdk-v2.11.1...sdk-v2.12.0) (2026-05-21)


### Features

* **core:** add release actions to document store ([#898](https://github.com/sanity-io/sdk/issues/898)) ([44c22d7](https://github.com/sanity-io/sdk/commit/44c22d73821f56229e516724662667c53c66fd42))
* **core:** enable production telemetry on Sanity-controlled domains ([#905](https://github.com/sanity-io/sdk/issues/905)) ([a160523](https://github.com/sanity-io/sdk/commit/a160523f7e3ff7094cb03ce14a06deaedcc892c3))
* **releases:** add useAllReleases hook ([#899](https://github.com/sanity-io/sdk/issues/899)) ([57e78a5](https://github.com/sanity-io/sdk/commit/57e78a583040dbdb3936dd144817cc0feb657709))


### Bug Fixes

* **deps:** Update sanity monorepo ([#901](https://github.com/sanity-io/sdk/issues/901)) ([31e95f0](https://github.com/sanity-io/sdk/commit/31e95f028efa3223578fcac7a50e3c85a897b3d2))

## [2.11.1](https://github.com/sanity-io/sdk/compare/sdk-v2.11.0...sdk-v2.11.1) (2026-05-12)


### Bug Fixes

* **auth:** keep subscription alive after /users/me fetch error ([#894](https://github.com/sanity-io/sdk/issues/894)) ([134e9e8](https://github.com/sanity-io/sdk/commit/134e9e848c365110b25b86246dab30fce86911ea))
* **deps:** update dependency @sanity/bifur-client to v1 ([#873](https://github.com/sanity-io/sdk/issues/873)) ([2dda973](https://github.com/sanity-io/sdk/commit/2dda97336bd4efc26928095e99b351a924ca7ccd))
* **deps:** update dependency @sanity/image-url to ^2.1.1 ([#880](https://github.com/sanity-io/sdk/issues/880)) ([b478cae](https://github.com/sanity-io/sdk/commit/b478cae97fb01aab171230fa5841de881705ff2e))
* **deps:** update dependency zustand to ^5.0.13 ([#879](https://github.com/sanity-io/sdk/issues/879)) ([5344f3c](https://github.com/sanity-io/sdk/commit/5344f3cabe82a96265a59ae407d8581eaad9c7c2))
* **deps:** Update sanity monorepo ([#881](https://github.com/sanity-io/sdk/issues/881)) ([639061d](https://github.com/sanity-io/sdk/commit/639061de13401fd49baf75c2c6eb1f4838a8afdc))
* **dev-deps:** update dependency @sanity/comlink to v4 ([#875](https://github.com/sanity-io/sdk/issues/875)) ([e1dc041](https://github.com/sanity-io/sdk/commit/e1dc041acbfaf6d49ff1da4049ea3b4782b50edf))

## [2.11.0](https://github.com/sanity-io/sdk/compare/sdk-v2.10.0...sdk-v2.11.0) (2026-05-07)


### Features

* add organization stores to the sdk ([#866](https://github.com/sanity-io/sdk/issues/866)) ([1d642f0](https://github.com/sanity-io/sdk/commit/1d642f09bebb483d944956038179867a6c98ed0c))
* **core:** add other param options to projectsStore ([#865](https://github.com/sanity-io/sdk/issues/865)) ([12cd510](https://github.com/sanity-io/sdk/commit/12cd510983a1abd0690e4760e12fa127f764023c))
* use single sanity instance ([#828](https://github.com/sanity-io/sdk/issues/828)) ([ec047a7](https://github.com/sanity-io/sdk/commit/ec047a7a20c2d6623afc4c58b36dfa07767f8f88))


### Bug Fixes

* **core:** use tag instead of requestTagPrefix on project calls ([#868](https://github.com/sanity-io/sdk/issues/868)) ([b4b559f](https://github.com/sanity-io/sdk/commit/b4b559f6ee20bcb769891944384cecf3cb97d0d8))
* **deps:** update dependency groq-js to ^1.30.1 ([#848](https://github.com/sanity-io/sdk/issues/848)) ([60090da](https://github.com/sanity-io/sdk/commit/60090da6d7258694394c49398f1f8d027062c100))
* **telemetry:** use URL as primary dev-mode signal in browser ([#864](https://github.com/sanity-io/sdk/issues/864)) ([47ed6dd](https://github.com/sanity-io/sdk/commit/47ed6ddc8b520605a52f8c925df94568c371cd3b))

## [2.10.0](https://github.com/sanity-io/sdk/compare/sdk-v2.9.0...sdk-v2.10.0) (2026-05-01)


### Features

* handle chunk-load errors with automatic reload ([#819](https://github.com/sanity-io/sdk/issues/819)) ([5f95741](https://github.com/sanity-io/sdk/commit/5f95741522664c2de0aabf4f7aaf4034755d7a2f))


### Bug Fixes

* **deps:** update dependency @sanity/client to ^7.22.0 ([#818](https://github.com/sanity-io/sdk/issues/818)) ([aefe0f1](https://github.com/sanity-io/sdk/commit/aefe0f1aae21f861b4f107df6589208183f53fde))
* **deps:** update dependency @sanity/comlink to ^3.1.1 ([#830](https://github.com/sanity-io/sdk/issues/830)) ([fe30d56](https://github.com/sanity-io/sdk/commit/fe30d56170a6850fa3b714eaba796f5f29ddf2a2))
* **deps:** update dependency @sanity/message-protocol to ^0.23.0 ([#833](https://github.com/sanity-io/sdk/issues/833)) ([a7f95a4](https://github.com/sanity-io/sdk/commit/a7f95a4842b7929309415470d11c0f13f5e69cf9))
* **deps:** update dependency @sanity/telemetry to ^1.1.0 ([#822](https://github.com/sanity-io/sdk/issues/822)) ([168ae3e](https://github.com/sanity-io/sdk/commit/168ae3ead13a2ab4abacad0ea7082b66e0b8c960))
* **deps:** update dependency zustand to ^5.0.12 ([#832](https://github.com/sanity-io/sdk/issues/832)) ([9b8c2de](https://github.com/sanity-io/sdk/commit/9b8c2de1b2806b575bde99901430791f8538d1ba))

## [2.9.0](https://github.com/sanity-io/sdk/compare/sdk-v2.8.0...sdk-v2.9.0) (2026-04-20)


### Features

* **core:** add dev-mode telemetry with consent-gated event tracking ([#792](https://github.com/sanity-io/sdk/issues/792)) ([26a61e7](https://github.com/sanity-io/sdk/commit/26a61e717d75e948db6d14deea31fe3111ec476f))
* **core:** respect __SANITY_STAGING__ global variable if present for apiHost ([#793](https://github.com/sanity-io/sdk/issues/793)) ([643eb2d](https://github.com/sanity-io/sdk/commit/643eb2d62450c0ae6d1f0c3710d92cd48d8d5ab0))
* **document:** update document store to accept sources ([#730](https://github.com/sanity-io/sdk/issues/730)) ([b7b727b](https://github.com/sanity-io/sdk/commit/b7b727b9cfc70d0c1e0486121ce8a55e33cbfd40))
* **preview:** update preview to use perspective and source ([#731](https://github.com/sanity-io/sdk/issues/731)) ([9702f45](https://github.com/sanity-io/sdk/commit/9702f45fa11f368593fe741872b5bc4ae501183f))
* **releases:** update releases store to use sources ([#733](https://github.com/sanity-io/sdk/issues/733)) ([3912987](https://github.com/sanity-io/sdk/commit/3912987efd153bc0939b6a89b9639374cfef211b))


### Bug Fixes

* **auth:** handle Studio cookie auth when token source emits null ([#743](https://github.com/sanity-io/sdk/issues/743)) ([6323543](https://github.com/sanity-io/sdk/commit/632354343e4fa3c7f0d63ed26953532b80889812))
* **core:** correctly handle state changes during onSubscribe in createStateSourceAction ([#643](https://github.com/sanity-io/sdk/issues/643)) ([48ece2c](https://github.com/sanity-io/sdk/commit/48ece2ce15515c7da04c90831487c5227945854f))
* **core:** initialize lastTokenRefresh for stamped tokens to prevent unnecessary refreshes ([#759](https://github.com/sanity-io/sdk/issues/759)) ([72ef247](https://github.com/sanity-io/sdk/commit/72ef247b50abaa686597bddbbdb2181d16ca4463))
* **core:** prevent cleanup timers from keeping Node.js process alive ([#772](https://github.com/sanity-io/sdk/issues/772)) ([c9e250e](https://github.com/sanity-io/sdk/commit/c9e250e882b84a9ba8cbf3501948341a0bc305d2))
* **core:** standardize request tags across all SDK API calls ([#790](https://github.com/sanity-io/sdk/issues/790)) ([#799](https://github.com/sanity-io/sdk/issues/799)) ([07fd5cd](https://github.com/sanity-io/sdk/commit/07fd5cdbb13eb74feab0d51ce671055fc4bef306))
* **core:** use mutations endpoint for liveEdit documents ([#794](https://github.com/sanity-io/sdk/issues/794)) ([dfea5a5](https://github.com/sanity-io/sdk/commit/dfea5a59f1f4c3c7f019bb55166bc186cb168ad1))
* **document:** ensure document store works for version and source ([#754](https://github.com/sanity-io/sdk/issues/754)) ([#802](https://github.com/sanity-io/sdk/issues/802)) ([a8db072](https://github.com/sanity-io/sdk/commit/a8db072d811d44e1c2f92850c12d93bc9e1db135))
* **test:** remove default resource param from core ([#777](https://github.com/sanity-io/sdk/issues/777)) ([f4835fd](https://github.com/sanity-io/sdk/commit/f4835fd7f7087c93c8edc1bd371f147e18ddb291))

## [2.8.0](https://github.com/sanity-io/sdk/compare/sdk-v2.7.0...sdk-v2.8.0) (2026-02-19)

### Miscellaneous

- **sdk:** Synchronize sdk versions

## [2.7.0](https://github.com/sanity-io/sdk/compare/sdk-v2.6.0...sdk-v2.7.0) (2026-02-12)

### Features

- **auth:** add SDKStudioContext and workspace-based auth for zero-config Studio integration ([#738](https://github.com/sanity-io/sdk/issues/738)) ([ec89adc](https://github.com/sanity-io/sdk/commit/ec89adcb1c849fac684e2511cbee42066811934d))
- **core:** add action binder for source and perspective ([#724](https://github.com/sanity-io/sdk/issues/724)) ([53c193e](https://github.com/sanity-io/sdk/commit/53c193e85639361e39af3364de314172ca823e9c))
- **projection:** update projection store to use source and perspective ([#723](https://github.com/sanity-io/sdk/issues/723)) ([332f741](https://github.com/sanity-io/sdk/commit/332f7412981be5fd214d1d96088b95ae76b0e002))

### Bug Fixes

- **auth:** harden fallback auth with Array.isArray guards and cookie auth timeout ([#739](https://github.com/sanity-io/sdk/issues/739)) ([91175d7](https://github.com/sanity-io/sdk/commit/91175d7b7b090e2d1a53efbbc58b4786356ecf99))
- **deps:** update dependency @sanity/client ([#717](https://github.com/sanity-io/sdk/issues/717)) ([24fb157](https://github.com/sanity-io/sdk/commit/24fb157a0fbc97a625a7c7ad3045e502ec818af1))
- prevent sourceName from reaching sdk core ([#720](https://github.com/sanity-io/sdk/issues/720)) ([b8cf408](https://github.com/sanity-io/sdk/commit/b8cf4080d63b7d933cae630d1118d3ca4b127e07))
- **query:** use store key to determine client for live events ([#721](https://github.com/sanity-io/sdk/issues/721)) ([4d4e690](https://github.com/sanity-io/sdk/commit/4d4e69002e6b35fb8060a94c2ec46b863326945c))

### Documentation

- update SDK documentation for Studio integration ([#741](https://github.com/sanity-io/sdk/issues/741)) ([18d1adc](https://github.com/sanity-io/sdk/commit/18d1adcfefc2e315d0ac262fa913bc03fcaaa4a8))

## [2.6.0](https://github.com/sanity-io/sdk/compare/sdk-v2.5.0...sdk-v2.6.0) (2026-01-22)

### Features

- **logging:** enhance createSanityInstance with logging capabilities ([#707](https://github.com/sanity-io/sdk/issues/707)) ([1af2df0](https://github.com/sanity-io/sdk/commit/1af2df095ea93d8c81c420f8a864d061d1d8914d))
- **logging:** introduce logging configuration and infrastructure ([#672](https://github.com/sanity-io/sdk/issues/672)) ([925aed0](https://github.com/sanity-io/sdk/commit/925aed0c890ebf1a0d4aced9921d1dee715012df))

### Bug Fixes

- **deps:** Update sanity monorepo to v5 (major) ([#715](https://github.com/sanity-io/sdk/issues/715)) ([204bae1](https://github.com/sanity-io/sdk/commit/204bae1c03987fb9780c7151a45737ac3babc8a2))

## [2.5.0](https://github.com/sanity-io/sdk/compare/sdk-v2.4.0...sdk-v2.5.0) (2025-12-31)

### Features

- add useAgentResourceContext hook ([#690](https://github.com/sanity-io/sdk/issues/690)) ([ffe4e88](https://github.com/sanity-io/sdk/commit/ffe4e88a92ba45d251cd5fc94211ab2b2ab52dc0))
- implement liveEdit document handling ([#678](https://github.com/sanity-io/sdk/issues/678)) ([e3c8050](https://github.com/sanity-io/sdk/commit/e3c8050163fc060a045fd152eab4caa07b2b4f14))
- make applyDocumentActions more similar to the rest ([#630](https://github.com/sanity-io/sdk/issues/630)) ([440ce84](https://github.com/sanity-io/sdk/commit/440ce84959712e30501ecc9d119d89436c5396ec))
- support using the same instance for different datasets ([#632](https://github.com/sanity-io/sdk/issues/632)) ([1e22eed](https://github.com/sanity-io/sdk/commit/1e22eed070def852aa9c305379299f647bab03f1))

## [2.4.0](https://github.com/sanity-io/sdk/compare/sdk-v2.3.1...sdk-v2.4.0) (2025-12-15)

### Features

- add agent actions ([#654](https://github.com/sanity-io/sdk/issues/654)) ([cb70f89](https://github.com/sanity-io/sdk/commit/cb70f89ebc3ffb90b36d04a959341643860c9fb6))
- add canvas as a source for useQuery and useDispatchIntent ([#665](https://github.com/sanity-io/sdk/issues/665)) ([60de2d1](https://github.com/sanity-io/sdk/commit/60de2d1767558ca7ba88bc59b6b84f8b4a0a3658))
- **document:** add support for initial values in document creation actions ([#676](https://github.com/sanity-io/sdk/issues/676)) ([6329f69](https://github.com/sanity-io/sdk/commit/6329f69dacc0437a83799585a9f2062be16f47b0))
- Introduce "source" concept ([#626](https://github.com/sanity-io/sdk/issues/626)) ([92340b9](https://github.com/sanity-io/sdk/commit/92340b9e02c12023f1096cce153065dd02da5b29))

### Bug Fixes

- **client:** improve error handling for missing or invalid options in getClient and useClient ([#677](https://github.com/sanity-io/sdk/issues/677)) ([61eaf6b](https://github.com/sanity-io/sdk/commit/61eaf6bb4adeb6df3f13524091ee4fc915192c37))
- handle projectUserNotFoundErrors and display the error message ([#651](https://github.com/sanity-io/sdk/issues/651)) ([1668657](https://github.com/sanity-io/sdk/commit/1668657109833971aacde582c32fbacd6f1f7085))

## [2.3.1](https://github.com/sanity-io/sdk/compare/sdk-v2.3.0...sdk-v2.3.1) (2025-10-17)

### Bug Fixes

- auth race condition when using the SDK in the Studio structure ([#646](https://github.com/sanity-io/sdk/issues/646)) ([a5d0875](https://github.com/sanity-io/sdk/commit/a5d08752cf24661afdedb8470a3cae11a2e11945))

## [2.3.0](https://github.com/sanity-io/sdk/compare/sdk-v2.2.0...sdk-v2.3.0) (2025-10-15)

### Features

- present a link to add CORS Manage setting when a CORS error occurs ([#625](https://github.com/sanity-io/sdk/issues/625)) ([7610ec2](https://github.com/sanity-io/sdk/commit/7610ec255c87dc95f27653c8064f63f0b7100f4b))
- upgrade groq-js with support for synchronous evaluation ([#637](https://github.com/sanity-io/sdk/issues/637)) ([60996a7](https://github.com/sanity-io/sdk/commit/60996a7c61695ced7c0d37f3c3ee6eff5d772f63))

### Bug Fixes

- **auth:** do not clear the entire hash during login, only a token value ([#648](https://github.com/sanity-io/sdk/issues/648)) ([5267e18](https://github.com/sanity-io/sdk/commit/5267e1895a5cfcf7e359e328bf23f53c7f5d4d87))
- **core:** change ValidProjection to string type ([#627](https://github.com/sanity-io/sdk/issues/627)) ([2079b36](https://github.com/sanity-io/sdk/commit/2079b36572be0ac15a77a02369048cb077520b45))
- **deps:** update dependency @sanity/client to ^7.12.0 ([#649](https://github.com/sanity-io/sdk/issues/649)) ([eec856f](https://github.com/sanity-io/sdk/commit/eec856f84c1621785e4f5244c29714a7e05298c3))
- styling for error messaging ([#647](https://github.com/sanity-io/sdk/issues/647)) ([3bf96f2](https://github.com/sanity-io/sdk/commit/3bf96f23c9dbb580707c3071ec5045f9d20c66b4))

## [2.2.0](https://github.com/sanity-io/sdk/compare/sdk-v2.1.2...sdk-v2.2.0) (2025-09-03)

### Features

- **projects:** add organizationId and includeMembers parameters to useProjects hook ([#607](https://github.com/sanity-io/sdk/issues/607)) ([df4f69c](https://github.com/sanity-io/sdk/commit/df4f69cc62d59cf159d4ab8811f994ba84e712d7))

### Bug Fixes

- **core:** add perspective to cache key to avoid collisions ([#609](https://github.com/sanity-io/sdk/issues/609)) ([c68f9b7](https://github.com/sanity-io/sdk/commit/c68f9b79f2b8f2fc4f8ab93385b5bf709b8fd254))
- **deps:** update dependency @sanity/client to v7.10.0 ([#605](https://github.com/sanity-io/sdk/issues/605)) ([6ef5b6c](https://github.com/sanity-io/sdk/commit/6ef5b6c711d48f8a922c132e2d77442acebb61d7))

## [2.1.2](https://github.com/sanity-io/sdk/compare/sdk-v2.1.1...sdk-v2.1.2) (2025-08-05)

### Bug Fixes

- fixes request tags ([#593](https://github.com/sanity-io/sdk/issues/593)) ([5fbd500](https://github.com/sanity-io/sdk/commit/5fbd50043976aaea047ddac262a297e93d3b9c56))

## [2.1.1](https://github.com/sanity-io/sdk/compare/sdk-v2.1.0...sdk-v2.1.1) (2025-07-24)

### Features

- add bifur dependency and presence events ([#577](https://github.com/sanity-io/sdk/issues/577)) ([2bd70c1](https://github.com/sanity-io/sdk/commit/2bd70c1e70fb25b3d5665729c0d3e20b04fbaea8))
- **auth:** check for stamped token expiration after browser idle ([#575](https://github.com/sanity-io/sdk/issues/575)) ([ba4cc58](https://github.com/sanity-io/sdk/commit/ba4cc58bf81a0cb81e34a0b4c6e30561e7199aae))
- **core:** add defineIntent ([#585](https://github.com/sanity-io/sdk/issues/585)) ([214e0fd](https://github.com/sanity-io/sdk/commit/214e0fdbe1e9fe88f33888d48857f9c1f6918caa))
- **core:** allow a userId option for the user store ([#580](https://github.com/sanity-io/sdk/issues/580)) ([210d48e](https://github.com/sanity-io/sdk/commit/210d48eca72c846b47923e551295f3a18d1174fd))
- **presence:** add user presence events ([#583](https://github.com/sanity-io/sdk/issues/583)) ([9ed405c](https://github.com/sanity-io/sdk/commit/9ed405c8d2d551d53d4e72b79b159d9496407fc3))

### Bug Fixes

- use `rolldown` to generate dts ([#582](https://github.com/sanity-io/sdk/issues/582)) ([be0211b](https://github.com/sanity-io/sdk/commit/be0211b52a66d6479693c44c6763b3f8cae7d0ab))

## [2.1.0](https://github.com/sanity-io/sdk/compare/sdk-v2.0.2...sdk-v2.1.0) (2025-06-30)

### Features

- **core:** full JSONMatch support w/ path helpers ([#573](https://github.com/sanity-io/sdk/issues/573)) ([5d5f569](https://github.com/sanity-io/sdk/commit/5d5f56987e96fcc9b06d7ee779bb6d0db68ec449))

### Miscellaneous

- release 2.1.0 ([bbc53ee](https://github.com/sanity-io/sdk/commit/bbc53ee9bf9707d82a89657f35a2114a3245cadf))

## [2.0.2](https://github.com/sanity-io/sdk/compare/sdk-v2.0.1...sdk-v2.0.2) (2025-06-27)

### Miscellaneous

- **sdk:** Synchronize sdk versions

## [2.0.1](https://github.com/sanity-io/sdk/compare/sdk-v2.0.0...sdk-v2.0.1) (2025-06-20)

### Features

- add new token fetching via comlink ([#475](https://github.com/sanity-io/sdk/issues/475)) ([f646d53](https://github.com/sanity-io/sdk/commit/f646d5309deabec57ebb9bc561ed1849987db5b7))

### Bug Fixes

- **core:** consider negative indexes for inserts ([#555](https://github.com/sanity-io/sdk/issues/555)) ([7a0e07a](https://github.com/sanity-io/sdk/commit/7a0e07a922b2303ffc2476d9a6712a32ded14abd))
- **core:** correct element removal order in `unset`s ([#556](https://github.com/sanity-io/sdk/issues/556)) ([7978b17](https://github.com/sanity-io/sdk/commit/7978b1709ca36334b73cb71eb898649424ebcfbf))
- **core:** correct keyed segment path representation and insert operation behavior ([#552](https://github.com/sanity-io/sdk/issues/552)) ([d8a7968](https://github.com/sanity-io/sdk/commit/d8a7968eb8544aea5280e87c524614213c406af4))
- **core:** prevent race condition in document store ([#551](https://github.com/sanity-io/sdk/issues/551)) ([d88dc29](https://github.com/sanity-io/sdk/commit/d88dc29b30562b791e3288d4d2a373919b7f6134))

### Documentation

- update readme logos ([#549](https://github.com/sanity-io/sdk/issues/549)) ([857f8ee](https://github.com/sanity-io/sdk/commit/857f8eec2811f411e7ff21668ef12853730c4368))

## [2.0.0](https://github.com/sanity-io/sdk/compare/sdk-v1.0.0...sdk-v2.0.0) (2025-05-23)

### ⚠ BREAKING CHANGES

- change `status` to `_status` in projection and preview ([#527](https://github.com/sanity-io/sdk/issues/527))

### Bug Fixes

- change `status` to `_status` in projection and preview ([#527](https://github.com/sanity-io/sdk/issues/527)) ([79f6df6](https://github.com/sanity-io/sdk/commit/79f6df6fcf5479bb144447c246e093551ed8c865))
- **core:** align release order with studio release order ([#534](https://github.com/sanity-io/sdk/issues/534)) ([afd4b2c](https://github.com/sanity-io/sdk/commit/afd4b2cd9242763403d30796afd8ad73a45dd075))
- **deps:** update dependency @sanity/client to ^7.2.1 ([#526](https://github.com/sanity-io/sdk/issues/526)) ([34b4f26](https://github.com/sanity-io/sdk/commit/34b4f260c1d639414908dd2f1dd8f375e7d1b73e))
- **deps:** update dependency @sanity/comlink to ^3.0.3 ([#525](https://github.com/sanity-io/sdk/issues/525)) ([e0599ea](https://github.com/sanity-io/sdk/commit/e0599ea7965555b16a4ae4e9b45a91a91ae94b13))
- **deps:** update dependency @sanity/comlink to ^3.0.4 ([#542](https://github.com/sanity-io/sdk/issues/542)) ([7365c97](https://github.com/sanity-io/sdk/commit/7365c97f2100367cbdc9eaa7adebdeee9f596733))

### Miscellaneous

- release 2.0.0 ([#544](https://github.com/sanity-io/sdk/issues/544)) ([048cb50](https://github.com/sanity-io/sdk/commit/048cb503ea2e7852c984c376e48ff74d2a7023be))

## [1.0.0](https://github.com/sanity-io/sdk/compare/sdk-v1.0.0...sdk-v1.0.0) (2025-05-07)

### Miscellaneous

- release 1.0.0 ([#517](https://github.com/sanity-io/sdk/issues/517)) ([52c00a1](https://github.com/sanity-io/sdk/commit/52c00a1eb99a6a34681bba363207ebcf4a9b5371))

## [0.0.3](https://github.com/sanity-io/sdk/compare/sdk-v0.0.2...sdk-v0.0.3) (2025-05-07)

### ⚠ BREAKING CHANGES

- bump versions ([#516](https://github.com/sanity-io/sdk/issues/516))

### Bug Fixes

- bump versions ([#516](https://github.com/sanity-io/sdk/issues/516)) ([3601ade](https://github.com/sanity-io/sdk/commit/3601adeebe986af4102f639500a754d585694d9e))
- **core:** use raw perspective for functions that coalesce drafts and published ([#503](https://github.com/sanity-io/sdk/issues/503)) ([0bf6c57](https://github.com/sanity-io/sdk/commit/0bf6c577183fd0796fa9c00347af258cbb9b607c))

### Documentation

- update package readmes ([#513](https://github.com/sanity-io/sdk/issues/513)) ([aa79bc7](https://github.com/sanity-io/sdk/commit/aa79bc74e904cfcac119be415d871fc71fe17277))

## [0.0.2](https://github.com/sanity-io/sdk/compare/sdk-v0.0.1...sdk-v0.0.2) (2025-05-06)

### ⚠ BREAKING CHANGES

- make all comlink hooks suspend ([#504](https://github.com/sanity-io/sdk/issues/504))

### Features

- make all comlink hooks suspend ([#504](https://github.com/sanity-io/sdk/issues/504)) ([d49bf0e](https://github.com/sanity-io/sdk/commit/d49bf0e4be9268d68dbec186ed3ba6afc075bedb))

### Bug Fixes

- **core:** bump default api versions ([#507](https://github.com/sanity-io/sdk/issues/507)) ([dc4f6f6](https://github.com/sanity-io/sdk/commit/dc4f6f67a1c86e0a30cb69ebc23c11ca06ff4ac2))
- **deps:** update dependency zustand to ^5.0.4 ([#500](https://github.com/sanity-io/sdk/issues/500)) ([0847430](https://github.com/sanity-io/sdk/commit/0847430c57d170ccbecd853f0e9621ccc74664d7))

## [0.0.1](https://github.com/sanity-io/sdk/compare/sdk-v0.0.0...sdk-v0.0.1) (2025-05-02)

### Bug Fixes

- **docs:** remove custom docs entrypoint names ([#498](https://github.com/sanity-io/sdk/issues/498)) ([4499e85](https://github.com/sanity-io/sdk/commit/4499e85a3a30a5086bceb164c19cb18c71376471))

## 0.0.0 (2025-05-02)

### Features

- allow ~experimental_resource client option ([08b4582](https://github.com/sanity-io/sdk/commit/08b4582840ddbd39e1343b07704dfb758a4e988d))

### Bug Fixes

- **deps:** update dependency @sanity/message-protocol to ^0.12.0 ([#484](https://github.com/sanity-io/sdk/issues/484)) ([f3beb42](https://github.com/sanity-io/sdk/commit/f3beb42ddad7ad9bf7826783602d57be006c15ee))

### Miscellaneous

- release 0.0.0 ([08c9acc](https://github.com/sanity-io/sdk/commit/08c9acc0a34954cd611a53753fac2b788b61da9b))

## [0.0.0-alpha.31](https://github.com/sanity-io/sdk/compare/sdk-v0.0.0-alpha.30...sdk-v0.0.0-alpha.31) (2025-05-01)

### Bug Fixes

- **deps:** update dependency @sanity/comlink to ^3.0.2 ([#482](https://github.com/sanity-io/sdk/issues/482)) ([f9b3eca](https://github.com/sanity-io/sdk/commit/f9b3eca4a0a21a456ebda46b42b836efd9f7718f))

## [0.0.0-alpha.30](https://github.com/sanity-io/sdk/compare/sdk-v0.0.0-alpha.29...sdk-v0.0.0-alpha.30) (2025-05-01)

### ⚠ BREAKING CHANGES

- fetch favorites from dashboard ([#437](https://github.com/sanity-io/sdk/issues/437))

### Features

- add releases store ([#420](https://github.com/sanity-io/sdk/issues/420)) ([b5a376c](https://github.com/sanity-io/sdk/commit/b5a376c86e700031fe1700fb55b7f0d1236aaea3))
- **auth:** add studio mode ([#429](https://github.com/sanity-io/sdk/issues/429)) ([cef0f72](https://github.com/sanity-io/sdk/commit/cef0f7229d519709b4f069b982110c32a4d23217))
- fetch favorites from dashboard ([#437](https://github.com/sanity-io/sdk/issues/437)) ([1a8ecb8](https://github.com/sanity-io/sdk/commit/1a8ecb89217b05c6ed90699c7ee162592cedb896))
- integrate typegen ([#452](https://github.com/sanity-io/sdk/issues/452)) ([8416864](https://github.com/sanity-io/sdk/commit/8416864533f0f14851e8e71c15be4a1596711b52))
- verify projects match current org for dashboard apps ([#464](https://github.com/sanity-io/sdk/issues/464)) ([52c8c76](https://github.com/sanity-io/sdk/commit/52c8c7668f09b119d6ca618381e1a44d134612a3))

### Bug Fixes

- **deps:** update dependency @sanity/client to ^6.29.1 ([#466](https://github.com/sanity-io/sdk/issues/466)) ([f25ba2b](https://github.com/sanity-io/sdk/commit/f25ba2b2aa32e3c010a6adf5658367c6fa3e149e))
- **deps:** update dependency @sanity/client to v7 ([#478](https://github.com/sanity-io/sdk/issues/478)) ([e5ed504](https://github.com/sanity-io/sdk/commit/e5ed5047c84c3864cdbebd2c158184d57dfdaff9))

### Documentation

- cleanup for Apr 30 ([#479](https://github.com/sanity-io/sdk/issues/479)) ([8793c1e](https://github.com/sanity-io/sdk/commit/8793c1e0d93bc9184d9a65f6e11d35dc148e4ac5))
- update readmes ([#474](https://github.com/sanity-io/sdk/issues/474)) ([042a853](https://github.com/sanity-io/sdk/commit/042a85316c8179b8a135abbae4d66a4e467f5ee0))

## [0.0.0-alpha.29](https://github.com/sanity-io/sdk/compare/sdk-v0.0.0-alpha.28...sdk-v0.0.0-alpha.29) (2025-04-23)

### Features

- **auth:** check for a token being passed into the url hash from the dashboard ([#451](https://github.com/sanity-io/sdk/issues/451)) ([59893e2](https://github.com/sanity-io/sdk/commit/59893e2216acdf01f5187617cd42b2bc3760a068))

### Bug Fixes

- **build:** fixes build to not include node libraries ([#456](https://github.com/sanity-io/sdk/issues/456)) ([11a8d8a](https://github.com/sanity-io/sdk/commit/11a8d8a6c35dcfd0eeba3f5ca926b5e263aa56e8))

## [0.0.0-alpha.28](https://github.com/sanity-io/sdk/compare/sdk-v0.0.0-alpha.27...sdk-v0.0.0-alpha.28) (2025-04-22)

### Bug Fixes

- **core:** refactor calculatePermissions to fix initialization error ([#443](https://github.com/sanity-io/sdk/issues/443)) ([e59d6e5](https://github.com/sanity-io/sdk/commit/e59d6e54b1da22194446ffffc747ddbf0711f134))

## [0.0.0-alpha.27](https://github.com/sanity-io/sdk/compare/sdk-v0.0.0-alpha.26...sdk-v0.0.0-alpha.27) (2025-04-22)

### Miscellaneous

- **sdk:** Synchronize sdk versions

## [0.0.0-alpha.26](https://github.com/sanity-io/sdk/compare/sdk-v0.0.0-alpha.25...sdk-v0.0.0-alpha.26) (2025-04-21)

### Features

- **auth:** don't store tokens in localstorage if running in dashboard ([#409](https://github.com/sanity-io/sdk/issues/409)) ([637f17c](https://github.com/sanity-io/sdk/commit/637f17cc3d38037a0fbc3020173ef619c24acbc1))

### Bug Fixes

- **auth:** ensure initial url does not contain an sid and improve error handling ([#418](https://github.com/sanity-io/sdk/issues/418)) ([4d76bfc](https://github.com/sanity-io/sdk/commit/4d76bfc52542896128efd7cbd6d5342f1c275cd5))
- **authentication:** use web lock to ensure only one token refresh process runs over multiple tabs ([#398](https://github.com/sanity-io/sdk/issues/398)) ([64aa9fa](https://github.com/sanity-io/sdk/commit/64aa9fa0ecd4efeda8dd6ff7277a272d7e0945a8))
- **auth:** fix bug with incorrect refreshing with newly acquired tokens ([#422](https://github.com/sanity-io/sdk/issues/422)) ([1218361](https://github.com/sanity-io/sdk/commit/121836143486c7c40d770ed5748d9c09b4911e9f))
- **core:** allow multiple projections per doc ([#403](https://github.com/sanity-io/sdk/issues/403)) ([d30c5ae](https://github.com/sanity-io/sdk/commit/d30c5ae58de5710cd6ed6bbcaa83fb02c29b7e6c))
- **deps:** update dependency @sanity/client to ^6.29.0 ([#435](https://github.com/sanity-io/sdk/issues/435)) ([c6c7b35](https://github.com/sanity-io/sdk/commit/c6c7b35f0e71c5e40747866704b7b16ebf10e4fb))
- **deps:** update dependency @sanity/types to ^3.83.0 ([#412](https://github.com/sanity-io/sdk/issues/412)) ([b40b289](https://github.com/sanity-io/sdk/commit/b40b289ea67026e7f0a0b7a2f95486e7a27a71c1))
- **deps:** update dependency rxjs to ^7.8.2 ([#427](https://github.com/sanity-io/sdk/issues/427)) ([cbbf964](https://github.com/sanity-io/sdk/commit/cbbf9645eb2b4d43746d6283e237fbdfd5068080))

### Documentation

- fix duplication/entrypoints; add SDK Core note ([#430](https://github.com/sanity-io/sdk/issues/430)) ([f1046fa](https://github.com/sanity-io/sdk/commit/f1046faec1c70d3690ddc9b4d4f92d7c433178a2))

## [0.0.0-alpha.25](https://github.com/sanity-io/sdk/compare/v0.0.0-alpha.24...v0.0.0-alpha.25) (2025-04-09)

### Features

- **core, react:** introduce createGroqSearchFilter utility for search ([#407](https://github.com/sanity-io/sdk/issues/407)) ([77766bb](https://github.com/sanity-io/sdk/commit/77766bbf3fdc7efef4cd8a24f0ca206bef3179ec))

### Bug Fixes

- **deps:** update dependency zustand to ^5.0.3 ([#404](https://github.com/sanity-io/sdk/issues/404)) ([a1ff448](https://github.com/sanity-io/sdk/commit/a1ff448d4fd5370d9d868e5da19348247fc30ddc))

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
- rename usePermissions → useDocumentPermissions ([#365](https://github.com/sanity-io/sdk/issues/365))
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

- `createStore` prototype ([#46](https://github.com/sanity-io/sdk/issues/46)) ([d3d69f8](https://github.com/sanity-io/sdk/commit/d3d69f8164ed406c77a3586a8a29987fd5aa1b2e))
- `useProjects`, `useProject`, `useDatasets` ([#235](https://github.com/sanity-io/sdk/issues/235)) ([cc95dfd](https://github.com/sanity-io/sdk/commit/cc95dfd45a82171fa7ccf05a8ca331e8de97fbee))
- add `useQuery`, `useInfiniteList`, `usePaginatedList` hooks ([1a3f4ad](https://github.com/sanity-io/sdk/commit/1a3f4ad98abf2ab68c552fea20d60639462f3aac))
- add authorization ([#52](https://github.com/sanity-io/sdk/issues/52)) ([59501f1](https://github.com/sanity-io/sdk/commit/59501f1525e271e8d724c4eb69a27f01726bb64e))
- add document list store ([#58](https://github.com/sanity-io/sdk/issues/58)) ([b66ea04](https://github.com/sanity-io/sdk/commit/b66ea04a386207704512a4b5cd1c5e77e0a48eb6))
- add hooks for AuthStore ([#91](https://github.com/sanity-io/sdk/issues/91)) ([4367719](https://github.com/sanity-io/sdk/commit/43677193fccc08fcf7074f906edf2acdfc440e1c))
- add preview store ([#62](https://github.com/sanity-io/sdk/issues/62)) ([c343f1e](https://github.com/sanity-io/sdk/commit/c343f1e15f30afd66dbd4c0309b9152600ceb1be))
- add React and Vitest ([#3](https://github.com/sanity-io/sdk/issues/3)) ([e55dc32](https://github.com/sanity-io/sdk/commit/e55dc32f080ffaa7470bdcb2ed97f992cfcbe584))
- add session hooks and store ([#59](https://github.com/sanity-io/sdk/issues/59)) ([65ac911](https://github.com/sanity-io/sdk/commit/65ac9111d79211aee621f7bfed47bb5cfcf565e1))
- add storybook and dev affordances ([#6](https://github.com/sanity-io/sdk/issues/6)) ([15b45e8](https://github.com/sanity-io/sdk/commit/15b45e8d7821ec7abc1852998143e19553c06f1e))
- add turborepo ([#2](https://github.com/sanity-io/sdk/issues/2)) ([19c53e1](https://github.com/sanity-io/sdk/commit/19c53e1408edacbda4105c75c6fa5c4fe0a6b744))
- add TypeDoc ([#43](https://github.com/sanity-io/sdk/issues/43)) ([2274873](https://github.com/sanity-io/sdk/commit/227487372c1d04799f7c2ed06839dae06113887c))
- add useClient hook ([#96](https://github.com/sanity-io/sdk/issues/96)) ([c50883b](https://github.com/sanity-io/sdk/commit/c50883bbf3eed32977a1033615582690234154fc))
- add useDashboardOrganizationId hook ([#339](https://github.com/sanity-io/sdk/issues/339)) ([401468e](https://github.com/sanity-io/sdk/commit/401468e07b8c74deb02d4b7df78af808bddd9242))
- add useProjection hook ([#257](https://github.com/sanity-io/sdk/issues/257)) ([fbaafe0](https://github.com/sanity-io/sdk/commit/fbaafe031e235f61b9d60bf5938f18a4683aafe5))
- add useUsers hook ([#239](https://github.com/sanity-io/sdk/issues/239)) ([b89bcf0](https://github.com/sanity-io/sdk/commit/b89bcf00bc4a849409ae80f45b1917cb1e51c66e))
- add versions information to all packages ([#275](https://github.com/sanity-io/sdk/issues/275)) ([afb2fec](https://github.com/sanity-io/sdk/commit/afb2fec63ea3bae53cab9d8f05081daf2f3c2733))
- allow multiple resources via instances ([#271](https://github.com/sanity-io/sdk/issues/271)) ([6f4d541](https://github.com/sanity-io/sdk/commit/6f4d5410671e8b75759e33380464656a8c961ad6))
- **auth:** fetch current user when token is present ([#92](https://github.com/sanity-io/sdk/issues/92)) ([f38008c](https://github.com/sanity-io/sdk/commit/f38008c71d55bb3b54bbf5318045a52a918084c2))
- **auth:** refresh stamped tokens ([#225](https://github.com/sanity-io/sdk/issues/225)) ([10b2745](https://github.com/sanity-io/sdk/commit/10b2745c62f9169b8cd1c66d7fb641d7fda37429))
- AuthStore ([#79](https://github.com/sanity-io/sdk/issues/79)) ([f52e68e](https://github.com/sanity-io/sdk/commit/f52e68e43d5552b061415aba6c2758bcd6243c7c))
- **client:** add a global api client ([#209](https://github.com/sanity-io/sdk/issues/209)) ([5898b1d](https://github.com/sanity-io/sdk/commit/5898b1d82fc07d12f736d1361e48287e41ae0608))
- **core:** add comlink controller and channel store ([#141](https://github.com/sanity-io/sdk/issues/141)) ([cf1e5d5](https://github.com/sanity-io/sdk/commit/cf1e5d5a8cbcb27beacba2362b462176071200e4))
- **core:** add comlink node store ([#156](https://github.com/sanity-io/sdk/issues/156)) ([a080357](https://github.com/sanity-io/sdk/commit/a0803574dacbe86455fc60b1b9f3775ea33e7a89))
- **core:** add README and npm keywords ([#115](https://github.com/sanity-io/sdk/issues/115)) ([8a3c492](https://github.com/sanity-io/sdk/commit/8a3c4928647f6e8c4a8fe3f43da9cb8e904af522))
- **core:** create client store ([#38](https://github.com/sanity-io/sdk/issues/38)) ([8545333](https://github.com/sanity-io/sdk/commit/8545333c02c5691674e90be19951458ab3abbd6a))
- **core:** update client store to subscribe to changes in auth ([#85](https://github.com/sanity-io/sdk/issues/85)) ([a42d58d](https://github.com/sanity-io/sdk/commit/a42d58d3227e7d884a5449192f176e66bf404144))
- **core:** use separate client for auth and refresh client store with token ([#64](https://github.com/sanity-io/sdk/issues/64)) ([9d18fbf](https://github.com/sanity-io/sdk/commit/9d18fbfd2fc2708e0f9505617343720c5d7fafb0))
- create sanity instance and store map ([#40](https://github.com/sanity-io/sdk/issues/40)) ([a7bf3e1](https://github.com/sanity-io/sdk/commit/a7bf3e12ea0f36ee63e42b4ba9088a9413b0742b))
- **document hooks:** update the documentation for the Document hook s an optional resourceId ([#280](https://github.com/sanity-io/sdk/issues/280)) ([eb65378](https://github.com/sanity-io/sdk/commit/eb65378c884f3aaf9b2c0dbc95dd86075c76f9e0))
- document permissions ([#226](https://github.com/sanity-io/sdk/issues/226)) ([107f434](https://github.com/sanity-io/sdk/commit/107f4349d7defab04d1282ee1ab20766d157eab7))
- document store ([#197](https://github.com/sanity-io/sdk/issues/197)) ([497bb26](https://github.com/sanity-io/sdk/commit/497bb2641d5766128dfca4db8247f2f9555b83b1))
- export the SanityDocument type ([#221](https://github.com/sanity-io/sdk/issues/221)) ([dc6dbc8](https://github.com/sanity-io/sdk/commit/dc6dbc85fe6d80c6e3b08de76e666da340aa62f6))
- introduce consistent Handle pattern (`ProjectHandle`, `DatasetHandle`, `DocumentHandle`) across the SDK ([969d70e](https://github.com/sanity-io/sdk/commit/969d70e41f6987234323f99753f5cf937469532b))
- **kitchen-sink:** add routing to kitchen-sink ([#99](https://github.com/sanity-io/sdk/issues/99)) ([50483ea](https://github.com/sanity-io/sdk/commit/50483ea66073bfccdc28e51f7606673eb213bebe))
- make packages public ([#320](https://github.com/sanity-io/sdk/issues/320)) ([8c94c29](https://github.com/sanity-io/sdk/commit/8c94c29b0aadd86273db59da1b0577aad682d6e9))
- **react:** add AuthBoundary ([#102](https://github.com/sanity-io/sdk/issues/102)) ([bd657a0](https://github.com/sanity-io/sdk/commit/bd657a058c4ae0989018503fe2fafa319fcdbc7d))
- **react:** add react compiler to the build process ([#298](https://github.com/sanity-io/sdk/issues/298)) ([bfb74eb](https://github.com/sanity-io/sdk/commit/bfb74ebe538b1218a980b03493890b70dc1311d2))
- **react:** add useDocuments hook ([#98](https://github.com/sanity-io/sdk/issues/98)) ([d0f0c1a](https://github.com/sanity-io/sdk/commit/d0f0c1ad753b56b7e7cc6ff0830682d4fc6be0d1))
- **react:** flatten sdk-react imports ([#319](https://github.com/sanity-io/sdk/issues/319)) ([3922025](https://github.com/sanity-io/sdk/commit/3922025569abfa4cd824e81222495913875246d7))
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
- rename usePermissions → useDocumentPermissions ([#365](https://github.com/sanity-io/sdk/issues/365)) ([6ca2ada](https://github.com/sanity-io/sdk/commit/6ca2ada0b0d9a0633d46ccf8c0170c1712a3afb4))
- replace `resourceId` concept with explicit `projectId` and `dataset` fields in handles ([969d70e](https://github.com/sanity-io/sdk/commit/969d70e41f6987234323f99753f5cf937469532b))
- replace `sanityConfigs` prop with `config` prop in `<SanityApp />` and `<SDKProvider />` ([969d70e](https://github.com/sanity-io/sdk/commit/969d70e41f6987234323f99753f5cf937469532b))
- replace jsdoc with tsdoc ([#75](https://github.com/sanity-io/sdk/issues/75)) ([7074a38](https://github.com/sanity-io/sdk/commit/7074a383b58de66fe2a9badc7122d0345e354b2a))
- resolve preview projections ([#130](https://github.com/sanity-io/sdk/issues/130)) ([d30997e](https://github.com/sanity-io/sdk/commit/d30997e4a3d40c0edd1b3f31f48934bf846ab56a))
- store Dashboard context ([#307](https://github.com/sanity-io/sdk/issues/307)) ([a6c454e](https://github.com/sanity-io/sdk/commit/a6c454e33acea6d33d004751615b226bd60c49b3))
- update document hooks and actions to expect `DocumentHandle` props ([969d70e](https://github.com/sanity-io/sdk/commit/969d70e41f6987234323f99753f5cf937469532b))
- update project and dataset hooks to use `ProjectHandle` or `DatasetHandle` ([969d70e](https://github.com/sanity-io/sdk/commit/969d70e41f6987234323f99753f5cf937469532b))
- update query and list hooks to accept optional `DatasetHandle` for configuration ([969d70e](https://github.com/sanity-io/sdk/commit/969d70e41f6987234323f99753f5cf937469532b))
- use hosted login for standalone apps ([#386](https://github.com/sanity-io/sdk/issues/386)) ([9c1ad58](https://github.com/sanity-io/sdk/commit/9c1ad58bc0b302073c90dd6e584f566eba3d0d17))
- use projection for previews and remove schema usage ([6257fe3](https://github.com/sanity-io/sdk/commit/6257fe39b4521ace71db54f1d0d173a6019db38d))

### Bug Fixes

- add access api types inside the SDK ([#261](https://github.com/sanity-io/sdk/issues/261)) ([ff53123](https://github.com/sanity-io/sdk/commit/ff53123f2e01a242c22df22b9dc109d2cbc3b1d4))
- add lint to turbo.json and run prettier ([909f0d3](https://github.com/sanity-io/sdk/commit/909f0d34339c9c8ff8c013dfa13e5d607a2012fc))
- all client requests are properly tagged ([#274](https://github.com/sanity-io/sdk/issues/274)) ([6df8938](https://github.com/sanity-io/sdk/commit/6df893891e7b12eff122de5147ab03b65b51bcbe))
- **auth:** ensure that authStore is a true shared resource store ([#371](https://github.com/sanity-io/sdk/issues/371)) ([1709d95](https://github.com/sanity-io/sdk/commit/1709d95dd62082b5e46ae909e2531448ff979074))
- **auth:** only attempt to refresh stamped tokens ([#304](https://github.com/sanity-io/sdk/issues/304)) ([b08a319](https://github.com/sanity-io/sdk/commit/b08a3194a061031400e2ded654269adf71130ea5))
- **build:** fixes build warning ([#252](https://github.com/sanity-io/sdk/issues/252)) ([bed82f8](https://github.com/sanity-io/sdk/commit/bed82f8d87521dd0cc9d827af5a7f908749ad711))
- **comlink:** expose statuses and destroy unused resources ([#233](https://github.com/sanity-io/sdk/issues/233)) ([8b8a40c](https://github.com/sanity-io/sdk/commit/8b8a40c5ac0b5ba76cda043ffc9bc3b740bce5bd))
- **core:** add correct perspective to useProjection ([#295](https://github.com/sanity-io/sdk/issues/295)) ([8792e00](https://github.com/sanity-io/sdk/commit/8792e00db7f5f5926e5c311e5cf0bf74bc78f041))
- **core:** add raw perspective to client ([#237](https://github.com/sanity-io/sdk/issues/237)) ([202c4ba](https://github.com/sanity-io/sdk/commit/202c4ba7bb9fdbc7f635ac8691ba840717cafc69))
- **core:** determine env for version ([#293](https://github.com/sanity-io/sdk/issues/293)) ([643eac4](https://github.com/sanity-io/sdk/commit/643eac4c69c117c7b08866afb1f92b32010c9a83))
- **core:** emit current token state on subscribe ([#139](https://github.com/sanity-io/sdk/issues/139)) ([7ec0d98](https://github.com/sanity-io/sdk/commit/7ec0d984f2c7f2da519206165cb7a2c1e2213c79))
- **core:** fixes apiVersion in usersStore ([#262](https://github.com/sanity-io/sdk/issues/262)) ([248eb19](https://github.com/sanity-io/sdk/commit/248eb192dc331ce64c05721172f2855a44dad0ca))
- **core:** use drafts instead of previewDrafts ([#279](https://github.com/sanity-io/sdk/issues/279)) ([45305ad](https://github.com/sanity-io/sdk/commit/45305ad0ecc72d60ca1ccba15703bb8a0a6a53f5))
- correct auth state subscription ([#101](https://github.com/sanity-io/sdk/issues/101)) ([9ba03d0](https://github.com/sanity-io/sdk/commit/9ba03d03f00df6d6aac29036cdca6a880fb3c52d))
- **deps:** update dependency @sanity/client to ^6.28.3 ([#287](https://github.com/sanity-io/sdk/issues/287)) ([fc5c5a1](https://github.com/sanity-io/sdk/commit/fc5c5a1fd54bca5b7b7138e4cab49113449eebe2))
- **deps:** update dependency @sanity/comlink to v3 ([#296](https://github.com/sanity-io/sdk/issues/296)) ([14fbe1b](https://github.com/sanity-io/sdk/commit/14fbe1b89a79d2532e8735a58abbe4a5cff6d635))
- **deps:** update dependency @sanity/mutate to ^0.12.4 ([#395](https://github.com/sanity-io/sdk/issues/395)) ([6cbb54a](https://github.com/sanity-io/sdk/commit/6cbb54a343b81fb0da0bd4852b1bdf36ae29de42))
- **deps:** Update eslint-tooling ([#69](https://github.com/sanity-io/sdk/issues/69)) ([d9d8e09](https://github.com/sanity-io/sdk/commit/d9d8e099e4711bb6ae90e926ce804715f56ef5d3))
- **deps:** update pkg-utils to v7 ([#384](https://github.com/sanity-io/sdk/issues/384)) ([ce9a952](https://github.com/sanity-io/sdk/commit/ce9a952a295a32ec86c12cbf9b967128ba5eaf4f))
- **deps:** Update sanity monorepo to ^3.78.1 ([#297](https://github.com/sanity-io/sdk/issues/297)) ([835b594](https://github.com/sanity-io/sdk/commit/835b5942d3870a92e0fd1387ab9baa5e555a3ee5))
- **deps:** upgrade `@sanity/client`, do not use `withCredentials` ([#368](https://github.com/sanity-io/sdk/issues/368)) ([8e1cbd9](https://github.com/sanity-io/sdk/commit/8e1cbd92501892bf116c3a3473ae693062518f89))
- environment variable access for Remix ([#168](https://github.com/sanity-io/sdk/issues/168)) ([4ad3587](https://github.com/sanity-io/sdk/commit/4ad3587fd0ea262b09c3add20c2ba2bd8d5d15c2))
- fix typedoc annotations for hooks ([#361](https://github.com/sanity-io/sdk/issues/361)) ([778a63a](https://github.com/sanity-io/sdk/commit/778a63ac5cb52ed6c1e28b1ff22605caad54db33))
- initialize client with configured apiHost ([#186](https://github.com/sanity-io/sdk/issues/186)) ([13c72cb](https://github.com/sanity-io/sdk/commit/13c72cbb0dc9aa2fe1b4c0384f1cf28eb7f40d2e))
- make apiVersion required in getClient ([#230](https://github.com/sanity-io/sdk/issues/230)) ([91458d3](https://github.com/sanity-io/sdk/commit/91458d35251be6cf02592f0d4391f58838921ff8))
- mark packages as private for now ([#11](https://github.com/sanity-io/sdk/issues/11)) ([a103825](https://github.com/sanity-io/sdk/commit/a1038257192e2c493132b96233d461bdd9a31744))
- package access and version ([#89](https://github.com/sanity-io/sdk/issues/89)) ([c4eb26d](https://github.com/sanity-io/sdk/commit/c4eb26dac12ec56c5a569c8edc895ffcd46a63a7))
- trigger release ([#210](https://github.com/sanity-io/sdk/issues/210)) ([2b36c98](https://github.com/sanity-io/sdk/commit/2b36c985a91d44be95a9e6c8446e9a11ffa59d61))
- update typedoc to use package mode ([#117](https://github.com/sanity-io/sdk/issues/117)) ([7f4e0e1](https://github.com/sanity-io/sdk/commit/7f4e0e1f08610fb3861e5dc8eb67fb1556b4d965))

### Miscellaneous Chores

- renames `org` auth scope to `global` ([#187](https://github.com/sanity-io/sdk/issues/187)) ([3220d57](https://github.com/sanity-io/sdk/commit/3220d5729c8012ffc47bfa2d75bfca1f2642df76))

### Code Refactoring

- rename useHandleCallback → useHandleAuthCallback and HandleCallback → HandleAuthCallback ([#358](https://github.com/sanity-io/sdk/issues/358)) ([014dc69](https://github.com/sanity-io/sdk/commit/014dc695320273b4e166d946753e851c9701d159))

## [0.0.0-alpha.23](https://github.com/sanity-io/sdk/compare/sdk-v0.0.0-alpha.22...sdk-v0.0.0-alpha.23) (2025-04-03)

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

- **deps:** update pkg-utils to v7 ([#384](https://github.com/sanity-io/sdk/issues/384)) ([ce9a952](https://github.com/sanity-io/sdk/commit/ce9a952a295a32ec86c12cbf9b967128ba5eaf4f))

## [0.0.0-alpha.22](https://github.com/sanity-io/sdk/compare/sdk-v0.0.0-alpha.21...sdk-v0.0.0-alpha.22) (2025-03-28)

### Bug Fixes

- **auth:** ensure that authStore is a true shared resource store ([#371](https://github.com/sanity-io/sdk/issues/371)) ([1709d95](https://github.com/sanity-io/sdk/commit/1709d95dd62082b5e46ae909e2531448ff979074))

## [0.0.0-alpha.21](https://github.com/sanity-io/sdk/compare/sdk-v0.0.0-alpha.20...sdk-v0.0.0-alpha.21) (2025-03-27)

### Bug Fixes

- **deps:** upgrade `@sanity/client`, do not use `withCredentials` ([#368](https://github.com/sanity-io/sdk/issues/368)) ([8e1cbd9](https://github.com/sanity-io/sdk/commit/8e1cbd92501892bf116c3a3473ae693062518f89))

## [0.0.0-alpha.20](https://github.com/sanity-io/sdk/compare/sdk-v0.0.0-alpha.19...sdk-v0.0.0-alpha.20) (2025-03-25)

### ⚠ BREAKING CHANGES

- rename usePermissions → useDocumentPermissions ([#365](https://github.com/sanity-io/sdk/issues/365))
- rename useActions → useDocumentActions and useActions → useDocumentActions ([#362](https://github.com/sanity-io/sdk/issues/362))
- rename useHandleCallback → useHandleAuthCallback and HandleCallback → HandleAuthCallback ([#358](https://github.com/sanity-io/sdk/issues/358))

### Features

- rename useActions → useDocumentActions and useActions → useDocumentActions ([#362](https://github.com/sanity-io/sdk/issues/362)) ([c753897](https://github.com/sanity-io/sdk/commit/c75389759a57c6da5ad306dbac46c6d58b4f8dda))
- rename usePermissions → useDocumentPermissions ([#365](https://github.com/sanity-io/sdk/issues/365)) ([6ca2ada](https://github.com/sanity-io/sdk/commit/6ca2ada0b0d9a0633d46ccf8c0170c1712a3afb4))

### Bug Fixes

- fix typedoc annotations for hooks ([#361](https://github.com/sanity-io/sdk/issues/361)) ([778a63a](https://github.com/sanity-io/sdk/commit/778a63ac5cb52ed6c1e28b1ff22605caad54db33))

### Code Refactoring

- rename useHandleCallback → useHandleAuthCallback and HandleCallback → HandleAuthCallback ([#358](https://github.com/sanity-io/sdk/issues/358)) ([014dc69](https://github.com/sanity-io/sdk/commit/014dc695320273b4e166d946753e851c9701d159))

## [0.0.0-alpha.19](https://github.com/sanity-io/sdk/compare/sdk-v0.0.0-alpha.18...sdk-v0.0.0-alpha.19) (2025-03-21)

### ⚠ BREAKING CHANGES

- rename `results` to `data` for useProjection hook ([#335](https://github.com/sanity-io/sdk/issues/335))
- rename `result` to `data` for usePreview hook ([#325](https://github.com/sanity-io/sdk/issues/325))

### Features

- add useDashboardOrganizationId hook ([#339](https://github.com/sanity-io/sdk/issues/339)) ([401468e](https://github.com/sanity-io/sdk/commit/401468e07b8c74deb02d4b7df78af808bddd9242))
- make packages public ([#320](https://github.com/sanity-io/sdk/issues/320)) ([8c94c29](https://github.com/sanity-io/sdk/commit/8c94c29b0aadd86273db59da1b0577aad682d6e9))
- rename `result` to `data` for usePreview hook ([#325](https://github.com/sanity-io/sdk/issues/325)) ([1e5813e](https://github.com/sanity-io/sdk/commit/1e5813e2e26a72c463cafa8c5502043176930a5b))
- rename `results` to `data` for useProjection hook ([#335](https://github.com/sanity-io/sdk/issues/335)) ([026dd26](https://github.com/sanity-io/sdk/commit/026dd26bffb9fc2a03801ef05a8d075a2968c725))

## [0.0.0-alpha.18](https://github.com/sanity-io/sdk/compare/sdk-v0.0.0-alpha.17...sdk-v0.0.0-alpha.18) (2025-03-14)

### ⚠ BREAKING CHANGES

- **react:** flatten sdk-react imports ([#319](https://github.com/sanity-io/sdk/issues/319))

### Features

- **react:** flatten sdk-react imports ([#319](https://github.com/sanity-io/sdk/issues/319)) ([3922025](https://github.com/sanity-io/sdk/commit/3922025569abfa4cd824e81222495913875246d7))

## [0.0.0-alpha.17](https://github.com/sanity-io/sdk/compare/sdk-v0.0.0-alpha.16...sdk-v0.0.0-alpha.17) (2025-03-14)

### ⚠ BREAKING CHANGES

- remove `schema` from sanity config
- remove schema state and schema manager

### Features

- remove `schema` from sanity config ([6257fe3](https://github.com/sanity-io/sdk/commit/6257fe39b4521ace71db54f1d0d173a6019db38d))
- remove schema state and schema manager ([6257fe3](https://github.com/sanity-io/sdk/commit/6257fe39b4521ace71db54f1d0d173a6019db38d))
- store Dashboard context ([#307](https://github.com/sanity-io/sdk/issues/307)) ([a6c454e](https://github.com/sanity-io/sdk/commit/a6c454e33acea6d33d004751615b226bd60c49b3))
- use projection for previews and remove schema usage ([6257fe3](https://github.com/sanity-io/sdk/commit/6257fe39b4521ace71db54f1d0d173a6019db38d))

## [0.0.0-alpha.16](https://github.com/sanity-io/sdk/compare/sdk-v0.0.0-alpha.15...sdk-v0.0.0-alpha.16) (2025-03-12)

### Features

- **react:** add react compiler to the build process ([#298](https://github.com/sanity-io/sdk/issues/298)) ([bfb74eb](https://github.com/sanity-io/sdk/commit/bfb74ebe538b1218a980b03493890b70dc1311d2))

### Bug Fixes

- all client requests are properly tagged ([#274](https://github.com/sanity-io/sdk/issues/274)) ([6df8938](https://github.com/sanity-io/sdk/commit/6df893891e7b12eff122de5147ab03b65b51bcbe))
- **auth:** only attempt to refresh stamped tokens ([#304](https://github.com/sanity-io/sdk/issues/304)) ([b08a319](https://github.com/sanity-io/sdk/commit/b08a3194a061031400e2ded654269adf71130ea5))

## [0.0.0-alpha.15](https://github.com/sanity-io/sdk/compare/sdk-v0.0.0-alpha.14...sdk-v0.0.0-alpha.15) (2025-03-10)

### ⚠ BREAKING CHANGES

- remove `useDocuments` and `useSearch` hooks

### Features

- add `useQuery`, `useInfiniteList`, `usePaginatedList` hooks ([1a3f4ad](https://github.com/sanity-io/sdk/commit/1a3f4ad98abf2ab68c552fea20d60639462f3aac))
- add versions information to all packages ([#275](https://github.com/sanity-io/sdk/issues/275)) ([afb2fec](https://github.com/sanity-io/sdk/commit/afb2fec63ea3bae53cab9d8f05081daf2f3c2733))
- **document hooks:** update the documentation for the Document hook s an optional resourceId ([#280](https://github.com/sanity-io/sdk/issues/280)) ([eb65378](https://github.com/sanity-io/sdk/commit/eb65378c884f3aaf9b2c0dbc95dd86075c76f9e0))
- remove `useDocuments` and `useSearch` hooks ([9f37daf](https://github.com/sanity-io/sdk/commit/9f37daf1243ee0fda558ffd7259c45da9e4ba259))

### Bug Fixes

- **core:** add correct perspective to useProjection ([#295](https://github.com/sanity-io/sdk/issues/295)) ([8792e00](https://github.com/sanity-io/sdk/commit/8792e00db7f5f5926e5c311e5cf0bf74bc78f041))
- **core:** determine env for version ([#293](https://github.com/sanity-io/sdk/issues/293)) ([643eac4](https://github.com/sanity-io/sdk/commit/643eac4c69c117c7b08866afb1f92b32010c9a83))
- **deps:** update dependency @sanity/client to ^6.28.3 ([#287](https://github.com/sanity-io/sdk/issues/287)) ([fc5c5a1](https://github.com/sanity-io/sdk/commit/fc5c5a1fd54bca5b7b7138e4cab49113449eebe2))
- **deps:** update dependency @sanity/comlink to v3 ([#296](https://github.com/sanity-io/sdk/issues/296)) ([14fbe1b](https://github.com/sanity-io/sdk/commit/14fbe1b89a79d2532e8735a58abbe4a5cff6d635))
- **deps:** Update sanity monorepo to ^3.78.1 ([#297](https://github.com/sanity-io/sdk/issues/297)) ([835b594](https://github.com/sanity-io/sdk/commit/835b5942d3870a92e0fd1387ab9baa5e555a3ee5))

## [0.0.0-alpha.14](https://github.com/sanity-io/sdk/compare/sdk-v0.0.0-alpha.13...sdk-v0.0.0-alpha.14) (2025-03-07)

### ⚠ BREAKING CHANGES

- allow multiple resources via instances ([#271](https://github.com/sanity-io/sdk/issues/271))

### Features

- add useProjection hook ([#257](https://github.com/sanity-io/sdk/issues/257)) ([fbaafe0](https://github.com/sanity-io/sdk/commit/fbaafe031e235f61b9d60bf5938f18a4683aafe5))
- allow multiple resources via instances ([#271](https://github.com/sanity-io/sdk/issues/271)) ([6f4d541](https://github.com/sanity-io/sdk/commit/6f4d5410671e8b75759e33380464656a8c961ad6))

### Bug Fixes

- **core:** use drafts instead of previewDrafts ([#279](https://github.com/sanity-io/sdk/issues/279)) ([45305ad](https://github.com/sanity-io/sdk/commit/45305ad0ecc72d60ca1ccba15703bb8a0a6a53f5))

## [0.0.0-alpha.13](https://github.com/sanity-io/sdk/compare/sdk-v0.0.0-alpha.12...sdk-v0.0.0-alpha.13) (2025-03-05)

### Features

- `useProjects`, `useProject`, `useDatasets` ([#235](https://github.com/sanity-io/sdk/issues/235)) ([cc95dfd](https://github.com/sanity-io/sdk/commit/cc95dfd45a82171fa7ccf05a8ca331e8de97fbee))

### Bug Fixes

- add access api types inside the SDK ([#261](https://github.com/sanity-io/sdk/issues/261)) ([ff53123](https://github.com/sanity-io/sdk/commit/ff53123f2e01a242c22df22b9dc109d2cbc3b1d4))
- **build:** fixes build warning ([#252](https://github.com/sanity-io/sdk/issues/252)) ([bed82f8](https://github.com/sanity-io/sdk/commit/bed82f8d87521dd0cc9d827af5a7f908749ad711))
- **core:** fixes apiVersion in usersStore ([#262](https://github.com/sanity-io/sdk/issues/262)) ([248eb19](https://github.com/sanity-io/sdk/commit/248eb192dc331ce64c05721172f2855a44dad0ca))

## [0.0.0-alpha.12](https://github.com/sanity-io/sdk/compare/sdk-v0.0.0-alpha.11...sdk-v0.0.0-alpha.12) (2025-02-28)

### Features

- add useUsers hook ([#239](https://github.com/sanity-io/sdk/issues/239)) ([b89bcf0](https://github.com/sanity-io/sdk/commit/b89bcf00bc4a849409ae80f45b1917cb1e51c66e))

## [0.0.0-alpha.11](https://github.com/sanity-io/sdk/compare/sdk-v0.0.0-alpha.10...sdk-v0.0.0-alpha.11) (2025-02-28)

### Features

- **auth:** refresh stamped tokens ([#225](https://github.com/sanity-io/sdk/issues/225)) ([10b2745](https://github.com/sanity-io/sdk/commit/10b2745c62f9169b8cd1c66d7fb641d7fda37429))
- document permissions ([#226](https://github.com/sanity-io/sdk/issues/226)) ([107f434](https://github.com/sanity-io/sdk/commit/107f4349d7defab04d1282ee1ab20766d157eab7))

### Bug Fixes

- **comlink:** expose statuses and destroy unused resources ([#233](https://github.com/sanity-io/sdk/issues/233)) ([8b8a40c](https://github.com/sanity-io/sdk/commit/8b8a40c5ac0b5ba76cda043ffc9bc3b740bce5bd))
- **core:** add raw perspective to client ([#237](https://github.com/sanity-io/sdk/issues/237)) ([202c4ba](https://github.com/sanity-io/sdk/commit/202c4ba7bb9fdbc7f635ac8691ba840717cafc69))
- make apiVersion required in getClient ([#230](https://github.com/sanity-io/sdk/issues/230)) ([91458d3](https://github.com/sanity-io/sdk/commit/91458d35251be6cf02592f0d4391f58838921ff8))

## [0.0.0-alpha.10](https://github.com/sanity-io/sdk/compare/sdk-v0.0.0-alpha.9...sdk-v0.0.0-alpha.10) (2025-02-13)

### Features

- export the SanityDocument type ([#221](https://github.com/sanity-io/sdk/issues/221)) ([dc6dbc8](https://github.com/sanity-io/sdk/commit/dc6dbc85fe6d80c6e3b08de76e666da340aa62f6))

## [0.0.0-alpha.9](https://github.com/sanity-io/sdk/compare/sdk-v0.0.0-alpha.8...sdk-v0.0.0-alpha.9) (2025-02-11)

### Features

- document store ([#197](https://github.com/sanity-io/sdk/issues/197)) ([497bb26](https://github.com/sanity-io/sdk/commit/497bb2641d5766128dfca4db8247f2f9555b83b1))

## [0.0.0-alpha.8](https://github.com/sanity-io/sdk/compare/sdk-v0.0.0-alpha.7...sdk-v0.0.0-alpha.8) (2025-02-06)

### Features

- **client:** add a global api client ([#209](https://github.com/sanity-io/sdk/issues/209)) ([5898b1d](https://github.com/sanity-io/sdk/commit/5898b1d82fc07d12f736d1361e48287e41ae0608))

## [0.0.0-alpha.7](https://github.com/sanity-io/sdk/compare/sdk-v0.0.0-alpha.6...sdk-v0.0.0-alpha.7) (2025-02-05)

### Bug Fixes

- trigger release ([#210](https://github.com/sanity-io/sdk/issues/210)) ([2b36c98](https://github.com/sanity-io/sdk/commit/2b36c985a91d44be95a9e6c8446e9a11ffa59d61))

## [0.0.0-alpha.6](https://github.com/sanity-io/sdk/compare/sdk-v0.0.0-alpha.5...sdk-v0.0.0-alpha.6) (2025-01-30)

### ⚠ BREAKING CHANGES

- renames `org` auth scope to `global` ([#187](https://github.com/sanity-io/sdk/issues/187))

### Miscellaneous Chores

- renames `org` auth scope to `global` ([#187](https://github.com/sanity-io/sdk/issues/187)) ([3220d57](https://github.com/sanity-io/sdk/commit/3220d5729c8012ffc47bfa2d75bfca1f2642df76))

## [0.0.0-alpha.5](https://github.com/sanity-io/sdk/compare/sdk-v0.0.0-alpha.4...sdk-v0.0.0-alpha.5) (2025-01-28)

### Bug Fixes

- initialize client with configured apiHost ([#186](https://github.com/sanity-io/sdk/issues/186)) ([13c72cb](https://github.com/sanity-io/sdk/commit/13c72cbb0dc9aa2fe1b4c0384f1cf28eb7f40d2e))

## [0.0.0-alpha.4](https://github.com/sanity-io/sdk/compare/sdk-v0.0.0-alpha.3...sdk-v0.0.0-alpha.4) (2025-01-23)

### Features

- **core:** add comlink controller and channel store ([#141](https://github.com/sanity-io/sdk/issues/141)) ([cf1e5d5](https://github.com/sanity-io/sdk/commit/cf1e5d5a8cbcb27beacba2362b462176071200e4))
- **core:** add comlink node store ([#156](https://github.com/sanity-io/sdk/issues/156)) ([a080357](https://github.com/sanity-io/sdk/commit/a0803574dacbe86455fc60b1b9f3775ea33e7a89))

## [0.0.0-alpha.3](https://github.com/sanity-io/sdk/compare/sdk-v0.0.0-alpha.2...sdk-v0.0.0-alpha.3) (2025-01-09)

### Bug Fixes

- environment variable access for Remix ([#168](https://github.com/sanity-io/sdk/issues/168)) ([4ad3587](https://github.com/sanity-io/sdk/commit/4ad3587fd0ea262b09c3add20c2ba2bd8d5d15c2))

## [0.0.0-alpha.2](https://github.com/sanity-io/sdk/compare/sdk-v0.0.0-alpha.1...sdk-v0.0.0-alpha.2) (2025-01-06)

### Features

- add preview store ([#62](https://github.com/sanity-io/sdk/issues/62)) ([c343f1e](https://github.com/sanity-io/sdk/commit/c343f1e15f30afd66dbd4c0309b9152600ceb1be))
- **core:** add README and npm keywords ([#115](https://github.com/sanity-io/sdk/issues/115)) ([8a3c492](https://github.com/sanity-io/sdk/commit/8a3c4928647f6e8c4a8fe3f43da9cb8e904af522))
- **kitchen-sink:** add routing to kitchen-sink ([#99](https://github.com/sanity-io/sdk/issues/99)) ([50483ea](https://github.com/sanity-io/sdk/commit/50483ea66073bfccdc28e51f7606673eb213bebe))
- **react:** add useDocuments hook ([#98](https://github.com/sanity-io/sdk/issues/98)) ([d0f0c1a](https://github.com/sanity-io/sdk/commit/d0f0c1ad753b56b7e7cc6ff0830682d4fc6be0d1))
- resolve preview projections ([#130](https://github.com/sanity-io/sdk/issues/130)) ([d30997e](https://github.com/sanity-io/sdk/commit/d30997e4a3d40c0edd1b3f31f48934bf846ab56a))

### Bug Fixes

- **core:** emit current token state on subscribe ([#139](https://github.com/sanity-io/sdk/issues/139)) ([7ec0d98](https://github.com/sanity-io/sdk/commit/7ec0d984f2c7f2da519206165cb7a2c1e2213c79))
- update typedoc to use package mode ([#117](https://github.com/sanity-io/sdk/issues/117)) ([7f4e0e1](https://github.com/sanity-io/sdk/commit/7f4e0e1f08610fb3861e5dc8eb67fb1556b4d965))

## [0.0.0-alpha.1](https://github.com/sanity-io/sdk/compare/sdk-v0.0.0-alpha.0...sdk-v0.0.0-alpha.1) (2024-12-11)

### Features

- `createStore` prototype ([#46](https://github.com/sanity-io/sdk/issues/46)) ([d3d69f8](https://github.com/sanity-io/sdk/commit/d3d69f8164ed406c77a3586a8a29987fd5aa1b2e))
- add authorization ([#52](https://github.com/sanity-io/sdk/issues/52)) ([59501f1](https://github.com/sanity-io/sdk/commit/59501f1525e271e8d724c4eb69a27f01726bb64e))
- add document list store ([#58](https://github.com/sanity-io/sdk/issues/58)) ([b66ea04](https://github.com/sanity-io/sdk/commit/b66ea04a386207704512a4b5cd1c5e77e0a48eb6))
- add hooks for AuthStore ([#91](https://github.com/sanity-io/sdk/issues/91)) ([4367719](https://github.com/sanity-io/sdk/commit/43677193fccc08fcf7074f906edf2acdfc440e1c))
- add React and Vitest ([#3](https://github.com/sanity-io/sdk/issues/3)) ([e55dc32](https://github.com/sanity-io/sdk/commit/e55dc32f080ffaa7470bdcb2ed97f992cfcbe584))
- add session hooks and store ([#59](https://github.com/sanity-io/sdk/issues/59)) ([65ac911](https://github.com/sanity-io/sdk/commit/65ac9111d79211aee621f7bfed47bb5cfcf565e1))
- add storybook and dev affordances ([#6](https://github.com/sanity-io/sdk/issues/6)) ([15b45e8](https://github.com/sanity-io/sdk/commit/15b45e8d7821ec7abc1852998143e19553c06f1e))
- add turborepo ([#2](https://github.com/sanity-io/sdk/issues/2)) ([19c53e1](https://github.com/sanity-io/sdk/commit/19c53e1408edacbda4105c75c6fa5c4fe0a6b744))
- add TypeDoc ([#43](https://github.com/sanity-io/sdk/issues/43)) ([2274873](https://github.com/sanity-io/sdk/commit/227487372c1d04799f7c2ed06839dae06113887c))
- add useClient hook ([#96](https://github.com/sanity-io/sdk/issues/96)) ([c50883b](https://github.com/sanity-io/sdk/commit/c50883bbf3eed32977a1033615582690234154fc))
- **auth:** fetch current user when token is present ([#92](https://github.com/sanity-io/sdk/issues/92)) ([f38008c](https://github.com/sanity-io/sdk/commit/f38008c71d55bb3b54bbf5318045a52a918084c2))
- AuthStore ([#79](https://github.com/sanity-io/sdk/issues/79)) ([f52e68e](https://github.com/sanity-io/sdk/commit/f52e68e43d5552b061415aba6c2758bcd6243c7c))
- **core:** create client store ([#38](https://github.com/sanity-io/sdk/issues/38)) ([8545333](https://github.com/sanity-io/sdk/commit/8545333c02c5691674e90be19951458ab3abbd6a))
- **core:** update client store to subscribe to changes in auth ([#85](https://github.com/sanity-io/sdk/issues/85)) ([a42d58d](https://github.com/sanity-io/sdk/commit/a42d58d3227e7d884a5449192f176e66bf404144))
- **core:** use separate client for auth and refresh client store with token ([#64](https://github.com/sanity-io/sdk/issues/64)) ([9d18fbf](https://github.com/sanity-io/sdk/commit/9d18fbfd2fc2708e0f9505617343720c5d7fafb0))
- create sanity instance and store map ([#40](https://github.com/sanity-io/sdk/issues/40)) ([a7bf3e1](https://github.com/sanity-io/sdk/commit/a7bf3e12ea0f36ee63e42b4ba9088a9413b0742b))
- **react:** add AuthBoundary ([#102](https://github.com/sanity-io/sdk/issues/102)) ([bd657a0](https://github.com/sanity-io/sdk/commit/bd657a058c4ae0989018503fe2fafa319fcdbc7d))
- refactor to internal auth store ([#95](https://github.com/sanity-io/sdk/issues/95)) ([5807a2b](https://github.com/sanity-io/sdk/commit/5807a2b0b823f9187c25ab82233ad6d30df664f1))
- replace jsdoc with tsdoc ([#75](https://github.com/sanity-io/sdk/issues/75)) ([7074a38](https://github.com/sanity-io/sdk/commit/7074a383b58de66fe2a9badc7122d0345e354b2a))

### Bug Fixes

- add lint to turbo.json and run prettier ([909f0d3](https://github.com/sanity-io/sdk/commit/909f0d34339c9c8ff8c013dfa13e5d607a2012fc))
- correct auth state subscription ([#101](https://github.com/sanity-io/sdk/issues/101)) ([9ba03d0](https://github.com/sanity-io/sdk/commit/9ba03d03f00df6d6aac29036cdca6a880fb3c52d))
- **deps:** Update eslint-tooling ([#69](https://github.com/sanity-io/sdk/issues/69)) ([d9d8e09](https://github.com/sanity-io/sdk/commit/d9d8e099e4711bb6ae90e926ce804715f56ef5d3))
- mark packages as private for now ([#11](https://github.com/sanity-io/sdk/issues/11)) ([a103825](https://github.com/sanity-io/sdk/commit/a1038257192e2c493132b96233d461bdd9a31744))
- package access and version ([#89](https://github.com/sanity-io/sdk/issues/89)) ([c4eb26d](https://github.com/sanity-io/sdk/commit/c4eb26dac12ec56c5a569c8edc895ffcd46a63a7))
