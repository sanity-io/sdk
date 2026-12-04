import {ClientError, type SanityClient} from '@sanity/client'
import {
  catchError,
  forkJoin,
  from,
  map,
  mergeMap,
  type Observable,
  of,
  switchMap,
  take,
  tap,
  throwError,
  toArray,
} from 'rxjs'

import {getClientAuthState} from '../auth/authStore'
import {getClientErrorApiBody} from '../auth/utils'
import {type ClientOptions, getClientState} from '../client/clientStore'
import {type SanityInstance} from '../store/createSanityInstance'
import {type GetUsersOptions, type SanityUser, type SanityUserResponse} from './types'
import {
  DISALLOWED_USER_ID_TTL_MS,
  FORBIDDEN_USER_ID_LEAF_RETRIES,
  FORBIDDEN_USER_ID_LINEAR_RETRIES,
  FORBIDDEN_USER_ID_MAX_SPLITS,
  MAX_CONCURRENT_USER_ID_CHUNKS,
  MAX_DISALLOWED_USER_ID_CACHE_ENTRIES,
  MAX_RESOLVED_USER_CACHE_ENTRIES,
  MAX_USER_IDS_BATCH_SIZE,
  PROJECT_API_VERSION,
  RESOLVED_USER_CACHE_TTL_MS,
} from './usersConstants'

const SANITY_USER_ID_RE = /^g[a-zA-Z0-9-]+$/
const PROJECT_USER_ID_RE = /^p[a-zA-Z0-9-]+$/
const EXTERNAL_USER_ID_RE = /^e[a-zA-Z0-9\-_]+$/
const DISALLOWED_USER_ID_RE = /Not allowed to fetch user with ID ([a-zA-Z0-9_-]+)/

/**
 * Shape returned by the legacy `GET /users/:userId` endpoint for project (`p*`), global (`g*`),
 * and external (`e*`) users.
 */
export interface LegacyUser {
  id: string
  sanityUserId?: string
  displayName: string
  email?: string | null
  familyName?: string | null
  givenName?: string | null
  middleName?: string | null
  imageUrl?: string | null
  provider?: string | null
  providerId?: string
  tosAcceptedAt?: string | null
  createdAt: string
  updatedAt?: string
  isCurrentUser?: boolean
}

/**
 * Normalizes a legacy `/users/:userId` record into the SDK's {@link SanityUser} shape.
 */
export function toSanityUser(user: LegacyUser): SanityUser {
  return {
    sanityUserId: user.sanityUserId ?? user.id,
    profile: {
      id: user.id,
      displayName: user.displayName,
      familyName: user.familyName ?? undefined,
      givenName: user.givenName ?? undefined,
      middleName: user.middleName ?? undefined,
      imageUrl: user.imageUrl ?? undefined,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
      isCurrentUser: user.isCurrentUser,
      email: user.email ?? '',
      provider: user.provider ?? '',
      ...(user.tosAcceptedAt ? {tosAcceptedAt: user.tosAcceptedAt} : {}),
      ...(user.providerId ? {providerId: user.providerId} : {}),
    },
    memberships: [],
  }
}

function isResolvableUserId(id: string, isProjectScoped: boolean): boolean {
  if (SANITY_USER_ID_RE.test(id) || PROJECT_USER_ID_RE.test(id)) return true
  return isProjectScoped && EXTERNAL_USER_ID_RE.test(id)
}

function normalizeUserIds(userIds: readonly string[], isProjectScoped: boolean): string[] {
  const unique = new Set<string>()
  for (const id of userIds) {
    if (isResolvableUserId(id, isProjectScoped)) {
      unique.add(id)
    }
  }
  return Array.from(unique).sort()
}

function chunkIds(ids: readonly string[], size: number): string[][] {
  const chunks: string[][] = []
  for (let i = 0; i < ids.length; i += size) {
    chunks.push(ids.slice(i, i + size))
  }
  return chunks
}

interface CredentialScoped<T> {
  credential: unknown
  value: T
}

