import {
  useAuthState,
  useClient,
  useDocument,
  useDocumentProjection,
  useQuery,
  useResource,
} from '@sanity/sdk-react'
import {type ReactNode, Suspense, useState} from 'react'

import {DocumentEditor} from './DocumentEditor'
import {ProjectionList} from './ProjectionList'

/** Startup options injected by Playwright before the performance app loads. */
export interface PerformanceOptions {
  screen: 'dataset' | 'hooks' | 'projection' | 'editor' | 'media-library' | 'canvas'
  inferResources?: boolean
  explicitOrgResources?: boolean
  search?: string
  documentId?: string
}

declare global {
  interface Window {
    __SDK_PERFORMANCE__?: PerformanceOptions
  }
}

/** Defers provider mounting until a measured click, outside SDK Suspense boundaries. */
export function PerformanceHarness({children}: {children: ReactNode}): ReactNode {
  const [mounted, setMounted] = useState(false)
  return (
    <>
      <button data-testid="perf-mount" disabled={mounted} onClick={() => setMounted(true)}>
        Mount SDK screen
      </button>
      {mounted && children}
    </>
  )
}

function DatasetHooks() {
  const auth = useAuthState()
  const resource = useResource()
  const client = useClient({apiVersion: '2025-02-19', resource})
  return (
    <output data-testid="perf-dataset">
      {JSON.stringify({auth: auth.type, resource, projectId: client.config().projectId})}
    </output>
  )
}

function InferredResource({resourceName}: {resourceName: 'media-library' | 'canvas'}) {
  // A constant query measures first use without depending on the resource's contents.
  const {data} = useQuery<string>({resourceName, query: '"ready"'})
  return <output data-testid="perf-inferred-resource">{data}</output>
}

function QueryHook({documentId}: {documentId: string}) {
  const {data} = useQuery<string>({
    query: '*[_id == $id][0].name',
    params: {id: documentId},
  })
  return <output data-testid="perf-query">{data}</output>
}

function ProjectionHook({documentId}: {documentId: string}) {
  const {data} = useDocumentProjection<{name: string}>({
    documentId,
    documentType: 'author',
    projection: '{name}',
  })
  return <output data-testid="perf-projection">{data.name}</output>
}

function DocumentHook({documentId}: {documentId: string}) {
  const {data} = useDocument<string>({documentId, documentType: 'author', path: 'name'})
  return <output data-testid="perf-document">{data}</output>
}

/** Selects the SDK workload to mount for a performance measurement. */
export function PerformanceScreen({options}: {options: PerformanceOptions}): ReactNode {
  if (options.screen === 'projection') {
    return <ProjectionList search={options.search} />
  }
  if (options.screen === 'editor') {
    return <DocumentEditor documentId={options.documentId} />
  }
  if (options.screen === 'dataset') return <DatasetHooks />
  if (options.screen === 'media-library' || options.screen === 'canvas') {
    return <InferredResource resourceName={options.screen} />
  }
  return <CommonHooks documentId={options.documentId} />
}

function CommonHooks({documentId}: {documentId?: string}) {
  if (!documentId) throw new Error('The hook benchmark requires a document ID')

  // Independent boundaries let sibling hooks start their work without a serial Suspense waterfall.
  return (
    <div data-testid="perf-hooks">
      <Suspense fallback="Loading dataset">
        <DatasetHooks />
      </Suspense>
      <Suspense fallback="Loading query">
        <QueryHook documentId={documentId} />
      </Suspense>
      <Suspense fallback="Loading projection">
        <ProjectionHook documentId={documentId} />
      </Suspense>
      <Suspense fallback="Loading document">
        <DocumentHook documentId={documentId} />
      </Suspense>
    </div>
  )
}
