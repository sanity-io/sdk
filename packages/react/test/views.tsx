import {installMessageBus, resetMessageBus} from '@sanity/sdk/_internal'
import {type ComponentProps, type ReactElement} from 'react'
import {onTestFinished, vi} from 'vitest'

import {getDashboardRootContext} from '../src/dashboard/module'
import {render, viewApplication} from './test-utils'

const RootContext: ReturnType<typeof getDashboardRootContext> = getDashboardRootContext()
const MESSAGE_BUS_KEY = Symbol.for('sanity.os.bus')
const signal = new AbortController().signal

type Root = NonNullable<ComponentProps<typeof RootContext.Provider>['value']>

function view(title: string) {
  return {
    application: viewApplication,
    id: 'notes-inbox',
    entry: 'https://notes--apps--organization-1.sanity.run',
    moduleId: 'views/inbox',
    name: 'inbox',
    title,
    version: '2',
  }
}

export function panelRoot({onClose = () => {}, title = 'Inbox'} = {}): Root {
  return {
    signal,
    viewType: 'panel',
    props: {onClose, view: {...view(title), metadata: null, surface: 'panel'}},
  }
}

export function tileRoot({
  size = 'large',
  title = 'Inbox',
}: {size?: 'small' | 'large' | 'banner'; title?: string} = {}): Root {
  return {
    signal,
    viewType: 'tile',
    props: {view: {...view(title), metadata: {size}, surface: 'tile'}},
  }
}

export function renderInView(ui: ReactElement, root: Root): ReturnType<typeof render> {
  vi.stubGlobal('__SANITY_APP_ID__', 'notes')
  installMessageBus({appId: 'dashboard'})
  onTestFinished(() => {
    resetMessageBus()
    delete (globalThis as {[MESSAGE_BUS_KEY]?: unknown})[MESSAGE_BUS_KEY]
    vi.unstubAllGlobals()
  })

  return render(<RootContext.Provider value={root}>{ui}</RootContext.Provider>)
}
