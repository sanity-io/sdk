import {readFile} from 'node:fs/promises'

import {createClient} from '@sanity/client'

import {toBenchmarkDocument} from '../helpers/benchmarkRun'
import {loadEnvFiles} from '../helpers/loadEnvFiles'

const report = 'apps/performance-react/perf/test-results/run.json'
const data = await readFile(report, 'utf8').catch((error: NodeJS.ErrnoException) => {
  if (error.code === 'ENOENT') throw new Error('No benchmark report. Run pnpm report:perf first.')
  throw error
})

loadEnvFiles()
const token = process.env['SDK_E2E_SESSION_TOKEN']
if (!token) throw new Error('SDK_E2E_SESSION_TOKEN is required to store benchmark results')

// Fixture datasets may be deleted after testing. Keep run history in staging's stable dataset.
const client = createClient({
  apiHost: 'https://api.sanity.work',
  projectId: '3j6vt2rg',
  dataset: 'production',
  apiVersion: '2025-06-01',
  useCdn: false,
  token,
})
const stored = await client.createOrReplace(toBenchmarkDocument(JSON.parse(data)))
process.stdout.write(`Stored ${stored._id} in staging 3j6vt2rg/production\n`)
