import {mkdirSync, readFileSync, writeFileSync} from 'node:fs'
import {join} from 'node:path'
import process from 'node:process'

// Writes a changeset for a Renovate dependency update so the bump ships a patch
// release through Changesets. Renovate calls this from `postUpgradeTasks` with
// template vars:
//   pnpm changeset:renovate <branchName> <packageFile:depName@newVersion>...
// The filename is derived from the branch so a rebase overwrites the same file
// (deterministic) and a grouped PR produces a single changeset.
const [branchName, ...args] = process.argv.slice(2)

if (!branchName) {
  throw new Error('Usage: changeset-renovate <branchName> <packageFile:depName@newVersion>...')
}

const upgrades = args.map((arg) => {
  const [packageFile, dep] = [arg.slice(0, arg.indexOf(':')), arg.slice(arg.indexOf(':') + 1)]

  return {packageFile, dep, name: dep.slice(0, dep.lastIndexOf('@'))}
})

const released = new Set()
const affected = []

for (const dir of ['packages/core', 'packages/react']) {
  const manifest = join(dir, 'package.json')
  const pkg = JSON.parse(readFileSync(manifest, 'utf8'))
  // Dev dependencies count: build tooling such as Panda CSS changes the published output.
  const listed = {...pkg.dependencies, ...pkg.devDependencies}
  const bumped = upgrades.filter(
    ({packageFile, name}) =>
      Object.hasOwn(listed, name) &&
      (packageFile === manifest ||
        (packageFile === 'pnpm-workspace.yaml' && listed[name].startsWith('catalog:'))),
  )

  if (bumped.length > 0) {
    affected.push(pkg.name)
  }

  for (const {dep} of bumped) {
    released.add(dep)
  }
}

if (affected.length === 0) {
  process.exit(0)
}

const slug = branchName
  .toLowerCase()
  .replace(/[^a-z0-9]+/g, '-')
  .replace(/^renovate-/, '')
const body = `Update dependencies: ${[...released].map((dep) => `\`${dep}\``).join(', ')}`

const contents = `---
${affected.map((name) => `'${name}': patch`).join('\n')}
---

${body}
`

mkdirSync('.changeset', {recursive: true})
writeFileSync(join('.changeset', `renovate-${slug}.md`), contents)
