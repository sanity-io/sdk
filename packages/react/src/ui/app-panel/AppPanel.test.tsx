import {installMessageBus, resetMessageBus} from '@sanity/sdk/_internal'
import {type ComponentProps, Fragment} from 'react'
import {afterEach, beforeEach, describe, expect, it, onTestFinished, vi} from 'vitest'

import {fireEvent, render, screen, viewApplication} from '../../../test/test-utils'
import {getDashboardRootContext, type ViewRootProps} from '../../dashboard/module'
import * as AppPanel from './AppPanel'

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
  metadata: null,
  surface: 'panel',
} satisfies ViewRootProps<'panel'>['view']

function panelRoot({onClose = () => {}, title = 'Inbox'} = {}): ComponentProps<
  typeof RootContext.Provider
>['value'] {
  return {
    signal,
    viewType: 'panel',
    props: {onClose, view: {...VIEW_FIXTURE, title}},
  }
}

describe('AppPanel', () => {
  beforeEach(() => {
    vi.stubGlobal('__SANITY_APP_ID__', 'notes')
    installMessageBus({appId: 'dashboard'})
  })

  afterEach(() => {
    resetMessageBus()
    delete (globalThis as {[MESSAGE_BUS_KEY]?: unknown})[MESSAGE_BUS_KEY]
    vi.unstubAllGlobals()
  })

  it("shows the view's title as the panel heading", () => {
    render(
      <RootContext.Provider value={panelRoot({title: 'Favorites'})}>
        <AppPanel.Root>
          <AppPanel.Header />
          <AppPanel.Body>Trailhead Shell Jacket</AppPanel.Body>
        </AppPanel.Root>
      </RootContext.Provider>,
    )

    expect(screen.getByRole('heading', {level: 2, name: 'Favorites'})).toBeInTheDocument()
    expect(screen.getByText('Trailhead Shell Jacket')).toBeInTheDocument()
  })

  it('calls onClose when Close panel is clicked', () => {
    const onClose = vi.fn()

    render(
      <RootContext.Provider value={panelRoot({onClose})}>
        <AppPanel.Root>
          <AppPanel.Header />
        </AppPanel.Root>
      </RootContext.Provider>,
    )

    fireEvent.click(screen.getByRole('button', {name: 'Close panel'}))
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('shows the Header title instead of the view title', () => {
    render(
      <RootContext.Provider value={panelRoot({title: 'Favorites'})}>
        <AppPanel.Root>
          <AppPanel.Header title="Starred documents" />
        </AppPanel.Root>
      </RootContext.Provider>,
    )

    expect(screen.getByRole('heading', {name: 'Starred documents'})).toBeInTheDocument()
    expect(screen.queryByRole('heading', {name: 'Favorites'})).not.toBeInTheDocument()
  })

  it('shows its own actions beside the close button, named by closeLabel', () => {
    render(
      <RootContext.Provider value={panelRoot()}>
        <AppPanel.Root>
          <AppPanel.Header actions={<AppPanel.Button text="Clear all" />} closeLabel="Stäng" />
        </AppPanel.Root>
      </RootContext.Provider>,
    )

    expect(screen.getByRole('button', {name: 'Clear all'})).toBeInTheDocument()
    expect(screen.getByRole('button', {name: 'Stäng'})).toBeInTheDocument()
  })

  it('hides a hidden Body', () => {
    render(
      <RootContext.Provider value={panelRoot()}>
        <AppPanel.Root>
          <AppPanel.Body hidden>Trailhead Shell Jacket</AppPanel.Body>
          <AppPanel.Body>Drop Desk</AppPanel.Body>
        </AppPanel.Root>
      </RootContext.Provider>,
    )

    expect(screen.getByText('Trailhead Shell Jacket')).not.toBeVisible()
    expect(screen.getByText('Drop Desk')).toBeVisible()
  })

  it('tells the developer to render AppPanel.Root inside SanityApp when no provider is above it', () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    onTestFinished(() => consoleError.mockRestore())

    expect(() =>
      render(
        <RootContext.Provider value={panelRoot()}>
          <AppPanel.Root>
            <AppPanel.Header />
          </AppPanel.Root>
        </RootContext.Provider>,
        {wrapper: Fragment},
      ),
    ).toThrow(
      'AppPanel.Root needs a SanityApp or ResourceProvider above it. Render AppPanel.Root inside SanityApp in your panel component.',
    )
  })

  it('throws when AppPanel.Root renders in a tile view', () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    onTestFinished(() => consoleError.mockRestore())
    const tileRoot = {
      signal,
      viewType: 'tile',
      props: {view: {...VIEW_FIXTURE, metadata: {size: 'large'}, surface: 'tile'}},
    } as const

    expect(() =>
      render(
        <RootContext.Provider value={tileRoot}>
          <AppPanel.Root />
        </RootContext.Provider>,
      ),
    ).toThrow('usePanel must be called inside a panel view, not a tile view')
  })
})
