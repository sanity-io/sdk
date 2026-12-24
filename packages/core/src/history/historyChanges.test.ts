import {type MendozaEffectPair, type TransactionLogEventWithEffects} from '@sanity/types'
import {describe, expect, it} from 'vitest'

import {buildHistoryChanges, type HistoryChangesOptions} from './historyChanges'

const targetDocumentId = 'drafts.book-1'
const options: HistoryChangesOptions = {targetDocumentId, isPublishedTarget: false}
const authors = {maya: {id: 'maya', name: 'Maya'}, sam: {id: 'sam', name: 'Sam'}}
const modification: MendozaEffectPair = {
  apply: [17, 'After', 'title'],
  revert: [17, 'Before', 'title'],
}
const creation: MendozaEffectPair = {
  apply: [0, {_id: targetDocumentId, title: 'Before'}],
  revert: [0, null],
}
const deletion: MendozaEffectPair = {apply: creation.revert, revert: creation.apply}
const clone: MendozaEffectPair = {
  ...creation,
  apply: [0, {_id: targetDocumentId, _system: {base: {id: 'book-1', rev: 'published'}}}],
}

function tx(
  id: string,
  minute: number,
  effect = modification,
  author = 'maya',
  documentId = targetDocumentId,
): TransactionLogEventWithEffects {
  return {
    id,
    timestamp: new Date(Date.UTC(2026, 11, 1, 10, minute)).toISOString(),
    author,
    documentIDs: [documentId],
    effects: {[documentId]: effect},
  }
}

function derive(transactions: TransactionLogEventWithEffects[]) {
  return buildHistoryChanges(transactions, options, authors)
}

