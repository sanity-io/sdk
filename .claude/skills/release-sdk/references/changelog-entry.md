# Writing the SDK changelog entry

Write as a technical writer for sanity.io/docs. The entry is an `apiChange` document in the docs
Studio, linked to the release's `apiVersion` under the **Sanity React App SDK** platform.

You write it twice, in two steps of the release:

1. **Before the release (step 2):** draft it as Markdown in the session, so the user can decide
   whether it's needed and edit it. Don't touch Studio.
2. **After the release (step 9):** if the user wants it, create the approved draft in Studio as
   Portable Text.

If the `docs-best-practices` skill is available, load it and use its
`references/style-mechanics.md` for grammar and style, and the "Changelog entries" section of
`references/content-formats.md` for edge cases. The rules below are enough on their own.

## Source material

Draft from the full release notes, not a summary. Before the release, they're in the Version PR
body (`gh pr view -R sanity-io/sdk <number> --json body`). For a version that's already out, use
the GitHub release (`gh release view -R sanity-io/sdk sdk-vX.Y.Z`). Both cover `@sanity/sdk` and
`@sanity/sdk-react`. Read the linked PRs when an item is unclear.

- **Write for users.** Leave out anything an app developer wouldn't notice: refactors, dependency
  updates, tests, internal tooling, and regressions introduced and fixed in the same release.
- **Leave out Dashboard and workbench changes.** They're internal: `@sanity/sdk/dashboard`, the
  dashboard view hooks, favorites and the message bus. If nothing is left, the release needs no
  entry. Tell the user instead of drafting one.
- **Strip PR and issue numbers.**
- **Don't invent items, and don't list an item in more than one section.**
- **Ask the user** when an item's user-facing effect is unclear. Don't guess.

## Title

Suggest a title that names the highlights:

- Lead with the most important user-visible change, in present tense, under about 70 characters.
  Name at most two changes.
- Don't include the platform name or the version. The version badge shows both.
- Don't end with "and bug fixes".
- If most people who upgrade must change something, say so in the title, for example "Requires
  React 19 and renames `useDocuments` options".
- Use sentence case and no emoji.

## Format

Headings start at H2. Every H2 is one of the fixed section names below, in this order. Include
only the sections that have content.

```
Lead: 1 to 2 sentences on what changed for the user. Group the highlights and fixes into
general themes rather than repeating the items below. Say here if something is in beta.

## Action required
- **Who's affected:** <versions, config or usage that triggers it>
- **What to do:** <steps, replacement, before/after code>
- **By when:** <"when you upgrade to X.Y.Z", a date, or "now">

### Migrate from <old> to <new>
Before/after code, when a bullet isn't enough.

## New features

### <Feature headline>
What the reader can now do, how to use it (a code snippet), and a link to the docs.

## Changes
- Area: what now behaves differently.

## Improvements
- Area: the outcome.

## Fixes
- Area: the outcome.

## Deprecations
- What's deprecated and what replaces it.
```

- **Action required** holds breaking changes, removals, and behavior changes that affect existing
  code or config. This applies even in a minor or patch release. Security and data-integrity
  fixes also go here, never under Fixes.
- **New features** has at most three H3s. Smaller additions go under Improvements.
- Changes, Improvements, Fixes and Deprecations are bullets only, with no H3s.
- Each bullet describes the result the user sees, not the code change: "`useQuery` no longer
  re-renders when…", not "Refactored the query store". When an entry spans several areas, start
  each bullet with the area: "Documents: …", "Preferences: …".

The docs team used to use a `## 🐛 Notable bugfixes and improvements` heading. It's retired: put
those items under Improvements and Fixes.

## Examples and links

- **Show code.** A new hook, option or helper gets a short snippet. Use `YOUR_PROJECT_ID`-style
  placeholders. SDK snippets usually import types from `@sanity/sdk` and hooks from
  `@sanity/sdk-react`.
- **Show migrations.** When a feature changed, explain how the new way differs, with before/after
  code.
- **Link the docs.** Link to the docs sections that cover each change, and reference docs
  for hooks (`https://reference.sanity.io/_sanity/sdk-react/exports/<name>/`). Check each
  reference link with `curl -s -o /dev/null -w "%{http_code}" -L <url>`. Pages for new exports
  can 404 for a while after the release, so leave out any that do. In Studio, add the pages the
  entry changes to the **Affected docs** array. The docs team can help pick them.
## Style

