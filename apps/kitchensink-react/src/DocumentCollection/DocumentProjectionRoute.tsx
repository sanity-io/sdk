import {defineProjection} from '@sanity/sdk'
import {DocumentHandle, useDocumentProjection, usePaginatedDocuments} from '@sanity/sdk-react'
import groq from 'groq'
import {JSX, ReactNode, Suspense, useRef, useState} from 'react'
import {ErrorBoundary} from 'react-error-boundary'
import {Button, Card, Flex, Spinner, Text, VStack} from 'ui5'

import {PageLayout} from '../components/PageLayout'
import {PaginatedListToolbar} from '../components/PaginatedListToolbar'
import {PaginationControls} from '../components/PaginationControls'
import {Table, TD, TH, TR} from '../components/TableElements'

interface PossibleAuthorProjections {
  name?: string
  favoriteBookTitles: string[]
  bestFriend?: {
    name?: string
  }
  role?: string
  bookCount?: number
  hasBooks?: boolean
}

// Typegen only scans `defineProjection` calls assigned to a variable.
const bestFriendProjection = defineProjection(
  'author',
  `{
    name,
    'bestFriendName': bestFriend->{name}.name,
    role
  }`,
)

// Component for displaying projection data with proper error handling
function ProjectionData({
  docHandle,
  projectionType,
}: {
  docHandle: DocumentHandle<'author'>
  projectionType: 'favoriteBooks' | 'bestFriend' | 'groqHelper'
}) {
  const projections: Record<string, string> = {
    favoriteBooks: `{
    name,
    "favoriteBookTitles": favoriteBooks[]->{title}.title
  }`,
    bestFriend: bestFriendProjection,
    groqHelper: groq`{
    name,
    "bookCount": count(favoriteBooks),
    "hasBooks": count(favoriteBooks) > 0
  }`,
  }

  const ref = useRef<HTMLTableCellElement>(null)
  const projection = projections[projectionType]
  const {data} = useDocumentProjection<PossibleAuthorProjections>({
    ...docHandle,
    ref,
    projection,
  })

  return (
    <>
      <TD ref={ref} padding={2} data-testid={`projection-name-${docHandle.documentId}`}>
        {data?.name || 'Untitled'}
      </TD>
      {projectionType === 'favoriteBooks' ? (
        <>
          <TD padding={2} data-testid={`projection-favorite-books-${docHandle.documentId}`}>
            {data?.favoriteBookTitles?.filter(Boolean).join(', ') || 'No favorite books'}
          </TD>
        </>
      ) : projectionType === 'bestFriend' ? (
        <>
          <TD padding={2} data-testid={`projection-best-friend-${docHandle.documentId}`}>
            {data?.bestFriend?.name || 'No best friend'}
          </TD>
          <TD padding={2} data-testid={`projection-role-${docHandle.documentId}`}>
            {data?.role || 'No role'}
          </TD>
        </>
      ) : (
        <>
          <TD padding={2} data-testid={`projection-book-count-${docHandle.documentId}`}>
            {data?.bookCount ?? 0} books
          </TD>
          <TD padding={2} data-testid={`projection-has-books-${docHandle.documentId}`}>
            {data?.hasBooks ? 'Yes' : 'No'}
          </TD>
        </>
      )}
    </>
  )
}

// Loading fallback for Suspense
function ProjectionFallback() {
  return (
    <>
      <TD padding={2}>
        <Spinner />
      </TD>
      <TD padding={2} />
      <TD padding={2} />
    </>
  )
}

// Error fallback for ErrorBoundary
function ProjectionError({error}: {error: Error}): ReactNode {
  return (
    <TD padding={2}>
      <div style={{gridColumn: 'span 3'}}>
        <Card density="compact" tone="critical">
          <Text size={1}>Error: {error.message}</Text>
        </Card>
      </div>
    </TD>
  )
}

// Component for displaying a single author row with projection data
function AuthorRow({
  docHandle,
  projectionType,
}: {
  docHandle: DocumentHandle<'author'>
  projectionType: 'favoriteBooks' | 'bestFriend' | 'groqHelper'
}) {
  return (
    <TR data-testid={`author-row-${docHandle.documentId}`}>
      <ErrorBoundary
        fallbackRender={({error}) => <ProjectionError error={error as unknown as Error} />}
      >
        <Suspense fallback={<ProjectionFallback />}>
          <ProjectionData docHandle={docHandle} projectionType={projectionType} />
        </Suspense>
      </ErrorBoundary>
    </TR>
  )
}

