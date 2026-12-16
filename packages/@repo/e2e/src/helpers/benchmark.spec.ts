import {readFile} from 'node:fs/promises'
import path from 'node:path'

import {expect, test} from '@playwright/test'

import {benchmark} from './benchmark'

test('appends readable benchmark medians to one file in the project output directory', async () => {
  await benchmark('first benchmark', async () => 10, {samples: 1})
  await benchmark('second benchmark', async () => 20, {samples: 1})

  const results = await readFile(path.join(test.info().project.outputDir, 'benchmarks.txt'), 'utf8')
  expect(results).toContain('first benchmark: 10.0 ms\nsecond benchmark: 20.0 ms\n')
})

for (const {durations, median} of [
  {durations: [100, 2, 30, 0, 4], median: 4},
  {durations: [10, 2, 8, 4], median: 6},
  {durations: [0], median: 0},
]) {
  test(`summarizes ${durations.length} samples without reordering them`, async () => {
    const result = await benchmark('summary', async (index) => durations[index], {
      samples: durations.length,
    })
    expect(result).toEqual({samples: durations, median})
  })
}

test('awaits each sample before starting the next and defaults to five samples', async () => {
  let finishFirst = () => {}
  const firstSample = new Promise<number>((resolve) => {
    finishFirst = () => resolve(10)
  })
  const indices: number[] = []
  const result = benchmark('sequential', async (index) => {
    indices.push(index)
    return index === 0 ? firstSample : index
  })
  // The first measurement is still pending, so no later measurement may start.
  expect(indices).toEqual([0])
  finishFirst()
  await result
  expect(indices).toEqual([0, 1, 2, 3, 4])
})

test('stops sampling when a measurement fails', async () => {
  const indices: number[] = []
  const failure = new Error('Write failed')
  await expect(
    benchmark('failure', async (index) => {
      indices.push(index)
      if (index === 1) throw failure
      return 10
    }),
  ).rejects.toBe(failure)
  expect(indices).toEqual([0, 1])
})

test('rejects invalid sample counts before measuring', async () => {
  let measured = false
  for (const samples of [0, -1, 1.5, NaN, Infinity]) {
    await expect(
      benchmark(
        'invalid count',
        async () => {
          measured = true
          return 10
        },
        {samples},
      ),
    ).rejects.toThrow('positive safe integer')
  }
  expect(measured).toBe(false)
})

test('rejects invalid durations', async () => {
  for (const duration of [-1, NaN, Infinity]) {
    await expect(benchmark('invalid duration', async () => duration)).rejects.toThrow(
      'non-negative finite number',
    )
  }
})
