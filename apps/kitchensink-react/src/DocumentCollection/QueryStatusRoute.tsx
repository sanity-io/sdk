import {SyncIcon} from '@sanity/icons/Sync'
import {type QueryStatus} from '@sanity/sdk'
import {useQueryStatus} from '@sanity/sdk-react'
import {type JSX, useState} from 'react'
import {Button, Card, Code, Flex, Text, VStack} from 'ui5'

import {PageLayout} from '../components/PageLayout'

const VALID_QUERY = '*[_type == "author"] | order(_updatedAt desc)[0...5]{_id, name}'
// Missing the closing bracket, so the API answers 400 and the fetch is not retried
const INVALID_QUERY = '*[_type == "author"'

interface AuthorRow {
  _id: string
  name?: string
}

function describeStatus({data, error, nextRetryAt, ...rest}: QueryStatus<AuthorRow[]>) {
  return {
    live: rest.live,
    throwing: rest.throwing,
    failure: rest.failure,
    retryCount: rest.retryCount,
    retrying: rest.retrying,
    nextRetryAt: nextRetryAt && new Date(nextRetryAt).toISOString(),
    error: error instanceof Error ? error.message : error,
    rows: data?.length,
  }
}

/**
 * Lists each status the page has shown, newest first, so transitions like `connecting` to
 * `connected` or a retry count going back to 0 stay visible.
 */
function StatusLog({entry}: {entry: string}): JSX.Element {
  const [log, setLog] = useState<string[]>([])
  // Updated while rendering rather than in an effect, when the status changes
  if (log[0] !== entry) setLog([entry, ...log].slice(0, 30))

  return (
    <Card density="regular">
      <VStack gap={3}>
        <Text size={1} weight="medium">
          Status changes, newest first
        </Text>
        <Code size={1} data-testid="query-status-log" style={{whiteSpace: 'pre-wrap'}}>
          {log.join('\n')}
        </Code>
      </VStack>
    </Card>
  )
}

function LastResult({data}: {data: AuthorRow[] | undefined}): JSX.Element {
  return (
    <Card density="regular">
      <VStack gap={2}>
        <Text size={1} weight="medium">
          Last result
        </Text>
        {data === undefined ? (
          <Text muted size={1}>
            No result yet
          </Text>
        ) : (
          data.map((author) => (
            <Text key={author._id} size={1}>
              {author.name ?? author._id}
            </Text>
          ))
        )}
      </VStack>
    </Card>
  )
}

/**
 * Shows `useQueryStatus`: a query's last result next to its fetch status and the live connection
 * state. Switch to the invalid query to see a failure that is not retried, and use `retry()` to
 * send it again. To see the live connection drop, set DevTools > Network to Offline.
 */
export function QueryStatusRoute(): JSX.Element {
  const [invalid, setInvalid] = useState(false)
  const status = useQueryStatus<AuthorRow[]>({query: invalid ? INVALID_QUERY : VALID_QUERY})
  const description = describeStatus(status)

  return (
    <PageLayout
      title="Query status"
      subtitle="useQueryStatus: fetch status, retry and live connection state"
      icon={SyncIcon}
    >
      <Flex gap={2}>
        <Button
          onClick={() => setInvalid((value) => !value)}
          level="secondary"
          text={invalid ? 'Use the valid query' : 'Use an invalid query (400)'}
        />
        <Button onClick={status.retry} level="primary" text="retry()" />
      </Flex>

      <Card density="regular">
        <VStack gap={3}>
          <Text size={1} weight="medium">
            Status
          </Text>
          <Code size={1} data-testid="query-status" style={{whiteSpace: 'pre-wrap'}}>
            {JSON.stringify(description, null, 2)}
          </Code>
        </VStack>
      </Card>

      <LastResult data={status.data} />
      <StatusLog entry={JSON.stringify(description)} />
    </PageLayout>
  )
}
