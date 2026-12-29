import {execFileSync} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {mkdir, writeFile} from 'node:fs/promises'
import path from 'node:path'

import {type FullConfig} from '@playwright/test'

/** Capture the revision before tests run, even if the report is generated later. */
export default async function recordRun(config: FullConfig): Promise<void> {
  const output = config.projects[0].outputDir
  const git = (args: string[]) => execFileSync('git', args, {encoding: 'utf8'}).trim()
  const run = {
    id: randomUUID(),
    startedAt: new Date().toISOString(),
    git: {sha: git(['rev-parse', 'HEAD']), branch: git(['branch', '--show-current']) || null},
    ci: Boolean(process.env['CI']),
  }
  await mkdir(output, {recursive: true})
  await writeFile(path.join(output, 'metadata.json'), JSON.stringify(run))
}
