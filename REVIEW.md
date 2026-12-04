# Review instructions

These instructions add to Code Review's default guidance. Nothing here lowers a
finding's severity or removes a class of real defect from review.

`packages/core` publishes as `@sanity/sdk` and `packages/react` as
`@sanity/sdk-react`. Both are published under semver, so public API surface
and release plumbing matter as much as the code itself.

## The standard

Judge every change by one question: does it improve the overall health of the
codebase? A change that does should pass, even if it isn't perfect. There is
no perfect code, only better code.

- Important is for what makes the codebase worse: wrong behavior, a security
  defect, or code that is harder to maintain, read or understand than before.
- Anything that could be better but doesn't make the codebase worse is a Nit
  at most, and the author can ignore it.
- Technical facts and data overrule opinions and personal preferences.

## Evidence

Every finding cites the `file:line` in the change that it is about. A claim
about behavior elsewhere also cites the `file:line` that shows that behavior,
not an inference from a name. Post no finding without that evidence.

## Conventions

Per-path conventions live in `.claude/rules/`, each with a `paths:`
frontmatter pattern. Read the ones that match the changed files and report
violations. Repo-wide standards are in `AGENTS.md`. When the change adds or
changes RxJS, read `.claude/skills/rxjs-like-a-pro/SKILL.md` and report the
patterns it lists as anti-patterns.

## Report as Important

- A breaking change to anything reachable from a package's public entry
  points without a major changeset: a removed or renamed export, a new
  required or removed parameter, a narrowed parameter type, a changed return
  type, an exported type that existing consumers would fail to satisfy, or a
  changed default that alters runtime behavior for current callers.
- React leaking into `packages/core`: a React import, hook, JSX or
  React-specific type under `packages/core/src/`, or a React package in its
  `package.json`.
- A change to `packages/core` behavior, types or exports that
  `packages/react` needs to follow, where the change updates one and not the
  other.
- A `catalog:` entry added to `dependencies` in `packages/core/package.json`
  or `packages/react/package.json` without adding the package to
  `matchPackageNames` on the "Catalog runtime deps of the published packages"
  rule in `.github/renovate.json`. Without it, Renovate bumps the dependency
  with no changeset and the fix misses its patch release, and no CI check
  catches it. Inline runtime dependencies, `devDependencies` and
  `peerDependencies` are covered already.

## Always check

- Bugs and logic errors
- Security vulnerabilities
- Performance problems
- Missing error handling
- Missing tests for non-trivial logic changes. Tests live next to the source
  file they cover.
- A new dependency that is not clearly necessary, or that duplicates one
  already in the dependency tree
- Code that doesn't match the conventions of the same package

## Major dependency upgrades

On a pull request that raises a dependency by a major version, the risk is in
code the diff doesn't touch:

- Read the release notes for every major version between the old and the new
  one, and link the entry that backs each finding. If you can't find release
  notes, say so instead of guessing what changed.
- Check every usage of the package in the repository (imports, calls, types,
  config) against the new version, and report code that uses a removed or
  changed API.
- Report peer dependencies, config files or build tooling that need to change
  to match.

## Nits

Report at most five Nits per review. A style point that no repository rule
backs is a personal preference: report it only where the change is
inconsistent with the code around it.

## Do not report

- Anything CI already fails on: `pnpm lint` errors (including `any`, missing
  TSDoc on exports and unused imports), type errors, and the dead code,
  duplication and complexity that the Fallow audit reports. CI doesn't check
  formatting or import order, and `pnpm lint` fixes import order without
  failing, so report a file that `oxfmt` would change as one Nit for the
  whole review.
- `pnpm-lock.yaml`. Review the manifest change that produced it, and report a
  lockfile change that no manifest change explains.
- `CHANGELOG.md` files, which Changesets writes from changeset summaries.
  Review the changeset instead.