interface ResolvedUserEntry {
  user: SanityUser | null
  fetchedAt: number
  seq: number
}

interface ResolvedUsersCache {
  /** Maps `${scopeKey}:${userId}` to the cached value */
  entries: Map<string, ResolvedUserEntry>
  /** Highest request sequence number among entries evicted or expired from this cache */
  maxEvictedSeq: number
}

interface ChunkFetchResult {
  users: SanityUser[]
  confirmedIds: readonly string[]
}

let nextRequestSeq = 0

const disallowedByInstance = new WeakMap<SanityInstance, CredentialScoped<Map<string, number>>>()
const resolvedUsersByInstance = new WeakMap<SanityInstance, CredentialScoped<ResolvedUsersCache>>()

function getCredentialScoped<T>(
  caches: WeakMap<SanityInstance, CredentialScoped<T>>,
  instance: SanityInstance,
  create: () => T,
): T {
  const credential = getClientAuthState(instance).getCurrent()
  const existing = caches.get(instance)
  if (existing && existing.credential === credential) {
    return existing.value
  }
  const value = create()
  caches.set(instance, {credential, value})
  return value
}

function getDisallowedEntries(instance: SanityInstance): Map<string, number> {
  return getCredentialScoped(disallowedByInstance, instance, () => new Map())
}

function getResolvedUsersCache(instance: SanityInstance): ResolvedUsersCache {
  return getCredentialScoped(resolvedUsersByInstance, instance, () => ({
    entries: new Map(),
    maxEvictedSeq: 0,
  }))
}

function setBoundedEntry<T>(
  entries: Map<string, T>,
  key: string,
  value: T,
  maxEntries: number,
): T | undefined {
  entries.delete(key)
  let evicted: T | undefined
  if (entries.size >= maxEntries) {
    const oldest = entries.keys().next().value
    if (oldest !== undefined) {
      evicted = entries.get(oldest)
      entries.delete(oldest)
    }
  }
  entries.set(key, value)
  return evicted
}

function getUserIdsScopeKey(source: ReturnType<typeof usersByIdsSource>): string {
  return 'scope' in source ? 'global' : `project:${source.projectId}`
}

function isDisallowedUserId(entries: Map<string, number>, key: string, now: number): boolean {
  const expiresAt = entries.get(key)
  if (expiresAt === undefined) return false
  if (expiresAt <= now) {
    entries.delete(key)
    return false
  }
  return true
}

function rememberDisallowedUserId(entries: Map<string, number>, key: string): void {
  setBoundedEntry(
    entries,
    key,
    Date.now() + DISALLOWED_USER_ID_TTL_MS,
    MAX_DISALLOWED_USER_ID_CACHE_ENTRIES,
  )
}

function advanceEvictedSeq(cache: ResolvedUsersCache, seq: number): void {
  if (seq > cache.maxEvictedSeq) {
    cache.maxEvictedSeq = seq
  }
}

function readCachedUserEntry(
  cache: ResolvedUsersCache,
  key: string,
  now: number,
): ResolvedUserEntry | undefined {
  const entry = cache.entries.get(key)
  if (!entry) return undefined
  if (now - entry.fetchedAt >= RESOLVED_USER_CACHE_TTL_MS) {
    cache.entries.delete(key)
    advanceEvictedSeq(cache, entry.seq)
    return undefined
  }
  return entry
}

function recordResolvedUsers(
  cache: ResolvedUsersCache,
  scopeKey: string,
  confirmedIds: readonly string[],
  disallowed: Map<string, number>,
  resolved: readonly SanityUser[],
  requestSeq: number,
): void {
  if (requestSeq < cache.maxEvictedSeq) return
  const fetchedAt = Date.now()
  const byId = new Map(resolved.map((user) => [user.profile.id, user]))
  for (const id of confirmedIds) {
    const key = `${scopeKey}:${id}`
    if (isDisallowedUserId(disallowed, key, fetchedAt)) continue
    const existing = cache.entries.get(key)
    if (existing && existing.seq > requestSeq) continue
    const evicted = setBoundedEntry(
      cache.entries,
      key,
      {user: byId.get(id) ?? null, fetchedAt, seq: requestSeq},
      MAX_RESOLVED_USER_CACHE_ENTRIES,
    )
    if (evicted) advanceEvictedSeq(cache, evicted.seq)
  }
}

