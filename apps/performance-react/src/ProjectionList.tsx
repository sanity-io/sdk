import {type DocumentHandle, useDocumentProjection, usePaginatedDocuments} from '@sanity/sdk-react'
import {type JSX, Suspense, useRef} from 'react'

function AuthorProjection({handle}: {handle: DocumentHandle}) {
  const ref = useRef<HTMLTableCellElement>(null)
  const {data} = useDocumentProjection<{name: string; favoriteBookTitles: string[]}>({
    ...handle,
    ref,
    projection: '{name, "favoriteBookTitles": favoriteBooks[]->{title}.title}',
  })
  return (
    <>
      <td ref={ref} data-testid={`projection-name-${handle.documentId}`}>
        {data.name}
      </td>
      <td data-testid={`projection-favorite-books-${handle.documentId}`}>
        {data.favoriteBookTitles.filter(Boolean).join(', ')}
      </td>
    </>
  )
}

/** Paginated handles followed by row projections, with a Suspense boundary for each row. */
export function ProjectionList({search = ''}: {search?: string}): JSX.Element {
  const {data, currentPage, totalPages, hasNextPage, hasPreviousPage, nextPage, previousPage} =
    usePaginatedDocuments({
      documentType: 'author',
      filter: 'count(favoriteBooks) > 0',
      orderings: [{field: 'name', direction: 'asc'}],
      search,
      pageSize: 5,
    })
  return (
    <>
      <button data-testid="pagination-previous" disabled={!hasPreviousPage} onClick={previousPage}>
        Previous
      </button>
      <button data-testid="pagination-next" disabled={!hasNextPage} onClick={nextPage}>
        Next
      </button>
      <p data-testid="pagination-status">
        Page {currentPage} of {totalPages}
      </p>
      <table data-testid="projection-table">
        <thead>
          <tr>
            <th>Name</th>
            <th>Favorite books</th>
          </tr>
        </thead>
        <tbody>
          {data.map((handle) => (
            <tr key={handle.documentId}>
              <Suspense fallback={<td colSpan={2}>Loading projection</td>}>
                <AuthorProjection handle={handle} />
              </Suspense>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  )
}
