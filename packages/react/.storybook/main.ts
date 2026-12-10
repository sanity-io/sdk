import {fileURLToPath} from 'node:url'

import {pandacss} from '@pandacss/vite'
import {getVitestAliases} from '@repo/dev-aliases/vitest'
import {removeCascadeLayers} from '@sanity/pandacss-tsdown-plugin/vite'
import {type StorybookConfig} from '@storybook/react-vite'
import react from '@vitejs/plugin-react'
import {mergeConfig} from 'vite'

const define = {__SANITY_APP_ID__: JSON.stringify('storybook')}

const config: StorybookConfig = {
  stories: ['../src/**/*.stories.tsx'],
  addons: ['@storybook/addon-docs'],
  framework: '@storybook/react-vite',
  core: {disableTelemetry: true},
  typescript: {reactDocgen: 'react-docgen'},
  viteFinal: (viteConfig) =>
    mergeConfig(viteConfig, {
      plugins: [
        react(),
        pandacss({cwd: fileURLToPath(new URL('..', import.meta.url)), transform: true}),
        removeCascadeLayers(['reset', 'base', 'tokens', 'recipes', 'utilities']),
      ],
      resolve: {alias: getVitestAliases()},
      define,
    }),
}

export default config
