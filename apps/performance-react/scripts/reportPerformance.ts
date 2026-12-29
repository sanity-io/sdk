import {readFile, writeFile} from 'node:fs/promises'
import path from 'node:path'

const output = 'apps/performance-react/perf/test-results'
const [metadata, lastRun, timings] = await Promise.all(
  ['metadata.json', '.last-run.json', 'benchmarks.jsonl'].map((file) =>
    readFile(path.join(output, file), 'utf8'),
  ),
).catch((error: NodeJS.ErrnoException) => {
  if (error.code === 'ENOENT')
    throw new Error('Missing benchmark results. Run pnpm test:perf first.')
  throw error
})

const scenarios = timings
  .trim()
  .split('\n')
  .map((line): unknown => JSON.parse(line))
const status = JSON.parse(lastRun).status === 'passed' ? 'passed' : 'failed'
const report = {...JSON.parse(metadata), status, scenarios}
await writeFile(path.join(output, 'run.json'), JSON.stringify(report, null, 2))
process.stdout.write(`Wrote ${scenarios.length} benchmark results to ${output}/run.json\n`)
