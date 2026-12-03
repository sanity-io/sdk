import {
  type DocumentStatus,
  getProjectionState,
  isDatasetResource,
  isMediaLibraryResource,
  type ProjectionValuePending,
  resolveProjection,
  type ResolveProjectionResult,
  type StateSource,
} from '@sanity/sdk'
import {useCallback, useMemo, useState, useSyncExternalStore} from 'react'
import {distinctUntilChanged, EMPTY, Observable, startWith, switchMap} from 'rxjs'

import {type DocumentHandle} from '../../config/handles'
import {useSanityInstance} from '../context/useSanityInstance'
import {useNormalizedResourceOptions} from '../helpers/useNormalizedResourceOptions'
import {trackHookUsage} from '../helpers/useTrackHookUsage'

/**
 * @public
 * @category Types
 * @category Documents
 */
export interface useDocumentProjectionOptions<
  TProjection extends string = string,
  TDocumentType extends string = string,
  TDataset extends string = string,
  TProjectId extends string = string,
> extends DocumentHandle<TDocumentType, TDataset, TProjectId> {
  /** The GROQ projection string */
  projection: TProjection
  /** Optional parameters for the projection query */
  params?: Record<string, unknown>
  /** Optional ref to track viewport intersection for lazy loading */
  ref?: React.RefObject<unknown>
}

/**
 * @public
 * @category Types
 * @category Documents
 */
export interface useDocumentProjectionResults<TData> {
  /**
   * The projected data, plus the document's `_status`.
   * `null` at runtime when the document doesn't exist or can't be read.
   */
  data: TData & {_status?: DocumentStatus}
  /** True if the projection is currently being resolved */
  isPending: boolean
}

/**
 * @public
 *
 * Returns the projected values of a document based on the provided projection string.
 * These values are live and will update in realtime.
 * To optimize network requests, an optional `ref` can be passed to only resolve the projection
 * when the referenced element is intersecting the viewport.
 *
 * @category Documents
 * @remarks
 * This hook has multiple signatures allowing for fine-grained control over type inference:
 * - Using Typegen: Infers the return type based on the `documentType`, `dataset`, `projectId`, and `projection`.
 * - Using explicit type parameter: Allows specifying a custom return type `TData`.
 *
 * @param options - An object containing the `DocumentHandle` properties (`documentId`, `documentType`, etc.), the `projection` string, optional `params`, and an optional `ref`.
 * @returns An object containing the projection results (`data`) and a boolean indicating whether the resolution is pending (`isPending`). Note: Suspense handles initial loading states; after that, `data` is `null` when the document doesn't exist or can't be read, so check for it before reading fields.
 */

// Overload 1: Relies on Typegen
/**
 * @public
 * Fetch a projection, relying on Typegen for the return type based on the handle and projection.
 *
 * @category Documents
 * @param options - Options including the document handle properties (`documentId`, `documentType`, etc.) and the `projection`.
 * @returns The projected data, typed based on Typegen.
 *
 * @example Using an existing experimental Typegen file for a book preview
 * ```tsx
 * // ProjectionComponent.tsx
 * import {defineProjection, useDocumentProjection, type DocumentHandle} from '@sanity/sdk-react'
 * import {useRef} from 'react'
 *
 * // Define props using DocumentHandle with the specific document type
 * type ProjectionComponentProps = {
 *   doc: DocumentHandle<'book'> // Typegen knows 'book'
 * }
 *
 * // Keep the projection string identical to its entry in the existing generated file.
 * // Typegen also scans defineProjection imported from the SDK. See defineProjection for
 * // passing the document type first.
 * const myProjection = defineProjection(`{
 *   title,
 *   'coverImage': cover.asset->url,
 *   'authors': array::join(authors[]->{'name': firstName + ' ' + lastName}.name, ', ')
 * }`)
 *
 * export default function ProjectionComponent({ doc }: ProjectionComponentProps) {
 *   const ref = useRef(null) // Optional ref to track viewport intersection for lazy loading
 *
 *   // Spread the doc handle into the options
 *   // Typegen infers the return type based on 'book' and the projection
 *   const { data } = useDocumentProjection({
 *     ...doc, // Pass the handle properties
 *     ref,
 *     projection: myProjection,
 *   })
 *
 *   // Suspense handles the initial load. After that, `data` is null when the document
 *   // doesn't exist or can't be read.
 *   if (!data) return <article ref={ref}>Book not found</article>
 *
 *   return (
 *     <article ref={ref}>
 *       <h2>{data.title ?? 'Untitled'}</h2>
 *       {data.coverImage && <img src={data.coverImage} alt={data.title} />}
 *       <p>{data.authors ?? 'Unknown authors'}</p>
 *     </article>
 *   )
 * }
 *
 * // Usage:
 * // import {createDocumentHandle} from '@sanity/sdk-react'
 * // const myDocHandle = createDocumentHandle({ documentId: 'book123', documentType: 'book' })
 * // <Suspense fallback='Loading preview...'>
 * //   <ProjectionComponent doc={myDocHandle} />
 * // </Suspense>
 * ```
 */
