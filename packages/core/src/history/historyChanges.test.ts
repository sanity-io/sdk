import {type TransactionLogEventWithEffects} from '@sanity/types'
import {describe, expect, it} from 'vitest'

import {buildHistoryChanges, getEffectState, isCloneCreateEffect} from './historyChanges'
import {type DocumentHistoryAuthor} from './types'

const MAYA: DocumentHistoryAuthor = {
  id: 'p3q7gJsGh',
  name: 'Maya Lin',
  avatarUrl: 'https://cdn.example.com/maya.png',
}
const SAM: DocumentHistoryAuthor = {
  id: 'pSam',
  name: 'Sam',
}
const AUTHORS: Record<string, DocumentHistoryAuthor> = {
  [MAYA.id]: MAYA,
  [SAM.id]: SAM,
}

function makeTx(
  id: string,
  targetDocumentId: string,
  {
    author = MAYA.id,
    timestamp,
    apply,
    revert,
  }: {
    author?: string
    timestamp: string
    apply: unknown[]
    revert: unknown[]
  },
): TransactionLogEventWithEffects {
  return {
    id,
    author,
    timestamp,
    documentIDs: [targetDocumentId],
    effects: {[targetDocumentId]: {apply, revert}},
  }
}

describe('historyChanges', () => {
  describe('getEffectState / isCloneCreateEffect', () => {
    it('classifies created, modified, deleted, and noop effects accurately', () => {
      expect(getEffectState(undefined)).toBe('noop')
      expect(getEffectState({apply: [0, null], revert: [0, {_id: 'a'}]})).toBe('deleted')
      expect(getEffectState({apply: [0, {_id: 'a'}], revert: [0, null]})).toBe('created')
      expect(getEffectState({apply: [11, 4], revert: [11, 3]})).toBe('modified')
    })

    it('detects _system.base clones vs original creations', () => {
      expect(
        isCloneCreateEffect({
          apply: [0, {_id: 'drafts.b1', _type: 'book', _system: {base: {id: 'b1', rev: 'r1'}}}],
          revert: [0, null],
        }),
      ).toBe(true)

      expect(
        isCloneCreateEffect({
          apply: [0, {_id: 'drafts.b1', _type: 'book', title: 'Foo'}],
          revert: [0, null],
        }),
      ).toBe(false)
    })
  })

  describe('buildHistoryChanges', () => {
    it('skips _system.base clone creation on draft #2 and squashes 5-minute edits chronologically', () => {
      const targetDocumentId = 'drafts.book-1'
      const txs = [
        makeTx('tx-clone', targetDocumentId, {
          timestamp: '2026-12-01T20:34:14.000000Z',
          apply: [
            0,
            {
              _id: targetDocumentId,
              _type: 'book',
              _system: {base: {id: 'book-1', rev: 'pub-1'}},
              title: 'A Book',
            },
          ],
          revert: [0, null],
        }),
        makeTx('tx-edit-1', targetDocumentId, {
          timestamp: '2026-12-01T20:34:15.265045Z',
          apply: [11, 4, ' '],
          revert: [11, 4],
        }),
        makeTx('tx-edit-2', targetDocumentId, {
          timestamp: '2026-12-01T20:34:16.313728Z',
          apply: [11, 5, 'sd'],
          revert: [11, 5],
        }),
      ]

      const changes = buildHistoryChanges(txs, {targetDocumentId}, AUTHORS)

      expect(changes).toEqual([
        {
          id: 'drafts.book-1:tx-edit-2',
          action: 'edited',
          timestamp: '2026-12-01T20:34:16.313728Z',
          authors: [MAYA],
          effects: [
            {
              timestamp: '2026-12-01T20:34:15.265045Z',
              author: MAYA.id,
              apply: [11, 4, ' '],
              revert: [11, 4],
            },
            {
              timestamp: '2026-12-01T20:34:16.313728Z',
              author: MAYA.id,
              apply: [11, 5, 'sd'],
              revert: [11, 5],
            },
          ],
        },
      ])
    })

    it('includes original created change without _system.base and skips terminal publish delete', () => {
      const targetDocumentId = 'drafts.book-1'
      const txs = [
        makeTx('tx-create', targetDocumentId, {
          timestamp: '2026-12-01T19:41:12.204219Z',
          apply: [0, {_id: targetDocumentId, _type: 'book', title: 'Foo'}],
          revert: [0, null],
        }),
        makeTx('tx-edit-1', targetDocumentId, {
          timestamp: '2026-12-01T19:41:13.227716Z',
          apply: [17, 'A', 'title'],
          revert: [17, 'Foo', 'title'],
        }),
        makeTx('tx-edit-2', targetDocumentId, {
          author: SAM.id,
          timestamp: '2026-12-01T19:41:18.591094Z',
          apply: [17, 'A Book', 'title'],
          revert: [17, 'A', 'title'],
        }),
        makeTx('tx-publish-delete-draft', targetDocumentId, {
          timestamp: '2026-12-01T19:50:06.000000Z',
          apply: [0, null],
          revert: [0, {_id: targetDocumentId, _type: 'book', title: 'A Book'}],
        }),
      ]

      const changes = buildHistoryChanges(
        txs,
        {targetDocumentId, excludeTerminalDelete: true},
        AUTHORS,
      )

      expect(changes).toHaveLength(2)
      expect(changes[0]).toMatchObject({
        id: 'drafts.book-1:tx-edit-2',
        action: 'edited',
        timestamp: '2026-12-01T19:41:18.591094Z',
        authors: [MAYA, SAM],
      })
      expect(changes[0]!.effects).toHaveLength(2)
      expect(changes[1]).toMatchObject({
        id: 'drafts.book-1:tx-create',
        action: 'created',
        timestamp: '2026-12-01T19:41:12.204219Z',
        authors: [MAYA],
      })
    })

    it('separates edit bursts more than 5 minutes apart and records discarded/deleted actions', () => {
      const targetDocumentId = 'drafts.book-1'
      const txs = [
        makeTx('tx-1', targetDocumentId, {
          timestamp: '2026-12-01T19:00:00Z',
          apply: [1],
          revert: [2],
        }),
        makeTx('tx-2', targetDocumentId, {
          timestamp: '2026-12-01T19:10:00Z',
          apply: [3],
          revert: [4],
        }),
        makeTx('tx-discard', targetDocumentId, {
          timestamp: '2026-12-01T19:12:00Z',
          apply: [0, null],
          revert: [0, {_id: targetDocumentId}],
        }),
      ]

      const changes = buildHistoryChanges(txs, {targetDocumentId}, AUTHORS)
      expect(changes.map((c) => `${c.action}:${c.id}`)).toEqual([
        'discarded:drafts.book-1:tx-discard',
        'edited:drafts.book-1:tx-2',
        'edited:drafts.book-1:tx-1',
      ])

      const liveDeleted = buildHistoryChanges(
        [
          makeTx('tx-del', 'book-1', {
            timestamp: '2026-12-01T20:00:00Z',
            apply: [0, null],
            revert: [0, {_id: 'book-1'}],
          }),
        ],
        {targetDocumentId: 'book-1'},
        AUTHORS,
      )
      expect(liveDeleted[0]?.action).toBe('deleted')

      // Published Content Variants use a `versions.<scopeId>.<id>` ID but still delete as 'deleted'
      // when `isPublishedTarget` is set explicitly.
      const publishedVariantId = 'versions.zthJbPD6qUVgqGqk.book-1'
      const publishedVariantDeleted = buildHistoryChanges(
        [
          makeTx('tx-vdel', publishedVariantId, {
            timestamp: '2026-12-03T04:00:00Z',
            apply: [0, null],
            revert: [0, {_id: publishedVariantId}],
          }),
        ],
        {targetDocumentId: publishedVariantId, isPublishedTarget: true},
        AUTHORS,
      )
      expect(publishedVariantDeleted[0]?.action).toBe('deleted')
    })

    it('returns empty changes for a release clone with zero edits yet', () => {
      const targetDocumentId = 'versions.r5WVF9hmL.book-1'
      const txs = [
        makeTx('tx-rel-clone', targetDocumentId, {
          timestamp: '2026-12-01T20:35:08Z',
          apply: [
            0,
            {
              _id: targetDocumentId,
              _type: 'book',
              _system: {base: {id: 'book-1', rev: 'pub-1'}},
              title: 'A Book',
            },
          ],
          revert: [0, null],
        }),
      ]

      expect(buildHistoryChanges(txs, {targetDocumentId}, AUTHORS)).toEqual([])
    })
  })
})
