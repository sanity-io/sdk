import {expectTypeOf, test} from 'vitest'

import {type SanityInstance} from '../store/createSanityInstance'
import {type StateSource} from '../store/createStateSourceAction'
import {type FetcherSnapshot} from '../store/fetcherStore'
import {
  type Application,
  application,
  type ApplicationBase,
  type ApplicationDeployment,
  type ApplicationInclude,
  type ApplicationInterface,
  type ApplicationManifest,
  applications,
  type ApplicationsResponse,
  type ApplicationStudioConfig,
  type ApplicationWorkspace,
} from './applications'

const instance = {} as SanityInstance

type ChildKeys = 'config' | 'activeDeployment'
type DeploymentChildKeys = 'interfaces' | 'workspaces' | 'access'

// Whether key `K` of `T` is optional, without an `{}`-based check.
type KeyModifier<T, K extends keyof T> =
  Pick<T, K> extends Required<Pick<T, K>> ? 'required' : 'optional'

test('Application — no includes: only the base shape, no config or activeDeployment', () => {
  expectTypeOf<Application>().toEqualTypeOf<ApplicationBase>()
  expectTypeOf<Application<never>>().toEqualTypeOf<ApplicationBase>()
  expectTypeOf<Extract<keyof Application, ChildKeys>>().toEqualTypeOf<never>()
})

test('ApplicationBase — carries name and reference as strings', () => {
  expectTypeOf<ApplicationBase['name']>().toEqualTypeOf<string>()
  expectTypeOf<ApplicationBase['reference']>().toEqualTypeOf<string>()
})

test('ApplicationInterface — matches the interface response', () => {
  expectTypeOf<ApplicationInterface['type']>().toEqualTypeOf<
    'app' | 'worker' | 'asset_source' | 'panel' | 'tile'
  >()
  expectTypeOf<Extract<ApplicationInterface, {type: 'app'}>['metadata']>().toEqualTypeOf<{
    dock?: {group?: 'system' | 'applications'; order?: number}
    icon?: string
  } | null>()
  expectTypeOf<Extract<ApplicationInterface, {type: 'panel'}>['metadata']>().toEqualTypeOf<{
    dock?: {group?: 'system' | 'applications'; order?: number}
    icon?: string
  } | null>()
  expectTypeOf<Extract<ApplicationInterface, {type: 'worker'}>['metadata']>().toEqualTypeOf<null>()
  expectTypeOf<Extract<ApplicationInterface, {type: 'tile'}>['metadata']>().toEqualTypeOf<{
    order?: number
    size: 'small' | 'large' | 'banner'
  }>()
})

test('Application — config.studio adds config with an optional stored value', () => {
  expectTypeOf<Application<'config.studio'>['config']['studio']>().toEqualTypeOf<
    ApplicationStudioConfig | undefined
  >()
  // mfManifest not requested → not present under config
  expectTypeOf<
    Extract<keyof Application<'config.studio'>['config'], 'mfManifest'>
  >().toEqualTypeOf<never>()
  // requesting only config does not pull in the deployment
  expectTypeOf<
    Extract<keyof Application<'config.studio'>, 'activeDeployment'>
  >().toEqualTypeOf<never>()
})

test('Application — both config tokens merge under a single config', () => {
  type Config = Application<'config.studio' | 'config.mfManifest'>['config']
  expectTypeOf<Config['studio']>().toEqualTypeOf<ApplicationStudioConfig | undefined>()
  expectTypeOf<Config['mfManifest']>().toEqualTypeOf<unknown>()
})

test('Application — activeDeployment token adds the deployment summary, no children', () => {
  expectTypeOf<
    Application<'activeDeployment'>['activeDeployment']
  >().toEqualTypeOf<ApplicationDeployment<'activeDeployment'> | null>()
  type Deployment = NonNullable<Application<'activeDeployment'>['activeDeployment']>
  expectTypeOf<Extract<keyof Deployment, DeploymentChildKeys>>().toEqualTypeOf<never>()
})

