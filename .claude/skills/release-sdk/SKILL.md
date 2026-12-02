---
name: release-sdk
description: >
  Release @sanity/sdk and @sanity/sdk-react: ship a stable release end to end after one human
  approval (draft the changelog in the session, merge the Changesets "chore: release" Version PR,
  wait for npm, forward the Slack announcement, and, when the release has user-facing changes,
  create a draft docs changelog entry and ask editorial to review it), cut a release candidate (rc)
  from a branch, or publish an experimental branch snapshot. Use when asked to "release the SDK", "cut a
  release", "ship the next version", "publish an rc", "merge the release PR", or "write the SDK
  changelog entry".
---

# Release the Sanity SDK

Both packages are version-fixed by Changesets, so they always ship the same version. CI does the
publishing. Your job is to check what is going out, get a human's approval, then drive the
release through to the announcement and, if users need one, a draft changelog entry.

Pick the flow:

- **Stable release**: ship what is on `main` to `latest`. See below.
- **Release candidate**: publish a branch to the `rc` dist-tag. See
  [Release candidate](#release-candidate).
- **Branch snapshot**: a throwaway build under a custom dist-tag such as `experimental`. See
  [Branch snapshot](#branch-snapshot).
- **Changelog entry only** for a version that's already out: run step 2 against the GitHub
  release instead of the PR, then steps 8 to 10. Step 10 needs the `ts` of the version's
  `#coordination-releases` crosspost: search for `sdk-vX.Y.Z in:#coordination-releases`, and
  run step 7 if there isn't one.

Everything happens in the `sanity-io/sdk` GitHub repo. Every `gh` command passes
`-R sanity-io/sdk`, so it targets that repo whatever the current directory or its git remote.
Keep the flag on any `gh` command you add.

Check npm with `curl` against the registry, not `npm view`. Inside this repo `npm view` fails
with `EBADDEVENGINES` because of the `devEngines` Node pin.

## Requirements

Check these before step 1 and tell the user up front about anything missing, before you
start the release:

| Needs | Used for | Tools to look for |
|---|---|---|
| `gh`, signed in with merge access to `sanity-io/sdk` | the Version PR, workflows, the release | `gh auth status` |
| Slack MCP | the heads-up, the crosspost, the editorial ping | names ending in `slack_search_channels`, `slack_search_public`, `slack_read_channel`, `slack_send_message` |
| Sanity MCP, with access to project `3do82whm` | the docs version document and the changelog draft | names ending in `query_documents`, `create_documents`, `get_project_studios` |

MCP tool names have a prefix that depends on how the server was installed, such as
`mcp__claude_ai_Slack__` or `mcp__Sanity__`, so match on the end of the name. Tools can be
deferred: if ToolSearch can load them, they're available.

Use the production Sanity MCP (`https://mcp.sanity.io`). If more than one Sanity server is
connected, check its URL with `claude mcp list` and never use a staging one. Staging servers
have the same tool names, but the docs project doesn't exist there.

This file is in a public repo, so it names Slack channels but not their IDs. Look up each ID by
name with `slack_search_channels` the first time you need it.

If an MCP server is missing, tell the user how to add it, then let them choose to add it first or
go on without it:

- **Slack**: connect Slack under claude.ai connectors, or install the Slack plugin in Claude Code.
  Without it, you draft each Slack message and the user posts it, then gives you the
  `#coordination-releases` link for the editorial thread.
- **Sanity**: run `claude mcp add --transport http Sanity https://mcp.sanity.io` and sign in.
  Without it, you can't look up the version document or create the draft. Give the user the
  approved entry as Markdown to paste into the docs Studio as a new App SDK changelog entry.
  Sanity is only needed when the
  release gets a changelog entry, so don't block a release with no entry on it.

## Stable release

The flow has three phases: review, a single approval gate, then an automated run. Before the gate,
do nothing anyone else can see without asking. After the gate, run every step below without
asking again, unless something goes wrong.

### Phase 1: Review

#### 1. Find and summarize the Version PR

Changesets keeps one open Version PR, titled `chore: release`, on the `changeset-release/main`
branch.

```bash
gh pr list -R sanity-io/sdk --head changeset-release/main --state open --json number,title,url,headRefOid
gh pr view -R sanity-io/sdk <number> --json body,statusCheckRollup,reviewDecision,mergeStateStatus
```

The PR body lists the pending changelog entries for each package. Summarize for the user:

- the new version
- the features and fixes going out, sorted into **user-facing** and **internal**
- any breaking changes to user-facing APIs
- whether the checks pass and the PR can merge. `BLOCKED` with `REVIEW_REQUIRED` and green
  checks is normal: the approval in step 4 clears it.

Record `headRefOid`. If there's no open Version PR, nothing is pending, so stop.

**Internal, not user-facing:** anything for the Dashboard or workbench, such as
`@sanity/sdk/dashboard`, the dashboard view hooks (`useView`, `usePanel`, `useTile`,
`useAssetSource`), favorites and the message bus. The same goes for dependency updates,
refactors, tests and tooling. Don't flag breaking changes in internal APIs; they're expected.
When you can't tell whether an item is user-facing, read its PR, and ask the user if it's still
unclear.

#### 2. Draft the changelog in the session

Write the changelog entry and show it to the user in the session, as Markdown with the suggested
title. Follow the writing rules in [references/changelog-entry.md](references/changelog-entry.md),
and include only the user-facing items. Don't write anything to Studio yet.

Then ask whether this release needs a user-facing changelog entry. Recommend one:

- **No entry** when nothing user-facing is going out. Say so instead of drafting, and skip the
  draft.
- **Entry** otherwise, and ask for any edits to the draft.

Record the answer: it decides what steps 7 to 10 do.

#### 3. Heads-up in #sdk-internal

Draft a short note for `#sdk-internal`: you're about to release `vX.Y.Z`, with the PR link and
the main changes. Ask the user whether to post it with the Slack tools or post it themselves.
Then the user waits for objections or last-minute merges.

### Phase 2: The approval gate

Ask the user for a single go-ahead, listing exactly what happens next. With a changelog entry:

> Ship vX.Y.Z? This will:
>
> 1. approve and squash-merge PR #N
> 2. wait for the Release workflow to publish to npm
> 3. crosspost the #rd-sdk release-notes post to #coordination-releases
> 4. create the changelog entry above as a **draft** in the docs Studio
> 5. ask @editorial to review it, in the crosspost's thread
>
> Nothing is published to the docs site.

Without one, items 4 and 5 become: "say in the crosspost that there are no user-facing changes".

Continue only on a clear yes. That yes covers steps 4 to 11 for this version.

### Phase 3: Automated run

#### 4. Re-check, approve and merge

Re-fetch the PR. If `headRefOid` has changed since step 1, someone merged more changes, and the
user approved a different release. Summarize what's new, update the draft, and ask again.

```bash
gh pr review -R sanity-io/sdk <number> --approve
gh pr merge -R sanity-io/sdk <number> --squash
gh pr view -R sanity-io/sdk <number> --json mergeCommit --jq .mergeCommit.oid
```

Record the merge commit SHA. GitHub doesn't let you approve your own PR. The Version PR is opened
by a bot, so that's normally fine. If the merge is blocked by failing checks or branch
protection, stop and report. Never use `--admin`.

#### 5. Wait for the Release workflow

The merge pushes to `main`, which runs the **Release** workflow (`.github/workflows/release.yml`).
With no changesets left, the workflow does all of this:

- publishes `@sanity/sdk`, then `@sanity/sdk-react`, to npm
- creates the `sdk-vX.Y.Z` tag and GitHub release
- moves the `next` dist-tag
- uploads the auto-update bundles
- marks the Linear issues Shipped

The run can take a few seconds to appear, and until it does, `gh run list --limit 1` returns the
previous release's run. Wait for the run on the merge commit, then watch it. Run this in the
background and wait for it to finish. Don't poll.

```bash
sha=<merge commit SHA>
for i in $(seq 1 60); do
  id=$(gh run list -R sanity-io/sdk --workflow release.yml --branch main --limit 5 \
    --json databaseId,headSha --jq ".[] | select(.headSha==\"$sha\") | .databaseId" | head -1)
  [ -n "$id" ] && break
  sleep 5
done
echo "RUN_ID=$id"
gh run watch -R sanity-io/sdk "$id" --exit-status > /dev/null
gh run view -R sanity-io/sdk "$id" --json conclusion,jobs --jq '{conclusion, jobs: [.jobs[] | {name, conclusion}]}'
```

If a job fails, read `gh run view -R sanity-io/sdk <run-id> --log-failed` and report it. Every
publish step is idempotent, so "Re-run failed jobs" (`gh run rerun -R sanity-io/sdk <run-id>
--failed`) is safe: versions that are already on npm are skipped. Rerun once at most, and only if
the failure looks transient, like a network error or a timeout on the registry. Otherwise stop
and hand it back to the user.

#### 6. Verify on npm

```bash
curl -s https://registry.npmjs.org/-/package/@sanity/sdk/dist-tags
curl -s https://registry.npmjs.org/-/package/@sanity/sdk-react/dist-tags
gh release view -R sanity-io/sdk sdk-vX.Y.Z --json url,publishedAt
```

`latest` must be `X.Y.Z` for both packages, and the GitHub release must exist. Record its
`publishedAt` for step 7.

#### 7. Forward the announcement

Publishing the GitHub release triggers `release-notes.yml`, which posts "New SDK Release
Published!" with the release notes to `#rd-sdk`.

1. Find the post with `slack_search_public`: query `"New SDK Release Published" sdk-vX.Y.Z
   in:#rd-sdk`, with `include_bots: true` and `include_context: false`. Keep the default
   `detailed` format: the concise one leaves out the permalink. The result's text can come back
   empty, so the version in the query is what keeps you off an earlier release's post. The post
   can take a minute to arrive and to show up in search.
2. If search hasn't indexed it yet, read `#rd-sdk` with `slack_read_channel`, with `oldest` set
   to the release's `publishedAt` as a Unix timestamp and `response_format: "detailed"`. The
   concise format leaves out each message's `ts`. Build the permalink as
   `https://<workspace host>/archives/<channel ID>/p<ts without the dot>`. Take the workspace
   host from a link a Slack tool gave you earlier, such as the heads-up's `message_link`.
3. Post in `#coordination-releases`:
   - **With a changelog entry**: just `:crosspost: <permalink>`. Slack unfurls the original post
     under it.
   - **Without one**: `:crosspost: <permalink>` and, on the next line, "No user-facing changes in
     this release, so there's no changelog entry."

Record the `ts` of your `#coordination-releases` post: the `@editorial` ping goes in its thread.

If the `#rd-sdk` post never shows up, check the `release-notes.yml` run and report it. Don't post
your own copy of the notes.

Without a changelog entry, skip to step 11.

#### 8. Wait for the docs version document

Publishing the release also runs **Upload Docs** (`.github/workflows/upload-docs.yml`). It
uploads the TypeDoc reference and creates the `apiVersion` document the changelog entry needs.

```bash
gh run list -R sanity-io/sdk --workflow upload-docs.yml --event release --limit 1 --json databaseId,headBranch,status,conclusion
gh run watch -R sanity-io/sdk <run-id> --exit-status
```

Check that `headBranch` is `sdk-vX.Y.Z`. The run has often finished by now, so skip the watch if
it has. Then find the version document in the docs project (project `3do82whm`, dataset `next`):

```groq
*[_type == "apiVersion"
  && platform._ref == "e7fa62bc-7715-4c49-962e-08c06efb4ca1"
  && semver == $version][0]{_id, semver, date}
```

If it's missing after the workflow succeeds, stop and tell the user. The entry can't be linked
without it.

#### 9. Create the draft changelog entry

Create the entry the user approved in step 2, as a draft `apiChange` document. Follow
"Creating the draft in Studio" in [references/changelog-entry.md](references/changelog-entry.md).

Create a draft only. Never publish it, and never create or edit content releases.

#### 10. Ask editorial to review

Reply in the thread of your `#coordination-releases` post (`thread_ts` from step 7):

> <!subteam^EDITORIAL_GROUP_ID> here is the changelog entry for SDK vX.Y.Z: <Studio link>

Plain `@editorial` text doesn't notify anyone, so you need the `@editorial` user group's ID. Find
it with `slack_search_public`: query `editorial changelog in:#coordination-releases`. Other
teams' changelog requests mention the group, and the search tool shows that mention as `<@S…>`
rather than Slack's raw `<!subteam^S…>`. User group IDs start with `S`, so take the one that
keeps coming up in those requests, and post it in the `<!subteam^…>` form above. If you can't
find it, post without the mention and ask the user to add it.

After posting, read the reply back. If the mention didn't turn into a real ping, tell the user.

#### 11. Hand off

Report to the user:

- the version and the npm and GitHub release links
- the `#coordination-releases` post
- with a changelog entry: the Studio link, the title, the editorial thread, and anything you
  weren't sure about while drafting

If someone asked for this release in `#rd-sdk` or `#sdk-internal`, offer to reply in their thread
that it's out.

With a changelog entry, a human still reviews the draft in Studio and publishes it after
editorial approves. The entry then appears on
<https://www.sanity.io/docs/changelog?product=e7fa62bc-7715-4c49-962e-08c06efb4ca1> once the
docs site next rebuilds. That can take until the next day.

## Release candidate

An rc publishes to the `rc` dist-tag and never touches `latest`. Users opt in with
`npm install @sanity/sdk@rc @sanity/sdk-react@rc`. The full rules are in `CONTRIBUTING.md` under
"Release candidates". Confirm with the user before each step that others can see: the force-push,
the dispatch, and the Slack note.

1. **Pick the branch.** The workflow refuses to run on `main`. Use a feature branch, or the
   shared `rc` branch. To make `rc` match `main`, reset it:

   ```bash
   git fetch origin
   git checkout rc
   git reset --hard origin/main
   git push --force origin rc
   ```

2. **Check for a changeset.** The branch needs at least one top-level changeset in `.changeset/`.
   The bump type sets the version: a minor changeset gives `X.(Y+1).0-rc.0`, a major one gives
   `(X+1).0.0-rc.0`. There's no input for this, so to cut a major rc, the branch needs a major
   changeset.

3. **Dispatch the workflow.** As in step 5, the new run takes a few seconds to appear, so
   record the latest run first and wait for a different one. Run this in the background.

   ```bash
   branch=<branch>
   latest() {
     gh run list -R sanity-io/sdk --workflow release-rc.yml --branch "$branch" --limit 1 \
       --json databaseId --jq '.[0].databaseId // empty'
   }
   prev=$(latest)
   gh workflow run -R sanity-io/sdk release-rc.yml --ref "$branch"
   for i in $(seq 1 60); do
     id=$(latest)
     [ -n "$id" ] && [ "$id" != "$prev" ] && break
     sleep 5
   done
   echo "RUN_ID=$id"
   gh run watch -R sanity-io/sdk "$id" --exit-status > /dev/null
   ```

   The workflow enters pre-release mode, bumps the versions, builds, publishes to `rc`, and
   commits `.changeset/pre.json` and the bumped versions back to the branch.

4. **Verify** the `rc` tag in the npm registry, using the same `curl` commands as step 6.

5. **Tell #sdk-internal** that the rc is out, with the version and install command.

**The next rc (`rc.N+1`).** Pull the bot's commit (`git pull`), push a fix with its own
changeset, and dispatch again. Without a new top-level changeset, the workflow stops at the
"Require a changeset" step.

**Before merging an rc branch into `main`**, exit pre-release mode:

```bash
pnpm changeset pre exit
git commit -am "chore: exit rc pre-release mode"
git push
```

Never merge a branch whose `.changeset/pre.json` still has `"mode": "pre"`, because it would put
`main` into pre-release mode. Check that before you approve any PR from an rc branch.

## Branch snapshot

To let someone try a branch without an rc, dispatch **Release - Branch**
(`.github/workflows/release-branch.yml`) with a dist-tag, after the user confirms:

```bash
gh workflow run -R sanity-io/sdk release-branch.yml --ref <branch> -f tag=experimental-<feature>
```

The tag must be lowercase letters, digits and hyphens, starting with a letter. `latest`, `next`
and `rc` are reserved. The branch needs a changeset. Nothing is committed back, and the version
looks like `3.3.0-experimental-foo.20261021103000`.

Merged-but-unreleased changes on `main` are already published as `next` snapshots, so nobody
needs a branch snapshot for them.
