import {DocumentHandle, type DocumentStatus, useDocumentPreview} from '@sanity/sdk-react'
import {Suspense, useRef} from 'react'
import {ErrorBoundary} from 'react-error-boundary'

import {DocumentPreviewLayout} from '../components/DocumentPreviewLayout/DocumentPreviewLayout'

type DocumentPreviewProps = DocumentHandle & {
  onClick?: () => void
}

export function DocumentPreview(documentPreviewProps: DocumentPreviewProps): React.ReactNode {
  return (
    <li>
      <ErrorBoundary
        fallback={<DocumentPreviewLayout title="Error" subtitle="This preview failed to render." />}
      >
        <Suspense fallback={<DocumentPreviewLayout title="Loading" />}>
          <DocumentPreviewResolved {...documentPreviewProps} />
        </Suspense>
      </ErrorBoundary>
    </li>
  )
}

function DocumentPreviewResolved({onClick, ...docHandle}: DocumentPreviewProps): React.ReactNode {
  const ref = useRef(null)
  const {data} = useDocumentPreview({...docHandle, ref})
  // `data` is null when the document doesn't exist or can't be read
  const {title = 'Not found', subtitle, media, _status}: Partial<typeof data> = data ?? {}

  // A missing document has no status, so it gets no draft or published badge
  const statusLabel = data ? getStatusLabel(_status) : undefined

  return (
    <DocumentPreviewLayout
      ref={ref}
      title={title}
      subtitle={subtitle}
      docType={docHandle.documentType}
      media={media}
      status={statusLabel}
      documentId={docHandle.documentId}
      onClick={() => (onClick ? onClick() : alert(`Hello from ${title}`))}
    />
  )
}

function getStatusLabel(status: DocumentStatus | undefined): 'draft' | 'published' {
  if (!status?.lastEditedPublishedAt) return 'draft'
  if (!status.lastEditedDraftAt) return 'published'
  const published = new Date(status.lastEditedPublishedAt)
  const draft = new Date(status.lastEditedDraftAt)
  return published.getTime() > draft.getTime() ? 'published' : 'draft'
}
