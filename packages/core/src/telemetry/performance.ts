import {type RequestHandler, type RequestHandlerOptions} from '@sanity/client'

import {type SanityInstance} from '../store/createSanityInstance'
import {isTelemetryEnabled} from './environment'
import {type HookPerformanceOperation, type PerformanceMetrics} from './events'

const MAX_BUCKETS = 64
const MAX_SAMPLES_PER_BUCKET = 200
const MAX_TAG_LENGTH = 100
const TELEMETRY_TAG_PATTERN = /(?:^|\.)telemetry(?:[.-]|$)/

/**
 * Single completed API request measurement.
 * @internal
 */
export interface ApiPerformanceSample {
  tag: string
  method: string
  useCdn: boolean
  durationMs: number
  isError: boolean
}

/**
 * Single completed hook or store operation measurement.
 * @internal
 */
export interface HookPerformanceSample {
  hookName: string
  operation: HookPerformanceOperation
  durationMs: number
  isError: boolean
}

/**
 * Aggregated API performance summary for one `(tag, method, useCdn)` bucket.
 * @internal
 */
export interface ApiPerformanceSummary extends PerformanceMetrics {
  tag: string
  method: string
  useCdn: boolean
}

/**
 * Aggregated hook/store performance summary for one `(hookName, operation)` bucket.
 * @internal
 */
export interface HookPerformanceSummary extends PerformanceMetrics {
  hookName: string
  operation: HookPerformanceOperation
}

/**
 * Drained batch of aggregated performance metrics ready to be logged.
 * @internal
 */
export interface PerformanceSummaries {
  api: ApiPerformanceSummary[]
  hooks: HookPerformanceSummary[]
}

interface MetricBucket {
  count: number
  errorCount: number
  totalDurationMs: number
  minDurationMs: number
  maxDurationMs: number
  samples: number[]
}

interface ApiBucket extends MetricBucket {
  tag: string
  method: string
  useCdn: boolean
}

interface HookBucket extends MetricBucket {
  hookName: string
  operation: HookPerformanceOperation
}

interface InstancePerformanceStore {
  api: Map<string, ApiBucket>
  hooks: Map<string, HookBucket>
}

const performanceStores = new WeakMap<SanityInstance, InstancePerformanceStore>()
const deniedInstances = new WeakSet<SanityInstance>()
const tracedPromises = new WeakSet<Promise<unknown>>()

function getOrCreateStore(instance: SanityInstance): InstancePerformanceStore | null {
  if (!isTelemetryEnabled() || deniedInstances.has(instance)) return null
  let store = performanceStores.get(instance)
  if (!store) {
    store = {api: new Map(), hooks: new Map()}
    performanceStores.set(instance, store)
  }
  return store
}

function createBucket(durationMs: number, isError: boolean): MetricBucket {
  return {
    count: 1,
    errorCount: isError ? 1 : 0,
    totalDurationMs: durationMs,
    minDurationMs: durationMs,
    maxDurationMs: durationMs,
    samples: [durationMs],
  }
}

function addSampleToBucket(bucket: MetricBucket, durationMs: number, isError: boolean): void {
  bucket.count++
  if (isError) bucket.errorCount++
  bucket.totalDurationMs += durationMs
  if (durationMs < bucket.minDurationMs) bucket.minDurationMs = durationMs
  if (durationMs > bucket.maxDurationMs) bucket.maxDurationMs = durationMs
  if (bucket.samples.length < MAX_SAMPLES_PER_BUCKET) {
    bucket.samples.push(durationMs)
  } else {
    bucket.samples[(bucket.count - 1) % MAX_SAMPLES_PER_BUCKET] = durationMs
  }
}

function percentile(sorted: number[], p: number): number {
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * p) - 1))
  return sorted[index] ?? 0
}

function summarizeBucket(bucket: MetricBucket): PerformanceMetrics {
  const sorted = [...bucket.samples].sort((a, b) => a - b)
  return {
    count: bucket.count,
    errorCount: bucket.errorCount,
    minDurationMs: Math.round(bucket.minDurationMs),
    maxDurationMs: Math.round(bucket.maxDurationMs),
    avgDurationMs: Math.round(bucket.totalDurationMs / bucket.count),
    p50DurationMs: Math.round(percentile(sorted, 0.5)),
    p95DurationMs: Math.round(percentile(sorted, 0.95)),
  }
}

function sanitizeTag(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, MAX_TAG_LENGTH)
  return cleaned.length > 0 ? cleaned : 'untagged'
}

function extractRawTag(request: RequestHandlerOptions): string | undefined {
  const record = request as unknown as Record<string, unknown>
  if (typeof record['tag'] === 'string' && record['tag'].length > 0) {
    return record['tag']
  }
  const query = record['query']
  if (query && typeof query === 'object') {
    const queryTag = (query as Record<string, unknown>)['tag']
    if (typeof queryTag === 'string' && queryTag.length > 0) {
      return queryTag
    }
  }
  return undefined
}

function isTelemetryRequest(request: RequestHandlerOptions, rawTag: string | undefined): boolean {
  if (typeof request.url === 'string' && request.url.includes('/intake/')) return true
  if (rawTag && TELEMETRY_TAG_PATTERN.test(rawTag)) return true
  return false
}

function isAbortError(error: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted) return true
  if (error instanceof Error && error.name === 'AbortError') return true
  return false
}

