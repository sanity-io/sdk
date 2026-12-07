import {ChevronDownIcon} from '@sanity/icons/ChevronDown'
import {ChevronRightIcon} from '@sanity/icons/ChevronRight'
import {type ReleaseState} from '@sanity/sdk'
import {type DocumentHandle, useAllReleases} from '@sanity/sdk-react'
import {
  type DocumentHistoryAction,
  type DocumentHistoryAuthor,
  type DocumentHistoryChange,
  type DocumentHistoryChangeAction,
  type DocumentHistoryEvent,
  type DocumentHistoryState,
  useDocumentHistory,
  useHistoryEvent,
} from '@sanity/sdk-react/_internal'
import {Select} from '@sanity/ui'
import {type JSX, Suspense, useMemo, useState} from 'react'
import {Avatar, AvatarStack, Box, Flex, IconButton, Indicator, Spinner, Text, VStack} from 'ui5'

import {LoadMore} from '../../components/LoadMore'

type IndicatorTone = 'positive' | 'caution' | 'critical' | 'neutral'

const HISTORY_RELEASE_STATES: Exclude<ReleaseState, 'published' | 'archived'>[] = [
  'active',
  'archiving',
  'unarchiving',
  'publishing',
  'scheduled',
  'scheduling',
]

/**
 * Self-contained example of reading a document's unified history timeline with
 * {@link useDocumentHistory} and lazily hydrating closed milestones with
 * {@link useHistoryEvent}.
 */
export function DocumentHistoryPanel({handle}: {handle: DocumentHandle}): JSX.Element {
  const [selectedRelease, setReleaseName] = useState<string>('')
  const releases = useAllReleases({state: HISTORY_RELEASE_STATES})
  // Fall back to the default timeline when the selected release leaves the live list.
  const releaseName = releases.some((release) => release.name === selectedRelease)
    ? selectedRelease
    : ''

  return (
    <VStack gap={3}>
      <Flex alignItems="center" justifyContent="space-between" gap={2}>
        <Text size={1} weight="semibold">
          History
        </Text>
        {releases.length > 0 && (
          <Select
            aria-label="History release"
            fontSize={1}
            value={releaseName}
            onChange={(e) => setReleaseName(e.currentTarget.value)}
          >
            <option value="">Default</option>
            {releases.map((release) => (
              <option key={release.name} value={release.name}>
                {release.metadata.title || release.name} ({release.state})
              </option>
            ))}
          </Select>
        )}
      </Flex>
      <Suspense fallback={<Spinner />}>
        <HistoryList handle={handle} releaseName={releaseName} />
      </Suspense>
    </VStack>
  )
}

function HistoryList({
  handle,
  releaseName,
}: {
  handle: DocumentHandle
  releaseName: string
}): JSX.Element {
  const historyHandle = useMemo(
    () => (releaseName ? {...handle, perspective: {releaseName}} : handle),
    [handle, releaseName],
  )
  const {data: events, hasMore, isPending, loadMore} = useDocumentHistory(historyHandle)

  if (events.length === 0) {
    return (
      <Text muted size={1}>
        No history events yet
      </Text>
    )
  }

  return (
    <VStack gap={2}>
      {events.map((event) => (
        <EventItem key={event.id} event={event} />
      ))}
      <LoadMore hasMore={hasMore} isPending={isPending} onLoadMore={loadMore} />
    </VStack>
  )
}

function ExpandToggleButton({
  expanded,
  onToggle,
}: {
  expanded: boolean
  onToggle: () => void
}): JSX.Element {
  return (
    <IconButton
      aria-label={expanded ? 'Hide details' : 'Show details'}
      icon={expanded ? ChevronDownIcon : ChevronRightIcon}
      onClick={onToggle}
    />
  )
}

function EventItem({event}: {event: DocumentHistoryEvent}): JSX.Element {
  const [expanded, setExpanded] = useState(false)

  return (
    <VStack gap={1}>
      <EventRow
        event={event}
        action={
          event.hasChanges ? (
            <ExpandToggleButton expanded={expanded} onToggle={() => setExpanded((prev) => !prev)} />
          ) : null
        }
      />
      {expanded && (
        <Suspense
          fallback={
            <Box paddingLeft={4} paddingY={1}>
              <Spinner />
            </Box>
          }
        >
          <ExpandedEventDetails event={event} />
        </Suspense>
      )}
    </VStack>
  )
}

function ExpandedEventDetails({event}: {event: DocumentHistoryEvent}): JSX.Element {
  const {data: detail} = useHistoryEvent(event)

  if (detail.changes.length === 0) {
    return (
      <Box paddingLeft={4} paddingY={1}>
        <Text muted size={0}>
          No edits recorded
        </Text>
      </Box>
    )
  }

  return (
    <Box paddingLeft={4}>
      <VStack gap={1}>
        {detail.changes.map((change) => (
          <ChangeRow key={change.id} change={change} />
        ))}
      </VStack>
    </Box>
  )
}

