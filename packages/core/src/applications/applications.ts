import {switchMap} from 'rxjs'

import {getClientState} from '../client/clientStore'
import {defineFetcher, defineMutation, definePagedFetcher} from '../store/fetcherStore'
import {buildQuery} from '../utils/buildQuery'
import {type Included, type IncludesAny} from '../utils/includeShape'

// The Applications API is currently only available on vX.
const API_VERSION = 'vX'

/**
 * Related data the Applications API can embed in a response. `interfaces`,
 * `workspaces` and `access` are children of the active deployment and are
 * embedded under {@link Application.activeDeployment}; `config.studio` and
 * `config.mfManifest` are embedded under {@link Application.config}.
 *
 * @see https://www.sanity.io/docs/http-reference/applications-api
 * @public
 */
export type ApplicationInclude =
  | 'interfaces'
  | 'workspaces'
  | 'access'
  | 'config.studio'
  | 'config.mfManifest'
  | 'activeDeployment'

type ApplicationInterfaceBase = {
  id: string
  name: string
  title: string
  version: string
  /** Module federation module ID; resolved from the host mf-manifest at runtime */
  moduleId: string
}

/**
 * Placement metadata for application and panel interfaces.
 *
 * @deprecated Read `metadata` from the `app` or `panel` member of {@link ApplicationInterface}.
 * @see https://www.sanity.io/docs/http-reference/applications-api
 * @public
 */
export type ApplicationInterfacePlacementMetadata = {
  dock?: {group?: string; order?: number}
}

/**
 * Where an `app` interface appears in the dock.
 *
 * @see https://www.sanity.io/docs/http-reference/applications-api
 * @beta
 */
export type Dock = {
  group?: 'system' | 'applications'
  order?: number
}

/**
 * An interface exposed by a deployment, embedded when `interfaces` is included.
 *
 * @see https://www.sanity.io/docs/http-reference/applications-api
 * @public
 */
export type ApplicationInterface = ApplicationInterfaceBase &
  (
    | {
        type: 'app'
        /** `icon` is a `cdn.sanity.io` URL that overrides the application icon in the dock. */
        metadata: {dock?: Dock; icon?: string} | null
      }
    | {
        type: 'panel'
        /** `icon` is a `cdn.sanity.io` URL that overrides the application icon in the dock. */
        metadata: {dock?: Pick<Dock, 'order'>; icon?: string} | null
      }
    | {type: 'asset_source'; metadata: null}
    | {type: 'worker'; metadata: null}
    | {type: 'tile'; metadata: {order?: number; size: 'small' | 'large' | 'banner'}}
  )

/**
 * A studio workspace of a deployment, embedded when `workspaces` is included.
 * Studio applications only.
 *
 * @see https://www.sanity.io/docs/http-reference/applications-api
 * @public
 */
export interface ApplicationWorkspace {
  id: string
  name: string
  title: string | null
  subtitle: string | null
  projectId: string
  dataset: string
  schemaDescriptorId: string | null
  basePath: string | null
  /** Sanitized SVG icon markup */
  icon: string | null
}

/**
 * The workspaces and studio version of a legacy studio that has no deployed workspaces, read from
 * the manifest the running studio posted (`live-manifest`), else the one cached from its host
 * (`create-manifest`). `workspaces` holds only workspaces in projects the caller can see.
 *
 * @see https://www.sanity.io/docs/http-reference/applications-api
 * @public
 */
export interface ApplicationManifest {
  source: 'live-manifest' | 'create-manifest'
  /** The studio version, or `null` when the manifest has none */
  version: string | null
  updatedAt: string
  workspaces: (Omit<ApplicationWorkspace, 'id'> & {schema?: string | null})[]
}

/**
 * A resource an application accesses, embedded when `access` is included.
 *
 * @see https://www.sanity.io/docs/http-reference/applications-api
 * @public
 */
export interface ApplicationAccess {
  id: string
  resourceType: 'dataset' | 'canvas' | 'dashboard' | 'media-library'
  resourceId: string
}