export function useDocumentProjection<
  TProjection extends string = string,
  TDocumentType extends string = string,
  TDataset extends string = string,
  TProjectId extends string = string,
>(
  options: useDocumentProjectionOptions<TProjection, TDocumentType, TDataset, TProjectId>,
): useDocumentProjectionResults<
  ResolveProjectionResult<TProjection, TDocumentType, `${TProjectId}.${TDataset}`>
>

// Overload 2: Explicit type provided
/**
 * @public
 * Fetch a projection with an explicitly defined return type `TData`.
 *
 * @param options - Options including the document handle properties (`documentId`, etc.) and the `projection`.
 * @returns The projected data, cast to the explicit type `TData`.
 *
 * @example Explicitly typing the projection result
 * ```tsx
 * import {useDocumentProjection, type DocumentHandle} from '@sanity/sdk-react'
 * import {useRef} from 'react'
 *
 * interface SimpleBookPreview {
 *   title?: string;
 *   authorName?: string;
 * }
 *
 * type BookPreviewProps = {
 *   doc: DocumentHandle
 * }
 *
 * function BookPreview({ doc }: BookPreviewProps) {
 *   const ref = useRef(null)
 *   const { data } = useDocumentProjection<SimpleBookPreview>({
 *     ...doc,
 *     ref,
 *     projection: `{ title, 'authorName': author->name }`
 *   })
 *
 *   // `data` is null when the document doesn't exist or can't be read
 *   if (!data) return <div ref={ref}>Not found</div>
 *
 *   return (
 *     <div ref={ref}>
 *       <h3>{data.title ?? 'No Title'}</h3>
 *       <p>By: {data.authorName ?? 'Unknown'}</p>
 *     </div>
 *   )
 * }
 *
 * // Usage:
 * // import {createDocumentHandle} from '@sanity/sdk-react'
 * // const doc = createDocumentHandle({ documentId: 'abc', documentType: 'book' })
 * // <Suspense fallback='Loading...'>
 * //   <BookPreview doc={doc} />
 * // </Suspense>
 * ```
 */
export function useDocumentProjection<TData extends object>(
  options: useDocumentProjectionOptions, // Uses base options type
): useDocumentProjectionResults<TData>

