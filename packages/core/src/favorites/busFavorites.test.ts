import {FETCH_TIMEOUT_DEFAULT} from '@sanity/comlink'
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'

import {uninstallTestMessageBus} from '../dashboard/messageBus/__fixtures__/uninstallTestMessageBus'
import {
  installMessageBus,
  type MessageBusHost,
  type MessageBusMessage,
} from '../dashboard/messageBus/bus'
import {type FavoriteDocument, type PayloadOf} from '../dashboard/messageBus/topics'
import {createSanityInstance, type SanityInstance} from '../store/createSanityInstance'
import {getBusFavoriteState, resolveBusFavorite, setBusFavorite} from './busFavorites'
import {type FavoriteDocumentContext} from './favorites'

let host: MessageBusHost
let instance: SanityInstance

beforeEach(() => {
  vi.stubGlobal('__SANITY_APP_ID__', 'app')
  host = installMessageBus({appId: 'dashboard'})
  instance = createSanityInstance({projectId: 'p', dataset: 'd'})
})

afterEach(() => {
  instance.dispose()
  uninstallTestMessageBus()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const context: FavoriteDocumentContext = {
  documentId: 'doc',
  documentType: 'movie',
  resourceId: 'p.d',
  resourceType: 'studio',
}

describe('getBusFavoriteState', () => {
  const favorite: FavoriteDocument = {
    id: 'favorite',
    document: {id: 'doc', type: 'movie', resource: {id: 'p.d', type: 'studio'}},
    application: {
      type: 'studio',
      id: 'v27rvqtlp3lmdvcln6ey3lro',
      workspaceName: 'default',
    },
    createdAt: '2026-10-19T13:28:23Z',
    updatedAt: '2026-10-19T13:28:23Z',
  }
  const favoriteOf = (document: Partial<FavoriteDocument['document']>): FavoriteDocument => ({
    ...favorite,
    document: {...favorite.document, ...document},
  })

  const provideFavorites = (provided: boolean) =>
    host.connections.subscribe((client) =>
      client.emit('applications.capabilities', provided ? {favorites: true} : {}),
    )
  const publish = (documents: FavoriteDocument[]) =>
    host.connections.subscribe((client) => client.emit('favorites.documents', documents))
  const read = (overrides: Partial<FavoriteDocumentContext> = {}) =>
    getBusFavoriteState(instance, {...context, ...overrides}).getCurrent()

  it('is pending until the host publishes its capabilities and favorites', () => {
    expect(read()).toBeUndefined()

    provideFavorites(true)
    expect(read()).toBeUndefined()

    publish([favorite])
    expect(read()).toBe(true)
  })

  it('is not favorited without waiting when the host does not provide favorites', () => {
    provideFavorites(false)
    expect(read()).toBe(false)
  })

  it('notifies subscribers when the host republishes favorites or withdraws the capability', () => {
    provideFavorites(true)
    publish([favorite])
    const onChange = vi.fn()
    getBusFavoriteState(instance, context).subscribe(onChange)

    publish([])
    expect(onChange).toHaveBeenCalledTimes(1)
    expect(read()).toBe(false)

    publish([favorite])
    provideFavorites(false)
    expect(onChange).toHaveBeenCalledTimes(3)
    expect(read()).toBe(false)
  })

  it('emits the status on its observable', () => {
    const values: (boolean | undefined)[] = []
    const subscription = getBusFavoriteState(instance, context).observable.subscribe((value) =>
      values.push(value),
    )

    provideFavorites(true)
    publish([favorite])
    subscription.unsubscribe()

    expect(values).toEqual([undefined, true])
  })

  describe('matching', () => {
    beforeEach(() => provideFavorites(true))

    it.each<Partial<FavoriteDocumentContext>>([
      {documentId: 'other'},
      {documentType: 'author'},
      {resourceId: 'other.dataset'},
      {resourceType: 'media-library'},
      {schemaName: 'other'},
    ])('does not match a favorite that differs in %o', (difference) => {
      publish([favorite])
      expect(read(difference)).toBe(false)
    })

    it('matches a favorite whichever studio it was favorited in', () => {
      const application = {
        type: 'studio',
        id: 'k3n9xq2lp8vbt4mw',
        workspaceName: 'default',
      } as const
      publish([{...favorite, application}])
      expect(read()).toBe(true)
    })

    it('matches a media-library favorite', () => {
      publish([
        {
          ...favorite,
          document: {id: 'doc', type: 'movie', resource: {id: 'library', type: 'media-library'}},
          application: {type: 'installation', id: 'v27rvqtlp3lmdvcln6ey3lro'},
        },
      ])
      expect(read({resourceId: 'library', resourceType: 'media-library'})).toBe(true)
    })

    it('matches a favorite stored under the same schemaName', () => {
      publish([favoriteOf({resource: {...favorite.document.resource, schemaName: 'production'}})])
      expect(read({schemaName: 'production'})).toBe(true)
    })

    it.each([
      {stored: 'doc', read: 'drafts.doc'},
      {stored: 'doc', read: 'versions.rABC.doc'},
      {stored: 'drafts.doc', read: 'doc'},
    ])('matches a favorite stored as $stored when read as $read', ({stored, read: documentId}) => {
      publish([favoriteOf({id: stored})])
      expect(read({documentId})).toBe(true)
    })

    it('degrades a malformed favorite ID to not favorited instead of throwing', () => {
      publish([favoriteOf({id: 'not a document id'})])
      expect(read()).toBe(false)
    })
  })

  it('resolves on the capabilities first, so a host without favorites is not waited on', async () => {
    const pending = resolveBusFavorite(instance)

    provideFavorites(false)

    await expect(pending).resolves.toBeUndefined()
    expect(read()).toBe(false)
  })

  it('is not favorited when the host refuses favorites.documents', async () => {
    provideFavorites(true)
    host.connections.subscribe((client) => client.reject('favorites.documents', 'hidden'))

    await resolveBusFavorite(instance)

    expect(read()).toBe(false)
  })
})

describe('setBusFavorite', () => {
  // Holds the update so a test decides when the host replies.
  const captureUpdates = () => {
    const updates: MessageBusMessage<PayloadOf<'favorites.update'>, void>[] = []
    host.subscribe('favorites.update', (message) => void updates.push(message))
    return updates
  }

  it.each([
    {
      input: {...context, schemaName: 'production', isFavorited: true},
      resource: {id: 'p.d', type: 'studio', schemaName: 'production'},
    },
    {
      input: {
        ...context,
        resourceId: 'library',
        resourceType: 'media-library' as const,
        isFavorited: false,
      },
      resource: {id: 'library', type: 'media-library'},
    },
  ])(
    'emits favorites.update for $resource.type and resolves on the reply',
    async ({input, resource}) => {
      const updates = captureUpdates()

      const pending = setBusFavorite(instance, input)

      expect(updates.map((message) => message.payload)).toStrictEqual([
        {document: {id: 'doc', type: 'movie', resource}, favorited: input.isFavorited},
      ])
      updates[0].reply()
      await expect(pending).resolves.toMatchObject({data: {isFavorited: input.isFavorited}})
    },
  )

  it('rejects right away when no host answers favorites.update', async () => {
    await expect(setBusFavorite(instance, {...context, isFavorited: true})).rejects.toMatchObject({
      code: 'NO_RESPONDER',
    })
  })

  it('rejects when the host refuses the update', async () => {
    host.subscribe('favorites.update', (message) => message.reject('no favorites'))

    await expect(setBusFavorite(instance, {...context, isFavorited: true})).rejects.toThrow(
      'no favorites',
    )
  })

  it('sends an unfavorite made right after a favorite once the host has replied to the favorite', async () => {
    vi.useFakeTimers()
    const updates = captureUpdates()

    const favoriting = setBusFavorite(instance, {...context, isFavorited: true})
    const unfavoriting = setBusFavorite(instance, {...context, isFavorited: false})
    // An update that's only delayed, not queued, would have gone before the first one times out
    await vi.advanceTimersByTimeAsync(FETCH_TIMEOUT_DEFAULT - 1)
    expect(updates.map((message) => message.payload.favorited)).toEqual([true])

    updates[0].reply()
    await vi.waitFor(() =>
      expect(updates.map((message) => message.payload.favorited)).toEqual([true, false]),
    )
    updates[1].reply()
    await Promise.all([favoriting, unfavoriting])
  })

  it('waits as long as the comlink write before timing out', async () => {
    vi.useFakeTimers()
    // A host that accepts the update but never replies.
    captureUpdates()

    const settled = vi.fn()
    const pending = setBusFavorite(instance, {...context, isFavorited: true})
    pending.catch(settled)

    await vi.advanceTimersByTimeAsync(FETCH_TIMEOUT_DEFAULT - 1)
    expect(settled).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(1)
    await expect(pending).rejects.toMatchObject({code: 'TIMEOUT'})
  })
})
