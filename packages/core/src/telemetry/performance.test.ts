import {type RequestHandlerOptions} from '@sanity/client'
import {of, throwError} from 'rxjs'
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'

import {createSanityInstance, type SanityInstance} from '../store/createSanityInstance'
import {defineFetcher, defineMutation} from '../store/fetcherStore'
import {isTelemetryEnabled} from './environment'
import {
  createTelemetryRequestHandler,
  drainPerformanceSummaries,
  markPerformanceDenied,
  recordApiPerformance,
  recordHookPerformance,
  traceOperation,
} from './performance'

vi.mock('./environment', () => ({
  isTelemetryEnabled: vi.fn(() => true),
}))

describe('telemetry performance', () => {
  let instance: SanityInstance

  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(isTelemetryEnabled).mockReturnValue(true)
    instance = createSanityInstance({projectId: 'p1', dataset: 'd1'})
  })

  afterEach(() => {
    instance.dispose()
    vi.restoreAllMocks()
  })

  describe('aggregation and draining', () => {
    it('does nothing when telemetry is not enabled', () => {
      vi.mocked(isTelemetryEnabled).mockReturnValue(false)

      recordApiPerformance(instance, {
        tag: 'query',
        method: 'GET',
        useCdn: true,
        durationMs: 42,
        isError: false,
      })
      recordHookPerformance(instance, {
        hookName: 'useQuery',
        operation: 'suspend',
        durationMs: 100,
        isError: false,
      })

      expect(drainPerformanceSummaries(instance)).toEqual({api: [], hooks: []})
    })

    it('aggregates API metrics by tag, method, and CDN flag and resets on drain', () => {
      for (const durationMs of [10, 20, 30, 40, 100]) {
        recordApiPerformance(instance, {
          tag: 'query',
          method: 'get',
          useCdn: true,
          durationMs,
          isError: durationMs === 100,
        })
      }
      recordApiPerformance(instance, {
        tag: 'document.action',
        method: 'POST',
        useCdn: false,
        durationMs: 55.6,
        isError: false,
      })

      const summaries = drainPerformanceSummaries(instance)
      expect(summaries.api).toEqual([
        {
          tag: 'query',
          method: 'GET',
          useCdn: true,
          count: 5,
          errorCount: 1,
          minDurationMs: 10,
          maxDurationMs: 100,
          avgDurationMs: 40,
          p50DurationMs: 30,
          p95DurationMs: 100,
        },
        {
          tag: 'document.action',
          method: 'POST',
          useCdn: false,
          count: 1,
          errorCount: 0,
          minDurationMs: 56,
          maxDurationMs: 56,
          avgDurationMs: 56,
          p50DurationMs: 56,
          p95DurationMs: 56,
        },
      ])

      // Buffer is cleared after draining
      expect(drainPerformanceSummaries(instance)).toEqual({api: [], hooks: []})
    })

    it('aggregates hook metrics by hookName and operation', () => {
      recordHookPerformance(instance, {
        hookName: 'useQuery',
        operation: 'suspend',
        durationMs: 25,
        isError: false,
      })
      recordHookPerformance(instance, {
        hookName: 'useQuery',
        operation: 'suspend',
        durationMs: 75,
        isError: true,
      })
      recordHookPerformance(instance, {
        hookName: 'organizations',
        operation: 'fetch',
        durationMs: 12,
        isError: false,
      })

      const summaries = drainPerformanceSummaries(instance)
      expect(summaries.hooks).toEqual([
        {
          hookName: 'useQuery',
          operation: 'suspend',
          count: 2,
          errorCount: 1,
          minDurationMs: 25,
          maxDurationMs: 75,
          avgDurationMs: 50,
          p50DurationMs: 25,
          p95DurationMs: 75,
        },
        {
          hookName: 'organizations',
          operation: 'fetch',
          count: 1,
          errorCount: 0,
          minDurationMs: 12,
          maxDurationMs: 12,
          avgDurationMs: 12,
          p50DurationMs: 12,
          p95DurationMs: 12,
        },
      ])
    })

    it('bounds memory for high sample counts and distinct buckets', () => {
      for (let i = 1; i <= 250; i++) {
        recordApiPerformance(instance, {
          tag: 'high-volume',
          method: 'GET',
          useCdn: false,
          durationMs: i,
          isError: false,
        })
      }

      for (let i = 0; i < 80; i++) {
        recordApiPerformance(instance, {
          tag: `tag-${i}`,
          method: 'GET',
          useCdn: false,
          durationMs: 10,
          isError: false,
        })
      }

      const {api} = drainPerformanceSummaries(instance)
      expect(api).toHaveLength(64)
      expect(api[0]).toMatchObject({
        tag: 'high-volume',
        count: 250,
        minDurationMs: 1,
        maxDurationMs: 250,
        avgDurationMs: 126,
      })
    })

    it('sanitizes tags and drops buffered data once marked denied', () => {
      recordApiPerformance(instance, {
        tag: 'bad tag/with?chars',
        method: 'GET',
        useCdn: false,
        durationMs: 10,
        isError: false,
      })

      const {api} = drainPerformanceSummaries(instance)
      expect(api[0].tag).toBe('bad_tag_with_chars')

      recordApiPerformance(instance, {
        tag: 'before-deny',
        method: 'GET',
        useCdn: false,
        durationMs: 10,
        isError: false,
      })

      markPerformanceDenied(instance)
      expect(drainPerformanceSummaries(instance)).toEqual({api: [], hooks: []})

      recordApiPerformance(instance, {
        tag: 'after-deny',
        method: 'GET',
        useCdn: false,
        durationMs: 10,
        isError: false,
      })
      expect(drainPerformanceSummaries(instance)).toEqual({api: [], hooks: []})
    })
  })

  describe('createTelemetryRequestHandler', () => {
    it('measures successful API requests and detects CDN from the resolved URL', async () => {
      let now = 100
      vi.spyOn(performance, 'now').mockImplementation(() => now)

      const handler = createTelemetryRequestHandler(instance, false)
      const request = {
        url: 'https://p1.apicdn.sanity.io/v2024-11-12/data/query/d1',
        method: 'GET',
        tag: 'query',
      } as RequestHandlerOptions

      const result = await handler(request, async () => {
        now = 145
        return {result: []}
      })

      expect(result).toEqual({result: []})
      expect(drainPerformanceSummaries(instance).api).toEqual([
        {
          tag: 'query',
          method: 'GET',
          useCdn: true,
          count: 1,
          errorCount: 0,
          minDurationMs: 45,
          maxDurationMs: 45,
          avgDurationMs: 45,
          p50DurationMs: 45,
          p95DurationMs: 45,
        },
      ])
    })

    it('falls back to query.tag and then "untagged" when request.tag is absent', async () => {
      const handler = createTelemetryRequestHandler(instance, false)

      await handler(
        {
          url: 'https://api.sanity.io/v2024-11-12/projects',
          query: {tag: 'sanity.sdk.projects.list'},
        } as RequestHandlerOptions,
        async () => ({}),
      )
      await handler(
        {url: 'https://api.sanity.io/v2024-11-12/projects'} as RequestHandlerOptions,
        async () => ({}),
      )

      const tags = drainPerformanceSummaries(instance).api.map((s) => s.tag)
      expect(tags).toEqual(['sanity.sdk.projects.list', 'untagged'])
    })

    it('records errors and rethrows them', async () => {
      let now = 10
      vi.spyOn(performance, 'now').mockImplementation(() => now)

      const handler = createTelemetryRequestHandler(instance, false)
      const boom = new Error('Server error')

      await expect(
        handler(
          {
            url: 'https://api.sanity.io/v2024-11-12/data/mutate/d1',
            method: 'POST',
            tag: 'document.mutate',
          } as RequestHandlerOptions,
          async () => {
            now = 90
            throw boom
          },
        ),
      ).rejects.toThrow(boom)

      expect(drainPerformanceSummaries(instance).api).toEqual([
        expect.objectContaining({
          tag: 'document.mutate',
          method: 'POST',
          useCdn: false,
          count: 1,
          errorCount: 1,
          avgDurationMs: 80,
        }),
      ])
    })

    it('skips telemetry intake requests and telemetry tags to prevent feedback loops', async () => {
      const handler = createTelemetryRequestHandler(instance, false)

      await handler(
        {
          url: 'https://api.sanity.io/v2024-11-12/intake/batch',
          method: 'POST',
          tag: 'telemetry.batch',
        } as RequestHandlerOptions,
        async () => ({}),
      )
      await handler(
        {
          url: 'https://api.sanity.io/v2024-11-12/intake/telemetry-status',
          method: 'GET',
          tag: 'telemetry-consent.sdk',
        } as RequestHandlerOptions,
        async () => ({status: 'granted'}),
      )
      await handler(
        {
          url: 'https://api.sanity.io/v2024-11-12/custom',
          query: {tag: 'sanity.sdk.telemetry.batch'},
        } as RequestHandlerOptions,
        async () => ({}),
      )

      expect(drainPerformanceSummaries(instance).api).toEqual([])
    })

    it('ignores aborted requests', async () => {
      const handler = createTelemetryRequestHandler(instance, false)
      const controller = new AbortController()
      controller.abort()
      const abortError = Object.assign(new Error('Aborted'), {name: 'AbortError'})

      await expect(
        handler(
          {
            url: 'https://api.sanity.io/v2024-11-12/data/query/d1',
            tag: 'query',
            signal: controller.signal,
          } as RequestHandlerOptions,
          async () => {
            throw abortError
          },
        ),
      ).rejects.toThrow(abortError)

      expect(drainPerformanceSummaries(instance).api).toEqual([])
    })
  })

  describe('traceOperation', () => {
    it('preserves promise identity and deduplicates repeated calls on the same promise', async () => {
      let now = 200
      vi.spyOn(performance, 'now').mockImplementation(() => now)

      let resolvePromise!: (v: string) => void
      const original = new Promise<string>((resolve) => {
        resolvePromise = resolve
      })

      const first = traceOperation(instance, 'useQuery', 'suspend', original)
      const second = traceOperation(instance, 'useQuery', 'suspend', original)

      expect(first).toBe(original)
      expect(second).toBe(original)

      now = 260
      resolvePromise('ok')
      await expect(original).resolves.toBe('ok')

      expect(drainPerformanceSummaries(instance).hooks).toEqual([
        expect.objectContaining({
          hookName: 'useQuery',
          operation: 'suspend',
          count: 1,
          errorCount: 0,
          avgDurationMs: 60,
        }),
      ])
    })

    it('ignores aborted operations and records real errors', async () => {
      const controller = new AbortController()
      controller.abort()
      const aborted = Promise.reject(Object.assign(new Error('Aborted'), {name: 'AbortError'}))
      traceOperation(instance, 'useQuery', 'suspend', aborted, controller.signal)
      await expect(aborted).rejects.toThrow('Aborted')

      const realError = Promise.reject(new Error('Boom'))
      traceOperation(instance, 'useDocument', 'suspend', realError)
      await expect(realError).rejects.toThrow('Boom')

      expect(drainPerformanceSummaries(instance).hooks).toEqual([
        expect.objectContaining({
          hookName: 'useDocument',
          operation: 'suspend',
          count: 1,
          errorCount: 1,
        }),
      ])
    })
  })

  describe('fetcherStore integration', () => {
    it('automatically traces fetcher reads, refetches, suspense, and mutations', async () => {
      let counter = 0
      const widget = defineFetcher<[id: string], {id: string; count: number}>({
        name: 'perfWidget',
        getKey: (_inst, id) => id,
        fetch: () => (id) => of({id, count: ++counter}),
      })

      const updateWidget = defineMutation<{fail?: boolean}, {ok: true}>({
        name: 'updatePerfWidget',
        mutationFn: () => (input) =>
          input.fail ? throwError(() => new Error('nope')) : of({ok: true as const}),
      })

      await widget.resolveState(instance, 'w1')
      await widget.refetch(instance, 'w1')
      await updateWidget(instance, {})
      await expect(updateWidget(instance, {fail: true})).rejects.toThrow('nope')

      const {hooks} = drainPerformanceSummaries(instance)
      expect(hooks).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            hookName: 'perfWidget',
            operation: 'fetch',
            count: 1,
            errorCount: 0,
          }),
          expect.objectContaining({
            hookName: 'perfWidget',
            operation: 'suspend',
            count: 1,
            errorCount: 0,
          }),
          expect.objectContaining({
            hookName: 'perfWidget',
            operation: 'refetch',
            count: 1,
            errorCount: 0,
          }),
          expect.objectContaining({
            hookName: 'updatePerfWidget',
            operation: 'mutation',
            count: 2,
            errorCount: 1,
          }),
        ]),
      )
    })
  })
})
