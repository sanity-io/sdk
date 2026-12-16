import {resolve} from 'node:path'

import {defineCliConfig} from 'sanity/cli'
import {mergeConfig} from 'vite'

// Match SDK subpaths while leaving package.json available to CLI telemetry.
const sdkAliases = Object.entries({'sdk': 'core', 'sdk-react': 'react'}).map(([name, folder]) => ({
  find: new RegExp(`^@sanity/${name}(?=/|$)(?!/package\\.json$)`),
  replacement: resolve(import.meta.dirname, `../../packages/${folder}/src/_exports`),
}))

export default defineCliConfig({
  app: {
    organizationId: process.env['SANITY_APP_E2E_ORGANIZATION_ID'],
    entry: './src/App.tsx',
  },
  reactCompiler: {target: '19'},
  vite: (prev) =>
    mergeConfig(prev, {
      clearScreen: false,
      envDir: resolve(import.meta.dirname, '../..'),
      server: {port: 3333, strictPort: true},
      resolve: {
        alias: sdkAliases,
      },
    }),
})
