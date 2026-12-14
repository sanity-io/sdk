import {mkdirSync, readFileSync, writeFileSync} from 'node:fs'
import {join} from 'node:path'
import process from 'node:process'

// Writes a changeset for a Renovate dependency update so the bump ships a patch
// release through Changesets. Renovate calls this from `postUpgradeTasks` with
// template vars:
//   pnpm changeset:renovate <branchName> <depName@newVersion>...
// The filename is derived from the branch so a rebase overwrites the same file
// (deterministic) and a grouped PR produces a single changeset.
const [branchName, ...deps] = process.argv.slice(2)

if (!branchName) {
  throw new Error('Usage: changeset-renovate <branchName> <depName@newVersion>...')
}

// Dev dependencies count: build tooling such as Panda CSS changes the published output.
const affected = ['packages/core', 'packages/react']
  .map((dir) => JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')))
  .filter((pkg) => {
    const listed = {...pkg.dependencies, ...pkg.devDependencies}

    return deps.some((dep) => Object.hasOwn(listed, dep.slice(0, dep.lastIndexOf('@'))))
  })
  .map((pkg) => pkg.name)

if (affected.length === 0) {
  process.exit(0)
}

const slug = branchName
  .toLowerCase()
  .replace(/[^a-z0-9]+/g, '-')
  .replace(/^renovate-/, '')
const body = `Update dependencies: ${deps.map((dep) => `\`${dep}\``).join(', ')}`

const contents = `---
${affected.map((name) => `'${name}': patch`).join('\n')}
---

${body}
`

mkdirSync('.changeset', {recursive: true})
writeFileSync(join('.changeset', `renovate-${slug}.md`), contents)
