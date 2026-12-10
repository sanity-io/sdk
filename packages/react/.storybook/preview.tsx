import '@sanity/ui/styles.css'
import './panda.css'

import {installMessageBus} from '@sanity/sdk/_internal'
import {type Preview} from '@storybook/react-vite'

import {ResourceProvider} from '../src/context/ResourceProvider'

installMessageBus({appId: 'dashboard'})

const preview: Preview = {
  globalTypes: {
    scheme: {
      toolbar: {
        title: 'Color scheme',
        icon: 'mirror',
        items: ['light', 'dark'],
        dynamicTitle: true,
      },
    },
  },
  initialGlobals: {scheme: 'light'},
  decorators: [
    (Story, {globals}) => {
      document.documentElement.style.colorScheme = globals['scheme']

      return (
        <ResourceProvider projectId="c16r74n4" dataset="production" fallback={null}>
          <Story />
        </ResourceProvider>
      )
    },
  ],
  parameters: {
    layout: 'fullscreen',
    chromatic: {modes: {light: {scheme: 'light'}, dark: {scheme: 'dark'}}},
  },
}

export default preview
