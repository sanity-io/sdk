import {
  type Auth as ClientAuth,
  type ClientPerspective,
  type StackablePerspective,
} from '@sanity/client'

import {type AuthConfig} from './authConfig'

/**
 * A minimal Observable-compatible interface for subscribing to token changes.
 * Any object with a `subscribe` method that follows this contract will work,
 * including RxJS Observables. This avoids coupling the SDK to a specific
 * reactive library.
 *
 * @public
 */
export interface TokenSource {
  /** Subscribe to token emissions. Emits `null` when logged out. */
  subscribe(observer: {next: (token: string | null) => void}): {unsubscribe(): void}
}

/**
 * A source of the credential to send, in the shape `@sanity/client` takes for
 * its reactive `auth` option, so a Studio can pass the source its own clients
 * use: a promise per emission of the client's `Auth`,
 * where `undefined` means signed out. A pending promise means a renewal is in
 * progress: requests wait for it instead of going out with the credential
 * it replaces.
 *
 * Like {@link TokenSource}, only `subscribe` is needed, so the source can come
 * from another copy of RxJS. It must replay the latest emission to each new
 * subscriber and never complete, and its promises should never reject: a
 * failed renewal resolves to the credential still in use.
 *
 * @public
 */
export interface AuthSource {
  /** Subscribe to the credential, a promise per emission. */
  subscribe(observer: {next: (credential: Promise<ClientAuth>) => void}): {unsubscribe(): void}
}

/**
 * Studio-specific configuration for the SDK.
 * When present, the SDK operates in studio mode and derives auth from the
 * provided token source instead of discovering tokens independently.
 *
 * @public
 */
export interface StudioConfig {
  /**
   * Whether the Studio has already determined the user is authenticated.
   * When `true` and the token source emits `null`, the SDK infers
   * cookie-based auth is in use rather than transitioning to logged-out.
   * Only read with `auth: {token}`.
   */
  authenticated?: boolean
  /**
   * The Studio's credential, as the {@link AuthSource} it gives its own
   * clients as `auth`. Clients follow it without being rebuilt, and requests
   * made while a renewal is in progress wait for it.
   *
   * Older Studios give `{token}` instead. Without either, the SDK finds a
   * token in localStorage or a cookie itself.
   */
  auth?: AuthSource | StudioTokenAuth
}

/**
 * How older Studios give the SDK their token.
 *
 * @public
 */
export interface StudioTokenAuth {
  /**
   * A reactive token source. The SDK subscribes and stays in sync — the
   * Studio is the single authority for auth and handles token refresh.
   *
   * @deprecated Pass an {@link AuthSource} as `studio.auth` instead, which
   * also lets requests wait for a renewal in progress.
   */
  token?: TokenSource
}

/**
 * Represents the minimal configuration required to identify a Sanity project.
 * @public
 */
export interface ProjectHandle<TProjectId extends string = string> {
  projectId?: TProjectId
}

/**
 * @public
 */
export type ReleasePerspective = {
  releaseName: string
  excludedPerspectives?: StackablePerspective[]
}

/**
 * @public
 */
export interface PerspectiveHandle {
  perspective?: ClientPerspective | ReleasePerspective
}

/**
 * @public
 */
export interface DatasetHandle<TDataset extends string = string, TProjectId extends string = string>
  extends ProjectHandle<TProjectId>, PerspectiveHandle {
  dataset?: TDataset
  /**
   * @beta
   * Explicit resource to use. On an individual operation this overrides any default;
   * on a `SanityConfig` it becomes the instance's default resource. Unlike
   * `projectId`/`dataset`, this can also be a media library or canvas resource.
   */
  resource?: DocumentResource
}

/**
 * Identifies a specific document type within a Sanity dataset and project.
 * Includes `projectId`, `dataset`, and `documentType`.
 * Optionally includes a `documentId` and `liveEdit` flag.
 * @public
 */
export interface DocumentTypeHandle<
  TDocumentType extends string = string,
  TDataset extends string = string,
  TProjectId extends string = string,
> extends DatasetHandle<TDataset, TProjectId> {
  documentId?: string
  documentType: TDocumentType
  /**
   * Indicates whether this document uses liveEdit mode.
   * When `true`, the document does not use the draft/published model and edits are applied directly to the document.
   * @see https://www.sanity.io/docs/content-lake/drafts#ca0663a8f002
   */
  liveEdit?: boolean
}