test('Application — a child token forces the deployment in and adds only that child', () => {
  type Deployment = NonNullable<Application<'interfaces'>['activeDeployment']>
  expectTypeOf<Deployment['interfaces']>().toEqualTypeOf<ApplicationInterface[]>()
  expectTypeOf<Extract<keyof Deployment, 'workspaces' | 'access'>>().toEqualTypeOf<never>()
})

test('Application — a wide include array makes config and activeDeployment optional', () => {
  type Wide = Application<ApplicationInclude>
  expectTypeOf<KeyModifier<Wide, 'activeDeployment'>>().toEqualTypeOf<'optional'>()
  expectTypeOf<KeyModifier<Wide, 'config'>>().toEqualTypeOf<'optional'>()
  type Config = NonNullable<Wide['config']>
  expectTypeOf<Config['studio']>().toEqualTypeOf<ApplicationStudioConfig | undefined>()
  expectTypeOf<Config['mfManifest']>().toEqualTypeOf<unknown>()
})

test('applications — without workspaces included, a listed application has no manifest', () => {
  expectTypeOf<ApplicationsResponse<'activeDeployment'>['data'][number]>().toEqualTypeOf<
    Application<'activeDeployment'>
  >()
})

test('applications — a listed manifest narrows to a legacy studio without deployed workspaces', () => {
  const app = {} as ApplicationsResponse<'workspaces'>['data'][number]
  expectTypeOf(app.manifest).toEqualTypeOf<ApplicationManifest | null | undefined>()

  if (app.manifest !== undefined) {
    expectTypeOf(app.type).toEqualTypeOf<'studio'>()
    expectTypeOf(app.isLegacy).toEqualTypeOf<true>()
    expectTypeOf(app.activeDeployment?.workspaces).toExtend<[] | undefined>()
  }
})

test('applications — only a listed legacy studio without deployed workspaces carries a manifest', () => {
  type Item = ApplicationsResponse<'workspaces'>['data'][number]
  type Listed = Application<'workspaces'>
  type Deployment = ApplicationDeployment<'workspaces'>
  const manifest = {} as ApplicationManifest
  const workspace = {} as ApplicationWorkspace

  expectTypeOf<
    Listed & {type: 'studio'; isLegacy: true; manifest: typeof manifest; activeDeployment: null}
  >().toExtend<Item>()
  expectTypeOf<
    Listed & {
      type: 'studio'
      isLegacy: true
      manifest: null
      activeDeployment: Deployment & {workspaces: []}
    }
  >().toExtend<Item>()
  expectTypeOf<
    Listed & {
      type: 'studio'
      isLegacy: true
      activeDeployment: Deployment & {workspaces: [typeof workspace]}
    }
  >().toExtend<Item>()
  expectTypeOf<
    Listed & {
      type: 'studio'
      isLegacy: true
      manifest: typeof manifest
      activeDeployment: Deployment & {workspaces: [typeof workspace]}
    }
  >().not.toExtend<Item>()
  expectTypeOf<
    Listed & {type: 'coreApp'; manifest: typeof manifest; activeDeployment: null}
  >().not.toExtend<Item>()
  expectTypeOf<
    Listed & {type: 'studio'; isLegacy: false; manifest: typeof manifest; activeDeployment: null}
  >().not.toExtend<Item>()
})

test('ApplicationManifest — manifest workspaces carry no id', () => {
  expectTypeOf<
    Extract<keyof ApplicationManifest['workspaces'][number], 'id'>
  >().toEqualTypeOf<never>()
})

test('applications.resolveState — resolves the pages read so far, each the wide list envelope', () => {
  expectTypeOf(
    applications.resolveState(instance, {organizationId: 'org_1'}),
  ).resolves.toEqualTypeOf<ApplicationsResponse<ApplicationInclude>[]>()
})

test('application.getState — exposes the snapshot envelope', () => {
  expectTypeOf(application.getState(instance, 'app_1')).toEqualTypeOf<
    StateSource<FetcherSnapshot<Application<ApplicationInclude>>>
  >()
})