/**
 * Studio configuration, embedded under `config` when `config.studio` is included.
 *
 * @see https://www.sanity.io/docs/http-reference/applications-api
 * @public
 */
export interface ApplicationStudioConfig {
  projectId: string
  /** Release channel (`next`, `stable`, `latest`) or a pinned semver; null if unset */
  autoUpdatingVersion: string | null
}

/**
 * The active deployment as embedded under {@link Application.activeDeployment}.
 * Its `interfaces`, `workspaces` and `access` children are each present only
 * when the matching {@link ApplicationInclude} token was requested. `workspaces`
 * is omitted (not `null`) for non-studio applications even when requested.
 *
 * @see https://www.sanity.io/docs/http-reference/applications-api
 * @public
 */
export type ApplicationDeployment<Include extends ApplicationInclude = never> = {
  id: string
  applicationId: string
  size: number | null
  version: string | null
  isAutoUpdating: boolean | null
  isActiveDeployment: boolean
  deployedBy: string | null
  createdAt: string
  updatedAt: string
} & Included<ApplicationInclude, 'interfaces', Include, {interfaces: ApplicationInterface[]}> &
  Included<ApplicationInclude, 'workspaces', Include, {workspaces?: ApplicationWorkspace[]}> &
  Included<ApplicationInclude, 'access', Include, {access: ApplicationAccess[]}>

/**
 * The always-present fields of an org-owned application returned by the
 * Applications API (`/applications`), before any {@link ApplicationInclude}.
 *
 * @see https://www.sanity.io/docs/http-reference/applications-api
 * @public
 */
export interface ApplicationBase {
  id: string
  type: 'studio' | 'coreApp'
  title: string
  /** Stable, immutable identity, distinct from the mutable `slug` address. */
  name: string
  /** Qualified, globally-unique handle: `sanity/<name>` for singletons, `<organizationId>/<name>` otherwise. */
  reference: string
  /** URL of the icon image on `cdn.sanity.io`, or `null` when the application has no icon. */
  icon: string | null
  isSingleton: boolean
  /** `true` for a legacy application, `false` for a registry application; absent from older responses. */
  isLegacy?: boolean
  visibility: 'default' | 'unlisted' | 'disabled'
  slug: string | null
  externalUrl: string | null
  organizationId: string
  createdAt: string
  updatedAt: string
}

// Requesting any of these tokens forces the deployment summary into the response.
type DeploymentToken = 'activeDeployment' | 'interfaces' | 'workspaces' | 'access'
type ConfigToken = 'config.studio' | 'config.mfManifest'

type ApplicationConfig<Include extends ApplicationInclude> = Included<
  ApplicationInclude,
  'config.studio',
  Include,
  {studio?: ApplicationStudioConfig}
> &
  Included<ApplicationInclude, 'config.mfManifest', Include, {mfManifest?: unknown}>

// Brett returns `config: {}` when a requested config value is not stored.
type ApplicationConfigShape<Include extends ApplicationInclude> = [ApplicationInclude] extends [
  Include,
]
  ? {config?: ApplicationConfig<Include>}
  : IncludesAny<Include, ConfigToken> extends true
    ? {config: ApplicationConfig<Include>}
    : unknown

// `activeDeployment` is present when any deployment-related token was requested;
// a wide include array makes it optional.
type ApplicationDeploymentShape<Include extends ApplicationInclude> = [ApplicationInclude] extends [
  Include,
]
  ? {activeDeployment?: ApplicationDeployment<Include> | null}
  : IncludesAny<Include, DeploymentToken> extends true
    ? {activeDeployment: ApplicationDeployment<Include> | null}
    : unknown

/**
 * An org-owned application as returned by the Applications API
 * (`/applications`). `config` and `activeDeployment` (with its
 * `interfaces`/`workspaces`/`access` children) are present only when the
 * corresponding {@link ApplicationInclude} tokens were requested.
 *
 * @see https://www.sanity.io/docs/http-reference/applications-api
 * @public
 */
