import {describe, expect, it} from 'vitest'

import {type RawDocumentHistoryEvent} from './historyClient'
import {mergeRawDocumentEvents, normalizeDocumentHistoryTimeline} from './normalizeHistoryEvents'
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
  it('produces an open draft milestone and deduplicated published milestone in drafts mode without empty releaseId', () => {
    const rawByDocument: Record<string, RawDocumentHistoryEvent[]> = {
      'book-1': [
        {
          type: 'publishDocumentVersion',
          author: MAYA.id,
          timestamp: '2026-12-01T19:50:06Z',
          documentId: 'book-1',
          revisionId: 'evt_publish_1',
          releaseId: '',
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
          releaseId: '',
          versionId: 'drafts.book-1',
          versionRevisionId: 'evt_draft_open',
        },
        {
          type: 'publishDocumentVersion',
          author: MAYA.id,
          timestamp: '2026-12-01T19:50:06Z',
          documentId: 'book-1',
          revisionId: 'evt_publish_1',
          releaseId: '',
          versionId: 'drafts.book-1',
          versionRevisionId: 'c486',
          publishCause: 'document.publish',
        },
        {
          type: 'createDocumentVersion',
          author: MAYA.id,
          timestamp: '2026-12-01T19:41:12Z',
          documentId: 'book-1',
          releaseId: '',
          versionId: 'drafts.book-1',
          versionRevisionId: '7b3f',
        },
      ],
    }

    const timeline = normalizeDocumentHistoryTimeline(rawByDocument, AUTHORS, {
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

  it('handles standalone version mode for content variant drafts, published variants, and releases without base fallback', () => {
    // 1. Open variant draft: empty releaseId -> action 'draft', no fabricated releaseId
    const variantDraftTimeline = normalizeDocumentHistoryTimeline(
      {
        'versions.6jcXGpLSqfVvqzVC.book-1': [
          {
            type: 'createDocumentVersion',
            author: MAYA.id,
            timestamp: '2026-12-03T02:36:55Z',
            documentId: 'versions.zthJbPD6qUVgqGqk.book-1',
            releaseId: '',
            versionId: 'versions.6jcXGpLSqfVvqzVC.book-1',
            versionRevisionId: 'rVFR38',
          },
        ],
        'book-1': [
          {
            type: 'createLiveDocument',
            author: MAYA.id,
            timestamp: '2026-12-01T19:00:00Z',
            documentId: 'book-1',
            revisionId: 'base-1',
          },
        ],
      },
      AUTHORS,
      {
        mode: 'version',
        publishedId: 'book-1',
        draftId: 'drafts.book-1',
        versionId: 'versions.6jcXGpLSqfVvqzVC.book-1',
      },
    )

    expect(variantDraftTimeline).toEqual([
      {
        id: 'rVFR38',
        action: 'draft',
        timestamp: '2026-12-03T02:36:55Z',
        author: MAYA,
      },
    ])

    // 2. Empty variant does NOT fall back to base document timeline
    const emptyVariantTimeline = normalizeDocumentHistoryTimeline(
      {
        'versions.zthJbPD6qUVgqGqk.book-1': [],
        'book-1': [
          {
            type: 'createLiveDocument',
            author: MAYA.id,
            timestamp: '2026-12-01T19:00:00Z',
            documentId: 'book-1',
            revisionId: 'base-1',
          },
        ],
      },
      AUTHORS,
      {
        mode: 'version',
        publishedId: 'book-1',
        draftId: 'drafts.book-1',
        versionId: 'versions.zthJbPD6qUVgqGqk.book-1',
      },
    )
    expect(emptyVariantTimeline).toEqual([])

    // 3. Published variant with consecutive live edits squashes within 5 minutes and adds no fake releaseId
    const publishedVariantTimeline = normalizeDocumentHistoryTimeline(
      {
        'versions.zthJbPD6qUVgqGqk.book-1': [
          {
            type: 'updateLiveDocument',
            author: MAYA.id,
            timestamp: '2026-12-03T03:04:00Z',
            documentId: 'versions.zthJbPD6qUVgqGqk.book-1',
            revisionId: 'vpub-3',
          },
          {
            type: 'updateLiveDocument',
            author: MAYA.id,
            timestamp: '2026-12-03T03:01:00Z',
            documentId: 'versions.zthJbPD6qUVgqGqk.book-1',
            revisionId: 'vpub-2',
          },
        ],
      },
      AUTHORS,
      {
        mode: 'version',
        publishedId: 'book-1',
        draftId: 'drafts.book-1',
        versionId: 'versions.zthJbPD6qUVgqGqk.book-1',
      },
    )
    expect(publishedVariantTimeline).toEqual([
      {
        id: 'vpub-3',
        action: 'edited',
        timestamp: '2026-12-03T03:04:00Z',
        author: MAYA,
      },
    ])

    // 4. Real release version in version mode preserves server releaseId and action 'created'
    const releaseVersionTimeline = normalizeDocumentHistoryTimeline(
      {
        'versions.r5WVF9hmL.book-1': [
          {
            type: 'createDocumentVersion',
            author: MAYA.id,
            timestamp: '2026-12-01T20:35:08Z',
            documentId: 'book-1',
            releaseId: 'r5WVF9hmL',
            versionId: 'versions.r5WVF9hmL.book-1',
            versionRevisionId: 'rel-1',
          },
        ],
      },
      AUTHORS,
      {
        mode: 'version',
        publishedId: 'book-1',
        draftId: 'drafts.book-1',
        versionId: 'versions.r5WVF9hmL.book-1',
      },
    )
    expect(releaseVersionTimeline).toEqual([
      {
        id: 'rel-1',
        action: 'created',
        releaseId: 'r5WVF9hmL',
        timestamp: '2026-12-01T20:35:08Z',
        author: MAYA,
      },
    ])
  })

  it('mergeRawDocumentEvents deduplicates publishDocumentVersion on revisionId and ignores empty versionRevisionId/releaseId', () => {
    const merged = mergeRawDocumentEvents(
      [
        {
          type: 'publishDocumentVersion',
          author: MAYA.id,
          timestamp: '2026-12-01T19:50:06Z',
          documentId: 'book-1',
          revisionId: 'pub-1',
          releaseId: '',
          versionId: 'drafts.book-1',
          versionRevisionId: '',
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
          releaseId: 'r1',
          versionId: 'drafts.book-1',
          versionRevisionId: 'c486',
          publishCause: 'document.publish',
        },
      ],
    )

    expect(merged).toHaveLength(1)
    expect(merged[0]).toMatchObject({
      revisionId: 'pub-1',
      versionRevisionId: 'c486',
      releaseId: 'r1',
    })
  })
})