describe('buildHistoryChanges', () => {
  it('groups adjacent edits across authors with a stable oldest ID and chronological effects', () => {
    const transactions = [tx('first', 1), tx('second', 3, modification, 'sam'), tx('third', 7)]
    const initial = derive(transactions.slice(0, 2))
    const result = derive([...transactions].reverse())
    expect(result.changes).toEqual([
      {
        id: `${targetDocumentId}:first`,
        action: 'edited',
        timestamp: transactions[2]!.timestamp,
        authors: [authors.maya, authors.sam],
        effects: result.effects,
      },
    ])
    expect(result.changes[0]!.id).toBe(initial.changes[0]!.id)
    expect(result.effects.map((effect) => effect.timestamp)).toEqual(
      transactions.map((transaction) => transaction.timestamp),
    )
    expect(transactions.map((transaction) => transaction.id)).toEqual(['first', 'second', 'third'])
  })

  it('starts a new group at a gap of exactly five minutes', () => {
    const result = derive([tx('first', 0), tx('second', 5)])
    expect(result.changes.map((change) => change.id)).toEqual([
      `${targetDocumentId}:second`,
      `${targetDocumentId}:first`,
    ])
    expect(result.effects.map((effect) => effect.timestamp)).toEqual([
      tx('first', 0).timestamp,
      tx('second', 5).timestamp,
    ])
  })

  it('allows exactly one hour but starts a new group beyond it despite short adjacent gaps', () => {
    const transactions = Array.from({length: 17}, (_, i) => tx(`edit-${i}`, i * 4))
    const {changes, effects} = derive(transactions)
    expect(changes).toHaveLength(2)
    expect(changes[1]!.effects).toHaveLength(16)
    expect(changes[1]!.timestamp).toBe(tx('', 60).timestamp)
    expect(changes[0]!.id).toBe(`${targetDocumentId}:edit-16`)
    expect(effects).toHaveLength(17)
  })

  it('keeps original creation and discard as standalone changes', () => {
    const transactions = [tx('create', 0, creation), tx('edit', 1), tx('discard', 2, deletion)]
    const {changes, effects} = derive(transactions)
    expect(changes.map((change) => change.action)).toEqual(['discarded', 'edited', 'created'])
    expect(effects.map(({apply, revert}) => ({apply, revert}))).toEqual([
      creation,
      modification,
      deletion,
    ])
  })

  it('hides clone creation but preserves its effects and edit group boundary', () => {
    const {changes, effects} = derive([tx('before', 0), tx('clone', 1, clone), tx('after', 2)])
    expect(changes.map((change) => change.id)).toEqual([
      `${targetDocumentId}:after`,
      `${targetDocumentId}:before`,
    ])
    expect(effects).toHaveLength(3)
    expect(effects[1]!.apply).toEqual(clone.apply)
    expect(effects[1]!.revert).toEqual(clone.revert)
  })

  it.each(['drafts.book-1', 'versions.release.book-1'])(
    'omits creation of %s from existing content while retaining its effects',
    (documentId) => {
      const effect: MendozaEffectPair = {
        apply: [0, {_id: documentId, _system: {base: {id: 'book-1', rev: 'published'}}}],
        revert: [0, null],
      }
      const {changes, effects} = buildHistoryChanges(
        [tx('clone', 0, effect, 'maya', documentId)],
        {...options, targetDocumentId: documentId},
        authors,
      )
      expect(changes).toEqual([])
      expect(effects.map(({apply, revert}) => ({apply, revert}))).toEqual([effect])
    },
  )

  it.each([creation, clone])(
    'uses the opening unpublication revision as a baseline without losing its effect: %j',
    (effect) => {
      const openingEvent = {
        action: 'unpublished' as const,
        revision: {documentId: targetDocumentId, id: 'unpublish'},
      }
      const {changes, effects} = buildHistoryChanges(
        [tx('unpublish', 0, effect), tx('edit', 1)],
        {...options, openingEvent},
        authors,
      )
      expect(changes.map((change) => change.action)).toEqual(['edited'])
      expect(effects[0]!.apply).toEqual(effect.apply)
      expect(effects[0]!.revert).toEqual(effect.revert)
      // Unpublication can reuse an existing draft; a modification is still an edit.
      expect(
        buildHistoryChanges([tx('unpublish', 0)], {...options, openingEvent}, authors).changes[0]!
          .action,
      ).toBe('edited')
    },
  )

  it.each([
    {action: 'created', revision: {documentId: targetDocumentId, id: 'create'}},
    {action: 'unpublished', revision: {documentId: targetDocumentId, id: 'other-revision'}},
    {action: 'unpublished', revision: {documentId: 'other-copy', id: 'create'}},
    {action: 'unpublished'},
  ] satisfies HistoryChangesOptions['openingEvent'][])(
    'keeps creation when the opening event is not its unpublication: %j',
    (openingEvent) => {
      const {changes} = buildHistoryChanges(
        [tx('create', 0, creation)],
        {...options, openingEvent},
        authors,
      )
      expect(changes[0]!.action).toBe('created')
    },
  )

  it('hides only the opening creation and keeps it as an edit group boundary', () => {
    const {changes, effects} = buildHistoryChanges(
      [
        tx('before', 0),
        tx('unpublish', 1, creation),
        tx('after', 2),
        tx('new-create', 3, creation),
      ],
      {
        ...options,
        openingEvent: {
          action: 'unpublished',
          revision: {documentId: targetDocumentId, id: 'unpublish'},
        },
      },
      authors,
    )
    expect(changes.map((change) => change.id)).toEqual([
      `${targetDocumentId}:new-create`,
      `${targetDocumentId}:after`,
      `${targetDocumentId}:before`,
    ])
    expect(effects).toHaveLength(4)
    expect(effects[1]!.apply).toEqual(creation.apply)
  })

  it('hides only the terminal publication deletion and retains all effects', () => {
    const transactions = [
      tx('discard', 0, deletion),
      tx('recreate', 1, creation),
      tx('edit', 2),
      tx('publish', 3, deletion),
      tx('other-copy', 4, modification, 'maya', 'other'),
    ]
    const {changes, effects} = buildHistoryChanges(
      transactions,
      {...options, closingEvent: {action: 'published'}},
      authors,
    )
    expect(changes.map((change) => change.id)).toEqual([
      `${targetDocumentId}:edit`,
      `${targetDocumentId}:recreate`,
      `${targetDocumentId}:discard`,
    ])
    expect(effects).toHaveLength(4)
    expect(effects.at(-1)!.apply).toEqual([0, null])
  })

  it.each([{action: 'discarded'}, undefined] as const)(
    'keeps the terminal deletion when the closing event is %j',
    (closingEvent) => {
      const transactions = [tx('create', 0, creation), tx('discard', 1, deletion)]
      const {changes, effects} = buildHistoryChanges(
        transactions,
        {...options, closingEvent},
        authors,
      )
      expect(changes.map((change) => change.action)).toEqual(['discarded', 'created'])
      expect(effects.at(-1)!.apply).toEqual(deletion.apply)
      expect(effects.at(-1)!.revert).toEqual(deletion.revert)
    },
  )

  it('does not fabricate discard when the inclusive window ends at the last content revision', () => {
    const {changes, effects} = buildHistoryChanges(
      [tx('creation', 0, creation), tx('last-content', 1)],
      {...options, closingEvent: {action: 'published'}},
      authors,
    )
    expect(changes.map((change) => change.action)).toEqual(['edited', 'created'])
    expect(effects).toHaveLength(2)
  })

  it.each([
    ['book-1', true, 'deleted'],
    ['drafts.book-1', false, 'discarded'],
    ['versions.release.book-1', false, 'discarded'],
    ['versions.zthJbPD6qUVgqGqk.book-1', true, 'deleted'],
    ['versions.zthJbPD6qUVgqGqk.book-1', false, 'discarded'],
    ['book-1', false, 'discarded'],
  ] as const)(
    'labels deletion on %s with published state %s as %s',
    (documentId, isPublishedTarget, action) => {
      const {changes, effects} = buildHistoryChanges(
        [tx('delete', 0, deletion, 'maya', documentId)],
        {targetDocumentId: documentId, isPublishedTarget},
        authors,
      )
      expect(changes[0]!.action).toBe(action)
      expect(effects[0]!.apply).toEqual(deletion.apply)
      expect(effects[0]!.revert).toEqual(deletion.revert)
    },
  )

  it('uses ID-only authors and omits unknown system authors from contributor lists', () => {
    const {changes, effects} = derive([
      tx('unknown', 0, modification, 'unknown'),
      tx('system', 1, modification, ''),
      tx('known', 2),
      tx('unknown-again', 3, modification, 'unknown'),
    ])
    expect(changes[0]!.authors).toEqual([{id: 'unknown'}, authors.maya])
    expect(effects.map((effect) => effect.author)).toEqual(['unknown', '', 'maya', 'unknown'])
  })

  it('deduplicates overlapping pages and preserves input order for equal timestamps', () => {
    const first = tx('first', 0)
    const second = tx('second', 0, modification, 'sam')
    expect(derive([first, second, first]).effects.map((effect) => effect.author)).toEqual([
      'maya',
      'sam',
    ])
  })

  it('ignores other copies without breaking groups and returns empty results for absent effects', () => {
    const {changes, effects} = derive([
      tx('first', 0),
      tx('other-copy', 1, deletion, 'sam', 'other'),
      tx('last', 2),
    ])
    expect(changes).toHaveLength(1)
    expect(effects).toHaveLength(2)
    expect(derive([])).toEqual({changes: [], effects: []})
    expect(derive([{...tx('missing', 0), effects: {}}])).toEqual({changes: [], effects: []})
  })
})
