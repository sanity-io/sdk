import {describe, expect, it, onTestFinished, vi} from 'vitest'

import {pageVisibilityHost} from './pageVisibility'

describe('pageVisibilityHost', () => {
  it('is idle while the page is hidden, and reports each change', () => {
    const page = Object.assign(new EventTarget(), {hidden: false})
    vi.stubGlobal('document', page)
    onTestFinished(() => void vi.unstubAllGlobals())
    const changes: boolean[] = []
    const subscription = pageVisibilityHost.idleChanges.subscribe((idle) => changes.push(idle))
    onTestFinished(() => subscription.unsubscribe())

    expect(pageVisibilityHost.isIdle()).toBe(false)
    page.hidden = true
    page.dispatchEvent(new Event('visibilitychange'))
    // A repeated event without a change is not a change.
    page.dispatchEvent(new Event('visibilitychange'))
    expect(pageVisibilityHost.isIdle()).toBe(true)
    page.hidden = false
    page.dispatchEvent(new Event('visibilitychange'))

    expect(changes).toEqual([true, false])
  })

  it('is never idle outside a browser', () => {
    const changes: boolean[] = []
    pageVisibilityHost.idleChanges.subscribe((idle) => changes.push(idle)).unsubscribe()

    expect(pageVisibilityHost.isIdle()).toBe(false)
    expect(changes).toEqual([])
  })
})
