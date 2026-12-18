import {
  type DocumentVersions,
  getDocumentVersionsState,
  type SanityInstance,
  type StateSource,
} from '@sanity/sdk'
import {filter, firstValueFrom} from 'rxjs'

import {type DocumentHandle} from '../../config/handles'
import {createStateSourceHook} from '../helpers/createStateSourceHook'
import {useNormalizedResourceOptions} from '../helpers/useNormalizedResourceOptions'

const useDocumentVersionsValue = createStateSourceHook({
  getState: getDocumentVersionsState as (
    instance: SanityInstance,
    handle: DocumentHandle,
  ) => StateSource<DocumentVersions | undefined>,
  shouldSuspend: (instance: SanityInstance, handle: DocumentHandle) =>
    getDocumentVersionsState(instance, handle).getCurrent() === undefined,
  suspender: (instance: SanityInstance, handle: DocumentHandle) =>
    firstValueFrom(getDocumentVersionsState(instance, handle).observable.pipe(filter(Boolean))),
})

/**
 * @beta
 *
 * Lists every version of a document: the published document, its draft, and one entry per
 * release that holds a version of it. Suspends until the first result arrives, then updates
 * live. Rows that call this hook at the same time share one query.
 *
 * @param handle - A handle for the document. Any of its IDs works; `perspective` is ignored.
 * @returns The document's published document, draft, and release versions.
 * @category Releases
 * @example
 * ```tsx
 * import {useDocumentVersions} from '@sanity/sdk-react'
 *
 * function VersionCount({handle}: {handle: DocumentHandle}) {
 *   const {draft, versions} = useDocumentVersions(handle)
 *   return <span>{versions.length} release versions{draft ? ', has a draft' : ''}</span>
 * }
 * ```
 */
export function useDocumentVersions(handle: DocumentHandle): DocumentVersions {
  const normalized = useNormalizedResourceOptions(handle)
  return useDocumentVersionsValue(normalized) as DocumentVersions
}
