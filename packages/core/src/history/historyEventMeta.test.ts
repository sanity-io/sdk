import {describe, expect, it} from 'vitest'

import {type KnownDocumentHistoryEvent, type RawDocumentHistoryEvent} from './historyClient'
import {getHistoryEventRange} from './historyEventMeta'
import {normalizeDocumentHistoryTimeline} from './normalizeHistoryEvents'

const document = {
  documentId: 'book-1',
  documentType: 'book',
  resource: {projectId: 'project', dataset: 'production'},
}
const actor = {documentId: 'book-1', author: 'author'}

function opening(versionId: string, revision = 'opening') {
  return {
    ...actor,
    type: 'createDocumentVersion' as const,
    versionId,
    versionRevisionId: revision,
    timestamp: '2026-12-01T10:00:00Z',
  }
}

function closing(
  versionId: string,
  type: 'publishDocumentVersion' | 'deleteDocumentVersion' = 'publishDocumentVersion',
) {
  return {
    ...actor,
    type,
    versionId,
    versionRevisionId: 'last-edit',
    revisionId: 'published-revision',
    publishCause: 'document.publish' as const,
    timestamp: '2026-12-01T11:00:00Z',
  }
}

function normalize(raw: Record<string, RawDocumentHistoryEvent[]>) {
  return normalizeDocumentHistoryTimeline(
    raw,
    {},
    {
      ...document,
      mode: 'drafts',
      publishedId: 'book-1',
      draftId: 'drafts.book-1',
    },
  )
}

describe('closed history event ranges', () => {
  it.each(['publishDocumentVersion', 'deleteDocumentVersion'] as const)(
    'retains the draft lifecycle for %s separately from its addressed revision',
    (type) => {
      const [event] = normalize({
        'drafts.book-1': [closing('drafts.book-1', type), opening('drafts.book-1')],
      })

      expect(event).toMatchObject({
        ...document,
        revision: {
          documentId: type === 'publishDocumentVersion' ? 'book-1' : 'drafts.book-1',
          id: type === 'publishDocumentVersion' ? 'published-revision' : 'last-edit',
        },
      })
      expect(getHistoryEventRange(event)).toEqual({
        documentId: 'drafts.book-1',
        fromTransaction: 'opening',
        toTransaction: 'last-edit',
      })
    },
  )

  it('uses the published version as the transaction target even in the published stream', () => {
    const [event] = normalize({
      'book-1': [closing('versions.release-1.book-1'), opening('versions.release-1.book-1')],
    })
    expect(event.revision).toEqual({documentId: 'book-1', id: 'published-revision'})
    expect(getHistoryEventRange(event)).toEqual({
      documentId: 'versions.release-1.book-1',
      fromTransaction: 'opening',
      toTransaction: 'last-edit',
    })
  })

  it('leaves the start unknown when only the closing event is loaded', () => {
    const [event] = normalize({'book-1': [closing('drafts.book-1')]})
    expect(getHistoryEventRange(event)).toEqual({
      documentId: 'drafts.book-1',
      toTransaction: 'last-edit',
    })
  })

  it('does not invent a range when publication omits the version revision', () => {
    const {versionRevisionId: _omitted, ...raw} = closing('drafts.book-1') as Extract<
      KnownDocumentHistoryEvent,
      {type: 'publishDocumentVersion'}
    >
    const [event] = normalize({'book-1': [raw]})
    expect(getHistoryEventRange(event)).toBeUndefined()
  })

  it.each([true, false])(
    'retains richer bounds regardless of stream priority (%s)',
    (richDraft) => {
      const close = closing('drafts.book-1')
      const rich = [close, opening('drafts.book-1')]
      const events = normalize({
        'book-1': richDraft ? [close] : rich,
        'drafts.book-1': richDraft ? rich : [close],
      })
      const publications = events.filter((event) => event.action === 'published')
      expect(publications).toHaveLength(1)
      expect(getHistoryEventRange(publications[0])).toEqual({
        documentId: 'drafts.book-1',
        fromTransaction: 'opening',
        toTransaction: 'last-edit',
      })
    },
  )

  it('preserves range metadata when deduplication copies contributor fields', () => {
    const close = closing('drafts.book-1')
    const [event] = normalize({
      'drafts.book-1': [close, opening('drafts.book-1')],
      'book-1': [{...close, contributors: ['other-author']}],
    })
    expect(event.contributors).toEqual([{id: 'other-author'}])
    expect(getHistoryEventRange(event)?.fromTransaction).toBe('opening')
  })

  it('recognizes unpublication as the opening of a draft lifecycle', () => {
    const [event] = normalize({
      'drafts.book-1': [
        closing('drafts.book-1'),
        {...opening('drafts.book-1'), type: 'unpublishDocument'},
      ],
    })
    expect(getHistoryEventRange(event)?.fromTransaction).toBe('opening')
  })

  it('does not reuse a previous lifecycle opening after a closing event', () => {
    const events = normalize({
      'drafts.book-1': [
        closing('drafts.book-1'),
        {
          ...closing('drafts.book-1', 'deleteDocumentVersion'),
          timestamp: '2026-12-01T10:30:00Z',
        },
        opening('drafts.book-1'),
      ],
    })
    expect(getHistoryEventRange(events[0])?.fromTransaction).toBeUndefined()
    expect(getHistoryEventRange(events[1])?.fromTransaction).toBe('opening')
  })

  it('clears lifecycle openings on group deletion and keeps version openings separate', () => {
    const [event] = normalize({
      'book-1': [
        closing('drafts.book-1'),
        {...opening('versions.release-1.book-1'), timestamp: '2026-12-01T10:40:00Z'},
        {...actor, type: 'deleteDocumentGroup', timestamp: '2026-12-01T10:30:00Z'},
        opening('drafts.book-1'),
      ],
    })
    expect(getHistoryEventRange(event)).toEqual({
      documentId: 'drafts.book-1',
      toTransaction: 'last-edit',
    })
  })
})
