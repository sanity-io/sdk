import {type Config, defineConfig} from '@pandacss/dev'

export default defineConfig({
  include: ['./src/**/*.css.ts', './src/**/*.css.tsx'],
  importMap: '#styled-system',
  hash: true,
  prefix: 'sanity-sdk',
  preflight: false,
  presets: [],
  jsxStyleProps: 'none',
  shorthands: false,
  forceImportExtension: true,
  strictPropertyValues: true,
  theme: {
    keyframes: {
      'sanity-sdk-scroll-edge': {
        from: {opacity: 0, boxShadow: 'none'},
        to: {
          opacity: 1,
          boxShadow: '0 calc(var(--toward) * 1px) 5px 1px var(--sui-shadow-umbra-color)',
        },
      },
    },
  },
} satisfies Config)
