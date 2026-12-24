import {describe, expect, it} from 'vitest'

import {createSanityInstance} from '../store/createSanityInstance'
import {DEFAULT_HISTORY_LIMIT, resolveDocumentHistoryOptions} from './historyOptions'

const DATASET_RESOURCE = {projectId: 'p1', dataset: 'prod'}

describe('historyOptions', () => {
  describe('resolveDocumentHistoryOptions', () => {
    it('defaults to drafts mode and resolves the instance project and dataset', () => {
      const resolved = resolveDocumentHistoryOptions(createSanityInstance(DATASET_RESOURCE), {
        documentId: 'book-1',
        documentType: 'book',
      })

      expect(resolved).toEqual({
        documentId: 'book-1',
        documentType: 'book',
        perspective: 'drafts',
        resource: {projectId: 'p1', dataset: 'prod'},
        publishedId: 'book-1',
        draftId: 'drafts.book-1',
        targetDocumentIds: ['book-1', 'drafts.book-1'],
        mode: 'drafts',
        limit: DEFAULT_HISTORY_LIMIT,
      })
    })

    it('prefers explicit resource and perspective over instance defaults', () => {
      const resource = {projectId: 'another-project', dataset: 'staging'}
      const resolved = resolveDocumentHistoryOptions(
        createSanityInstance({resource: DATASET_RESOURCE, perspective: {releaseName: 'summer'}}),
        {documentId: 'book-1', documentType: 'book', resource, perspective: 'published'},
      )

      expect(resolved).toMatchObject({
        resource,
        perspective: 'published',
        mode: 'drafts',
        targetDocumentIds: ['book-1', 'drafts.book-1'],
      })
    })

    it('normalizes a drafts.* documentId cleanly', () => {
      const resolved = resolveDocumentHistoryOptions(
        createSanityInstance({resource: DATASET_RESOURCE, perspective: 'drafts'}),
        {
          documentId: 'drafts.book-1',
          documentType: 'book',
          limit: 20,
        },
      )

      expect(resolved.publishedId).toBe('book-1')
      expect(resolved.draftId).toBe('drafts.book-1')
      expect(resolved.targetDocumentIds).toEqual(['book-1', 'drafts.book-1'])
      expect(resolved.mode).toBe('drafts')
      expect(resolved.limit).toBe(20)
    })

    it('unifies published and draft queries even when perspective is published or raw', () => {
      expect(
        resolveDocumentHistoryOptions(
          createSanityInstance({resource: DATASET_RESOURCE, perspective: 'published'}),
          {
            documentId: 'book-1',
            documentType: 'book',
          },
        ),
      ).toMatchObject({
        mode: 'drafts',
        targetDocumentIds: ['book-1', 'drafts.book-1'],
      })

      expect(
        resolveDocumentHistoryOptions(
          createSanityInstance({resource: DATASET_RESOURCE, perspective: 'published'}),
          {
            documentId: 'book-1',
            documentType: 'book',
            perspective: 'published',
          },
        ),
      ).toMatchObject({
        mode: 'drafts',
        targetDocumentIds: ['book-1', 'drafts.book-1'],
      })

      expect(
        resolveDocumentHistoryOptions(
          createSanityInstance({resource: DATASET_RESOURCE, perspective: 'raw'}),
          {
            documentId: 'book-1',
            documentType: 'book',
            perspective: 'raw',
          },
        ),
      ).toMatchObject({
        mode: 'drafts',
        targetDocumentIds: ['book-1', 'drafts.book-1'],
      })
    })

    it('uses liveEdit mode querying only publishedId when liveEdit is true', () => {
      expect(
        resolveDocumentHistoryOptions(
          createSanityInstance({resource: DATASET_RESOURCE, perspective: 'drafts'}),
          {
            documentId: 'book-1',
            documentType: 'book',
            liveEdit: true,
          },
        ),
      ).toMatchObject({
        mode: 'liveEdit',
        targetDocumentIds: ['book-1'],
      })
    })

    it('uses release mode with fallback documents for release perspectives', () => {
      const resolved = resolveDocumentHistoryOptions(
        createSanityInstance({resource: DATASET_RESOURCE, perspective: {releaseName: 'r5WVF9hmL'}}),
        {
          documentId: 'book-1',
          documentType: 'book',
          perspective: {releaseName: 'r5WVF9hmL'},
        },
      )

      expect(resolved).toEqual({
        documentId: 'book-1',
        documentType: 'book',
        resource: {projectId: 'p1', dataset: 'prod'},
        publishedId: 'book-1',
        draftId: 'drafts.book-1',
        versionId: 'versions.r5WVF9hmL.book-1',
        perspective: {releaseName: 'r5WVF9hmL'},
        targetDocumentIds: ['versions.r5WVF9hmL.book-1', 'book-1', 'drafts.book-1'],
        mode: 'release',
        limit: DEFAULT_HISTORY_LIMIT,
      })
    })

    it('isolates standalone versions.* IDs without an explicit perspective or resolved release', () => {
      const resolved = resolveDocumentHistoryOptions(
        createSanityInstance({resource: DATASET_RESOURCE, perspective: 'published'}),
        {
          documentId: 'versions.6jcXGpLSqfVvqzVC.book-1',
          documentType: 'book',
        },
      )

      expect(resolved.mode).toBe('version')
      expect(resolved.perspective).toBe('published')
      expect(resolved.versionId).toBe('versions.6jcXGpLSqfVvqzVC.book-1')
      expect(resolved.targetDocumentIds).toEqual(['versions.6jcXGpLSqfVvqzVC.book-1'])
    })

    it('uses the resolved release perspective over standalone version IDs', () => {
      const resolved = resolveDocumentHistoryOptions(
        createSanityInstance({resource: DATASET_RESOURCE, perspective: {releaseName: 'ambient'}}),
        {
          documentId: 'versions.6jcXGpLSqfVvqzVC.book-1',
          documentType: 'book',
        },
      )

      expect(resolved.mode).toBe('release')
      expect(resolved.perspective).toEqual({releaseName: 'ambient'})
      expect(resolved.versionId).toBe('versions.ambient.book-1')
      expect(resolved.targetDocumentIds).toEqual([
        'versions.ambient.book-1',
        'book-1',
        'drafts.book-1',
      ])
    })

    it('honors explicit perspective overrides even when documentId is a version ID', () => {
      expect(
        resolveDocumentHistoryOptions(
          createSanityInstance({resource: DATASET_RESOURCE, perspective: 'published'}),
          {
            documentId: 'versions.r1.book-1',
            documentType: 'book',
            perspective: 'published',
          },
        ),
      ).toMatchObject({
        mode: 'drafts',
        targetDocumentIds: ['book-1', 'drafts.book-1'],
      })

      expect(
        resolveDocumentHistoryOptions(
          createSanityInstance({resource: DATASET_RESOURCE, perspective: 'drafts'}),
          {
            documentId: 'versions.r1.book-1',
            documentType: 'book',
            perspective: 'drafts',
          },
        ),
      ).toMatchObject({
        mode: 'drafts',
        targetDocumentIds: ['book-1', 'drafts.book-1'],
      })

      expect(
        resolveDocumentHistoryOptions(
          createSanityInstance({resource: DATASET_RESOURCE, perspective: {releaseName: 'r2'}}),
          {
            documentId: 'versions.r1.book-1',
            documentType: 'book',
            perspective: {releaseName: 'r2'},
          },
        ),
      ).toMatchObject({
        mode: 'release',
        perspective: {releaseName: 'r2'},
        versionId: 'versions.r2.book-1',
        targetDocumentIds: ['versions.r2.book-1', 'book-1', 'drafts.book-1'],
      })
    })

    it('uses the resolved release perspective when the handle omits perspective', () => {
      const resolved = resolveDocumentHistoryOptions(
        createSanityInstance({resource: DATASET_RESOURCE, perspective: {releaseName: 'summer'}}),
        {
          documentId: 'book-1',
          documentType: 'book',
        },
      )

      expect(resolved.mode).toBe('release')
      expect(resolved.perspective).toEqual({releaseName: 'summer'})
    })

    it('forces liveEdit mode for Canvas resources and drops release perspectives', () => {
      const resolved = resolveDocumentHistoryOptions(
        createSanityInstance({resource: {canvasId: 'canvas-1'}, perspective: {releaseName: 'r1'}}),
        {
          documentId: 'doc-1',
          documentType: 'canvas.document',
          perspective: {releaseName: 'r1'},
        },
      )

      expect(resolved.mode).toBe('liveEdit')
      expect(resolved.targetDocumentIds).toEqual(['doc-1'])
    })

    it('uses liveEdit mode for non-asset Media Library types and drafts mode for sanity.asset', () => {
      expect(
        resolveDocumentHistoryOptions(
          createSanityInstance({resource: {mediaLibraryId: 'ml-1'}, perspective: 'drafts'}),
          {
            documentId: 'aspect-1',
            documentType: 'sanity.asset.aspect',
          },
        ),
      ).toMatchObject({
        mode: 'liveEdit',
        targetDocumentIds: ['aspect-1'],
      })

      expect(
        resolveDocumentHistoryOptions(
          createSanityInstance({
            resource: {mediaLibraryId: 'ml-1'},
            perspective: {releaseName: 'r1'},
          }),
          {
            documentId: 'asset-1',
            documentType: 'sanity.asset',
            perspective: {releaseName: 'r1'},
          },
        ),
      ).toMatchObject({
        mode: 'drafts',
        targetDocumentIds: ['asset-1', 'drafts.asset-1'],
      })
    })
  })
})
