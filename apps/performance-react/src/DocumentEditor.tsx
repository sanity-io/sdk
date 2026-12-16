import {
  editDocument,
  useDocument,
  useDocumentPermissions,
  useDocumentSyncStatus,
  useEditDocument,
  useResource,
} from '@sanity/sdk-react'
import {type JSX} from 'react'

/** Loads a document and its edit permissions, then renders an editable field and sync status. */
export function DocumentEditor({documentId}: {documentId?: string}): JSX.Element {
  if (!documentId) throw new Error('The editor benchmark requires a document ID')
  return <Editor documentId={documentId} />
}

function Editor({documentId}: {documentId: string}) {
  const resource = useResource()
  const handle = {documentId, documentType: 'author', resource}
  const {allowed} = useDocumentPermissions(editDocument(handle))
  const synced = useDocumentSyncStatus(handle)
  const {data} = useDocument<string>({...handle, path: 'name'})
  const setName = useEditDocument<string>({...handle, path: 'name'})
  return (
    <>
      <label>
        Name
        <input
          data-testid="name-input"
          value={data ?? ''}
          disabled={!allowed}
          onChange={(event) => setName(event.currentTarget.value)}
        />
      </label>
      <output data-testid="document-loaded-name">{data}</output>
      <output>{synced ? 'Synced' : 'Syncing'}</output>
    </>
  )
}
