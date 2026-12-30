import {appendFile, mkdir} from 'node:fs/promises'
import path from 'node:path'

import {test} from '@playwright/test'

/** Options for collecting benchmark samples. */
export interface BenchmarkOptions {
  /** How many times to run the measurement callback, one run at a time. Defaults to five. */
  samples?: number
}

/**
 * Repeats a measurement five times by default and reports the median duration.
 * Each sample is the duration returned by one call to `measure`. For example, loading
 * a page of five projections once produces one sample; repeating that action five
 * times produces five samples.
 *
 * This function does not start a timer itself. The callback performs the action and
 * returns its measured duration in milliseconds, usually from `measureBrowserTiming`.
 * Calls run one at a time, with indices 0 through 4 by default. Use the index to give
 * each run fresh input, so content left over from the previous run cannot satisfy it.
 *
 * Keep setup, actions, and correctness assertions needed for each run inside the
 * callback. Only the duration it returns counts toward the result.
 *
 * Returns all sample durations in execution order and their median (the middle value
 * after sorting, or the average of the two middle values for an even sample count).
 * Appends the benchmark name and median to `benchmarks.txt` in the Playwright project's
 * output directory. Must be called inside a Playwright test.
 *
 * @example
 * Inside a Playwright test, with `app` from `getPageContext(page)`, measure a screen
 * that echoes an input's value into a status bar:
 * ```ts
 * const result = await benchmark(
 *   'input-to-status-bar',
 *   async (index) => {
 *     const expectedText = `Text sample ${index}`
 *     return measureBrowserTiming({
 *       scope: app.locator('html'),
 *       target: '[data-testid="status-bar"]',
 *       expectedText,
 *       // The timer is armed before filling the input.
 *       action: () => app.getByTestId('status-input').fill(expectedText),
 *     })
 *   },
 *   {samples: 5}, // Repeat the fill-and-wait measurement five times.
 * )
 * // result.samples contains five durations in milliseconds.
 * // result.median summarizes those five durations.
 * ```
 * @internal
 */
export async function benchmark(
  name: string,
  measure: (index: number) => Promise<number>,
  {samples: sampleCount = 5}: BenchmarkOptions = {},
): Promise<{samples: number[]; median: number}> {
  if (!Number.isSafeInteger(sampleCount) || sampleCount <= 0) {
    throw new Error('Benchmark samples must be a positive safe integer')
  }

  const samples: number[] = []
  for (let index = 0; index < sampleCount; index++) {
    const durationMs = await measure(index)
    if (!Number.isFinite(durationMs) || durationMs < 0) {
      throw new Error('Benchmark duration must be a non-negative finite number')
    }
    samples.push(durationMs)
  }

  const sorted = [...samples].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  const median =
    sorted.length % 2 === 0 ? sorted[middle - 1] / 2 + sorted[middle] / 2 : sorted[middle]
  const outputDir = test.info().project.outputDir
  await mkdir(outputDir, {recursive: true})
  await appendFile(path.join(outputDir, 'benchmarks.txt'), `${name}: ${median.toFixed(1)} ms\n`)
  await appendFile(
    path.join(outputDir, 'benchmarks.jsonl'),
    `${JSON.stringify({name, samples, median})}\n`,
  )
  return {samples, median}
}
