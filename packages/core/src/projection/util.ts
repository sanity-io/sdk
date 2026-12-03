import {DocumentId, getPublishedId} from '@sanity/id-utils'

import {hashString} from '../utils/hashString'
import {type ProjectionOptions} from './getProjectionState'

export const PROJECTION_TAG = 'projection'
export const PROJECTION_STATE_CLEAR_DELAY = 1000

export const STABLE_EMPTY_PROJECTION = {
  data: null,
  isPending: false,
}

export function validateProjection(projection: string): string {
  if (!projection.startsWith('{') || !projection.endsWith('}')) {
    throw new Error(
      `Invalid projection format: "${projection}". Projections must be enclosed in curly braces, e.g. "{title, 'author': author.name}"`,
    )
  }
  return projection
}

const projectionKeys = new WeakMap<
  ProjectionOptions,
  {documentId: string; projectionHash: string}
>()

/**
 * Normalizes the document ID and hashes the projection once per options object.
 * The selector runs for every subscriber on every store emit, and `DocumentId` throws and
 * catches an Error for each ID format it rules out, so doing this work on each read is costly.
 */
export function getProjectionKey(options: ProjectionOptions): {
  documentId: string
  projectionHash: string
} {
  let key = projectionKeys.get(options)
  if (!key) {
    key = {
      documentId: getPublishedId(DocumentId(options.documentId)),
      projectionHash: hashString(options.projection),
    }
    projectionKeys.set(options, key)
  }
  return key
}
