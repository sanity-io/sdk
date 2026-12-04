import {DocumentId, getPublishedId} from '@sanity/id-utils'

import {hashString} from '../utils/hashString'
import {type ProjectionOptions} from './types'

export const PROJECTION_TAG = 'projection'
export const PROJECTION_STATE_CLEAR_DELAY = 1000

/** Returned for a projection the store has not fetched yet */
export const STABLE_PENDING_PROJECTION = {
  data: null,
  isPending: true,
}

/**
 * A value is settled once it has data, or once a fetch found no document for it
 * (`data: null` with `isPending: false`).
 */
export function isProjectionSettled(value: {data: unknown; isPending: boolean}): boolean {
  return value.data !== null || !value.isPending
}

export function validateProjection(projection: string): string {
  if (!projection.startsWith('{') || !projection.endsWith('}')) {
    throw new Error(
      `Invalid projection format: "${projection}". Projections must be enclosed in curly braces, e.g. "{title, 'author': author.name}"`,
    )
  }
  return projection
}

interface ProjectionKey {
  documentId: string
  projectionHash: string
}

const projectionKeys = new WeakMap<
  ProjectionOptions,
  {rawDocumentId: string; rawProjection: string; key: ProjectionKey}
>()

/**
 * Normalizes the document ID and hashes the projection once per options object.
 * The selector runs for every subscriber on every store emit, and `DocumentId` throws and
 * catches an Error for each ID format it rules out, so doing this work on each read is costly.
 * The raw fields are compared on every call, so an options object changed in place still
 * gets a fresh key.
 */
export function getProjectionKey(options: ProjectionOptions): ProjectionKey {
  const cached = projectionKeys.get(options)
  if (cached?.rawDocumentId === options.documentId && cached.rawProjection === options.projection) {
    return cached.key
  }
  const key = {
    documentId: getPublishedId(DocumentId(options.documentId)),
    projectionHash: hashString(options.projection),
  }
  projectionKeys.set(options, {
    rawDocumentId: options.documentId,
    rawProjection: options.projection,
    key,
  })
  return key
}
