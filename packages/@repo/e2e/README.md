# SDK E2E testing

## Required Env Variables

The tests expect to find the below env variables. Either define them in your shell, or add them to the `.env.local` file in the repository root.

-- `SDK_E2E_SESSION_TOKEN`: The client fixture needs to use this token. Running `SANITY_INTERNAL_ENV=staging sanity debug --secrets` will give you your token provided you are logged in (`SANITY_INTERNAL_ENV=staging sanity login`).

- `SANITY_APP_E2E_PROJECT_ID`: We use 3j6vt2rg internally
- `SANITY_APP_E2E_ORGANIZATION_ID`: We use oFvj4MZWQ internally
- `SDK_E2E_USER_ID`: sdk+e2e@sanity.io
- `SDK_E2E_USER_PASSWORD`: found in 1Password
- `RECAPTCHA_E2E_STAGING_KEY`: found in 1Password as "E2E staging reCAPTCHA bypass token" in Dev Secrets
- `SANITY_APP_E2E_DATASET_0`=production
- `SANITY_APP_E2E_DATASET_1`=testing
- `SANITY_APP_E2E_MEDIA_LIBRARY_ID`=we use mlyobHbSHBsj internally
- `SDK_E2E_MEDIA_LIBRARY_TOKEN`=You can use the same token you used for session token if it's your user session token, otherwise generate this in the org admin page in Manage.
- `SANITY_APP_E2E_CANVAS_ID`: the Canvas ID to run the Canvas tests against
- `SDK_E2E_CANVAS_TOKEN`=You can use the same token you used for session token if it's your user session token, otherwise generate this in the org admin page in Manage.

## Writing tests

@repo/e2e provides a specialized fixture for your tests, called `getPageContext`. This is because the tests run both standalone and in the Dashboard, meaning locators work a bit differently. Please use this fixture to ensure your tests work well in both environments. To do so, you should write your tests so that they do the following:

1. Navigate to the route you intend to test on, i.e., `await page.goto('./my-route')` (otherwise Playwright will be at about:blank and not know anything about iframes or not)
2. Use the `getPageContext` function with your page, like `const pageContext = await getPageContext(page)`
3. Use the locators provided by `pageContext`, like `const button = pageContext.getByTestId('my-button')

Here is a full example:

```ts
import {expect, test} from '@repo/e2e'

test('can click a button', async ({page, getPageContext}) => {
  await page.goto('./button-test-page')

  const pageContext = await getPageContext(page)

  await pageContext.getByTestId('my-button').click()
})
```

## Running tests

Right now, tests are split into two separate commands to make local testing easier. This is because we run our tests in the Dashboard, and Safari struggles with an iframed app in localhost. To run E2E tests run the following commands from the root of the project

- Run all the tests

  ```sh
  pnpm test:e2e:dashboard
  pnpm test:e2e:webkit
  ```

- Run files that have my-spec or my-spec-2 in the file name

  ```sh
  pnpm test:e2e:dashboard -- my-spec my-spec-2
  ```

- For help, run
  ```sh
  pnpm test:e2e -- --help
  ```

Other useful helper commands

- `dev:e2e`: Starts the Kitchensink pointing to the E2E project and dataset. This server can be used by both you as a developer and the e2e tests at the same time for debugging purposes.

NOTE: The `dev:e2e` command hardcodes the Sanity staging environment and the SDK e2e test organization as part of its command. If you'd like to run in a different target organization, you will have to temporarily change the command.

For more useful commands, see the [Playwright Command Line](https://playwright.dev/docs/test-cli) documentation.

### Running tests from your code editor

You can run your tests in your editor with the help of some useful editor plugins/extensions. For example, you can download `Playwright Test for VSCode` from Microsoft to show and run your tests in VSCode.

## Browser performance tests

Run `pnpm test:perf` from the repository root. This is a separate suite in `apps/performance-react/perf`, using the existing E2E authentication, dataset, document cleanup, and Dashboard Chromium setup. It needs the same environment variables as the E2E tests.

Locally it starts the dedicated performance app; in CI it expects the server to be started beforehand, just like the E2E suite.

For comparable measurements, serve a production build of the performance app with the same E2E resources; development-server timings are useful for debugging, but should not be compared with production timings.

Results are currently informational; there aren't performance thresholds yet. The regular E2E command does not discover these tests.

Use `benchmarkWithBrowserTiming` from `@repo/e2e` to measure an action until its
expected text reaches the DOM. Set up fixtures first, then return the timing
options for each sample:

```ts
import {benchmarkWithBrowserTiming} from '@repo/e2e'