function resolveUseCdn(request: RequestHandlerOptions, defaultUseCdn: boolean): boolean {
  if (typeof request.url === 'string' && request.url.length > 0) {
    return request.url.includes('apicdn.')
  }
  return defaultUseCdn
}

/**
 * Records a completed API request measurement into the per-instance buffer.
 * No-op when telemetry is ineligible or consent has been denied.
 *
 * @internal
 */
export function recordApiPerformance(instance: SanityInstance, sample: ApiPerformanceSample): void {
  const store = getOrCreateStore(instance)
  if (!store) return

  const durationMs = Math.max(0, sample.durationMs)
  const tag = sanitizeTag(sample.tag)
  const method = sample.method.toUpperCase()
  const key = `${tag}|${method}|${sample.useCdn ? 'cdn' : 'api'}`

  const existing = store.api.get(key)
  if (existing) {
    addSampleToBucket(existing, durationMs, sample.isError)
    return
  }
  if (store.api.size >= MAX_BUCKETS) return
  store.api.set(key, {
    ...createBucket(durationMs, sample.isError),
    tag,
    method,
    useCdn: sample.useCdn,
  })
}

/**
 * Records a completed hook or store operation measurement into the per-instance buffer.
 * No-op when telemetry is ineligible or consent has been denied.
 *
 * @internal
 */
export function recordHookPerformance(
  instance: SanityInstance,
  sample: HookPerformanceSample,
): void {
  const store = getOrCreateStore(instance)
  if (!store) return

  const durationMs = Math.max(0, sample.durationMs)
  const key = `${sample.hookName}|${sample.operation}`

  const existing = store.hooks.get(key)
  if (existing) {
    addSampleToBucket(existing, durationMs, sample.isError)
    return
  }
  if (store.hooks.size >= MAX_BUCKETS) return
  store.hooks.set(key, {
    ...createBucket(durationMs, sample.isError),
    hookName: sample.hookName,
    operation: sample.operation,
  })
}

/**
 * Drains and resets all buffered performance summaries for an instance.
 *
 * @internal
 */
export function drainPerformanceSummaries(instance: SanityInstance): PerformanceSummaries {
  const store = performanceStores.get(instance)
  if (!store) return {api: [], hooks: []}

  const api: ApiPerformanceSummary[] = []
  for (const bucket of store.api.values()) {
    api.push({
      tag: bucket.tag,
      method: bucket.method,
      useCdn: bucket.useCdn,
      ...summarizeBucket(bucket),
    })
  }

  const hooks: HookPerformanceSummary[] = []
  for (const bucket of store.hooks.values()) {
    hooks.push({
      hookName: bucket.hookName,
      operation: bucket.operation,
      ...summarizeBucket(bucket),
    })
  }

  store.api.clear()
  store.hooks.clear()
  return {api, hooks}
}

/**
 * Discards any buffered performance metrics for an instance and disables
 * further collection for its remaining lifetime (e.g. when consent is denied
 * or the instance is disposed).
 *
 * @internal
 */
export function markPerformanceDenied(instance: SanityInstance): void {
  deniedInstances.add(instance)
  performanceStores.delete(instance)
}

/**
 * Creates a `@sanity/client` `RequestHandler` that automatically measures API
 * request latency and error counts for a `SanityInstance`.
 *
 * Telemetry's own `/intake/*` requests and aborted requests are skipped.
 * No URLs, query strings, or error messages are recorded.
 *
 * @internal
 */
export function createTelemetryRequestHandler(
  instance: SanityInstance,
  defaultUseCdn: boolean,
): RequestHandler {
  return (request, next) => {
    if (!isTelemetryEnabled() || deniedInstances.has(instance)) {
      return next(request)
    }

    const rawTag = extractRawTag(request)
    if (isTelemetryRequest(request, rawTag)) {
      return next(request)
    }

    const start = performance.now()
    const tag = rawTag ?? 'untagged'
    const method = (request.method ?? 'GET').toUpperCase()
    const useCdn = resolveUseCdn(request, defaultUseCdn)

    return next(request).then(
      (result) => {
        recordApiPerformance(instance, {
          tag,
          method,
          useCdn,
          durationMs: performance.now() - start,
          isError: false,
        })
        return result
      },
      (error: unknown) => {
        if (!isAbortError(error, request.signal)) {
          recordApiPerformance(instance, {
            tag,
            method,
            useCdn,
            durationMs: performance.now() - start,
            isError: true,
          })
        }
        throw error
      },
    )
  }
}

/**
 * Attaches passive duration tracking to a promise and returns the **same**
 * promise reference untouched (important for React Suspense promise identity).
 *
 * Each promise instance is timed at most once even if re-thrown across renders.
 * Aborted operations are ignored so component unmounts do not inflate errors.
 *
 * @internal
 */
export function traceOperation<T>(
  instance: SanityInstance,
  hookName: string,
  operation: HookPerformanceOperation,
  promise: Promise<T>,
  signal?: AbortSignal,
): Promise<T> {
  if (!isTelemetryEnabled() || deniedInstances.has(instance) || tracedPromises.has(promise)) {
    return promise
  }

  tracedPromises.add(promise)
  const start = performance.now()

  void promise.then(
    () => {
      recordHookPerformance(instance, {
        hookName,
        operation,
        durationMs: performance.now() - start,
        isError: false,
      })
    },
    (error: unknown) => {
      if (!isAbortError(error, signal)) {
        recordHookPerformance(instance, {
          hookName,
          operation,
          durationMs: performance.now() - start,
          isError: true,
        })
      }
    },
  )

  return promise
}
