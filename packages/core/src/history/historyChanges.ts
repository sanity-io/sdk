import {type MendozaEffectPair, type TransactionLogEventWithEffects} from '@sanity/types'

import {getEffectState} from './historyClient'
import {
  type DocumentHistoryAuthor,
  type DocumentHistoryChange,
  type DocumentHistoryChanges,
  type DocumentHistoryEffect,
  type DocumentHistoryEvent,
} from './types'

/** Shared grouping rule for timelines and transaction details:
 *  edits that happen within five minutes are grouped, an editing window is no longer than an hour.
@internal */
export function canGroupHistoryEdits(
  firstTimestamp: string,
  previousTimestamp: string,
  timestamp: string,
): boolean {
  const current = Date.parse(timestamp)
  const gap = current - Date.parse(previousTimestamp)
  return gap >= 0 && gap < 5 * 60 * 1000 && current - Date.parse(firstTimestamp) <= 60 * 60 * 1000
}

/**
 * Options for deciding which action a transaction represents on one document copy.
 * @internal
 */
export interface HistoryChangesOptions {
  /** Exact document copy whose effects should be read. */
  targetDocumentId: string
  /** We can't always infer if a document is published from the _id alone
   *  (for example, with content variants). The caller should determine this and pass it on.
   */
  isPublishedTarget: boolean
  /** Lifecycle event opening the window needs to be named explicitly.
   *  This way, when an "unpublish" event opens a window, it doesn't look like a creation
   * (even though it creates a draft).
   */
  openingEvent?: Pick<
    Extract<DocumentHistoryEvent, {action: 'created' | 'unpublished'}>,
    'action' | 'revision'
  >
  /* Lifecycle event closing this copy's editing window.
   *  As above: when a "publish" event closes a window, it doesn't look like a deletion
   * (even though it deletes a draft).
   */
  closingEvent?: Pick<Extract<DocumentHistoryEvent, {action: 'published' | 'discarded'}>, 'action'>
}

/** Recognizes a copy created from an existing document via its stored base revision. */
function isCreatedAsClone(effect: MendozaEffectPair): boolean {
  if (effect.apply[0] !== 0) return false
  const document: unknown = effect.apply[1]
  if (!document || typeof document !== 'object' || !('_system' in document)) return false
  const system = document._system
  return Boolean(system && typeof system === 'object' && 'base' in system && system.base)
}

interface CopyTransaction {
  transaction: TransactionLogEventWithEffects
  effect: MendozaEffectPair
}

/*
 * Dedupe (across pages), sort, and check for effects.
 */
function transactionsForCopy(
  transactions: readonly TransactionLogEventWithEffects[],
  documentId: string,
): CopyTransaction[] {
  // Stable sorting preserves the supplied transaction order when timestamps tie.
  const unique = new Map(transactions.map((transaction) => [transaction.id, transaction]))
  return [...unique.values()]
    .sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp))
    .flatMap((transaction) => {
      const effect = transaction.effects?.[documentId]
      return effect ? [{transaction, effect}] : []
    })
}

/**
 * Treat clone creation and creation by the opening unpublication
 * as the document that later edits will start from.
 */
function creationAction(
  {transaction, effect}: CopyTransaction,
  options: HistoryChangesOptions,
): 'created' | undefined {
  const opening = options.openingEvent
  const isUnpublishBaseline =
    opening?.action === 'unpublished' &&
    opening.revision?.documentId === options.targetDocumentId &&
    opening.revision.id === transaction.id
  if (isUnpublishBaseline || isCreatedAsClone(effect)) {
    return undefined
  }
  return 'created'
}

function changeAction(
  entry: CopyTransaction,
  terminal: boolean,
  options: HistoryChangesOptions,
): DocumentHistoryChange['action'] | undefined {
  const state = getEffectState(entry.effect)
  if (state === 'modified') return 'edited'
  if (state === 'created') return creationAction(entry, options)
  if (state !== 'deleted' || (terminal && options.closingEvent?.action === 'published'))
    return undefined
  return options.isPublishedTarget ? 'deleted' : 'discarded'
}

function appendEdit(
  change: DocumentHistoryChange,
  effect: DocumentHistoryEffect,
  authors: Readonly<Record<string, DocumentHistoryAuthor>>,
): void {
  change.timestamp = effect.timestamp
  change.effects.push(effect)
  if (effect.author && !change.authors.some((author) => author.id === effect.author)) {
    change.authors.push(authors[effect.author] ?? {id: effect.author})
  }
}

/**
 * Derives newest-first changes and an oldest-first effect sequence for a document copy.
 *
 * @internal
 */
export function buildHistoryChanges(
  transactions: readonly TransactionLogEventWithEffects[],
  options: HistoryChangesOptions,
  authors: Readonly<Record<string, DocumentHistoryAuthor>>,
): DocumentHistoryChanges {
  const entries = transactionsForCopy(transactions, options.targetDocumentId)
  const changes: DocumentHistoryChange[] = []
  const effects: DocumentHistoryEffect[] = []
  let activeEdit: DocumentHistoryChange | undefined

  for (const [index, entry] of entries.entries()) {
    const {transaction, effect} = entry
    const historyEffect = {
      timestamp: transaction.timestamp,
      author: transaction.author,
      apply: effect.apply,
      revert: effect.revert,
    }
    effects.push(historyEffect)
    const action = changeAction(entry, index === entries.length - 1, options)
    if (
      action === 'edited' &&
      activeEdit &&
      canGroupHistoryEdits(
        activeEdit.effects[0]!.timestamp,
        activeEdit.timestamp,
        transaction.timestamp,
      )
    ) {
      appendEdit(activeEdit, historyEffect, authors)
      continue
    }
    activeEdit = undefined
    if (!action) continue
    const change: DocumentHistoryChange = {
      id: `${options.targetDocumentId}:${transaction.id}`,
      action,
      timestamp: transaction.timestamp,
      authors: transaction.author ? [authors[transaction.author] ?? {id: transaction.author}] : [],
      effects: [historyEffect],
    }
    changes.push(change)
    if (action === 'edited') activeEdit = change
  }
  return {changes: changes.reverse(), effects}
}