await benchmarkWithBrowserTiming('external-edit-to-projection', (index) => {
  const expectedText = `Performance sample ${index}`
  return {
    scope: app.locator('html'),
    target: `[data-testid="projection-favorite-books-${authorId}"]`,
    expectedText,
    action: () => client.patch(bookId).set({title: expectedText}).commit(),
  }
})
```

The helper runs five samples sequentially and writes one line per benchmark to
`apps/performance-react/perf/test-results/benchmarks.txt`, for example:

```text
external-edit-to-projection: 123.4 ms
```

The duration is the median. Playwright clears results when a new run starts, so copy
the file elsewhere to keep it across runs. Pass `{samples: 10}` as the third
argument to change the count. The callback's index
starts at 0; use it to produce fresh expected text for each sample. The helper waits
for that text, so a separate text assertion is unnecessary. For click-driven
measurements, add `startOn` with the clicked element's CSS selector to start timing
at the click. See the helper's docstring for timing details and limitations.

Use `benchmark` alone for other measurement methods, or `measureBrowserTiming`
alone for a single action-to-DOM measurement.

Run `pnpm --filter @repo/e2e test:browser` to verify the timer in Chromium against local HTML, without starting the app or accessing a backend. Install Chromium with `pnpm --filter @repo/e2e exec playwright install chromium` if necessary.

### Running in CI mode

These tests run in CI with a built application (rather than dev server). It also has more workers and retries. If you'd like to replicate that, you should add the following variables to your .env.local file:

- `CI`: true

### Startup, projection loading, and cached pagination baselines

The performance suite also covers:

| Benchmark prefix           | Start → completion                                                                                                |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `projection-first-page`    | Mount SDK and projection screen → all five expected author names and referenced book titles rendered              |
| `projection-next-page`     | Next click → all five expected values on the second page rendered                                                 |
| `projection-cached-return` | Previous click → all five original values rendered in the same SDK instance                                       |
| `dataset-startup`          | Mount SDK → authenticated dataset, resource, and client hooks ready                                               |
| `common-hooks-startup`     | Mount SDK → dataset hooks, `useQuery`, `useDocumentProjection`, and `useDocument` all render expected values      |
| `editor-startup`           | Mount SDK and minimal editor → initial document content rendered, followed by an editable-field correctness check |

Each cold sample navigates to a fresh app frame before timing. The SDK provider is
mounted by a measured button click after modules have loaded. These are SDK mount
timings, excluding Dashboard navigation and JavaScript download/parse time. The
pagination measurements follow first-page loading within that sample; returning
to page one retains the SDK instance and its caches. Seeded data uses a unique
search prefix and deterministic ordering, so a partially loaded page or unrelated
documents cannot complete a measurement.

The dedicated `apps/performance-react` app contains minimal projection, editor, and
hook screens. It does not import kitchensink screens or UI components.
App-specific Playwright fixtures and diagnostics live in
`apps/performance-react/perf/fixtures.ts`. Performance specs import the extended
`test` and response-delay helpers locally. General benchmark and browser-timing
helpers remain in `@repo/e2e` alongside authentication and document fixtures.
The harness also supplies the minimal hook screen. Playwright injects
`window.__SDK_PERFORMANCE__` before the performance app starts. Inference is disabled for projection, hook, and editor
baselines to isolate them from organization discovery.

Projection loading runs with both zero and 300 ms of added status-response latency.
Dataset startup compares inference off, inference on, inference with 300 ms added
to both discovery responses, and the same delayed discovery with explicit canvas
and media-library resources. The delayed cases use real response bodies. Both
zero-delay and delayed variants use request interception (which disables the
browser HTTP cache). Delays are outside the SDK and do not change its batching,
permissions, or listener behavior. Pending intercepted responses drain outside the
measurement before changing pages or starting another sample. The tests record
current behavior without requiring today's waterfalls to remain in place.

Startup samples attach `startup-network-N` JSON diagnostics to the Playwright test
results. Entries contain operation tags and request/response/completion offsets
from measurement setup, using the runner's clock. They omit URLs, document bodies,
and credentials. These diagnostics help inspect list/projection sequencing and the
editor's ACL, listener connection, and snapshot requests. Listener response timing
indicates headers arriving, not receipt of the SSE welcome event; the editor's
content-ready measurement includes the wait for that event. Use the browser-clock
medians in `benchmarks.txt` for performance comparisons.

For example, run only the new baselines with:

```sh
pnpm --filter @sanity/performance-react test:perf projection-loading startup
```

Keep a copy of `benchmarks.txt` from the base revision and compare it with the same
suite, build mode, backend, and machine after an optimization. Results remain
informational until repeat runs establish useful budgets.
