import {DocumentId, isDraftId, isVersionId} from '@sanity/id-utils'
import {type MendozaEffectPair, type TransactionLogEventWithEffects} from '@sanity/types'

import {toResolvedAuthor} from './historyAuthors'
import {getEffectState} from './historyClient'
import {
  type DocumentHistoryAuthor,
  type DocumentHistoryChange,
  type DocumentHistoryChangeAction,
  type DocumentHistoryEffect,
} from './types'

const MERGE_WINDOW_MS = 5 * 60 * 1000

/**
 * Whether two timestamps are close enough for their edits to be squashed together.
 *
 * @internal
 */
export function isWithinMergeWindow(timestampA: string, timestampB: string): boolean {
  return Math.abs(Date.parse(timestampA) - Date.parse(timestampB)) < MERGE_WINDOW_MS
}

export {getEffectState}

/**
 * Returns `true` when a `'created'` Mendoza effect represents a draft or release version cloned
 * from an existing base document (marked by `_system.base` in the created document payload).
 *
 * @internal
 */
export function isCloneCreateEffect(effect: MendozaEffectPair): boolean {
  if (effect.apply[0] !== 0) return false
  const doc = effect.apply[1]
  if (!doc || typeof doc !== 'object') return false
  const system = (doc as {_system?: unknown})._system
  if (!system || typeof system !== 'object') return false
  return Boolean((system as {base?: unknown}).base)
}

interface EditBurst {
  firstTxId: string
  latestTimestamp: string
  authorIds: string[]
  effects: DocumentHistoryEffect[]
}

function toHistoryEffect(
  tx: TransactionLogEventWithEffects,
  effect: MendozaEffectPair,
): DocumentHistoryEffect {
  return {
    timestamp: tx.timestamp,
    author: tx.author,
    apply: effect.apply,
    revert: effect.revert,
  }
}

function flushEditBurst(
  burst: EditBurst | undefined,
  targetDocumentId: string,
  authors: Readonly<Record<string, DocumentHistoryAuthor>>,
  changes: DocumentHistoryChange[],
): void {
  if (!burst) return
  changes.push({
    id: `${targetDocumentId}:${burst.firstTxId}`,
    action: 'edited',
    timestamp: burst.latestTimestamp,
    authors: burst.authorIds.map((id) => toResolvedAuthor(id, authors)),
    effects: burst.effects,
  })
}

function appendToEditBurst(
  current: EditBurst | undefined,
  tx: TransactionLogEventWithEffects,
  effect: MendozaEffectPair,
  targetDocumentId: string,
  authors: Readonly<Record<string, DocumentHistoryAuthor>>,
  changes: DocumentHistoryChange[],
): EditBurst {
  const historyEffect = toHistoryEffect(tx, effect)
  if (current && isWithinMergeWindow(current.latestTimestamp, tx.timestamp)) {
    current.latestTimestamp = tx.timestamp
    if (tx.author && !current.authorIds.includes(tx.author)) {
      current.authorIds.push(tx.author)
    }
    current.effects.push(historyEffect)
    return current
  }

  flushEditBurst(current, targetDocumentId, authors, changes)
  return {
    firstTxId: tx.id,
    latestTimestamp: tx.timestamp,
    authorIds: tx.author ? [tx.author] : [],
    effects: [historyEffect],
  }
}

function pushStandaloneChange(
  changes: DocumentHistoryChange[],
  action: DocumentHistoryChangeAction,
  targetDocumentId: string,
  tx: TransactionLogEventWithEffects,
  effect: MendozaEffectPair,
  authors: Readonly<Record<string, DocumentHistoryAuthor>>,
): void {
  changes.push({
    id: `${targetDocumentId}:${tx.id}`,
    action,
    timestamp: tx.timestamp,
    authors: tx.author ? [toResolvedAuthor(tx.author, authors)] : [],
    effects: [toHistoryEffect(tx, effect)],
  })
}

function isPublishedDocumentId(targetDocumentId: string): boolean {
  const docId = DocumentId(targetDocumentId)
  return !isDraftId(docId) && !isVersionId(docId)
}

function resolveDeleteAction(
  targetDocumentId: string,
  isPublishedTarget: boolean | undefined,
): DocumentHistoryChangeAction {
  const isPublished = isPublishedTarget ?? isPublishedDocumentId(targetDocumentId)
  return isPublished ? 'deleted' : 'discarded'
}

function shouldSkipCreation(
  tx: TransactionLogEventWithEffects,
  effect: MendozaEffectPair,
  skipCreationAtRevisionId: string | undefined,
): boolean {
  return tx.id === skipCreationAtRevisionId || isCloneCreateEffect(effect)
}

/**
 * Translates Mendoza transaction log entries for `targetDocumentId` into grouped
 * {@link DocumentHistoryChange} items ordered newest first, with chronological `effects` inside
 * each change:
 *
 * - Consecutive `'modified'` transactions within 5 minutes are squashed into one `'edited'` change.
 * - `'created'` transactions carrying `_system.base` (draft #2+ or release clones) or matching
 *   `skipCreationAtRevisionId` are omitted.
 * - `'deleted'` transactions are omitted when `excludeTerminalDelete` is set (such as publishing
 *   a draft), and otherwise recorded as `'discarded'` (draft/version) or `'deleted'` (published).
 *
 * @internal
 */
export function buildHistoryChanges(
  transactions: readonly TransactionLogEventWithEffects[],
  {
    targetDocumentId,
    isPublishedTarget,
    excludeTerminalDelete = false,
    skipCreationAtRevisionId,
  }: {
    targetDocumentId: string
    isPublishedTarget?: boolean
    excludeTerminalDelete?: boolean
    skipCreationAtRevisionId?: string
  },
  authors: Readonly<Record<string, DocumentHistoryAuthor>>,
): DocumentHistoryChange[] {
  const chronological = [...transactions].sort(
    (a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp),
  )
  const deleteAction = resolveDeleteAction(targetDocumentId, isPublishedTarget)
  const changes: DocumentHistoryChange[] = []
  let activeBurst: EditBurst | undefined

  for (const tx of chronological) {
    const effect = tx.effects?.[targetDocumentId]
    const state = getEffectState(effect)
    if (!effect || state === 'noop') continue

    if (state === 'modified') {
      activeBurst = appendToEditBurst(activeBurst, tx, effect, targetDocumentId, authors, changes)
      continue
    }

    flushEditBurst(activeBurst, targetDocumentId, authors, changes)
    activeBurst = undefined

    if (state === 'created') {
      if (!shouldSkipCreation(tx, effect, skipCreationAtRevisionId)) {
        pushStandaloneChange(changes, 'created', targetDocumentId, tx, effect, authors)
      }
      continue
    }

    if (!excludeTerminalDelete) {
      pushStandaloneChange(changes, deleteAction, targetDocumentId, tx, effect, authors)
    }
  }

  flushEditBurst(activeBurst, targetDocumentId, authors, changes)
  return changes.reverse()
}