export type Application<Include extends ApplicationInclude = never> = ApplicationBase &
  ApplicationConfigShape<Include> &
  ApplicationDeploymentShape<Include>

type ApplicationManifestShape<Include extends ApplicationInclude> =
  IncludesAny<Include, 'workspaces'> extends true
    ? {type: 'studio'; isLegacy: true; manifest?: ApplicationManifest | null} | {manifest?: never}
    : unknown

/**
 * An application as listed by `GET /applications`. With `workspaces` included, a legacy studio
 * without deployed workspaces carries them on `manifest` instead, `null` when it has no manifest.
 * `manifest` is set only on legacy studios, so checking it narrows `type` and `isLegacy`.
 *
 * @example
 * ```ts
 * const workspaces = app.activeDeployment?.workspaces?.length
 *   ? app.activeDeployment.workspaces
 *   : (app.manifest?.workspaces ?? [])
 * ```
 *
 * @see https://www.sanity.io/docs/http-reference/applications-api
 * @public
 */
export type ApplicationListItem<Include extends ApplicationInclude = never> = Application<Include> &
  ApplicationManifestShape<Include>

/**
 * Options for listing an organization's applications.
 *
 * @see https://www.sanity.io/docs/http-reference/applications-api
 * @public
 */
export interface ApplicationsOptions<Include extends ApplicationInclude = ApplicationInclude> {
  organizationId: string
  /** Filter by application type */
  type?: string
  include?: Include[]
  /** Page size (1-100, default 50), or `'none'` to disable pagination */
  limit?: number | 'none'
  /**
   * Cursor from a previous response's `nextCursor`
   * @deprecated Load the next page with `loadMore` instead. Removed in the next major.
   */
  cursor?: string
}

/**
 * The cursor-paginated envelope returned by `GET /applications`.
 *
 * @see https://www.sanity.io/docs/http-reference/applications-api
 * @public
 */
export interface ApplicationsResponse<Include extends ApplicationInclude = never> {
  nextCursor: string | null
  data: ApplicationListItem<Include>[]
}

/** The API takes `include` as a comma-separated list; sorted so key and query agree */
function serializeInclude(include: ApplicationInclude[] | undefined): string | undefined {
  return include?.length ? [...include].sort().join(',') : undefined
}

/**
 * Fetcher for an organization's applications (`GET /applications`), on the
 * shared fetcher cache, a page at a time.
 *
 * @see https://www.sanity.io/docs/http-reference/applications-api
 * @internal
 */
export const applications = definePagedFetcher<
  [options: ApplicationsOptions],
  ApplicationsResponse<ApplicationInclude>
>({
  name: 'applications',
  getKey: (_instance, options) =>
    [
      options.organizationId,
      options.type ?? '',
      serializeInclude(options.include) ?? '',
      options.limit ?? '',
      options.cursor ?? '',
    ].join(':'),
  fetch: (instance) => (cursor, options) =>
    getClientState(instance, {apiVersion: API_VERSION, scope: 'global'}).observable.pipe(
      switchMap((client) =>
        client.observable.request<ApplicationsResponse<ApplicationInclude>>({
          url: '/applications',
          query: buildQuery({
            organizationId: options.organizationId,
            type: options.type,
            include: serializeInclude(options.include),
            limit: options.limit,
            cursor: cursor ?? options.cursor,
          }),
          tag: 'applications.list',
        }),
      ),
    ),
  tags: (pages) => [
    {type: 'application', id: 'LIST'},
    ...pages.flatMap((page) => page.data.map((app) => ({type: 'application', id: app.id}))),
  ],
})

/**
 * Fetcher for a single application (`GET /applications/:id`), on the shared
 * fetcher cache. With `organizationId` it calls
 * `GET /organizations/:organizationId/applications/:idOrSlug` instead, which
 * also takes a slug, since a slug is only unique within an organization.
 * No pre-seeding from {@link applications}: its list keys
 * include the organization, which this fetcher's params can't reconstruct.
 *
 * @see https://www.sanity.io/docs/http-reference/applications-api
 * @internal
 */
