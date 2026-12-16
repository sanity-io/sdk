import {createClient, type SanityClient} from '@sanity/client'

import {getE2EEnv} from './getE2EEnv'
import {withRateLimitBypass} from './rateLimitBypass'

const env = getE2EEnv()

const baseConfig = {
  projectId: env.SANITY_APP_E2E_PROJECT_ID,
  token: env.SDK_E2E_SESSION_TOKEN,
  useCdn: false,
  apiVersion: '2025-06-01',
  apiHost: 'https://api.sanity.work',
  headers: withRateLimitBypass(),
}

const clients: Record<string, SanityClient> = {}

export function getClient(dataset: string = env.SANITY_APP_E2E_DATASET_0): SanityClient {
  if (!clients[dataset]) {
    clients[dataset] = createClient({
      ...baseConfig,
      dataset,
    })
  }

  return clients[dataset]
}

let mediaLibraryClient: SanityClient | null = null

export function getMediaLibraryClient(): SanityClient {
  if (!mediaLibraryClient) {
    mediaLibraryClient = createClient({
      token: env.SDK_E2E_MEDIA_LIBRARY_TOKEN,
      useCdn: false,
      apiVersion: '2025-06-01',
      apiHost: 'https://api.sanity.work',
      headers: withRateLimitBypass(),
      resource: {
        type: 'media-library',
        id: env.SANITY_APP_E2E_MEDIA_LIBRARY_ID,
      },
    })
  }

  return mediaLibraryClient
}

let canvasClient: SanityClient | null = null

export function getCanvasClient(): SanityClient {
  if (!canvasClient) {
    canvasClient = createClient({
      token: env.SDK_E2E_CANVAS_TOKEN,
      useCdn: false,
      apiVersion: '2025-06-01',
      apiHost: 'https://api.sanity.work',
      headers: withRateLimitBypass(),
      resource: {
        type: 'canvas',
        id: env.SANITY_APP_E2E_CANVAS_ID,
      },
    })
  }

  return canvasClient
}