function extractDisallowedUserId(error: ClientError): string | undefined {
  const message = getClientErrorApiBody(error)?.message ?? error.message
  return DISALLOWED_USER_ID_RE.exec(message)?.[1]
}

function mergeChunkResults(results: readonly ChunkFetchResult[]): ChunkFetchResult {
  return {
    users: results.flatMap((result) => result.users),
    confirmedIds: results.flatMap((result) => result.confirmedIds),
  }
}

function retryRemainingIds(
  client: SanityClient,
  remaining: readonly string[],
  recordDisallowed: (id: string) => void,
  retriesLeft: number,
  splitsLeft: number,
): Observable<ChunkFetchResult> {
  if (remaining.length === 0) return of({users: [], confirmedIds: []})

  if (retriesLeft > 0) {
    return fetchUsersChunk(client, remaining, recordDisallowed, retriesLeft - 1, splitsLeft)
  }

  if (splitsLeft <= 0) return of({users: [], confirmedIds: []})

  if (remaining.length === 1) {
    return fetchUsersChunk(client, remaining, recordDisallowed, 0, 0)
  }

  const mid = Math.ceil(remaining.length / 2)
  const nextSplits = splitsLeft - 1
  const nextRetries = nextSplits === 0 ? FORBIDDEN_USER_ID_LEAF_RETRIES : 0
  return forkJoin([
    fetchUsersChunk(client, remaining.slice(0, mid), recordDisallowed, nextRetries, nextSplits),
    fetchUsersChunk(client, remaining.slice(mid), recordDisallowed, nextRetries, nextSplits),
  ]).pipe(map(mergeChunkResults))
}

function recoverChunkError(
  client: SanityClient,
  ids: readonly string[],
  error: unknown,
  recordDisallowed: (id: string) => void,
  retriesLeft: number,
  splitsLeft: number,
): Observable<ChunkFetchResult> {
  if (!(error instanceof ClientError)) return throwError(() => error)
  if (error.statusCode === 404) return of({users: [], confirmedIds: []})
  if (error.statusCode !== 403) return throwError(() => error)

  const disallowedId = extractDisallowedUserId(error)
  if (!disallowedId || !ids.includes(disallowedId)) return of({users: [], confirmedIds: []})

  recordDisallowed(disallowedId)
  return retryRemainingIds(
    client,
    ids.filter((id) => id !== disallowedId),
    recordDisallowed,
    retriesLeft,
    splitsLeft,
  )
}

function fetchUsersChunk(
  client: SanityClient,
  ids: readonly string[],
  recordDisallowed: (id: string) => void,
  retriesLeft = FORBIDDEN_USER_ID_LINEAR_RETRIES,
  splitsLeft = FORBIDDEN_USER_ID_MAX_SPLITS,
): Observable<ChunkFetchResult> {
  return client.observable
    .request<LegacyUser | LegacyUser[]>({
      method: 'GET',
      url: `/users/${ids.join(',')}`,
      tag: 'users.get',
    })
    .pipe(
      map((response) => (Array.isArray(response) ? response : response ? [response] : [])),
      map((items) => ({users: items.map(toSanityUser), confirmedIds: ids})),
      catchError((error: unknown) =>
        recoverChunkError(client, ids, error, recordDisallowed, retriesLeft, splitsLeft),
      ),
    )
}

/**
 * Normalized lookup descriptor for resolving specific user IDs via the legacy `/users/:ids` API.
 * Used as both the cache key and request scope so callers passing the same IDs in different order
 * or with duplicates share a single cached entry.
 */
