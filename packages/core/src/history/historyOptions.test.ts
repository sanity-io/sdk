import {afterEach, describe, expect, it} from 'vitest'

import {createSanityInstance, type SanityInstance} from '../store/createSanityInstance'
import {
  DEFAULT_HISTORY_LIMIT,
  getDocumentHistoryOptionsKey,
  getHistoryResourceKey,
  parseDocumentHistoryOptionsKey,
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
    it('defaults to drafts mode querying both published and draft documents', () => {
      const instance = makeInstance({projectId: 'p1', dataset: 'prod'})
      const resolved = resolveDocumentHistoryRequest(instance, {
        documentId: 'book-1',
        documentType: 'book',
      })

      expect(resolved).toEqual({
        resource: {projectId: 'p1', dataset: 'prod'},
        publishedId: 'book-1',
        draftId: 'drafts.book-1',
        targetDocumentIds: ['book-1', 'drafts.book-1'],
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
      expect(resolved.targetDocumentIds).toEqual(['book-1', 'drafts.book-1'])
      expect(resolved.mode).toBe('drafts')
      expect(resolved.limit).toBe(20)
    })

    it('unifies published and draft queries even when perspective is published or raw', () => {
      const instance = makeInstance({
        projectId: 'p1',
        dataset: 'prod',
        perspective: 'published',
      })

      expect(
        resolveDocumentHistoryRequest(instance, {
          documentId: 'book-1',
          documentType: 'book',
        }),
      ).toMatchObject({
        mode: 'drafts',
        targetDocumentIds: ['book-1', 'drafts.book-1'],
      })

      expect(
        resolveDocumentHistoryRequest(instance, {
          documentId: 'book-1',
          documentType: 'book',
          perspective: 'published',
        }),
      ).toMatchObject({
        mode: 'drafts',
        targetDocumentIds: ['book-1', 'drafts.book-1'],
      })

      expect(
        resolveDocumentHistoryRequest(instance, {
          documentId: 'book-1',
          documentType: 'book',
          perspective: 'raw',
        }),
      ).toMatchObject({
        mode: 'drafts',
        targetDocumentIds: ['book-1', 'drafts.book-1'],
      })
    })

    it('uses liveEdit mode querying only publishedId when liveEdit is true', () => {
      const instance = makeInstance({projectId: 'p1', dataset: 'prod'})

      expect(
        resolveDocumentHistoryRequest(instance, {
          documentId: 'book-1',
          documentType: 'book',
          liveEdit: true,
        }),
      ).toMatchObject({
        mode: 'liveEdit',
        targetDocumentIds: ['book-1'],
      })
    })

    it('uses release mode with fallback documents for release perspectives', () => {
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
        targetDocumentIds: ['versions.r5WVF9hmL.book-1', 'book-1', 'drafts.book-1'],
        mode: 'release',
        limit: DEFAULT_HISTORY_LIMIT,
      })
    })

    it('isolates standalone versions.* IDs when perspective and ambient release are omitted', () => {
      const instance = makeInstance({
        projectId: 'p1',
        dataset: 'prod',
        perspective: 'published',
      })
      const resolved = resolveDocumentHistoryRequest(instance, {
        documentId: 'versions.6jcXGpLSqfVvqzVC.book-1',
        documentType: 'book',
      })

      expect(resolved.mode).toBe('version')
      expect(resolved.releaseName).toBeUndefined()
      expect(resolved.versionId).toBe('versions.6jcXGpLSqfVvqzVC.book-1')
      expect(resolved.targetDocumentIds).toEqual(['versions.6jcXGpLSqfVvqzVC.book-1'])
    })

    it('uses ambient release perspective over standalone version IDs when instance has a release perspective', () => {
      const instance = makeInstance({
        projectId: 'p1',
        dataset: 'prod',
        perspective: {releaseName: 'ambient'},
      })
      const resolved = resolveDocumentHistoryRequest(instance, {
        documentId: 'versions.6jcXGpLSqfVvqzVC.book-1',
        documentType: 'book',
      })

      expect(resolved.mode).toBe('release')
      expect(resolved.releaseName).toBe('ambient')
      expect(resolved.versionId).toBe('versions.ambient.book-1')
      expect(resolved.targetDocumentIds).toEqual([
        'versions.ambient.book-1',
        'book-1',
        'drafts.book-1',
      ])
    })

    it('honors explicit perspective overrides even when documentId is a version ID', () => {
      const instance = makeInstance({projectId: 'p1', dataset: 'prod'})

      expect(
        resolveDocumentHistoryRequest(instance, {
          documentId: 'versions.r1.book-1',
          documentType: 'book',
          perspective: 'published',
        }),
      ).toMatchObject({
        mode: 'drafts',
        targetDocumentIds: ['book-1', 'drafts.book-1'],
      })

      expect(
        resolveDocumentHistoryRequest(instance, {
          documentId: 'versions.r1.book-1',
          documentType: 'book',
          perspective: 'drafts',
        }),
      ).toMatchObject({
        mode: 'drafts',
        targetDocumentIds: ['book-1', 'drafts.book-1'],
      })

      expect(
        resolveDocumentHistoryRequest(instance, {
          documentId: 'versions.r1.book-1',
          documentType: 'book',
          perspective: {releaseName: 'r2'},
        }),
      ).toMatchObject({
        mode: 'release',
        releaseName: 'r2',
        versionId: 'versions.r2.book-1',
        targetDocumentIds: ['versions.r2.book-1', 'book-1', 'drafts.book-1'],
      })
    })

    it('inherits instance release perspective when handle omits perspective', () => {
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

    it('forces liveEdit mode for Canvas resources and drops release perspectives', () => {
      const instance = makeInstance({resource: {canvasId: 'canvas-1'}})
      const resolved = resolveDocumentHistoryRequest(instance, {
        documentId: 'doc-1',
        documentType: 'canvas.document',
        perspective: {releaseName: 'r1'},
      })

      expect(resolved.mode).toBe('liveEdit')
      expect(resolved.targetDocumentIds).toEqual(['doc-1'])
    })

    it('uses liveEdit mode for non-asset Media Library types and drafts mode for sanity.asset', () => {
      const instance = makeInstance({resource: {mediaLibraryId: 'ml-1'}})

      expect(
        resolveDocumentHistoryRequest(instance, {
          documentId: 'aspect-1',
          documentType: 'sanity.asset.aspect',
        }),
      ).toMatchObject({
        mode: 'liveEdit',
        targetDocumentIds: ['aspect-1'],
      })

      expect(
        resolveDocumentHistoryRequest(instance, {
          documentId: 'asset-1',
          documentType: 'sanity.asset',
          perspective: {releaseName: 'r1'},
        }),
      ).toMatchObject({
        mode: 'drafts',
        targetDocumentIds: ['asset-1', 'drafts.asset-1'],
      })
    })
  })

  describe('getHistoryResourceKey', () => {
    it('builds deterministic keys for dataset, media library, and canvas resources', () => {
      expect(getHistoryResourceKey({projectId: 'p1', dataset: 'prod'})).toBe('dataset:p1:prod')
      expect(getHistoryResourceKey({mediaLibraryId: 'ml-1'})).toBe('media-library:ml-1')
      expect(getHistoryResourceKey({canvasId: 'canvas-1'})).toBe('canvas:canvas-1')
    })
  })

  describe('getDocumentHistoryOptionsKey / parseDocumentHistoryOptionsKey', () => {
    it('round-trips DocumentHistoryOptions deterministically regardless of property order', () => {
      const keyA = getDocumentHistoryOptionsKey({
        documentId: 'book-1',
        documentType: 'book',
        perspective: {releaseName: 'r5WVF9hmL'},
        limit: 20,
      })
      const keyB = getDocumentHistoryOptionsKey({
        limit: 20,
        perspective: {releaseName: 'r5WVF9hmL'},
        documentType: 'book',
        documentId: 'book-1',
      })

      expect(keyA).toBe(keyB)
      expect(parseDocumentHistoryOptionsKey(keyA)).toEqual({
        documentId: 'book-1',
        documentType: 'book',
        perspective: {releaseName: 'r5WVF9hmL'},
        limit: 20,
      })
    })

    it('normalizes explicit non-release perspectives to the same key while keeping undefined and release perspectives distinct', () => {
      const base = {documentId: 'book-1', documentType: 'book'}
      const keyUndefined = getDocumentHistoryOptionsKey(base)
      const keyDrafts = getDocumentHistoryOptionsKey({...base, perspective: 'drafts'})
      const keyPublished = getDocumentHistoryOptionsKey({...base, perspective: 'published'})
      const keyRelease = getDocumentHistoryOptionsKey({
        ...base,
        perspective: {releaseName: 'r5WVF9hmL'},
      })
      const keyReleaseWithExcluded = getDocumentHistoryOptionsKey({
        ...base,
        perspective: {releaseName: 'r5WVF9hmL', excludedPerspectives: ['other']},
      })

      expect(keyPublished).toBe(keyDrafts)
      expect(keyDrafts).not.toBe(keyUndefined)
      expect(parseDocumentHistoryOptionsKey(keyPublished)).toEqual({
        documentId: 'book-1',
        documentType: 'book',
        perspective: 'drafts',
      })
      expect(keyRelease).not.toBe(keyUndefined)
      expect(keyRelease).not.toBe(keyDrafts)
      expect(keyReleaseWithExcluded).not.toBe(keyRelease)
      expect(parseDocumentHistoryOptionsKey(keyReleaseWithExcluded)).toEqual({
        documentId: 'book-1',
        documentType: 'book',
        perspective: {releaseName: 'r5WVF9hmL', excludedPerspectives: ['other']},
      })
    })
  })
})