/**
 * Uniquely identifies a specific document within a Sanity dataset and project.
 * Includes `projectId`, `dataset`, `documentType`, and the required `documentId`.
 * Commonly used by document-related hooks and components to reference a document without fetching its full content initially.
 * @public
 */
export interface DocumentHandle<
  TDocumentType extends string = string,
  TDataset extends string = string,
  TProjectId extends string = string,
> extends DocumentTypeHandle<TDocumentType, TDataset, TProjectId> {
  documentId: string
}

/**
 * Identifies a release within a Sanity dataset and project. `releaseId` is the
 * `name` parameter on the release document (e.g. `{name: 'r41035a4'}`).
 * The underlying release document ID is `_.releases.<releaseId>`.
 * It's also the `id` parameter sent to the Actions API.
 * (This type doesn't need to have ProjectId / Dataset generics since it's always the same shape)
 * @beta
 */
export interface ReleaseHandle extends DatasetHandle {
  releaseId: string
}

/**
 * Represents the complete configuration for a Sanity SDK instance
 * @public
 */
export interface SanityConfig extends DatasetHandle, PerspectiveHandle {
  /**
   * The organization this app belongs to.
   *
   * Only needed outside the Sanity Dashboard, which tells the app which
   * organization it was opened in; that always wins over this. Set it when
   * running standalone and something organization-scoped, such as an
   * organization user list, needs to know. Left unset, features that can fall
   * back to the organization owning the project do so.
   *
   * Unrelated to `auth.oauth.organizationId`, which restricts the tokens the
   * OAuth flow issues. Neither is derived from the other.
   *
   * @beta
   */
  organizationId?: string
  /**
   * Authentication configuration for the instance
   */
  auth?: AuthConfig
  /**
   * Studio configuration provided by a Sanity Studio workspace.
   * When present, the SDK operates in studio mode and derives auth from the
   * workspace's reactive token source — no manual configuration needed.
   *
   * @remarks Typically set automatically by `SanityApp` when it detects an
   * `SDKStudioContext` provider. Can also be set explicitly for programmatic use.
   */
  studio?: StudioConfig
  /**
   * Whether requests for a project, such as queries, documents, users and presence, go to
   * the project subdomain `<projectId>.<apiHost>`. Defaults to `true`.
   *
   * Set it to `false` when `auth.apiHost` already identifies the project, for example a
   * Content Lake-compatible proxy at `https://example.com/api/<projectId>`. Global, media
   * library and canvas requests never use the project subdomain.
   */
  useProjectHostname?: boolean
  /**
   * Segment appended to the SDK's default request tag prefix (`sanity.sdk`) for
   * outgoing Sanity API requests made by this instance, including auth and presence.
   *
   * For example, setting `requestTagPrefix: 'workbench'` produces request tags of the
   * form `sanity.sdk.workbench.<tag>` (and `sanity.sdk.workbench.auth.<tag>` for auth
   * requests). Must contain only alphanumeric characters, underscores, dashes, and dots.
   */
  requestTagPrefix?: string
  /**
   * Whether the cached API data the app shows, such as projects, applications and preferences, is
   * fetched again when someone comes back to the app's tab. Data fetched in the last 30 seconds
   * isn't. Defaults to `true`. Like TanStack Query's option of the same name, it follows the tab's
   * visibility, not window focus.
   *
   * Data another SDK instance on the page also shows, such as an organization's projects, follows
   * the setting of whichever instance started showing it last.
   *
   * @beta
   */
  refetchOnWindowFocus?: boolean
}

/**
 * A document resource can be used for querying.
 * This will soon be the default way to identify where you are querying from.
 *
 * @beta
 */
export type DocumentResource = DatasetResource | MediaLibraryResource | CanvasResource

/**
 * @beta
 */
export type DatasetResource = {projectId: string; dataset: string}

/**
 * @beta
 */
export type MediaLibraryResource = {mediaLibraryId: string}

/**
 * @beta
 */
export type CanvasResource = {canvasId: string}

/**
 * @beta
 */
export function isDatasetResource(resource: DocumentResource): resource is DatasetResource {
  return 'projectId' in resource && 'dataset' in resource
}

/**
 * @beta
 */
export function isMediaLibraryResource(
  resource: DocumentResource,
): resource is MediaLibraryResource {
  return 'mediaLibraryId' in resource
}

/**
 * @beta
 */
export function isCanvasResource(resource: DocumentResource): resource is CanvasResource {
  return 'canvasId' in resource
}
