import {useDocumentVersions, useQuery} from '@sanity/sdk-react'
import {type JSX, type ReactNode, Suspense} from 'react'
import {ErrorBoundary} from 'react-error-boundary'

import {PageLayout} from '../components/PageLayout'

function Dump({label, children}: {label: string; children: ReactNode}) {
  return (
    <section>
      <h3>{label}</h3>
      <ErrorBoundary fallbackRender={({error}) => <pre>error: {String(error)}</pre>}>
        <Suspense fallback={<pre>loading…</pre>}>{children}</Suspense>
      </ErrorBoundary>
    </section>
  )
}

function QueryDump({
  query,
  params,
  perspective,
}: {
  query: string
  params?: Record<string, unknown>
  perspective: 'raw' | 'drafts'
}) {
  const {data} = useQuery<unknown>({query, params, perspective})
  return <pre data-testid="dump">{JSON.stringify(data, null, 2)}</pre>
}

function HookDump({documentId}: {documentId: string}) {
  const value = useDocumentVersions({documentId, documentType: 'book'})
  return <pre data-testid="hook-dump">{JSON.stringify(value, null, 2)}</pre>
}

function VersionDumps() {
  const {data: sampleIds} = useQuery<string[]>({
    query: `*[_id in path("versions.**")] | order(_updatedAt desc)[0...20]._id`,
    perspective: 'raw',
  })
  const publishedIds = [...new Set(sampleIds.map((id) => id.split('.').slice(2).join('.')))]
  const [first, second] = publishedIds
  if (!first) return <pre>no version documents in this dataset</pre>
  const pair = second ? [first, second] : [first]

  return (
    <>
      <pre>sample published ids: {JSON.stringify(publishedIds)}</pre>
      <Dump label="useDocumentVersions(draft id of first)">
        <HookDump documentId={`drafts.${first}`} />
      </Dump>
      <Dump label="raw: versionOf($id)">
        <QueryDump
          query={`*[sanity::versionOf($id)]{_id, _type, _updatedAt}`}
          params={{id: first}}
          perspective="raw"
        />
      </Dump>
      <Dump label="drafts: versionOf($id)">
        <QueryDump
          query={`*[sanity::versionOf($id)]{_id, _type, _updatedAt}`}
          params={{id: first}}
          perspective="drafts"
        />
      </Dump>
      <Dump label="raw: batched subqueries">
        <QueryDump
          query={`[${pair.map((_, i) => `*[sanity::versionOf($id${i})]{_id, _updatedAt}`).join(',')}]`}
          params={Object.fromEntries(pair.map((id, i) => [`id${i}`, id]))}
          perspective="raw"
        />
      </Dump>
      <Dump label="raw: versionOf($ids) with an array">
        <QueryDump
          query={`*[sanity::versionOf($ids)]{_id}`}
          params={{ids: pair}}
          perspective="raw"
        />
      </Dump>
    </>
  )
}

export function DocumentVersionsRoute(): JSX.Element {
  return (
    <PageLayout title="Document versions">
      <Dump label="versionOf dumps">
        <VersionDumps />
      </Dump>
    </PageLayout>
  )
}
