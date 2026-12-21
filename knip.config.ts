import {KnipConfig} from 'knip'

const project = ['src/**/*.{js,jsx,ts,tsx}', '!**/build/**', '!**/docs/**']

const config: KnipConfig = {
  workspaces: {
    '.': {
      typescript: {
        config: 'tsconfig.tsdoc.json',
      },
      // `open` is invoked by the test:coverage:open script.
      // `dist-tag` is the `pnpm dist-tag` subcommand in the release workflow
      // that knip's shell parser misreads as a standalone binary.
      ignoreBinaries: ['open', 'dist-tag'],
      entry: ['package.config.ts', 'bundle-stats.config.ts'],
    },
    'scripts/*': {
      typescript: {
        config: 'tsconfig.json',
      },
      project,
    },
    'apps/kitchensink-react': {
      // App SDK app entry (configured via `app.entry` in sanity.cli.ts); there is
      // no index.html/main.tsx for knip to auto-detect.
      entry: ['src/App.tsx', 'src/css/css.config.js'],
      // disable playwright plugin: playwright.config.ts imports @repo/e2e which
      // may not be built yet, and knip crashes trying to load it as an entry file
      playwright: false,
      typescript: {
        config: 'tsconfig.json',
      },
      ignoreDependencies: ['@testing-library/react', 'react-compiler-runtime'],
      project,
    },
    'apps/auto-updates-react': {
      entry: ['src/App.tsx'],
      playwright: false,
      typescript: {
        config: 'tsconfig.json',
      },
      project,
    },
    'apps/dashboard': {
      entry: ['src/*Panel.tsx', 'src/*Tile.tsx'],
      playwright: false,
      typescript: {
        config: 'tsconfig.json',
      },
      project,
    },
    'apps/performance-react': {
      entry: ['src/App.tsx'],
      // The shared Playwright config requires @repo/e2e to be built before loading.
      playwright: false,
      typescript: {
        config: 'tsconfig.json',
      },
      ignoreDependencies: [
        // sanity.cli.ts aliases the core SDK to source for performance measurements.
        '@sanity/sdk',
        // Used by the React compiler configured in sanity.cli.ts.
        'react-compiler-runtime',
      ],
      project,
    },
    'apps/*': {
      typescript: {
        config: 'tsconfig.json',
      },
      project,
    },
    'packages/*': {
      typescript: {
        config: 'tsconfig.settings.json',
      },
      project,
      ignoreDependencies: ['@sanity/browserslist-config'],
    },
    'packages/react': {
      typescript: {
        config: 'tsconfig.settings.json',
      },
      project,
      entry: ['package.config.ts'],
      ignore: ['src/**/*.test-d.ts'],
      ignoreDependencies: [
        '@sanity/browserslist-config',
        'react-compiler-runtime',
        // Loaded via createRequire in package.config.ts when VISUALIZER=true
        'rolldown',
        // Pinned so the version inlined into the declaration bundle (via
        // @sanity/comlink's re-exported types) is declared and Renovate-tracked;
        // it is never imported directly.
        'xstate',
      ],
    },
    'packages/@repo/e2e': {
      typescript: {
        config: 'tsconfig.json',
      },
      project,
      entry: [
        'src/setup/**/*.ts',
        'src/setup-standalone/**/*.ts',
        'src/setup-dashboard/**/*.ts',
        'src/teardown/**/*.ts',
      ],
    },
    'packages/core': {
      typescript: {
        config: 'tsconfig.settings.json',
      },
      project,
      entry: ['package.config.ts'],
      ignoreDependencies: [
        '@sanity/browserslist-config',
        // Loaded via createRequire in package.config.ts when VISUALIZER=true
        'rolldown',
      ],
    },
  },
}

export default config
