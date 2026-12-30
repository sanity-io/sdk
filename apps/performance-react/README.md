# SDK performance app

A small Dashboard app for repeatable SDK performance measurements. It uses native
HTML controls and has no dependency on kitchensink screens, navigation, or styling.
The suite includes the external-edit-to-projection benchmark.

App-specific Playwright fixtures, response delays, and request diagnostics live in
`perf/fixtures.ts`. General benchmark, browser-timing, authentication, and document
helpers come from `@repo/e2e`.

Run from the repository root:

```sh
pnpm test:perf
```

It uses the shared E2E authentication, dataset, and document cleanup setup. Configure
the same root `.env.local` variables documented in
[`@repo/e2e`](../../packages/@repo/e2e/README.md).

Playwright starts this app on port 3333, which the shared Dashboard authentication
setup uses for the local application. Stop kitchensink or other servers on that port
first. The test runner refuses to reuse a server, so measurements cannot silently
run against a different app. In CI, start the performance app before running tests.

For manual inspection, run `pnpm --filter @sanity/performance-react dev`, open the
Dashboard URL printed by the CLI, and click **Mount SDK screen**. The default screen
loads dataset hooks. Tests inject `window.__SDK_PERFORMANCE__` before startup to
choose projection, editor, or common-hook workloads and resource-inference options.

Every cold sample loads a fresh app frame, then measures a click that mounts the SDK
provider and workload. Module downloads and Dashboard navigation are outside that
measurement. Paging and external edits retain the mounted instance and its caches.

Results and raw JSON diagnostics are under `perf/test-results`; medians are in
`perf/test-results/benchmarks.txt`. See the shared E2E README for each measurement's
boundaries and the controlled response delays.

### Store a run

After `pnpm test:perf`, run these commands from the repository root:

1. `pnpm report:perf` combines the timings, run metadata and Playwright status into
   `perf/test-results/run.json` locally.
2. `pnpm store:perf` uploads that report using `SDK_E2E_SESSION_TOKEN`.

Benchmarks and reporting work without Git, but uploads require a commit SHA. The report's
`git.dirty` flag records whether the working tree had uncommitted changes at the start of
the run, or `null` if Git could not check.

The upload stores one
`benchRun` document in `3j6vt2rg/production` on staging, even when tests use a
temporary dataset. Running tests alone does not upload results.

The report includes the Git revision, start time, CI flag, exit status and completed
benchmarks (samples and medians in milliseconds). Filtered runs include only the
selected benchmarks. Failed runs with results are marked failed. Upload again to
retry the same document before starting another run, which clears local results.

These minimal screens establish a new baseline. Results from the former kitchensink
suite include different UI and startup work and should not be compared directly.
