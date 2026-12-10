import {CopyIcon} from '@sanity/icons/Copy'
import {WarningOutlineIcon} from '@sanity/icons/WarningOutline'
import {type View} from '@sanity/sdk/dashboard'
import {List} from '@sanity/ui'
import {type Meta, type StoryObj} from '@storybook/react-vite'

import {getDashboardRootContext} from '../../dashboard/module'
import * as AppPanel from './AppPanel'

const DOCUMENTS = [
  'Trailhead Shell Jacket',
  'Ridgeline Down Vest',
  'Summit Merino Base Layer',
  'Canopy Rain Poncho',
  'Basecamp Fleece Hoodie',
  'Switchback Trail Pants',
  'Alpenglow Insulated Parka',
  'Cascade Hiking Boots',
  'Granite Climbing Harness',
  'Tundra Wool Beanie',
  'Ember Camp Mug',
  'Driftwood Daypack',
]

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
  id: 'notes-favorites',
  entry: 'https://notes--apps--oSyH1iET5.sanity.run',
  moduleId: 'views/favorites',
  name: 'favorites',
  title: 'Favorites',
  version: '2',
} satisfies Omit<View, 'metadata' | 'surface'>

function Documents({count = DOCUMENTS.length}: {count?: number}) {
  return (
    <List>
      {DOCUMENTS.slice(0, count).map((title) => (
        <List.Item key={title}>
          <List.ItemButton text={title} />
        </List.Item>
      ))}
    </List>
  )
}

const meta: Meta<typeof AppPanel.Root> = {
  title: 'Components/AppPanel',
  component: AppPanel.Root,
  decorators: [
    (Story, {parameters}) => (
      <RootContext.Provider
        value={{
          signal: new AbortController().signal,
          viewType: 'panel',
          props: {onClose: () => {}, view: {...VIEW_FIXTURE, metadata: null, surface: 'panel'}},
        }}
      >
        <div style={{boxShadow: 'var(--sui-shadow-1)', height: parameters['height'], width: 320}}>
          <Story />
        </div>
      </RootContext.Provider>
    ),
  ],
  parameters: {height: 560},
}

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {
  render: (args) => (
    <AppPanel.Root {...args}>
      <AppPanel.Header />
      <AppPanel.Body paddingTop={0}>
        <Documents count={5} />
      </AppPanel.Body>
    </AppPanel.Root>
  ),
}

export const TitleAndActions: Story = {
  render: (args) => (
    <AppPanel.Root {...args}>
      <AppPanel.Header
        actions={<AppPanel.Button iconStart={CopyIcon} text="Copy" />}
        note="5 documents"
        title="Starred documents"
      />
      <AppPanel.Body paddingTop={0}>
        <Documents count={5} />
      </AppPanel.Body>
    </AppPanel.Root>
  ),
}

export const Banner: Story = {
  render: (args) => (
    <AppPanel.Root {...args}>
      <AppPanel.Header />
      <AppPanel.Banner
        action={<AppPanel.Button level="secondary" text="Review" />}
        icon={WarningOutlineIcon}
        tone="caution"
      >
        2 documents have unpublished changes
      </AppPanel.Banner>
      <AppPanel.Body>
        <Documents count={5} />
      </AppPanel.Body>
    </AppPanel.Root>
  ),
}

export const Overflowing: Story = {
  parameters: {height: 320},
  render: (args) => (
    <AppPanel.Root {...args}>
      <AppPanel.Header />
      <AppPanel.Body paddingTop={0}>
        <Documents />
      </AppPanel.Body>
      <AppPanel.Footer>
        <AppPanel.Button fullWidth level="secondary" text="Clear all" />
      </AppPanel.Footer>
    </AppPanel.Root>
  ),
}

export const Scrolled: Story = {
  ...Overflowing,
  play: async ({canvas}) => {
    canvas.getByRole('button', {name: 'Switchback Trail Pants'}).scrollIntoView({block: 'center'})
  },
}