export function usersByIdsSource(
  instance: SanityInstance,
  {
    userIds,
    resourceType,
    organizationId,
    projectId = instance.config.projectId,
  }: GetUsersOptions & {userIds: string[]},
): {scope: 'global'; userIds: string[]} | {projectId: string; userIds: string[]} {
  const isGlobal = resourceType === 'organization' || Boolean(organizationId) || !projectId
  if (isGlobal) {
    return {scope: 'global', userIds: normalizeUserIds(userIds, false)}
  }
  return {projectId, userIds: normalizeUserIds(userIds, true)}
}

/**
 * Returns a seeded page response from previously resolved individual users when every requested ID
 * is already cached (or currently remembered as disallowed) for the active scope and credential.
 */
export function getCachedUsersByIds(
  instance: SanityInstance,
  options: GetUsersOptions & {userIds: string[]},
): {data: SanityUserResponse[]; dataUpdatedAt: number} | undefined {
  const source = usersByIdsSource(instance, options)
  if (source.userIds.length === 0) return undefined

  const scopeKey = getUserIdsScopeKey(source)
  const disallowed = getDisallowedEntries(instance)
  const resolved = getResolvedUsersCache(instance)
  const now = Date.now()
  const users: SanityUser[] = []
  let oldestFetchedAt: number | undefined

  for (const id of source.userIds) {
    const key = `${scopeKey}:${id}`
    if (isDisallowedUserId(disallowed, key, now)) continue

    const entry = readCachedUserEntry(resolved, key, now)
    if (!entry) return undefined

    if (entry.user) users.push(entry.user)
    oldestFetchedAt = Math.min(oldestFetchedAt ?? entry.fetchedAt, entry.fetchedAt)
  }

  if (oldestFetchedAt === undefined) return undefined

  return {
    data: [{data: users, totalCount: users.length, nextCursor: null}],
    dataUpdatedAt: oldestFetchedAt,
  }
}

/**
 * Resolves a specific list of user IDs through the legacy comma-separated `GET /users/:ids`
 * endpoint, chunking large batches and gracefully omitting unknown, deleted, or inaccessible IDs.
 */
export function readUsersByIds(
  instance: SanityInstance,
  options: GetUsersOptions & {userIds: string[]},
): Observable<SanityUserResponse> {
  const source = usersByIdsSource(instance, options)
  const disallowed = getDisallowedEntries(instance)
  const resolvedCache = getResolvedUsersCache(instance)
  const requestSeq = ++nextRequestSeq
  const scopeKey = getUserIdsScopeKey(source)
  const now = Date.now()
  const allowedIds = source.userIds.filter(
    (id) => !isDisallowedUserId(disallowed, `${scopeKey}:${id}`, now),
  )

  if (allowedIds.length === 0) {
    return of({data: [], totalCount: 0, nextCursor: null})
  }

  const recordDisallowed = (id: string) => rememberDisallowedUserId(disallowed, `${scopeKey}:${id}`)

  const clientOptions: ClientOptions =
    'scope' in source
      ? {scope: 'global', apiVersion: PROJECT_API_VERSION}
      : {projectId: source.projectId, apiVersion: PROJECT_API_VERSION}

  const chunks = chunkIds(allowedIds, MAX_USER_IDS_BATCH_SIZE)

  return getClientState(instance, clientOptions).observable.pipe(
    take(1),
    switchMap((client) =>
      from(chunks).pipe(
        mergeMap(
          (chunk, index) =>
            fetchUsersChunk(client, chunk, recordDisallowed).pipe(
              map((result) => ({index, ...result})),
            ),
          MAX_CONCURRENT_USER_ID_CHUNKS,
        ),
        toArray(),
        map((batches) => mergeChunkResults(batches.sort((a, b) => a.index - b.index))),
        tap(({users, confirmedIds}) =>
          recordResolvedUsers(resolvedCache, scopeKey, confirmedIds, disallowed, users, requestSeq),
        ),
        map(({users}) => ({data: users, totalCount: users.length, nextCursor: null})),
      ),
    ),
  )
}
