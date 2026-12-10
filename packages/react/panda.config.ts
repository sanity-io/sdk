import {type Config, defineConfig} from '@pandacss/dev'

export default defineConfig({
  include: ['./src/**/*.css.ts'],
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
          boxShadow:
            '0 calc(var(--toward) * 1px) 5px 1px light-dark(rgb(from var(--sui-gray-500) r g b / 0.1), rgb(0 0 0 / 0.25))',
        },
      },
    },
  },
} satisfies Config)
