import {BehaviorSubject, type Observable} from 'rxjs'
import {filter} from 'rxjs/operators'

import {type OAuthSessionPair, type OAuthSessionStorage} from './types'

/**
 * What identifies a sign-in: its random id, its time, or both. Both are missing for pairs stored
 * before sign-ins were recorded.
 *
 * @internal
 */
export interface SignIn {
  signInId?: string
  signedInAt?: number
}

/** The sign-in of `tokens`, or `undefined` when the pair records neither its id nor its time. */
function signInOf(tokens: OAuthSessionPair): SignIn | undefined {
  const {signInId, signedInAt} = tokens
  if (signInId === undefined && signedInAt === undefined) return undefined
  return {
    ...(signInId === undefined ? {} : {signInId}),
    ...(signedInAt === undefined ? {} : {signedInAt}),
  }
}

/**
 * Whether two pairs come from the same sign-in: by id when both have one, otherwise by sign-in
 * time, since a pair an earlier SDK version renewed has lost its id. `undefined` when neither
 * records anything.
 *
 * @internal
 */
export function compareSignIns(a: SignIn, b: SignIn): boolean | undefined {
  if (a.signInId !== undefined && b.signInId !== undefined) return a.signInId === b.signInId
  if (a.signedInAt !== undefined || b.signedInAt !== undefined) return a.signedInAt === b.signedInAt
  return undefined
}

/**
 * Where the OAuth session keeps its token pair. Besides the pair itself, it knows which session
 * every access token it held belongs to, and which sign-ins this instance ended.
 *
 * A sign-in is identified by `signInId`, or by `signedInAt` for pairs without one. A renewal
 * carries both over from the pair it renews, so every pair from one sign-in shares them.
 *
 * @internal
 */
interface OAuthTokenStorage {
  /** The pair this instance holds, as it changes. Replays the current value. */
  value: Observable<OAuthSessionPair | undefined>
  get(): OAuthSessionPair | undefined
  /**
   * The pair in storage, which another instance may have written after this one's last change.
   * Throws when storage fails to read.
   */
  load(): OAuthSessionPair | undefined
  /**
   * Stores `tokens` as the pair. The session only calls it while holding its lock. Throws when
   * storage refuses the write, and the pair this instance holds stays as it was.
   */
  store(tokens: OAuthSessionPair): void
  /** Clears the pair. Safe without the lock: a cleared pair is never redeemed. */
  clear(): void
  /**
   * Takes over the pair in storage, as when another instance reports a change, without writing.
   * For an instance that may not have heard of another instance's change. Throws when storage
   * fails to read: whatever the caller was about to decide would rest on a pair it couldn't see.
   */
  reload(): void
  /**
   * The sign-in of the pair that carried `accessToken`, or `undefined` when this instance never
   * held it.
   */
  signInOfToken(accessToken: string): SignIn | undefined
  /**
   * Signs this instance out of the session of `tokens`. A pair from that session that another
   * instance stores later, such as a renewal that was in flight during the sign-out, is cleared
   * again and handed to `onDiscard`, so a signed-out session never comes back. A new sign-in
   * starts a new session and is taken over as usual.
   */
  markEnded(tokens: OAuthSessionPair): void
  /** Stops taking over other instances' changes, and completes `value`. */
  dispose(): void
}

/**
 * The pair under `key` in `storage`, or in memory without it. With `changes`, a pair another
 * instance writes is read back and taken over.
 *
 * @internal
 */
