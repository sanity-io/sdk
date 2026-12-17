import {type TransactionLogEventWithEffects} from '@sanity/types'
import {describe, expect, it} from 'vitest'

import {type RawDocumentHistoryEvent} from './historyClient'
import {mergeRawDocumentEvents, normalizeDocumentHistoryTimeline} from './normalizeHistoryEvents'
import {type DocumentHistoryAuthor} from './types'

const MAYA: DocumentHistoryAuthor = {
  id: 'p3q7gJsGh',
  name: 'Maya Lin',
  avatarUrl: 'https://cdn.example.com/maya.png',
}

const ALEX: DocumentHistoryAuthor = {
  id: 'pAlex123',
  name: 'Alex Rivera',
}

const AUTHORS: Record<string, DocumentHistoryAuthor> = {
  [MAYA.id]: MAYA,
  [ALEX.id]: ALEX,
}

function makeModifiedTx(
  id: string,
  targetDocumentId: string,
  timestamp: string,
  author: string = MAYA.id,
): TransactionLogEventWithEffects {
  return {
    id,
    author,
    timestamp,
    documentIDs: [targetDocumentId],
    effects: {
      [targetDocumentId]: {apply: [1, 'title', 'New'], revert: [1, 'title', 'Old']},
    },
  }
}

describe('normalizeHistoryEvents', () => {
  it('preserves all createDocumentVersion events as created, deduplicates shared publish events, and synthesizes grouped open edits', () => {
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
          contributors: [MAYA.id, ALEX.id],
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

    const openTransactions: Record<string, TransactionLogEventWithEffects[]> = {
      'drafts.book-1': [
        {
          id: 'evt_draft_open',
          author: MAYA.id,
          timestamp: '2026-12-01T20:34:14Z',
          documentIDs: ['drafts.book-1'],
          effects: {
            'drafts.book-1': {apply: [0, {_id: 'drafts.book-1'}], revert: [0, null]},
          },
        },
        makeModifiedTx('tx-edit-1', 'drafts.book-1', '2026-12-01T20:35:00Z', ALEX.id),
        makeModifiedTx('tx-edit-2', 'drafts.book-1', '2026-12-01T20:38:00Z', MAYA.id),
        makeModifiedTx('tx-edit-3', 'drafts.book-1', '2026-12-01T20:50:00Z', ALEX.id),
      ],
    }

    const timeline = normalizeDocumentHistoryTimeline(rawByDocument, AUTHORS, {
      documentId: 'book-1',
      documentType: 'book',
      mode: 'drafts',
      publishedId: 'book-1',
      draftId: 'drafts.book-1',
      openTransactions,
    })

    expect(timeline).toEqual([
      {
        id: 'edited:draft:tx-edit-3',
        documentId: 'book-1',
        documentType: 'book',
        revision: {documentId: 'drafts.book-1', id: 'tx-edit-3', fromId: 'tx-edit-2'},
        action: 'edited',
        state: 'draft',
        timestamp: '2026-12-01T20:50:00Z',
        author: ALEX,
        contributors: [ALEX],
      },
      {
        id: 'edited:draft:tx-edit-1',
        documentId: 'book-1',
        documentType: 'book',
        revision: {documentId: 'drafts.book-1', id: 'tx-edit-2', fromId: 'evt_draft_open'},
        action: 'edited',
        state: 'draft',
        timestamp: '2026-12-01T20:38:00Z',
        author: MAYA,
        contributors: [MAYA, ALEX],
      },
      {
        id: 'created:draft:evt_draft_open',
        documentId: 'book-1',
        documentType: 'book',
        revision: {documentId: 'drafts.book-1', id: 'evt_draft_open'},
        action: 'created',
        state: 'draft',
        timestamp: '2026-12-01T20:34:14Z',
        author: MAYA,
      },
      {
        id: 'published:evt_publish_1',
        documentId: 'book-1',
        documentType: 'book',
        revision: {documentId: 'book-1', id: 'evt_publish_1'},
        action: 'published',
        publishCause: 'document',
        timestamp: '2026-12-01T19:50:06Z',
        author: MAYA,
        contributors: [MAYA, ALEX],
      },
      {
        id: 'created:draft:7b3f',
        documentId: 'book-1',
        documentType: 'book',
        revision: {documentId: 'drafts.book-1', id: '7b3f'},
        action: 'created',
        state: 'draft',
        timestamp: '2026-12-01T19:41:12Z',
        author: MAYA,
      },
    ])
  })

  it('merges release version events and open edits with prior published history in release mode', () => {
    const rawByDocument: Record<string, RawDocumentHistoryEvent[]> = {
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

    const timeline = normalizeDocumentHistoryTimeline(rawByDocument, AUTHORS, {
      documentId: 'book-1',
      documentType: 'book',
      mode: 'release',
      publishedId: 'book-1',
      draftId: 'drafts.book-1',
      versionId: 'versions.r5WVF9hmL.book-1',
      perspective: {releaseName: 'r5WVF9hmL'},
      openTransactions: {
        'versions.r5WVF9hmL.book-1': [
          makeModifiedTx('tx-rel-edit', 'versions.r5WVF9hmL.book-1', '2026-12-01T20:40:00Z'),
        ],
      },
    })

    expect(timeline).toEqual([
      {
        id: 'edited:version:tx-rel-edit',
        documentId: 'book-1',
        documentType: 'book',
        perspective: {releaseName: 'r5WVF9hmL'},
        revision: {
          documentId: 'versions.r5WVF9hmL.book-1',
          id: 'tx-rel-edit',
          fromId: 'evt_release_create',
        },
        action: 'edited',
        state: 'version',
        releaseId: 'r5WVF9hmL',
        timestamp: '2026-12-01T20:40:00Z',
        author: MAYA,
        contributors: [MAYA],
      },
      {
        id: 'created:version:evt_release_create',
        documentId: 'book-1',
        documentType: 'book',
        perspective: {releaseName: 'r5WVF9hmL'},
        revision: {documentId: 'versions.r5WVF9hmL.book-1', id: 'evt_release_create'},
        action: 'created',
        state: 'version',
        releaseId: 'r5WVF9hmL',
        timestamp: '2026-12-01T20:35:08Z',
        author: MAYA,
      },
      {
        id: 'published:evt_publish_1',
        documentId: 'book-1',
        documentType: 'book',
        perspective: {releaseName: 'r5WVF9hmL'},
        revision: {documentId: 'book-1', id: 'evt_publish_1'},
        action: 'published',
        publishCause: 'document',
        timestamp: '2026-12-01T19:50:06Z',
        author: MAYA,
      },
    ])
  })

  it('falls back to drafts timeline (plus draft open edits) in release mode when version has no events', () => {
    const rawByDocument: Record<string, RawDocumentHistoryEvent[]> = {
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

    const timeline = normalizeDocumentHistoryTimeline(rawByDocument, AUTHORS, {
      documentId: 'book-1',
      documentType: 'book',
      mode: 'release',
      publishedId: 'book-1',
      draftId: 'drafts.book-1',
      versionId: 'versions.r5WVF9hmL.book-1',
      perspective: {releaseName: 'r5WVF9hmL'},
      openTransactions: {
        'drafts.book-1': [makeModifiedTx('tx-draft-edit', 'drafts.book-1', '2026-12-01T20:02:00Z')],
      },
    })

    expect(
      timeline.map((e) => ({
        id: e.id,
        action: e.action,
        ...('state' in e ? {state: e.state} : {}),
      })),
    ).toEqual([
      {id: 'edited:draft:tx-draft-edit', action: 'edited', state: 'draft'},
      {id: 'created:draft:draft-1', action: 'created', state: 'draft'},
      {id: 'published:evt_publish_1', action: 'published'},
    ])
  })

  it('preserves createDocumentVersion alongside discarded and deduplicates unpublishDocument', () => {
    const rawByDocument: Record<string, RawDocumentHistoryEvent[]> = {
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

    const timeline = normalizeDocumentHistoryTimeline(rawByDocument, AUTHORS, {
      documentId: 'book-1',
      documentType: 'book',
      mode: 'drafts',
      publishedId: 'book-1',
      draftId: 'drafts.book-1',
    })

    expect(
      timeline.map((e) => ({
        id: e.id,
        action: e.action,
        ...('state' in e ? {state: e.state} : {}),
      })),
    ).toEqual([
      {id: 'discarded:draft:disc-1', action: 'discarded', state: 'draft'},
      {id: 'created:draft:create-2', action: 'created', state: 'draft'},
      {id: 'unpublished:unpub-1:2026-12-01T20:00:00Z', action: 'unpublished'},
    ])
  })

  it('squashes consecutive same-author live-edit updates within 5 minutes in liveEdit mode', () => {
    const rawByDocument: Record<string, RawDocumentHistoryEvent[]> = {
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

    const timeline = normalizeDocumentHistoryTimeline(rawByDocument, AUTHORS, {
      documentId: 'book-1',
      documentType: 'book',
      mode: 'liveEdit',
      publishedId: 'book-1',
      draftId: 'drafts.book-1',
    })

    expect(
      timeline.map((e) => ({
        id: e.id,
        action: e.action,
        timestamp: e.timestamp,
        ...('state' in e ? {state: e.state} : {}),
      })),
    ).toEqual([
      {
        id: 'edited:published:rev-2',
        action: 'edited',
        timestamp: '2026-12-01T20:04:00Z',
        state: 'published',
      },
      {
        id: 'created:published:rev-1',
        action: 'created',
        timestamp: '2026-12-01T19:00:00Z',
        state: 'published',
      },
    ])
  })

  it('preserves historical draft creations before a deleteDocumentGroup', () => {
    const rawByDocument: Record<string, RawDocumentHistoryEvent[]> = {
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

    const timeline = normalizeDocumentHistoryTimeline(rawByDocument, AUTHORS, {
      documentId: 'book-1',
      documentType: 'book',
      mode: 'drafts',
      publishedId: 'book-1',
      draftId: 'drafts.book-1',
    })

    expect(
      timeline.map((e) => ({
        action: e.action,
        ...('state' in e ? {state: e.state} : {}),
      })),
    ).toEqual([{action: 'deleted'}, {action: 'created', state: 'draft'}])
  })

  it('handles standalone version mode for content variant drafts, published variants, and releases without base fallback', () => {
    // 1. Open content variant draft: documentId !== versionId and empty releaseId -> state 'draft'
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
        documentId: 'book-1',
        documentType: 'book',
        mode: 'version',
        publishedId: 'book-1',
        draftId: 'drafts.book-1',
        versionId: 'versions.6jcXGpLSqfVvqzVC.book-1',
        openTransactions: {
          'versions.6jcXGpLSqfVvqzVC.book-1': [
            makeModifiedTx(
              'tx-var-edit',
              'versions.6jcXGpLSqfVvqzVC.book-1',
              '2026-12-03T02:38:00Z',
            ),
          ],
        },
      },
    )

    expect(variantDraftTimeline).toEqual([
      {
        id: 'edited:draft:tx-var-edit',
        documentId: 'book-1',
        documentType: 'book',
        revision: {
          documentId: 'versions.6jcXGpLSqfVvqzVC.book-1',
          id: 'tx-var-edit',
          fromId: 'rVFR38',
        },
        action: 'edited',
        state: 'draft',
        timestamp: '2026-12-03T02:38:00Z',
        author: MAYA,
        contributors: [MAYA],
      },
      {
        id: 'created:draft:rVFR38',
        documentId: 'book-1',
        documentType: 'book',
        revision: {documentId: 'versions.6jcXGpLSqfVvqzVC.book-1', id: 'rVFR38'},
        action: 'created',
        state: 'draft',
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
        documentId: 'book-1',
        documentType: 'book',
        mode: 'version',
        publishedId: 'book-1',
        draftId: 'drafts.book-1',
        versionId: 'versions.zthJbPD6qUVgqGqk.book-1',
      },
    )
    expect(emptyVariantTimeline).toEqual([])

    // 3. Published variant with consecutive live edits gets state 'published' and no fake releaseId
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
        documentId: 'book-1',
        documentType: 'book',
        mode: 'version',
        publishedId: 'book-1',
        draftId: 'drafts.book-1',
        versionId: 'versions.zthJbPD6qUVgqGqk.book-1',
      },
    )
    expect(publishedVariantTimeline).toEqual([
      {
        id: 'edited:published:vpub-2',
        contributors: [MAYA],
        documentId: 'book-1',
        documentType: 'book',
        revision: {documentId: 'versions.zthJbPD6qUVgqGqk.book-1', id: 'vpub-3'},
        action: 'edited',
        state: 'published',
        timestamp: '2026-12-03T03:04:00Z',
        author: MAYA,
      },
    ])

    // 4. Real release version in version mode preserves server releaseId and state 'version'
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
        documentId: 'book-1',
        documentType: 'book',
        mode: 'version',
        publishedId: 'book-1',
        draftId: 'drafts.book-1',
        versionId: 'versions.r5WVF9hmL.book-1',
        openTransactions: {
          'versions.r5WVF9hmL.book-1': [
            makeModifiedTx('tx-rel-1', 'versions.r5WVF9hmL.book-1', '2026-12-01T20:36:00Z'),
          ],
        },
      },
    )
    expect(releaseVersionTimeline).toEqual([
      {
        id: 'edited:version:tx-rel-1',
        documentId: 'book-1',
        documentType: 'book',
        revision: {documentId: 'versions.r5WVF9hmL.book-1', id: 'tx-rel-1', fromId: 'rel-1'},
        action: 'edited',
        state: 'version',
        releaseId: 'r5WVF9hmL',
        timestamp: '2026-12-01T20:36:00Z',
        author: MAYA,
        contributors: [MAYA],
      },
      {
        id: 'created:version:rel-1',
        documentId: 'book-1',
        documentType: 'book',
        revision: {documentId: 'versions.r5WVF9hmL.book-1', id: 'rel-1'},
        action: 'created',
        state: 'version',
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

  it('preserves both created and discarded events when a draft is discarded with zero edits (shared versionRevisionId)', () => {
    const timeline = normalizeDocumentHistoryTimeline(
      {
        'book-1': [],
        'drafts.book-1': [
          {
            type: 'deleteDocumentVersion',
            author: MAYA.id,
            timestamp: '2026-12-01T20:05:00Z',
            documentId: 'book-1',
            versionId: 'drafts.book-1',
            versionRevisionId: 'tx-create-1',
          },
          {
            type: 'createDocumentVersion',
            author: MAYA.id,
            timestamp: '2026-12-01T20:00:00Z',
            documentId: 'book-1',
            versionId: 'drafts.book-1',
            versionRevisionId: 'tx-create-1',
          },
        ],
      },
      AUTHORS,
      {
        documentId: 'book-1',
        documentType: 'book',
        mode: 'drafts',
        publishedId: 'book-1',
        draftId: 'drafts.book-1',
      },
    )

    expect(
      timeline.map((e) => ({
        id: e.id,
        action: e.action,
        ...('state' in e ? {state: e.state} : {}),
      })),
    ).toEqual([
      {id: 'discarded:draft:tx-create-1', action: 'discarded', state: 'draft'},
      {id: 'created:draft:tx-create-1', action: 'created', state: 'draft'},
    ])
  })

  it('does not collide distinct event types emitted in the same transaction', () => {
    const timeline = normalizeDocumentHistoryTimeline(
      {
        'book-1': [
          {
            type: 'updateLiveDocument',
            author: MAYA.id,
            timestamp: '2026-12-01T20:00:00Z',
            documentId: 'book-1',
            revisionId: 'tx-shared',
          },
        ],
        'drafts.book-1': [
          {
            type: 'createDocumentVersion',
            author: MAYA.id,
            timestamp: '2026-12-01T20:00:00Z',
            documentId: 'book-1',
            versionId: 'drafts.book-1',
            versionRevisionId: 'tx-shared',
          },
        ],
      },
      AUTHORS,
      {
        documentId: 'book-1',
        documentType: 'book',
        mode: 'drafts',
        publishedId: 'book-1',
        draftId: 'drafts.book-1',
      },
    )

    expect(timeline.map((e) => ({id: e.id, action: e.action}))).toEqual([
      {id: 'edited:published:tx-shared', action: 'edited'},
      {id: 'created:draft:tx-shared', action: 'created'},
    ])
  })

  it('distinguishes separate unpublish events targeting the same untouched draft while deduplicating paired streams', () => {
    const timeline = normalizeDocumentHistoryTimeline(
      {
        'book-1': [
          {
            type: 'unpublishDocument',
            author: MAYA.id,
            timestamp: '2026-12-01T21:00:00Z',
            documentId: 'book-1',
            versionId: 'drafts.book-1',
            versionRevisionId: 'draft-rev-0',
          },
          {
            type: 'unpublishDocument',
            author: MAYA.id,
            timestamp: '2026-12-01T20:00:00Z',
            documentId: 'book-1',
            versionId: 'drafts.book-1',
            versionRevisionId: 'draft-rev-0',
          },
        ],
        'drafts.book-1': [
          {
            type: 'unpublishDocument',
            author: MAYA.id,
            timestamp: '2026-12-01T21:00:00Z',
            documentId: 'book-1',
            versionId: 'drafts.book-1',
            versionRevisionId: 'draft-rev-0',
          },
          {
            type: 'unpublishDocument',
            author: MAYA.id,
            timestamp: '2026-12-01T20:00:00Z',
            documentId: 'book-1',
            versionId: 'drafts.book-1',
            versionRevisionId: 'draft-rev-0',
          },
        ],
      },
      AUTHORS,
      {
        documentId: 'book-1',
        documentType: 'book',
        mode: 'drafts',
        publishedId: 'book-1',
        draftId: 'drafts.book-1',
      },
    )

    expect(timeline.map((e) => ({id: e.id, action: e.action, timestamp: e.timestamp}))).toEqual([
      {
        id: 'unpublished:draft-rev-0:2026-12-01T21:00:00Z',
        action: 'unpublished',
        timestamp: '2026-12-01T21:00:00Z',
      },
      {
        id: 'unpublished:draft-rev-0:2026-12-01T20:00:00Z',
        action: 'unpublished',
        timestamp: '2026-12-01T20:00:00Z',
      },
    ])
  })

  it('keeps open edit burst IDs stable on the oldest transaction as new edits arrive within the merge window', () => {
    const rawByDocument: Record<string, RawDocumentHistoryEvent[]> = {
      'book-1': [],
      'drafts.book-1': [
        {
          type: 'createDocumentVersion',
          author: MAYA.id,
          timestamp: '2026-12-01T20:00:00Z',
          documentId: 'book-1',
          versionId: 'drafts.book-1',
          versionRevisionId: 'draft-0',
        },
      ],
    }

    const tx1 = makeModifiedTx('tx-1', 'drafts.book-1', '2026-12-01T20:01:00Z', ALEX.id)
    const tx2 = makeModifiedTx('tx-2', 'drafts.book-1', '2026-12-01T20:04:00Z', MAYA.id)
    const tx3 = makeModifiedTx('tx-3', 'drafts.book-1', '2026-12-01T20:07:00Z', MAYA.id)

    const before = normalizeDocumentHistoryTimeline(rawByDocument, AUTHORS, {
      documentId: 'book-1',
      documentType: 'book',
      mode: 'drafts',
      publishedId: 'book-1',
      draftId: 'drafts.book-1',
      openTransactions: {'drafts.book-1': [tx1, tx2]},
    })

    const after = normalizeDocumentHistoryTimeline(rawByDocument, AUTHORS, {
      documentId: 'book-1',
      documentType: 'book',
      mode: 'drafts',
      publishedId: 'book-1',
      draftId: 'drafts.book-1',
      openTransactions: {'drafts.book-1': [tx1, tx2, tx3]},
    })

    expect(before[0]).toMatchObject({
      id: 'edited:draft:tx-1',
      timestamp: '2026-12-01T20:04:00Z',
    })
    expect(after[0]).toMatchObject({
      id: 'edited:draft:tx-1',
      timestamp: '2026-12-01T20:07:00Z',
    })
    expect(after).toHaveLength(2)
  })
})

const DOCUMENT = {documentId: 'book-1', documentType: 'book'}
const DRAFT_REQUEST = {
  ...DOCUMENT,
  mode: 'drafts',
  publishedId: 'book-1',
  draftId: 'drafts.book-1',
} as const

function timestampAtMinute(minute: number): string {
  return new Date(Date.UTC(2026, 11, 1, 20, minute)).toISOString()
}

describe('history event contract', () => {
  it.each(['liveEdit', 'drafts'] as const)(
    'groups edits across authors with five-minute gaps and a one-hour cap in %s mode',
    (mode) => {
      const targetId = mode === 'liveEdit' ? 'book-1' : 'drafts.book-1'
      const minutes = [...Array.from({length: 16}, (_, i) => i * 4), 64, 69, 73]
      const transactions = minutes.map((minute, i) =>
        makeModifiedTx(
          `tx-${minute}`,
          targetId,
          timestampAtMinute(minute),
          i % 2 ? MAYA.id : ALEX.id,
        ),
      )
      const baseline: RawDocumentHistoryEvent =
        mode === 'liveEdit'
          ? {
              type: 'createLiveDocument',
              ...DOCUMENT,
              revisionId: 'baseline',
              author: MAYA.id,
              timestamp: timestampAtMinute(-4),
            }
          : {
              type: 'createDocumentVersion',
              ...DOCUMENT,
              versionId: targetId,
              versionRevisionId: 'baseline',
              author: MAYA.id,
              timestamp: timestampAtMinute(-4),
            }
      const raw =
        mode === 'liveEdit'
          ? [...transactions]
              .reverse()
              .map((tx): RawDocumentHistoryEvent => ({
                type: 'updateLiveDocument',
                documentId: targetId,
                revisionId: tx.id,
                author: tx.author,
                timestamp: tx.timestamp,
              }))
              .concat(baseline)
          : [baseline]
      const timeline = normalizeDocumentHistoryTimeline({[targetId]: raw}, AUTHORS, {
        ...DRAFT_REQUEST,
        mode,
        openTransactions: {[targetId]: transactions},
      })

      expect(
        timeline
          .filter((event) => event.action === 'edited')
          .map((event) => ({
            revision: event.revision,
            author: event.author,
            contributors: event.contributors,
          })),
      ).toEqual([
        {
          revision: {documentId: targetId, id: 'tx-73', fromId: 'tx-64'},
          author: ALEX,
          contributors: [ALEX, MAYA],
        },
        {
          revision: {documentId: targetId, id: 'tx-64', fromId: 'tx-60'},
          author: ALEX,
          contributors: [ALEX],
        },
        {
          revision: {documentId: targetId, id: 'tx-60', fromId: 'baseline'},
          author: MAYA,
          contributors: [MAYA, ALEX],
        },
      ])
    },
  )

  it('copies the request handle and resource and survives JSON serialization', () => {
    const resource = {projectId: 'project', dataset: 'production'}
    const handle = {
      documentId: 'drafts.book-1',
      documentType: 'book',
      projectId: 'project',
      dataset: 'production',
      perspective: 'published' as const,
      liveEdit: false,
      resource,
    }
    const timeline = normalizeDocumentHistoryTimeline(
      {
        'drafts.book-1': [
          {
            type: 'createDocumentVersion',
            documentId: 'book-1',
            versionId: 'drafts.book-1',
            versionRevisionId: 'draft-rev',
            timestamp: timestampAtMinute(0),
            author: MAYA.id,
          },
        ],
      },
      AUTHORS,
      {...DRAFT_REQUEST, ...handle},
    )

    expect(timeline).toEqual([
      {
        ...handle,
        id: 'created:draft:draft-rev',
        action: 'created',
        state: 'draft',
        revision: {documentId: 'drafts.book-1', id: 'draft-rev'},
        timestamp: timestampAtMinute(0),
        author: MAYA,
      },
    ])
    expect(JSON.parse(JSON.stringify(timeline))).toEqual(timeline)
    expect(Object.getOwnPropertySymbols(timeline[0]!)).toEqual([])
  })

  it.each([
    ['document.publish', 'document'],
    ['release.publish', 'release'],
    ['release.schedule', 'schedule'],
  ] as const)(
    'maps publish cause %s to %s and addresses the published revision',
    (publishCause, expectedCause) => {
      const timeline = normalizeDocumentHistoryTimeline(
        {
          'book-1': [
            {
              type: 'publishDocumentVersion',
              ...DOCUMENT,
              author: MAYA.id,
              timestamp: timestampAtMinute(0),
              revisionId: 'published-rev',
              versionId: 'drafts.book-1',
              versionRevisionId: 'draft-rev',
              publishCause,
            },
          ],
        },
        AUTHORS,
        DRAFT_REQUEST,
      )
      expect(timeline[0]).toMatchObject({
        ...DOCUMENT,
        action: 'published',
        publishCause: expectedCause,
        revision: {documentId: 'book-1', id: 'published-rev'},
      })
      expect(timeline[0]).not.toHaveProperty('state')
    },
  )

  it('uses version revision IDs for unpublish and discard and omits the revision on deletion', () => {
    const timeline = normalizeDocumentHistoryTimeline(
      {
        'drafts.book-1': [
          {
            type: 'deleteDocumentGroup',
            ...DOCUMENT,
            author: MAYA.id,
            timestamp: timestampAtMinute(20),
          },
          {
            type: 'deleteDocumentVersion',
            ...DOCUMENT,
            author: MAYA.id,
            timestamp: timestampAtMinute(10),
            versionId: 'drafts.book-1',
            versionRevisionId: 'discarded-rev',
          },
          {
            type: 'unpublishDocument',
            ...DOCUMENT,
            author: MAYA.id,
            timestamp: timestampAtMinute(0),
            versionId: 'drafts.book-1',
            versionRevisionId: 'unpublished-rev',
          },
        ],
      },
      AUTHORS,
      DRAFT_REQUEST,
    )
    expect(timeline[0]).not.toHaveProperty('revision')
    expect(timeline[1]?.revision).toEqual({documentId: 'drafts.book-1', id: 'discarded-rev'})
    expect(timeline[2]?.revision).toEqual({documentId: 'drafts.book-1', id: 'unpublished-rev'})
    expect(JSON.parse(JSON.stringify(timeline))).toEqual(timeline)
  })

  it('ignores unknown types in both normalization and raw merges, including inherited object keys', () => {
    const events: RawDocumentHistoryEvent[] = [
      {type: 'futureEvent'},
      {type: 'toString'},
      {type: '__proto__'},
      {
        type: 'createLiveDocument',
        ...DOCUMENT,
        author: MAYA.id,
        timestamp: timestampAtMinute(0),
        revisionId: 'known',
      },
    ]
    const merged = mergeRawDocumentEvents(events, [{type: 'anotherFutureEvent'}])
    expect(merged).toEqual([events[3]])
    expect(
      normalizeDocumentHistoryTimeline({'book-1': events}, AUTHORS, {
        ...DRAFT_REQUEST,
        mode: 'liveEdit',
      }),
    ).toEqual([
      {
        ...DOCUMENT,
        id: 'created:published:known',
        action: 'created',
        state: 'published',
        timestamp: timestampAtMinute(0),
        author: MAYA,
        revision: {documentId: 'book-1', id: 'known'},
      },
    ])
  })

  it.each([undefined, '', 'server-release'])(
    'uses the handle perspective only for matching copies when API releaseId is %s',
    (releaseId) => {
      const versionId = 'versions.current.book-1'
      const base = {author: MAYA.id, documentId: 'book-1', timestamp: timestampAtMinute(0)}
      const timeline = normalizeDocumentHistoryTimeline(
        {
          [versionId]: [
            {
              ...base,
              type: 'createDocumentVersion',
              versionId,
              versionRevisionId: 'version-rev',
              releaseId,
            },
            {
              ...base,
              type: 'createDocumentVersion',
              versionId: 'drafts.book-1',
              versionRevisionId: 'draft-rev',
              releaseId: '',
            },
          ],
          'book-1': [
            {
              ...base,
              type: 'publishDocumentVersion',
              versionId: 'versions.earlier.book-1',
              revisionId: 'pub-rev',
              releaseId: 'earlier',
              publishCause: 'release.publish',
            },
          ],
        },
        AUTHORS,
        {
          ...DRAFT_REQUEST,
          mode: 'release',
          versionId,
          perspective: {releaseName: 'current'},
          openTransactions: {
            [versionId]: [makeModifiedTx('edit-rev', versionId, timestampAtMinute(1))],
          },
        },
      )
      expect(timeline.find((event) => event.id === 'created:version:version-rev')).toMatchObject({
        state: 'version',
        releaseId: releaseId || 'current',
      })
      const draft = timeline.find((event) => event.id === 'created:draft:draft-rev')
      expect(draft).toMatchObject({state: 'draft'})
      expect(draft).not.toHaveProperty('releaseId')
      expect(timeline.find((event) => event.action === 'edited')).toMatchObject({
        state: 'version',
        releaseId: releaseId || 'current',
      })
      expect(timeline.find((event) => event.action === 'published')).toMatchObject({
        releaseId: 'earlier',
      })
      expect(timeline.every((event) => !('releaseName' in event))).toBe(true)
    },
  )

  it('falls back to draft history when a release stream only contains unknown events', () => {
    const timeline = normalizeDocumentHistoryTimeline(
      {
        'versions.r1.book-1': [{type: 'futureEvent'}],
        'drafts.book-1': [
          {
            type: 'createDocumentVersion',
            ...DOCUMENT,
            author: MAYA.id,
            timestamp: timestampAtMinute(0),
            versionId: 'drafts.book-1',
            versionRevisionId: 'draft-rev',
          },
        ],
      },
      AUTHORS,
      {
        ...DRAFT_REQUEST,
        mode: 'release',
        versionId: 'versions.r1.book-1',
        perspective: {releaseName: 'r1'},
      },
    )
    expect(timeline).toHaveLength(1)
    expect(timeline[0]).toMatchObject({action: 'created', state: 'draft'})
  })

  it('orders equal timestamps by action and ID without relying on event object identity', () => {
    const created = (id: string): RawDocumentHistoryEvent => ({
      type: 'createLiveDocument',
      ...DOCUMENT,
      author: MAYA.id,
      timestamp: timestampAtMinute(0),
      revisionId: id,
    })
    const events: RawDocumentHistoryEvent[] = [
      created('b'),
      created('a'),
      {
        type: 'deleteDocumentGroup',
        ...DOCUMENT,
        author: MAYA.id,
        timestamp: timestampAtMinute(0),
      },
    ]
    const normalize = (raw: RawDocumentHistoryEvent[]) =>
      normalizeDocumentHistoryTimeline({'book-1': raw}, AUTHORS, {
        ...DRAFT_REQUEST,
        mode: 'liveEdit',
      })
    const timeline = normalize(events)
    expect(timeline.map((event) => event.id)).toEqual([
      `deleted:${timestampAtMinute(0)}`,
      'created:published:a',
      'created:published:b',
    ])
    expect(normalize([...events].reverse())).toEqual(timeline)
    expect(normalize(JSON.parse(JSON.stringify(events)))).toEqual(timeline)
  })
})
