import {describe, expect, it} from 'vitest'

import {getTargetDocumentId} from './getTargetDocumentId'
import {getEffectiveDocumentId} from './util'

const PUBLISHED = 'movie-1'
const DRAFT = 'drafts.movie-1'
const VERSION = 'versions.autumn.movie-1'
const CONTENT_VARIANT = 'versions.6jcXGpLSqfVvqzVC.movie-1'

describe('getTargetDocumentId', () => {
  const datasetResource = {projectId: 'proj-1', dataset: 'production'} as const
  const canvasResource = {canvasId: 'canvas-1'} as const
  const mediaLibraryResource = {mediaLibraryId: 'ml-1'} as const

  it('resolves the draft by default', () => {
    expect(getTargetDocumentId({documentId: PUBLISHED})).toBe(DRAFT)
  })

  it("resolves the draft under the 'drafts' perspective", () => {
    expect(getTargetDocumentId({documentId: PUBLISHED, perspective: 'drafts'})).toBe(DRAFT)
  })

  it("resolves the published document under the 'published' perspective", () => {
    expect(getTargetDocumentId({documentId: PUBLISHED, perspective: 'published'})).toBe(PUBLISHED)
  })

  it('resolves the version under a release perspective', () => {
    expect(getTargetDocumentId({documentId: PUBLISHED, perspective: {releaseName: 'autumn'}})).toBe(
      VERSION,
    )
  })

  it('resolves the published document for live edit, which has no draft', () => {
    expect(getTargetDocumentId({documentId: PUBLISHED, liveEdit: true})).toBe(PUBLISHED)
    expect(getTargetDocumentId({documentId: DRAFT, liveEdit: true}, datasetResource)).toBe(
      PUBLISHED,
    )
  })

  it('preserves version and content-variant IDs when perspective is omitted', () => {
    expect(getTargetDocumentId({documentId: VERSION})).toBe(VERSION)
    expect(getTargetDocumentId({documentId: CONTENT_VARIANT})).toBe(CONTENT_VARIANT)
  })

  it('is idempotent when handed an already-specific id with an explicit perspective', () => {
    expect(getTargetDocumentId({documentId: DRAFT})).toBe(DRAFT)
    expect(getTargetDocumentId({documentId: VERSION, perspective: 'published'})).toBe(PUBLISHED)
    expect(getTargetDocumentId({documentId: VERSION, perspective: 'drafts'})).toBe(DRAFT)
    expect(getTargetDocumentId({documentId: DRAFT, perspective: {releaseName: 'autumn'}})).toBe(
      VERSION,
    )
  })

  it('forces published IDs and ignores release perspectives for Canvas resources', () => {
    expect(
      getTargetDocumentId(
        {
          documentId: DRAFT,
          documentType: 'canvasDoc',
          perspective: {releaseName: 'autumn'},
        },
        canvasResource,
      ),
    ).toBe(PUBLISHED)
  })

  it('respects drafted vs liveEdit document types on Media Library resources', () => {
    expect(
      getTargetDocumentId(
        {documentId: 'asset-1', documentType: 'sanity.asset'},
        mediaLibraryResource,
      ),
    ).toBe('drafts.asset-1')

    expect(
      getTargetDocumentId(
        {
          documentId: 'asset-1',
          documentType: 'sanity.asset',
          perspective: {releaseName: 'autumn'},
        },
        mediaLibraryResource,
      ),
    ).toBe('drafts.asset-1')

    expect(
      getTargetDocumentId(
        {documentId: 'drafts.aspect-1', documentType: 'customAspect'},
        mediaLibraryResource,
      ),
    ).toBe('aspect-1')
  })

  it('differs from getEffectiveDocumentId precisely where it has to', () => {
    // The canonical key collapses a draft onto its published id, which is right for
    // storing state and wrong for anything comparing exact ids.
    expect(getEffectiveDocumentId({documentId: DRAFT, documentType: 'movie'})).toBe(PUBLISHED)
    expect(getTargetDocumentId({documentId: DRAFT})).toBe(DRAFT)
  })
})