function EventRow({
  event,
  action,
}: {
  event: DocumentHistoryEvent
  action?: JSX.Element | null
}): JSX.Element {
  const {label, tone} = getEventDisplay(event)
  const title = formatEventTitle(event, label)
  const authors = getEventAuthors(event)
  const authorSummary = authors.map(formatAuthor).join(', ')

  return (
    <Box paddingY={1}>
      <Flex alignItems="center" justifyContent="space-between" gap={2}>
        <Flex alignItems="center" gap={2}>
          <Indicator label={label} tone={tone} />
          <VStack gap={1}>
            <Text size={1} weight="medium">
              {title}
            </Text>
            <Flex alignItems="center" gap={1}>
              <AuthorAvatars authors={authors} />
              <Text muted size={0}>
                {authorSummary} · {formatTime(event.timestamp)}
              </Text>
            </Flex>
          </VStack>
        </Flex>
        {action}
      </Flex>
    </Box>
  )
}

function ChangeRow({change}: {change: DocumentHistoryChange}): JSX.Element {
  const {label, tone} = CHANGE_LABELS[change.action]
  const count = change.effects.length
  const title = change.action === 'edited' && count > 1 ? `${label} (${count} effects)` : label
  const authorSummary =
    change.authors.length > 0 ? change.authors.map(formatAuthor).join(', ') : 'System'

  return (
    <Box paddingY={1}>
      <Flex alignItems="center" gap={2}>
        <Indicator label={label} tone={tone} />
        <VStack gap={1}>
          <Text size={1} weight="medium">
            {title}
          </Text>
          <Flex alignItems="center" gap={1}>
            <AuthorAvatars authors={change.authors} />
            <Text muted size={0}>
              {authorSummary} · {formatTime(change.timestamp)}
            </Text>
          </Flex>
        </VStack>
      </Flex>
    </Box>
  )
}

function AuthorAvatars({authors}: {authors: readonly DocumentHistoryAuthor[]}): JSX.Element | null {
  const visibleAuthors = authors.filter((author) =>
    Boolean(author.id || author.name || author.avatarUrl),
  )

  if (visibleAuthors.length === 0) return null

  if (visibleAuthors.length === 1) {
    const author = visibleAuthors[0]!
    return <Avatar name={formatAuthor(author)} size={0} src={author.avatarUrl} />
  }

  return (
    <AvatarStack maxLength={3} size={0}>
      {visibleAuthors.map((author, index) => (
        <Avatar
          key={author.id || index}
          name={formatAuthor(author)}
          size={0}
          src={author.avatarUrl}
        />
      ))}
    </AvatarStack>
  )
}

const CREATED_LABELS: Record<DocumentHistoryState, {label: string; tone: IndicatorTone}> = {
  draft: {label: 'Draft created', tone: 'positive'},
  version: {label: 'Version created', tone: 'positive'},
  published: {label: 'Created', tone: 'neutral'},
}

const DISCARDED_LABELS: Record<'draft' | 'version', {label: string; tone: IndicatorTone}> = {
  draft: {label: 'Draft discarded', tone: 'critical'},
  version: {label: 'Version discarded', tone: 'critical'},
}

const ACTION_LABELS: Record<
  Exclude<DocumentHistoryAction, 'created' | 'discarded'>,
  {label: string; tone: IndicatorTone}
> = {
  edited: {label: 'Edited', tone: 'caution'},
  published: {label: 'Published', tone: 'positive'},
  unpublished: {label: 'Unpublished', tone: 'caution'},
  deleted: {label: 'Deleted', tone: 'critical'},
}

function getEventDisplay(event: DocumentHistoryEvent): {label: string; tone: IndicatorTone} {
  if (event.action === 'created') return CREATED_LABELS[event.state]
  if (event.action === 'discarded') return DISCARDED_LABELS[event.state]
  return ACTION_LABELS[event.action]
}

const CHANGE_LABELS: Record<DocumentHistoryChangeAction, {label: string; tone: IndicatorTone}> = {
  created: {label: 'Created', tone: 'neutral'},
  edited: {label: 'Edited', tone: 'caution'},
  discarded: {label: 'Discarded', tone: 'critical'},
  deleted: {label: 'Deleted', tone: 'critical'},
}

function formatEventTitle(event: DocumentHistoryEvent, label: string): string {
  return 'releaseId' in event && event.releaseId ? `${label} (${event.releaseId})` : label
}

function getEventAuthors(event: DocumentHistoryEvent): DocumentHistoryAuthor[] {
  return event.contributors && event.contributors.length > 0 ? event.contributors : [event.author]
}

function formatAuthor(author: DocumentHistoryAuthor): string {
  return author.name || author.id || 'System'
}

function formatTime(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}