// Implementation (no JSDoc needed here as it's covered by overloads)
export function useDocumentProjection<TData extends object>({
  ref,
  projection,
  ...docHandle
}: useDocumentProjectionOptions): useDocumentProjectionResults<TData> {
  const instance = useSanityInstance()
  trackHookUsage(instance, 'useDocumentProjection')

  // Normalize projection string to handle template literals with whitespace
  // This ensures that the same projection content produces the same state source
  // even if the string reference changes (e.g., from inline template literals)
  const normalizedProjection = useMemo(() => projection.trim(), [projection])

  // Normalize options: resolve resourceName to resource and strip resourceName
  const {documentId, documentType, resource, perspective} = useNormalizedResourceOptions(docHandle)

  // Resource normalization resolves aliases and context, but preserves property order.
  // Serialize only handle identity fields in a fixed order so equivalent handles
  // retain their subscription. Reading and suspending share the parsed options.
  const normalizedDocHandle = {
    documentId,
    documentType,
    resource:
      resource &&
      (isDatasetResource(resource)
        ? {projectId: resource.projectId, dataset: resource.dataset}
        : isMediaLibraryResource(resource)
          ? {mediaLibraryId: resource.mediaLibraryId}
          : {canvasId: resource.canvasId}),
    perspective,
  }
  const docHandleKey = JSON.stringify(normalizedDocHandle)
  const projectionOptions = useMemo(
    () => ({
      ...(JSON.parse(docHandleKey) as typeof normalizedDocHandle),
      projection: normalizedProjection,
    }),
    [docHandleKey, normalizedProjection],
  )
  const stateSource = useMemo(
    () => getProjectionState<TData>(instance, projectionOptions),
    [instance, projectionOptions],
  )

  useSuspendUntilSettled(stateSource, () => resolveProjection(instance, projectionOptions))

  // Create subscribe function for useSyncExternalStore
  const subscribe = useCallback(
    (onStoreChanged: () => void) => {
      const subscription = new Observable<boolean>((observer) => {
        // For environments that don't have an intersection observer (e.g. server-side),
        // we pass true to always subscribe since we can't detect visibility
        if (typeof IntersectionObserver === 'undefined' || typeof HTMLElement === 'undefined') {
          observer.next(true)
          return
        }

        const intersectionObserver = new IntersectionObserver(
          ([entry]) => observer.next(entry.isIntersecting),
          {rootMargin: '0px', threshold: 0},
        )
        if (ref?.current && ref.current instanceof HTMLElement) {
          intersectionObserver.observe(ref.current)
        } else {
          // If no ref is provided or ref.current isn't an HTML element,
          // pass true to always subscribe since we can't track visibility
          observer.next(true)
        }
        return () => intersectionObserver.disconnect()
      })
        .pipe(
          startWith(false),
          distinctUntilChanged(),
          switchMap((isVisible) =>
            isVisible
              ? new Observable<void>((obs) => {
                  // `stateSource.subscribe` skips the value current at subscribe time;
                  // (intentionally -- we only want new events)
                  // but in this case the store might have updated while the element was off-screen;
                  // so we fire an immediate notification here to make useSyncExternalStore
                  // re-read getCurrent() and pick up the fresh value.
                  obs.next()
                  return stateSource.subscribe(() => obs.next())
                })
              : EMPTY,
          ),
        )
        .subscribe({next: onStoreChanged})

      return () => subscription.unsubscribe()
    },
    [stateSource, ref],
  )

  return useSyncExternalStore(
    subscribe,
    stateSource.getCurrent,
  ) as useDocumentProjectionResults<TData>
}

/**
 * Suspends until the state source's first fetch settles. `data: null` with `isPending: false`
 * means the document doesn't exist or isn't readable, so that renders instead of suspending
 * forever. Once a state source has settled, a later refetch (for example after the element
 * scrolls back into view) renders as pending rather than suspending a mounted component.
 */
function useSuspendUntilSettled(
  stateSource: StateSource<ProjectionValuePending<object> | undefined>,
  resolve: () => Promise<unknown>,
): void {
  const [settledSource, setSettledSource] = useState<unknown>(null)
  if (settledSource === stateSource) return
  const current = stateSource.getCurrent()
  if (current?.data === null && current.isPending) throw resolve()
  setSettledSource(stateSource)
}
