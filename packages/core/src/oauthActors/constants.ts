/**
 * The dated API version the client lookup is pinned to, so a change to the
 * API does not change what the SDK sends.
 */
export const API_VERSION = 'v2026-11-25'

/**
 * The most client IDs one batch request carries. Larger lookups are split
 * across requests.
 */
export const MAX_OAUTH_ACTORS_PER_REQUEST = 100

/**
 * How long lookups requested in the same tick wait before their batch is sent,
 * in milliseconds.
 */
export const OAUTH_ACTORS_BATCH_DELAY_MS = 0