export function createOAuthTokenStorage(options: {
  key: string
  storage: OAuthSessionStorage | undefined
  /** Keys another instance changed. */
  changes: Observable<string> | undefined
  onDiscard: (tokens: OAuthSessionPair) => void
}): OAuthTokenStorage {
  const {key, storage, changes, onDiscard} = options
  const signIns = new Map<string, SignIn>()
  // The sign-ins this instance ended. A pair stored before sign-ins were recorded has neither an
  // id nor a time, so its session is known by its refresh token instead.
  const endedSignIns: SignIn[] = []
  const endedRefreshTokens = new Set<string>()
  const isEnded = (tokens: OAuthSessionPair) =>
    signInOf(tokens) === undefined
      ? tokens.refreshToken !== undefined && endedRefreshTokens.has(tokens.refreshToken)
      : endedSignIns.some((ended) => compareSignIns(ended, tokens) === true)
  const remember = (tokens: OAuthSessionPair | undefined) => {
    if (!tokens) return
    signIns.delete(tokens.accessToken)
    signIns.set(tokens.accessToken, signInOf(tokens) ?? {})
    forgetOldest(signIns)
  }

  // A read that throws throws: the session then fails the renewal or sign-in and keeps the pair,
  // rather than take a pair it couldn't read for none. A value that isn't JSON counts as no pair.
  const load = (): OAuthSessionPair | undefined => {
    if (!storage) return subject.getValue()
    const value = storage.getItem(key)
    if (value === null) return undefined
    try {
      return JSON.parse(value) as OAuthSessionPair
    } catch (err) {
      // oxlint-disable-next-line no-console -- storage failures must show whatever the host logs
      console.error(`Failed to read the stored OAuth token pair: ${errorMessage(err)}`)
      return undefined
    }
  }
  /** `load`, or `fallback` when storage fails to read. */
  const loadOr = (fallback: OAuthSessionPair | undefined): OAuthSessionPair | undefined => {
    try {
      return load()
    } catch (err) {
      // oxlint-disable-next-line no-console -- storage failures must show whatever the host logs
      console.error(`Failed to read the stored OAuth token pair: ${errorMessage(err)}`)
      return fallback
    }
  }
  // Storing a pair throws when storage refuses it, and the session then fails the sign-in or ends
  // the session. A pair kept only in memory would be invisible to the other instances and to the
  // next load. Clearing is best-effort, since the pair is gone from this instance either way.
  const persist = (tokens: OAuthSessionPair | undefined) => {
    if (!storage) return
    if (tokens) {
      storage.setItem(key, JSON.stringify(tokens))
      return
    }
    try {
      storage.removeItem(key)
    } catch (err) {
      // oxlint-disable-next-line no-console -- storage failures must show whatever the host logs
      console.error(`Failed to clear the stored OAuth token pair: ${errorMessage(err)}`)
    }
  }
  const set = (tokens: OAuthSessionPair | undefined) => {
    persist(tokens)
    remember(tokens)
    subject.next(tokens)
  }

  const subject = new BehaviorSubject<OAuthSessionPair | undefined>(undefined)
  subject.next(loadOr(undefined))
  remember(subject.getValue())

  // Lives until `dispose`. A pair another instance stored is taken over, unless it belongs
  // to a session this instance signed out of: then it is cleared here and for every instance.
  const takeOver = (tokens: OAuthSessionPair | undefined) => {
    if (tokens && isEnded(tokens)) {
      onDiscard(tokens)
      set(undefined)
      return
    }
    remember(tokens)
    subject.next(tokens)
  }
  const changesSubscription = changes
    ?.pipe(filter((changed) => changed === key))
    // A failed read changes nothing here; the next notice or renewal reads again.
    .subscribe(() => takeOver(loadOr(subject.getValue())))

  return {
    value: subject.asObservable(),
    get: () => subject.getValue(),
    load,
    store: (tokens) => set(tokens),
    clear: () => set(undefined),
    reload: () => takeOver(load()),
    signInOfToken: (accessToken) => signIns.get(accessToken),
    markEnded: (tokens) => {
      const signIn = signInOf(tokens)
      if (signIn) {
        endedSignIns.push(signIn)
        if (endedSignIns.length > REMEMBERED_TOKENS) endedSignIns.shift()
      } else if (tokens.refreshToken !== undefined) endedRefreshTokens.add(tokens.refreshToken)
    },
    dispose: () => {
      changesSubscription?.unsubscribe()
      subject.complete()
    },
  }
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

/**
 * How many access tokens an instance remembers. A request is never sent with a token that many
 * renewals old, so remembering more only grows memory in a long-lived tab.
 */
const REMEMBERED_TOKENS = 50

/** Drops the oldest entries of `map`, which keeps insertion order, beyond `REMEMBERED_TOKENS`. */
export function forgetOldest(map: Map<string, unknown>): void {
  for (const key of map.keys()) {
    if (map.size <= REMEMBERED_TOKENS) return
    map.delete(key)
  }
}