- Active voice, present tense, second person ("you").
- Sentence case headings.
- Code, hooks, options and package names in backticks.
- Descriptive link text, never "here".
- No em dashes.
- Short sentences: about 15 words on average, rarely over 25.

## Creating the draft in Studio

Create the version the user approved in the session, with their edits. Use the Sanity MCP tools:
project `3do82whm`, dataset `next`. If a write fails for lack of permissions, give the user the
entry as Markdown, and ask them to create it as a new changelog entry for the Sanity React App SDK
in the docs Studio.

**Find the Studio URL** with `get_project_studios` for project `3do82whm`. Don't hard-code a
Studio URL. If it returns more than one Studio, ask the user which one holds the changelog.

**Check for an existing entry first.** SDK entries use the ID `sdk-react-<base64 of the
version>` with the `=` padding stripped, since `=` isn't valid in a Sanity ID. So `3.16.0` is
`sdk-react-My4xNi4w` and `3.9.0` is `sdk-react-My45LjA`
(`printf 3.9.0 | base64 | tr -d '='`). Look for either the
published or the draft document, and for any entry that already references the version:

```groq
*[_id in [$id, "drafts." + $id] || (_type == "apiChange" && version._ref == $versionId)]{_id, title}
```

If one exists, don't create another. Tell the user, and offer to rewrite its content if it's a
draft.

**Create a draft** with `create_documents`, `_type: "apiChange"`, `_id: <the ID above>`, and these
fields:

| Field | Value |
|---|---|
| `title` | Your suggested title |
| `version` | `{_type: "reference", _ref: <apiVersion _id>}` |
| `content` | The entry as Portable Text (below) |
| `affectedArticles` | References to the docs `article` documents the release changes, if you can identify them, each with a `_key`. Otherwise leave it out for editorial. |

Leave everything else unset: `publishedAt`, `severity`, `changeItems`, `changelog`,
`releaseAutomation`, `discordMessageId` and `websiteUrl`. Editorial sets the publish date. Never
publish the document.

**Portable Text in `content`.** Every block, span, mark definition and code block needs a unique
`_key`.

- Paragraph: `{_type: "block", style: "normal", markDefs: [], children: [{_type: "span", text,
  marks: []}]}`
- Heading: the same block with `style: "h2"` or `"h3"`
- Bullet: the same block with `listItem: "bullet", level: 1`
- Inline code: add `"code"` to the span's `marks`.
- External link: a `markDefs` entry `{_key, _type: "link", url, openInNewTab: false}`, with its
  `_key` added to the span's `marks`
- Link to a docs article: a `markDefs` entry `{_key, _type: "link", isInternal: true, reference:
  {_type: "reference", _ref: <article _id>}, anchor: <optional heading key>}`
- Code block: `{_type: "codeBlock", blocks: [{_key, filename: "config.ts", code: {_type: "code",
  language: "ts", code: "..."}}]}`

To find docs articles, search them with GROQ, for example by slug or title:
`*[_type == "article" && slug.current == $slug][0]{_id, title}`.

After creating it, read the draft back to check it, and give the user the Studio link. Build it
from the Studio URL with Studio's intent path, which opens the document whatever the desk layout:
`<studio url>/intent/edit/id=<_id>;type=apiChange`.

## Example

The 2026-11-25 SDK entry, abridged:

```
Title: Adds refreshes data on tab focus and current user attributes

Dashboard view hooks and types, which are in beta, return a new shape, so apps that use them
need code changes when they upgrade. Apps can now read the signed-in user's attributes, and, in
beta, cached data refreshes when someone returns to the tab.

## New features

### Refresh data when someone returns to the tab
When someone comes back to an app's tab, cached data the app shows ... is fetched again if it's
more than 30 seconds old. ... To turn it off, set `refetchOnWindowFocus` to `false` in the
app's config:
<code block: config.ts>

### Read the current user's attributes
Set `auth.includeUserAttributes` to `true` in your [app config] and `useCurrentUser` returns ...
<code block: Team.tsx>

## Improvements
- Preferences: `useUserPreference` and `useUserPreferenceList` accept a `refetchInterval` option. ...
- Projects: projects from the project and projects APIs include `logoUrl`, ...

## Fixes
- Cached data: hundreds of components waiting on the same cached data ... no longer report
  "Maximum call stack size exceeded" when the data arrives.
```

Two parts of that entry break the rules, so don't copy them. The title doesn't read cleanly
("Adds refreshes data"), and the Dashboard view breaking change appears only in the lead when it
belongs under Action required.
