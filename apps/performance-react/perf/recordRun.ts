import {execFileSync} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {mkdir, writeFile} from 'node:fs/promises'
import path from 'node:path'

import {type FullConfig} from '@playwright/test'

function git(...args: string[]): string | null {
  try {
    return execFileSync('git', args, {encoding: 'utf8', stdio: 'pipe'}).trim()
  } catch {
    // Benchmarks can also run from an exported source tree without Git.
    return null
  }
}

/** Capture the revision before tests run, even if the report is generated later. */
export default async function recordRun(config: FullConfig): Promise<void> {
  const output = config.projects[0].outputDir
  const status = git('status', '--porcelain')
  const run = {
    id: randomUUID(),
    startedAt: new Date().toISOString(),
    git: {
      sha: git('rev-parse', 'HEAD'),
      branch: git('branch', '--show-current') || null,
      dirty: status === null ? null : status.length > 0,
    },
    ci: process.env['CI'] === 'true',
  }
  await mkdir(output, {recursive: true})
  await writeFile(path.join(output, 'metadata.json'), JSON.stringify(run))
}
