import {describe, expect, it} from 'vitest'

import {type RawDocumentHistoryEvent} from './historyClient'
import {mergeRawVariantEvents, normalizeDocumentHistoryTimeline} from './normalizeHistoryEvents'
import {type DocumentHistoryAuthor} from './types'

const MAYA: DocumentHistoryAuthor = {
  id: 'p3q7gJsGh',
  name: 'Maya Lin',
  avatarUrl: 'https://cdn.example.com/maya.png',
}

const AUTHORS: Record<string, DocumentHistoryAuthor> = {
  [MAYA.id]: MAYA,
}

describe('normalizeHistoryEvents', () => {
  it('produces an open draft milestone and deduplicated published milestone in drafts mode', () => {
    const rawByVariant: Record<string, RawDocumentHistoryEvent[]> = {
      'book-1': [
        {
          type: 'publishDocumentVersion',
          author: MAYA.id,
          timestamp: '2026-12-01T19:50:06Z',
          documentId: 'book-1',
          revisionId: 'evt_publish_1',
          versionId: 'drafts.book-1',
          versionRevisionId: 'c486',
          publishCause: 'document.publish',
        },
      ],
      'drafts.book-1': [
        {
          type: 'createDocumentVersion',
          author: MAYA.id,
          timestamp: '2026-12-01T20:34:14Z',
          documentId: 'book-1',
          versionId: 'drafts.book-1',
          versionRevisionId: 'evt_draft_open',
        },
        {
          type: 'publishDocumentVersion',
          author: MAYA.id,
          timestamp: '2026-12-01T19:50:06Z',
          documentId: 'book-1',
          revisionId: 'evt_publish_1',
          versionId: 'drafts.book-1',
          versionRevisionId: 'c486',
          publishCause: 'document.publish',
        },
        {
          type: 'createDocumentVersion',
          author: MAYA.id,
          timestamp: '2026-12-01T19:41:12Z',
          documentId: 'book-1',
          versionId: 'drafts.book-1',
          versionRevisionId: '7b3f',
        },
      ],
    }

    const timeline = normalizeDocumentHistoryTimeline(rawByVariant, AUTHORS, {
      mode: 'drafts',
      publishedId: 'book-1',
      draftId: 'drafts.book-1',
    })

    expect(timeline).toEqual([
      {
        id: 'evt_draft_open',
        action: 'draft',
        timestamp: '2026-12-01T20:34:14Z',
        author: MAYA,
      },
      {
        id: 'evt_publish_1',
        action: 'published',
        timestamp: '2026-12-01T19:50:06Z',
        author: MAYA,
      },
    ])
  })

  it('returns release timeline with releaseId when version has events in release mode', () => {
    const rawByVariant: Record<string, RawDocumentHistoryEvent[]> = {
      'versions.r5WVF9hmL.book-1': [
        {
          type: 'createDocumentVersion',
          author: MAYA.id,
          timestamp: '2026-12-01T20:35:08Z',
          documentId: 'book-1',
          releaseId: 'r5WVF9hmL',
          versionId: 'versions.r5WVF9hmL.book-1',
          versionRevisionId: 'evt_release_create',
        },
      ],
      'book-1': [
        {
          type: 'publishDocumentVersion',
          author: MAYA.id,
          timestamp: '2026-12-01T19:50:06Z',
          documentId: 'book-1',
          revisionId: 'evt_publish_1',
          versionId: 'drafts.book-1',
          versionRevisionId: 'c486',
          publishCause: 'document.publish',
        },
      ],
      'drafts.book-1': [],
    }

    const timeline = normalizeDocumentHistoryTimeline(rawByVariant, AUTHORS, {
      mode: 'release',
      publishedId: 'book-1',
      draftId: 'drafts.book-1',
      versionId: 'versions.r5WVF9hmL.book-1',
      releaseName: 'r5WVF9hmL',
    })

    expect(timeline).toEqual([
      {
        id: 'evt_release_create',
        action: 'created',
        releaseId: 'r5WVF9hmL',
        timestamp: '2026-12-01T20:35:08Z',
        author: MAYA,
      },
    ])
  })

  it('falls back to drafts timeline in release mode when version has no events', () => {
    const rawByVariant: Record<string, RawDocumentHistoryEvent[]> = {
      'versions.r5WVF9hmL.book-1': [],
      'book-1': [
        {
          type: 'publishDocumentVersion',
          author: MAYA.id,
          timestamp: '2026-12-01T19:50:06Z',
          documentId: 'book-1',
          revisionId: 'evt_publish_1',
          versionId: 'drafts.book-1',
          publishCause: 'document.publish',
        },
      ],
      'drafts.book-1': [],
    }

    const timeline = normalizeDocumentHistoryTimeline(rawByVariant, AUTHORS, {
      mode: 'release',
      publishedId: 'book-1',
      draftId: 'drafts.book-1',
      versionId: 'versions.r5WVF9hmL.book-1',
      releaseName: 'r5WVF9hmL',
    })

    expect(timeline).toEqual([
      {
        id: 'evt_publish_1',
        action: 'published',
        timestamp: '2026-12-01T19:50:06Z',
        author: MAYA,
      },
    ])
  })

  it('folds createDocumentVersion into discarded and preserves unpublishDocument milestones', () => {
    const rawByVariant: Record<string, RawDocumentHistoryEvent[]> = {
      'book-1': [
        {
          type: 'unpublishDocument',
          author: MAYA.id,
          timestamp: '2026-12-01T20:00:00Z',
          documentId: 'book-1',
          versionId: 'drafts.book-1',
          versionRevisionId: 'unpub-1',
        },
      ],
      'drafts.book-1': [
        {
          type: 'deleteDocumentVersion',
          author: MAYA.id,
          timestamp: '2026-12-01T20:10:00Z',
          documentId: 'book-1',
          versionId: 'drafts.book-1',
          versionRevisionId: 'disc-1',
        },
        {
          type: 'createDocumentVersion',
          author: MAYA.id,
          timestamp: '2026-12-01T20:05:00Z',
          documentId: 'book-1',
          versionId: 'drafts.book-1',
          versionRevisionId: 'create-2',
        },
        {
          type: 'unpublishDocument',
          author: MAYA.id,
          timestamp: '2026-12-01T20:00:00Z',
          documentId: 'book-1',
          versionId: 'drafts.book-1',
          versionRevisionId: 'unpub-1',
        },
      ],
    }

    const timeline = normalizeDocumentHistoryTimeline(rawByVariant, AUTHORS, {
      mode: 'drafts',
      publishedId: 'book-1',
      draftId: 'drafts.book-1',
    })

    expect(timeline.map((e) => ({id: e.id, action: e.action}))).toEqual([
      {id: 'disc-1', action: 'discarded'},
      {id: 'unpublish-unpub-1', action: 'unpublished'},
    ])
  })

  it('squashes consecutive same-author live-edit updates within 5 minutes in published mode', () => {
    const rawByVariant: Record<string, RawDocumentHistoryEvent[]> = {
      'book-1': [
        {
          type: 'updateLiveDocument',
          author: MAYA.id,
          timestamp: '2026-12-01T20:04:00Z',
          documentId: 'book-1',
          revisionId: 'rev-3',
        },
        {
          type: 'updateLiveDocument',
          author: MAYA.id,
          timestamp: '2026-12-01T20:01:00Z',
          documentId: 'book-1',
          revisionId: 'rev-2',
        },
        {
          type: 'createLiveDocument',
          author: MAYA.id,
          timestamp: '2026-12-01T19:00:00Z',
          documentId: 'book-1',
          revisionId: 'rev-1',
        },
      ],
    }

    const timeline = normalizeDocumentHistoryTimeline(rawByVariant, AUTHORS, {
      mode: 'published',
      publishedId: 'book-1',
      draftId: 'drafts.book-1',
    })

    expect(timeline.map((e) => ({id: e.id, action: e.action}))).toEqual([
      {id: 'rev-3', action: 'edited'},
      {id: 'rev-1', action: 'created'},
    ])
  })

  it('does not show an open draft when a newer deleteDocumentGroup exists', () => {
    const rawByVariant: Record<string, RawDocumentHistoryEvent[]> = {
      'book-1': [
        {
          type: 'deleteDocumentGroup',
          author: MAYA.id,
          timestamp: '2026-12-01T21:00:00Z',
          documentId: 'book-1',
        },
      ],
      'drafts.book-1': [
        {
          type: 'createDocumentVersion',
          author: MAYA.id,
          timestamp: '2026-12-01T20:00:00Z',
          documentId: 'book-1',
          versionId: 'drafts.book-1',
          versionRevisionId: 'draft-1',
        },
      ],
    }

    const timeline = normalizeDocumentHistoryTimeline(rawByVariant, AUTHORS, {
      mode: 'drafts',
      publishedId: 'book-1',
      draftId: 'drafts.book-1',
    })

    expect(timeline.map((e) => e.action)).toEqual(['deleted'])
  })

  it('mergeRawVariantEvents deduplicates publishDocumentVersion on revisionId and preserves versionRevisionId', () => {
    const merged = mergeRawVariantEvents(
      [
        {
          type: 'publishDocumentVersion',
          author: MAYA.id,
          timestamp: '2026-12-01T19:50:06Z',
          documentId: 'book-1',
          revisionId: 'pub-1',
          versionId: 'drafts.book-1',
          publishCause: 'document.publish',
        },
      ],
      [
        {
          type: 'publishDocumentVersion',
          author: MAYA.id,
          timestamp: '2026-12-01T19:50:06Z',
          documentId: 'book-1',
          revisionId: 'pub-1',
          versionId: 'drafts.book-1',
          versionRevisionId: 'c486',
          publishCause: 'document.publish',
        },
      ],
    )

    expect(merged).toHaveLength(1)
    expect(merged[0]).toMatchObject({revisionId: 'pub-1', versionRevisionId: 'c486'})
  })
})
