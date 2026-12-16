export default {
  packages: [
    'packages/core',
    {root: 'packages/react', scenarios: {exports: {exclude: ['components', 'components.css']}}},
  ],
}
