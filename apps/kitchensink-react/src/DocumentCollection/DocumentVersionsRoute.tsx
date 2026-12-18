import {
  type DocumentHandle,
  type DocumentVersions,
  useActiveReleases,
  useDocumentVersions,
  usePaginatedDocuments,
} from '@sanity/sdk-react'
import {type JSX, Suspense} from 'react'
import {ErrorBoundary} from 'react-error-boundary'
import {Card, Spinner, Text, VStack} from 'ui5'

import {PageLayout} from '../components/PageLayout'
import {Table, TD, TH, TR} from '../components/TableElements'

function describeReleases(versions: DocumentVersions['versions'], titles: Map<string, string>) {
  const active = versions.flatMap(({releaseName}) => titles.get(releaseName) ?? [])
  const inactive = versions.length - active.length
  const label = active.join(', ') || 'None'
  return inactive > 0 ? `${label} (+${inactive} in inactive releases)` : label
}

const yesNo = (value: unknown) => (value ? 'Yes' : 'No')

// Each row calls useDocumentVersions on its own. Rows that mount together share one query.
function VersionCells({handle}: {handle: DocumentHandle}) {
  const {published, draft, versions} = useDocumentVersions(handle)
  const releaseTitles = new Map(
    useActiveReleases().map((release) => [release.name, release.metadata.title || release.name]),
  )

  return (
    <>
      <TD padding={2} data-testid={`versions-published-${handle.documentId}`}>
        {yesNo(published)}
      </TD>
      <TD padding={2} data-testid={`versions-draft-${handle.documentId}`}>
        {yesNo(draft)}
      </TD>
      <TD padding={2} data-testid={`versions-releases-${handle.documentId}`}>
        {describeReleases(versions, releaseTitles)}
      </TD>
    </>
  )
}

function VersionRow({handle}: {handle: DocumentHandle}) {
  return (
    <TR data-testid={`versions-row-${handle.documentId}`}>
      <TD padding={2}>{handle.documentId}</TD>
      <ErrorBoundary
        fallbackRender={({error}) => (
          <TD padding={2}>
            <Card density="compact" tone="critical">
              <Text size={1}>Error: {String(error)}</Text>
            </Card>
          </TD>
        )}
      >
        <Suspense
          fallback={
            <TD padding={2}>
              <Spinner />
            </TD>
          }
        >
          <VersionCells handle={handle} />
        </Suspense>
      </ErrorBoundary>
    </TR>
  )
}

export function DocumentVersionsRoute(): JSX.Element {
  const {data, isPending} = usePaginatedDocuments({
    documentType: 'book',
    orderings: [{field: '_updatedAt', direction: 'desc'}],
    pageSize: 20,
  })

  return (
    <PageLayout
      title="Document versions"
      subtitle="Every version of each book, batched into one query per page"
    >
      <Card density="regular">
        <VStack gap={4}>
          <Table style={{opacity: isPending ? 0.5 : 1}} data-testid="versions-table">
            <thead>
              <TR>
                <TH padding={2}>Document</TH>
                <TH padding={2}>Published</TH>
                <TH padding={2}>Draft</TH>
                <TH padding={2}>Release versions</TH>
              </TR>
            </thead>
            <tbody>
              {data.map((handle) => (
                <VersionRow key={handle.documentId} handle={handle} />
              ))}
            </tbody>
          </Table>
        </VStack>
      </Card>
    </PageLayout>
  )
}
