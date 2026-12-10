import {type TileView, type View} from '@sanity/sdk/dashboard'
import {List} from '@sanity/ui'
import {type Decorator, type Meta, type StoryObj} from '@storybook/react-vite'

import {getDashboardRootContext} from '../../dashboard/module'
import * as AppTile from './AppTile'

type Size = TileView['metadata']['size']

const CELL: Record<Size, {height: number; width: number}> = {
  small: {height: 200, width: 360},
  large: {height: 360, width: 736},
  banner: {height: 120, width: 736},
}

const RootContext = getDashboardRootContext()
const VIEW_FIXTURE = {
  application: {
    id: 'v27rvqtlp3lmdvcln6ey3lro',
    type: 'coreApp',
    name: 'notes',
    title: 'Notes',
    reference: 'oSyH1iET5/notes',
    icon: null,
    slug: 'notes',
    organizationId: 'oSyH1iET5',
    isSingleton: false,
    visibility: 'default',
    externalUrl: null,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    isLocal: false,
  },
  id: 'notes-recent',
  entry: 'https://notes--apps--oSyH1iET5.sanity.run',
  moduleId: 'views/recent',
  name: 'recent',
  title: 'Recent apps',
  version: '2',
} satisfies Omit<View, 'metadata' | 'surface'>

const APPS = [
  'Drop Desk',
  'Athlete Desk',
  'Fernway Catalogue',
  'Trail Journal',
  'Gear Reviews',
  'Store Locator',
  'Size Guide',
  'Returns Desk',
]

function Apps() {
  return (
    <List>
      {APPS.map((title) => (
        <List.Item key={title}>
          <List.ItemButton text={title} />
        </List.Item>
      ))}
    </List>
  )
}

function inCell(size: Size): Decorator {
  return (Story) => (
    <RootContext.Provider
      value={{
        signal: new AbortController().signal,
        viewType: 'tile',
        props: {view: {...VIEW_FIXTURE, metadata: {size}, surface: 'tile'}},
      }}
    >
      <div style={{...CELL[size], maxWidth: '100%', padding: 16}}>
        <Story />
      </div>
    </RootContext.Provider>
  )
}

const meta: Meta<typeof AppTile.Root> = {
  title: 'Components/AppTile',
  component: AppTile.Root,
}

export default meta
type Story = StoryObj<typeof meta>

const render: Story['render'] = (args) => (
  <AppTile.Root {...args}>
    <AppTile.Header />
    <AppTile.Body paddingTop={0}>
      <Apps />
    </AppTile.Body>
  </AppTile.Root>
)

export const Large: Story = {decorators: [inCell('large')], render}

export const Small: Story = {decorators: [inCell('small')], render}

export const Banner: Story = {
  decorators: [inCell('banner')],
  render: (args) => (
    <AppTile.Root {...args}>
      <AppTile.Header title="Welcome to Fernway's Dashboard" />
    </AppTile.Root>
  ),
}
