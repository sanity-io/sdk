import {BehaviorSubject, debounceTime, type Observable, share, switchMap, take, tap} from 'rxjs'

import {type SanityInstance} from '../store/createSanityInstance'

interface Read<TAnswer> {
  keys: Set<string>
  /** Emits each time a key joins, so the window starts again */
  joined: BehaviorSubject<void>
  answer: Observable<TAnswer>
}

/**
 * Makes a read that puts the keys requested close together on one instance into one request.
 *
 * Keys that arrive within `delayMs` of each other share one `send`. A read takes at most `maxKeys`
 * keys, and a later key starts a new read. Reads are kept apart by `scope`, so one request never
 * carries keys from two scopes. The answer is shared, so the cache stopping one key's read doesn't
 * cancel it for the others.
 */
/* @__NO_SIDE_EFFECTS__ */
export function createBatchedRead<TAnswer>({
  delayMs,
  maxKeys,
  send,
}: {
  delayMs: number
  maxKeys: number
  send: (instance: SanityInstance, scope: string, keys: string[]) => Observable<TAnswer>
}): (instance: SanityInstance, scope: string, key: string) => Observable<TAnswer> {
  // Reads per instance and scope that are still collecting keys
  const reads = new WeakMap<SanityInstance, Map<string, Read<TAnswer>>>()

  return (instance, scope, key) => {
    const open = reads.get(instance) ?? new Map<string, Read<TAnswer>>()
    reads.set(instance, open)
    let read = open.get(scope)
    if (!read) {
      const keys = new Set<string>()
      const joined = new BehaviorSubject<void>(undefined)
      const created: Read<TAnswer> = {
        keys,
        joined,
        answer: joined.pipe(
          debounceTime(delayMs),
          take(1),
          tap(() => {
            if (open.get(scope) === created) open.delete(scope)
          }),
          switchMap(() => send(instance, scope, [...keys])),
          share(),
        ),
      }
      read = created
      open.set(scope, read)
    }
    if (!read.keys.has(key)) {
      read.keys.add(key)
      // Later keys start a new read
      if (read.keys.size >= maxKeys) open.delete(scope)
      read.joined.next()
    }
    return read.answer
  }
}
