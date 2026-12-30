import {firstValueFrom} from 'rxjs'
import {describe, expect, it, onTestFinished, vi} from 'vitest'

import {createOAuthBrowserStorage} from './browserStorage'
import {type OAuthSessionStorage} from './types'

let channelCount = 0
const nextChannel = () => `__oauth_shared_storage_test_${++channelCount}`

function createMemoryStorage(): OAuthSessionStorage {
  const items = new Map<string, string>()
  return {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => void items.set(key, value),
    removeItem: (key) => void items.delete(key),
  }
}

const runTask = <T>(_name: string, task: () => Promise<T>) => task()

describe('createOAuthBrowserStorage', () => {
  it('is not available without an exclusive lock', () => {
    // Node has no `localStorage` unless started with `--localstorage-file`.
    expect(createOAuthBrowserStorage({channelName: nextChannel()})).toBeUndefined()
  })

  it('tells the other tabs which key changed, and not itself', async () => {
    const channelName = nextChannel()
    const storage = createMemoryStorage()
    const thisTab = createOAuthBrowserStorage({channelName, storage, withLock: runTask})!
    const otherTab = createOAuthBrowserStorage({channelName, storage, withLock: runTask})!
    const ownChanges: string[] = []
    thisTab.changes.subscribe((key) => ownChanges.push(key))

    const otherTabHears = firstValueFrom(otherTab.changes)
    thisTab.setItem('pair', 'value')

    await expect(otherTabHears).resolves.toBe('pair')
    expect(otherTab.getItem('pair')).toBe('value')

    const removal = firstValueFrom(otherTab.changes)
    thisTab.removeItem('pair')
    await expect(removal).resolves.toBe('pair')
    expect(ownChanges).toEqual([])
    thisTab.close()
    otherTab.close()
  })

  it('stops announcing and completes its changes once closed', () => {
    const postMessage = vi.spyOn(BroadcastChannel.prototype, 'postMessage')
    onTestFinished(() => postMessage.mockRestore())
    const storage = createMemoryStorage()
    const tab = createOAuthBrowserStorage({channelName: nextChannel(), storage, withLock: runTask})!
    let completed = false
    tab.changes.subscribe({complete: () => (completed = true)})
    tab.setItem('pair', 'before')
    expect(postMessage).toHaveBeenCalledTimes(1)

    tab.close()
    tab.setItem('pair', 'after')

    expect(completed).toBe(true)
    // The write still lands in storage; it is just not announced.
    expect(storage.getItem('pair')).toBe('after')
    expect(postMessage).toHaveBeenCalledTimes(1)
  })

  it("hears a change from the window's storage event, for its own storage only", () => {
    const page = new EventTarget()
    vi.stubGlobal('window', page)
    onTestFinished(() => void vi.unstubAllGlobals())
    const storage = createMemoryStorage()
    const tab = createOAuthBrowserStorage({channelName: nextChannel(), storage, withLock: runTask})!
    const heard: string[] = []
    tab.changes.subscribe((key) => heard.push(key))
    const storageEvent = (storageArea: OAuthSessionStorage, key: string | null) =>
      Object.assign(new Event('storage'), {storageArea, key})

    page.dispatchEvent(storageEvent(storage, 'pair'))
    page.dispatchEvent(storageEvent(createMemoryStorage(), 'other-storage'))
    // `localStorage.clear()`: no key to report.
    page.dispatchEvent(storageEvent(storage, null))
    tab.close()
    page.dispatchEvent(storageEvent(storage, 'after-close'))

    expect(heard).toEqual(['pair'])
  })
})
