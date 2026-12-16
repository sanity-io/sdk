import {basePackageConfig, bundleAnalyzerPlugins} from '@repo/package.config'
import {pandacssPlugin} from '@sanity/pandacss-tsdown-plugin'
import {defineConfig} from '@sanity/pkg-utils'

export default defineConfig({
  ...basePackageConfig,
  tsconfig: 'tsconfig.dist.json',
  reactCompiler: {
    target: '18',
  },
  plugins: [
    ...bundleAnalyzerPlugins(import.meta.url),
    pandacssPlugin({
      cascadeLayers: false,
      exports: {nodeCompat: true},
      fileName: 'components.css',
      inject: true,
      minify: false,
    }),
  ],
})
