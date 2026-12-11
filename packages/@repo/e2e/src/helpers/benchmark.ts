import {appendFile, mkdir} from 'node:fs/promises'
import path from 'node:path'

import {test} from '@playwright/test'

/** Options for collecting benchmark samples. */
export interface BenchmarkOptions {
  /** Number of sequential measurements to collect. Defaults to five. */
  samples?: number
}

/**
 * Runs measurements sequentially and appends the benchmark name and median in milliseconds
 * to `benchmarks.txt` in the Playwright project's output directory.
 * Must be called inside a Playwright test.
 * The callback receives an index starting at 0 so each iteration can use fresh values,
 * and returns a duration in milliseconds.
 *
 * Keep per-sample actions and correctness assertions inside the function passed to `benchmark`.
 *
 * Defaults to five samples, configurable with the third argument's `samples` option.
 * Returns samples in execution order and their median.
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
  return {samples, median}
}
