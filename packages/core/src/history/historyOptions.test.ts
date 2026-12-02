import {afterEach, describe, expect, it} from 'vitest'

import {createSanityInstance, type SanityInstance} from '../store/createSanityInstance'
import {
  DEFAULT_HISTORY_LIMIT,
  resolveDocumentHistoryRequest,
  resolveHistoryResource,
} from './historyOptions'

describe('historyOptions', () => {
  const instances: SanityInstance[] = []
  const makeInstance = (config: Parameters<typeof createSanityInstance>[0]) => {
    const instance = createSanityInstance(config)
    instances.push(instance)
    return instance
  }

  afterEach(() => {
    for (const instance of instances.splice(0)) {
      instance.dispose()
    }
  })

  describe('resolveHistoryResource', () => {
    it('prefers explicit resource over projectId/dataset and instance config', () => {
      const instance = makeInstance({projectId: 'inst-proj', dataset: 'inst-ds'})
      expect(
        resolveHistoryResource(instance, {
          resource: {projectId: 'exp-proj', dataset: 'exp-ds'},
          projectId: 'other-proj',
          dataset: 'other-ds',
        }),
      ).toEqual({projectId: 'exp-proj', dataset: 'exp-ds'})
    })

    it('falls back to explicit projectId/dataset, then instance resource, then instance config', () => {
      const inst1 = makeInstance({projectId: 'inst-proj', dataset: 'inst-ds'})
      expect(resolveHistoryResource(inst1, {projectId: 'p2', dataset: 'd2'})).toEqual({
        projectId: 'p2',
        dataset: 'd2',
      })
      expect(resolveHistoryResource(inst1)).toEqual({projectId: 'inst-proj', dataset: 'inst-ds'})

      const inst2 = makeInstance({resource: {canvasId: 'canvas-1'}})
      expect(resolveHistoryResource(inst2)).toEqual({canvasId: 'canvas-1'})
    })

    it('throws when no resource or projectId/dataset is configured', () => {
      const instance = makeInstance({})
      expect(() => resolveHistoryResource(instance)).toThrow(
        'This API requires a project ID and dataset configured.',
      )
    })
  })

  describe('resolveDocumentHistoryRequest', () => {
    it('defaults to drafts mode querying both published and draft variants', () => {
      const instance = makeInstance({projectId: 'p1', dataset: 'prod'})
      const resolved = resolveDocumentHistoryRequest(instance, {
        documentId: 'book-1',
        documentType: 'book',
      })

      expect(resolved).toEqual({
        resource: {projectId: 'p1', dataset: 'prod'},
        publishedId: 'book-1',
        draftId: 'drafts.book-1',
        variantIds: ['book-1', 'drafts.book-1'],
        mode: 'drafts',
        limit: DEFAULT_HISTORY_LIMIT,
      })
    })

    it('normalizes a drafts.* documentId cleanly', () => {
      const instance = makeInstance({projectId: 'p1', dataset: 'prod'})
      const resolved = resolveDocumentHistoryRequest(instance, {
        documentId: 'drafts.book-1',
        documentType: 'book',
        limit: 20,
      })

      expect(resolved.publishedId).toBe('book-1')
      expect(resolved.draftId).toBe('drafts.book-1')
      expect(resolved.variantIds).toEqual(['book-1', 'drafts.book-1'])
      expect(resolved.mode).toBe('drafts')
      expect(resolved.limit).toBe(20)
    })

    it('uses published mode when perspective is published or liveEdit is true', () => {
      const instance = makeInstance({projectId: 'p1', dataset: 'prod'})

      expect(
        resolveDocumentHistoryRequest(instance, {
          documentId: 'book-1',
          documentType: 'book',
          perspective: 'published',
        }),
      ).toMatchObject({
        mode: 'published',
        variantIds: ['book-1'],
      })

      expect(
        resolveDocumentHistoryRequest(instance, {
          documentId: 'book-1',
          documentType: 'book',
          liveEdit: true,
        }),
      ).toMatchObject({
        mode: 'published',
        variantIds: ['book-1'],
      })
    })

    it('uses release mode with fallback variants for release perspectives', () => {
      const instance = makeInstance({projectId: 'p1', dataset: 'prod'})
      const resolved = resolveDocumentHistoryRequest(instance, {
        documentId: 'book-1',
        documentType: 'book',
        perspective: {releaseName: 'r5WVF9hmL'},
      })

      expect(resolved).toEqual({
        resource: {projectId: 'p1', dataset: 'prod'},
        publishedId: 'book-1',
        draftId: 'drafts.book-1',
        versionId: 'versions.r5WVF9hmL.book-1',
        releaseName: 'r5WVF9hmL',
        variantIds: ['versions.r5WVF9hmL.book-1', 'book-1', 'drafts.book-1'],
        mode: 'release',
        limit: DEFAULT_HISTORY_LIMIT,
      })
    })

    it('infers release mode when documentId is already a version ID', () => {
      const instance = makeInstance({projectId: 'p1', dataset: 'prod'})
      const resolved = resolveDocumentHistoryRequest(instance, {
        documentId: 'versions.r5WVF9hmL.book-1',
        documentType: 'book',
      })

      expect(resolved.mode).toBe('release')
      expect(resolved.releaseName).toBe('r5WVF9hmL')
      expect(resolved.versionId).toBe('versions.r5WVF9hmL.book-1')
      expect(resolved.variantIds).toEqual(['versions.r5WVF9hmL.book-1', 'book-1', 'drafts.book-1'])
    })

    it('inherits instance perspective when handle omits perspective', () => {
      const instance = makeInstance({
        projectId: 'p1',
        dataset: 'prod',
        perspective: {releaseName: 'summer'},
      })
      const resolved = resolveDocumentHistoryRequest(instance, {
        documentId: 'book-1',
        documentType: 'book',
      })

      expect(resolved.mode).toBe('release')
      expect(resolved.releaseName).toBe('summer')
    })

    it('forces published mode for Canvas resources and drops release perspectives', () => {
      const instance = makeInstance({resource: {canvasId: 'canvas-1'}})
      const resolved = resolveDocumentHistoryRequest(instance, {
        documentId: 'doc-1',
        documentType: 'canvas.document',
        perspective: {releaseName: 'r1'},
      })

      expect(resolved.mode).toBe('published')
      expect(resolved.variantIds).toEqual(['doc-1'])
    })
  })
})