// Define interface for pagination controls props
export function DocumentProjectionRoute(): JSX.Element {
  const [searchTerm, setSearchTerm] = useState('')
  const [pageSize, setPageSize] = useState(5)
  const [projectionType, setProjectionType] = useState<
    'favoriteBooks' | 'bestFriend' | 'groqHelper'
  >('favoriteBooks')

  const {
    data,
    isPending,
    currentPage,
    totalPages,
    hasFirstPage,
    hasPreviousPage,
    hasNextPage,
    hasLastPage,
    firstPage,
    previousPage,
    nextPage,
    lastPage,
    goToPage,
    count,
    startIndex,
    endIndex,
  } = usePaginatedDocuments({
    documentType: 'author',
    filter: 'count(favoriteBooks) > 0',
    orderings: [{field: 'name', direction: 'asc'}],
    search: searchTerm,
    pageSize,
  })

  const handleSearchChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    setSearchTerm(event.currentTarget.value)
  }

  const handlePageSizeChange = (event: React.ChangeEvent<HTMLSelectElement>) => {
    setPageSize(Number(event.currentTarget.value))
  }

  return (
    <PageLayout
      title="Document projection"
      subtitle="Switch projections on a paginated author list"
    >
      <Card density="regular">
        <VStack gap={4}>
          <PaginatedListToolbar
            noun="authors"
            searchTerm={searchTerm}
            onSearchChange={handleSearchChange}
            pageSize={pageSize}
            onPageSizeChange={handlePageSizeChange}
            count={count}
            startIndex={startIndex}
            endIndex={endIndex}
          />

          <PaginationControls
            currentPage={currentPage}
            totalPages={totalPages}
            hasFirstPage={hasFirstPage}
            hasPreviousPage={hasPreviousPage}
            hasNextPage={hasNextPage}
            hasLastPage={hasLastPage}
            firstPage={firstPage}
            previousPage={previousPage}
            nextPage={nextPage}
            lastPage={lastPage}
            goToPage={goToPage}
            isPending={isPending}
          />

          <Flex gap={2}>
            <Button
              onClick={() => setProjectionType('favoriteBooks')}
              level={projectionType === 'favoriteBooks' ? 'primary' : 'tertiary'}
              text="Favorite Books"
              data-testid="projection-button-favorite-books"
            />
            <Button
              onClick={() => setProjectionType('bestFriend')}
              level={projectionType === 'bestFriend' ? 'primary' : 'tertiary'}
              text="Best Friend"
              data-testid="projection-button-best-friend"
            />
            <Button
              onClick={() => setProjectionType('groqHelper')}
              level={projectionType === 'groqHelper' ? 'primary' : 'tertiary'}
              text="Book Count"
              data-testid="projection-button-book-count"
            />
          </Flex>

          <Table style={{opacity: isPending ? 0.5 : 1}} data-testid="projection-table">
            <thead>
              <TR>
                <TH padding={2}>Name</TH>
                {projectionType === 'favoriteBooks' ? (
                  <>
                    <TH padding={2}>Favorite Books</TH>
                  </>
                ) : projectionType === 'bestFriend' ? (
                  <>
                    <TH padding={2}>Best Friend</TH>
                    <TH padding={2}>Role</TH>
                  </>
                ) : (
                  <>
                    <TH padding={2}>Book Count</TH>
                    <TH padding={2}>Has Books</TH>
                  </>
                )}
              </TR>
            </thead>
            <tbody>
              {data.length > 0 ? (
                data.map((doc) => (
                  <AuthorRow key={doc.documentId} docHandle={doc} projectionType={projectionType} />
                ))
              ) : (
                <TR>
                  <TD padding={2}>
                    <div style={{gridColumn: 'span 3', textAlign: 'center', width: '100%'}}>
                      {isPending ? (
                        <Flex alignItems="center" gap={2} justifyContent="center">
                          <Spinner />
                          <Text size={1}>Loading authors...</Text>
                        </Flex>
                      ) : (
                        <Text size={1}>No authors found</Text>
                      )}
                    </div>
                  </TD>
                </TR>
              )}
            </tbody>
          </Table>

          <PaginationControls
            currentPage={currentPage}
            totalPages={totalPages}
            hasFirstPage={hasFirstPage}
            hasPreviousPage={hasPreviousPage}
            hasNextPage={hasNextPage}
            hasLastPage={hasLastPage}
            firstPage={firstPage}
            previousPage={previousPage}
            nextPage={nextPage}
            lastPage={lastPage}
            goToPage={goToPage}
            isPending={isPending}
          />
        </VStack>
      </Card>
    </PageLayout>
  )
}
