import {type Locator} from '@playwright/test'

import {benchmark, type BenchmarkOptions} from './benchmark'

/** Options for an action-to-DOM measurement in the app's browser frame. */
interface BrowserTimingOptions {
  /** Playwright DOM ancestor of what we're observing; pageContext.locator('html') usually suffices. */
  scope: Locator
  /** CSS selector within scope. Its trimmed textContent must equal expectedText. */
  target: string
  /** A new value that is not already present when the measurement is armed. */
  expectedText: string
  /** Action performed after the observer is installed. */
  action: () => Promise<unknown>
  /** Optional CSS selector for the click that starts timing, within scope. */
  startOn?: string
  /** Maximum wait after setting up the observer, including time spent waiting for the action. */
  timeout?: number
}

type Outcome = {durationMs: number} | {error: string}
/**
 * Measures an action until expected content reaches the DOM, using only the
 * browser frame's clock.
 *
 * Use this to measure data change responsivness, rather than all pixels being updated where they should be.
 * (That can come with more shipping of UI)
 *
 * With startOn, timing begins in a capturing click listener before app handlers.
 * Otherwise, timing begins when the browser observer is initialized, before
 * Playwright invokes the `action`.
 *
 * Be aware this measurement will include network, backend propagation, and DOM rendering.
 * Completion is recorded even if there's some part of the action takes longer
 * than what is being measured (i.e., its promise hasn't resolved.)
 *
 * Use a stable scope in the app's frame and exact expected text after trimming.
 * The target may initially be absent. Full navigation that destroys the
 * scope is currently unsupported.
 *
 * Observers, listeners, and timeouts are removed on completion, timeout, or action failure.
 * @internal
 */
export async function measureBrowserTiming({
  scope,
  action,
  timeout = 30_000,
  ...options
}: BrowserTimingOptions): Promise<number> {
  if (!Number.isFinite(timeout) || timeout <= 0) {
    throw new Error('Browser timing timeout must be a positive finite number')
  }

  const timer = await scope.evaluateHandle(
    (root, {target, expectedText, startOn, timeoutMs}) => {
      const isMatchingExpectedText = () =>
        root.querySelector(target)?.textContent?.trim() === expectedText
      //
      // already-matching text is rejected to prevent stale content from producing a fast result
      if (isMatchingExpectedText())
        throw new Error('Browser timing target already contains the expected text')

      // Validate the click selector before installing observers/listeners.
      if (startOn) root.querySelector(startOn)

      let startedAt: number | undefined
      let durationMs: number | undefined
      let actionFinished = false
      let finished = false
      const browser = root.ownerDocument.defaultView!
      const observer = new MutationObserver(() => {
        if (startedAt !== undefined && isMatchingExpectedText()) {
          durationMs = performance.now() - startedAt
          observer.disconnect()
          if (actionFinished) finish({durationMs})
        }
      })
      const onClick = (event: Event) => {
        if (event.target instanceof Element && event.target.closest(startOn!)) {
          startedAt ??= performance.now()
        }
      }

      // capture a promise to return the result (duration or error)
      // to the outer scope when the task is completed
      let resolveResult: (outcome: Outcome) => void = () => {}
      const result = new Promise<Outcome>((resolve) => {
        resolveResult = resolve
      })

      // declare the completion / cleanup task
      const finish = (outcome: Outcome) => {
        if (finished) return
        finished = true
        observer.disconnect()
        root.removeEventListener('click', onClick, true)
        browser.clearTimeout(timeoutId)
        resolveResult(outcome)
      }

      const timeoutId = browser.setTimeout(() => {
        const pending = durationMs === undefined ? target : 'action to settle'
        finish({error: `Browser timing timed out waiting for ${pending}`})
      }, timeoutMs)
      observer.observe(root, {subtree: true, childList: true, characterData: true})
      if (startOn) root.addEventListener('click', onClick, true)
      else startedAt = performance.now()

      // Resolve failures as data so a timeout during action does not cause an
      // unhandled rejection before the runner reads the result.
      return {
        result,
        completeAction: () => {
          actionFinished = true
          if (durationMs !== undefined) finish({durationMs})
        },
        cancel: () => finish({error: 'Browser timing cancelled'}),
      }
    },
    {...options, timeoutMs: timeout},
  )

  try {
    const [durationMs] = await Promise.all([
      timer.evaluate(async (value) => {
        const outcome = await value.result
        if ('error' in outcome) throw new Error(outcome.error)
        return outcome.durationMs
      }),
      Promise.resolve()
        .then(action)
        .then(() => timer.evaluate((value) => value.completeAction())),
    ])
    return durationMs
  } finally {
    // Preserve the action's error if navigation destroyed the original frame.
    await timer.evaluate((value) => value.cancel()).catch(() => {})
    await timer.dispose()
  }
}

/**
 * Repeats an action-to-DOM measurement sequentially, appending the benchmark name and
 * median in milliseconds to `benchmarks.txt` in the Playwright project's output directory.
 * The callback receives an index starting at 0 and supplies options for `measureBrowserTiming`;
 * use fresh expected text for each sample.
 * The observer verifies the expected DOM text, so no separate text assertion is needed.
 *
 * Defaults to five samples; override with `{samples: 10}` as the third argument.
 * Returns samples in execution order and their median. Measurement failures stop the run.
 * Uses the same browser clock, timing boundaries, and cleanup as `measureBrowserTiming`.
 * @internal
 */
export function benchmarkWithBrowserTiming(
  name: string,
  createOptions: (index: number) => BrowserTimingOptions,
  options: BenchmarkOptions = {},
): Promise<{samples: number[]; median: number}> {
  return benchmark(name, (index) => measureBrowserTiming(createOptions(index)), options)
}
