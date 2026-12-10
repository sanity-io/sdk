import {installMessageBus, resetMessageBus} from '@sanity/sdk/_internal'
import {type TileView, type View} from '@sanity/sdk/dashboard'
import {type ComponentProps} from 'react'
import {afterEach, beforeEach, describe, expect, it, onTestFinished, vi} from 'vitest'

import {render, screen, viewApplication} from '../../../test/test-utils'
import {getDashboardRootContext} from '../../dashboard/module'
import * as AppTile from './AppTile'

const MESSAGE_BUS_KEY = Symbol.for('sanity.os.bus')
const RootContext = getDashboardRootContext()
const signal = new AbortController().signal
const VIEW_FIXTURE = {
  application: viewApplication,
  id: 'notes-inbox',
  entry: 'https://notes--apps--organization-1.sanity.run',
  moduleId: 'views/inbox',
  name: 'inbox',
  title: 'Inbox',
  version: '2',
} satisfies Omit<View, 'metadata' | 'surface'>

function tileRoot({
  size = 'large',
  title = 'Inbox',
}: {
  size?: TileView['metadata']['size']
  title?: string
} = {}): ComponentProps<typeof RootContext.Provider>['value'] {
  return {
    signal,
    viewType: 'tile',
    props: {view: {...VIEW_FIXTURE, title, metadata: {size}, surface: 'tile'}},
  }
}

describe('AppTile', () => {
  beforeEach(() => {
    vi.stubGlobal('__SANITY_APP_ID__', 'notes')
    installMessageBus({appId: 'dashboard'})
  })

  afterEach(() => {
    resetMessageBus()
    delete (globalThis as {[MESSAGE_BUS_KEY]?: unknown})[MESSAGE_BUS_KEY]
    vi.unstubAllGlobals()
  })

  it("shows the view's title as a level 3 heading", () => {
    render(
      <RootContext.Provider value={tileRoot({title: 'Recent apps'})}>
        <AppTile.Root>
          <AppTile.Header />
          <AppTile.Body>Drop Desk</AppTile.Body>
        </AppTile.Root>
      </RootContext.Provider>,
    )

    expect(screen.getByRole('heading', {level: 3, name: 'Recent apps'})).toBeInTheDocument()
    expect(screen.getByText('Drop Desk')).toBeInTheDocument()
  })

  it("sets data-size to the tile's size", () => {
    render(
      <RootContext.Provider value={tileRoot({size: 'small'})}>
        <AppTile.Root data-testid="tile" />
      </RootContext.Provider>,
    )

    expect(screen.getByTestId('tile')).toHaveAttribute('data-size', 'small')
  })

  it('throws when AppTile.Root renders in a panel view', () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    onTestFinished(() => consoleError.mockRestore())
    const panelRoot = {
      signal,
      viewType: 'panel',
      props: {onClose: () => {}, view: {...VIEW_FIXTURE, metadata: null, surface: 'panel'}},
    } as const

    expect(() =>
      render(
        <RootContext.Provider value={panelRoot}>
          <AppTile.Root />
        </RootContext.Provider>,
      ),
    ).toThrow('useTile must be called inside a tile view, not a panel view')
  })
})
