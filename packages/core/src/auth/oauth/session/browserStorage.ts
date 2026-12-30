import {Subject} from 'rxjs'

import {type OAuthSessionSharedStorage, type OAuthSessionStorage} from './types'

/**
 * Shared storage for the tabs of an origin: `localStorage`, Web Locks, and a `BroadcastChannel`
 * that tells the other tabs which key changed.
 *
 * Returns `undefined` where there is no exclusive lock to share it under (no Web Locks, as on an
 * insecure origin, or no `localStorage`): the session then keeps the pair to this tab.
 *
 * Create one for each session. A storage reports only changes made through other storage
 * objects, so two sessions sharing one never hear each other's sign-ins and sign-outs.
 *
 * @beta
 */
export function createOAuthBrowserStorage(options: {
  /** Name of the channel the tabs announce changes on. */
  channelName: string
  /** Defaults to `localStorage`. */
  storage?: OAuthSessionStorage
  /** Defaults to Web Locks (`navigator.locks`). */
  withLock?: OAuthSessionSharedStorage['withLock']
}): OAuthSessionSharedStorage | undefined {
  const storage = options.storage ?? browserLocalStorage()
  const withLock = options.withLock ?? webLocks()
  if (!storage || !withLock) return undefined

  // One channel for both directions: a channel never receives its own messages, so `changes`
  // only carries the other tabs' writes.
  const channel =
    typeof BroadcastChannel === 'undefined' ? undefined : new BroadcastChannel(options.channelName)
  const changes = new Subject<string>()
  channel?.addEventListener('message', (event: MessageEvent<unknown>) => {
    if (typeof event.data === 'string') changes.next(event.data)
  })
  // The `storage` event fires in the other tabs once the new value is visible there, which a
  // channel message doesn't promise. Listening to both means a tab that read too early on the
  // message reads again on the event.
  const onStorage = (event: StorageEvent) => {
    if (event.storageArea === storage && event.key !== null) changes.next(event.key)
  }
  const target = typeof window === 'undefined' ? undefined : window
  target?.addEventListener('storage', onStorage)
  let closed = false
  const announce = (key: string) => {
    if (!closed) channel?.postMessage(key)
  }

  return {
    getItem: (key) => storage.getItem(key),
    setItem(key, value) {
      storage.setItem(key, value)
      announce(key)
    },
    removeItem(key) {
      storage.removeItem(key)
      announce(key)
    },
    withLock,
    changes: changes.asObservable(),
    close() {
      if (closed) return
      closed = true
      target?.removeEventListener('storage', onStorage)
      channel?.close()
      changes.complete()
    },
  }
}

function browserLocalStorage(): OAuthSessionStorage | undefined {
  try {
    // Some runtimes outside a browser define `localStorage` without a working implementation,
    // such as Node without `--localstorage-file`.
    return typeof localStorage === 'undefined' || typeof localStorage?.getItem !== 'function'
      ? undefined
      : localStorage
  } catch {
    // Access to `localStorage` throws where the browser blocks storage for the page.
    return undefined
  }
}

function webLocks(): OAuthSessionSharedStorage['withLock'] | undefined {
  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks
  return locks
    ? (name, task, {signal} = {}) => locks.request(name, signal ? {signal} : {}, task)
    : undefined
}
