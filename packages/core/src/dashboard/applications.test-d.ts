import {expectTypeOf, test} from 'vitest'

import {type ApplicationManifest} from '../applications/applications'
import {type DashboardApplication} from './applications'

test('DashboardApplication — a listed studio exposes the manifest of a legacy studio', () => {
  const app = {} as DashboardApplication

  if (app.type === 'studio') {
    expectTypeOf(app.manifest).toEqualTypeOf<ApplicationManifest | null | undefined>()
  }

  if (app.type === 'studio' && app.manifest) {
    expectTypeOf(app.isLegacy).toEqualTypeOf<true>()
  }
})
