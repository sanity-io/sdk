import {defineApplication, defineCliConfig, definePanelView, defineTileView} from 'sanity/cli'

export default defineCliConfig({
  app: defineApplication({
    title: 'Views',
    slug: 'sdk-e2e-views',
    organizationId: process.env['SANITY_APP_E2E_ORGANIZATION_ID'] || 'oblZgbTFj',
    views: [
      definePanelView({name: 'watchlist', src: './src/WatchlistPanel.tsx', title: 'Watchlist'}),
      defineTileView({
        name: 'release-status',
        src: './src/ReleaseStatusTile.tsx',
        title: 'Release status',
        size: 'small',
      }),
    ],
  }),
})