export const application = defineFetcher<
  [
    applicationIdOrSlug: string,
    options?: {include?: ApplicationInclude[]; organizationId?: string},
  ],
  Application<ApplicationInclude>
>({
  name: 'application',
  getKey: (_instance, applicationIdOrSlug, options) =>
    `${applicationIdOrSlug}:${serializeInclude(options?.include) ?? ''}:${options?.organizationId ?? ''}`,
  fetch: (instance) => (applicationIdOrSlug, options) =>
    getClientState(instance, {apiVersion: API_VERSION, scope: 'global'}).observable.pipe(
      switchMap((client) =>
        client.observable.request<Application<ApplicationInclude>>({
          url: options?.organizationId
            ? `/organizations/${options.organizationId}/applications/${applicationIdOrSlug}`
            : `/applications/${applicationIdOrSlug}`,
          query: buildQuery({include: serializeInclude(options?.include)}),
          tag: 'applications.get',
        }),
      ),
    ),
  tags: (data) => [{type: 'application', id: data.id}],
})

// An application's updates and deletes are sent one at a time, so the server keeps the last one made
function applicationScope({applicationId}: {applicationId: string}) {
  return `application:${applicationId}`
}

/**
 * Confirmation returned by the API's soft-delete endpoints.
 *
 * @see https://www.sanity.io/docs/http-reference/applications-api
 * @internal
 */
export interface DeletedResult {
  deleted: boolean
}

/**
 * Dashboard visibility for an application.
 *
 * @see https://www.sanity.io/docs/http-reference/applications-api
 * @internal
 */
export type ApplicationVisibility = ApplicationBase['visibility']

/**
 * Mutable properties of an application (`PATCH /applications/:id`) — the
 * writable subset of {@link ApplicationBase}, each optional, keyed by id.
 *
 * @see https://www.sanity.io/docs/http-reference/applications-api
 * @internal
 */
export type UpdateApplicationInput = {applicationId: string} & Partial<
  Pick<ApplicationBase, 'title' | 'visibility'>
>

/**
 * Mutation to update an application (`PATCH /applications/:id`). Invalidates the
 * updated application and the list so active entries reconverge on server truth.
 *
 * @see https://www.sanity.io/docs/http-reference/applications-api
 * @internal
 */
export const updateApplication = defineMutation<UpdateApplicationInput, Application>({
  name: 'updateApplication',
  scope: applicationScope,
  mutationFn:
    (instance) =>
    ({applicationId, ...body}) =>
      getClientState(instance, {apiVersion: API_VERSION, scope: 'global'}).observable.pipe(
        switchMap((client) =>
          client.observable.request<Application>({
            url: `/applications/${applicationId}`,
            method: 'PATCH',
            body,
            tag: 'applications.update',
          }),
        ),
      ),
  invalidates: (_result, {applicationId}) => [
    {type: 'application', id: 'LIST'},
    {type: 'application', id: applicationId},
  ],
})

/**
 * Input for {@link deleteApplication}.
 *
 * @internal
 */
export interface DeleteApplicationInput {
  applicationId: string
}

/**
 * Mutation to soft-delete an application (`DELETE /applications/:id`).
 * Invalidates the deleted application and the list.
 *
 * @see https://www.sanity.io/docs/http-reference/applications-api
 * @internal
 */
export const deleteApplication = defineMutation<DeleteApplicationInput, DeletedResult>({
  name: 'deleteApplication',
  scope: applicationScope,
  mutationFn:
    (instance) =>
    ({applicationId}) =>
      getClientState(instance, {apiVersion: API_VERSION, scope: 'global'}).observable.pipe(
        switchMap((client) =>
          client.observable.request<DeletedResult>({
            url: `/applications/${applicationId}`,
            method: 'DELETE',
            tag: 'applications.delete',
          }),
        ),
      ),
  invalidates: (_result, {applicationId}) => [
    {type: 'application', id: 'LIST'},
    {type: 'application', id: applicationId},
  ],
})
