interface BenchmarkRun {
  id: string
  startedAt: string
  git: {sha: string; branch: string | null}
  ci: boolean
  status: 'passed' | 'failed'
  scenarios: {name: string; samples: number[]; median: number}[]
}

interface BenchmarkDocument extends Omit<BenchmarkRun, 'id' | 'scenarios'> {
  _id: string
  _type: 'benchRun'
  scenarios: (BenchmarkRun['scenarios'][number] & {_key: string})[]
}

/** Shape one SDK run for Sanity, retaining its identity across repeated uploads. */
export function toBenchmarkDocument(run: BenchmarkRun): BenchmarkDocument {
  if (!run.id || !run.scenarios.length) throw new Error('Missing benchmark run ID or results')
  return {
    _id: `sdkBenchRun.${run.id}`,
    _type: 'benchRun',
    startedAt: run.startedAt,
    git: {sha: run.git.sha, branch: run.git.branch},
    ci: run.ci,
    status: run.status,
    scenarios: run.scenarios.map(({name, samples, median}, index) => ({
      _key: `scenario-${index}`,
      name,
      samples,
      median,
    })),
  }
}
