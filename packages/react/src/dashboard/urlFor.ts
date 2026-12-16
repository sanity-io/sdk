import {type ApplicationWorkspace} from '@sanity/sdk'

/**
 * @beta
 * @category URLs
 */
export interface DashboardUrl {
  url(options?: {origin?: string}): string
  toURL(options: {origin: string}): URL
  toString(): string
}

// URL requires an origin; public output always strips this parsing base.
const relativeUrlBase = 'https://dashboard.invalid'

/**
 * @beta
 * @category URLs
 */
export interface EditIntentParameters {
  id: string
  /** The document schema type, for example `post`. */
  type?: string
  /** Requests a Studio edit mode, such as `structure` or `presentation`. */
  mode?: 'structure' | 'presentation' | (string & Record<never, never>)
}

/**
 * @beta
 * @category URLs
 */
export interface CreateIntentParameters {
  template: string
  type: string
}

/**
 * @beta
 * @category URLs
 */
export interface ReleaseIntentParameters {
  id: string
}

/**
 * @beta
 * @category URLs
 */
export interface StudioWorkspaceUrl extends DashboardUrl {
  intent(intent: 'edit', parameters: EditIntentParameters): StudioIntentUrl
  intent(intent: 'create', parameters: CreateIntentParameters): StudioIntentUrl
  intent(intent: 'release', parameters: ReleaseIntentParameters): StudioIntentUrl
  path(...path: string[]): DashboardUrl
  task(taskId: string): DashboardUrl
}

/**
 * @beta
 * @category URLs
 */
export interface StudioUrl extends StudioWorkspaceUrl {
  /**
   * Enters a workspace at its `basePath`, the path the studio routes it by. Takes the workspace,
   * or any object with its `basePath`; a `null` base path is the studio's root.
   *
   * @example
   * ```ts
   * urlFor.studios(studio.slug).workspace(workspace).intent('edit', {id, type}).url()
   * // '/studios/<studio slug>/<base path>/intent/edit/id=<id>;type=<type>/'
   * ```
   */
  workspace(workspace: Pick<ApplicationWorkspace, 'basePath'>): StudioWorkspaceUrl
}

/**
 * @beta
 * @category URLs
 */
export interface StudioIntentUrl extends DashboardUrl {
  perspective(perspective: string): StudioIntentUrl
  comment(commentId: string): StudioIntentUrl
  task(taskId: string): DashboardUrl
}

/**
 * @beta
 * @category URLs
 */
export interface CoreApplicationUrl extends DashboardUrl {
  path(...path: string[]): DashboardUrl
  /**
   * Appends a path that is already encoded, such as a favorite's `metadata.path`, as it is.
   * {@link CoreApplicationUrl.path} encodes each segment instead. The value is a pathname, so a
   * `?` or `#` in it is encoded into the path, and `..` segments resolve as they would in a URL.
   *
   * @example
   * ```ts
   * urlFor.applications('inbox').encodedPath('movies/caf%C3%A9').url()
   * // '/applications/inbox/movies/caf%C3%A9'
   * ```
   */
  encodedPath(path: string): DashboardUrl
}

/**
 * An installed application, which the Dashboard serves at its slug.
 * @beta
 * @category URLs
 */
export type InstallationUrl = CoreApplicationUrl

/**
 * @beta
 * @category URLs
 */
export interface MediaLibraryUrl extends DashboardUrl {
  asset(assetId: string): DashboardUrl
  collection(collectionId: string): DashboardUrl
}

/**
 * @beta
 * @category URLs
 */
export interface CanvasUrl extends DashboardUrl {
  document(documentId: string): DashboardUrl
}

type IntentArguments =
  | [intent: 'edit', parameters: EditIntentParameters]
  | [intent: 'create', parameters: CreateIntentParameters]
  | [intent: 'release', parameters: ReleaseIntentParameters]

type BuilderRegistry = Readonly<
  Record<
    string,
    {
      readonly namespace: string
      new (url: URL): UrlBuilder
    }
  >
>

type BuilderMethods<Builders extends BuilderRegistry> = {
  readonly [Name in keyof Builders]: () => InstanceType<Builders[Name]>
}

const splitPath = (path: readonly string[]) =>
  path.flatMap((part) => part.split('/')).filter(Boolean)

const intentParametersOf = (...[intent, parameters]: IntentArguments) => {
  const searchParameters = new URLSearchParams()

  switch (intent) {
    case 'edit': {
      const {id, type, mode} = parameters
      searchParameters.set('id', id)
      if (type !== undefined) searchParameters.set('type', type)
      if (mode !== undefined) searchParameters.set('mode', mode)
      break
    }
    case 'create': {
      searchParameters.set('template', parameters.template)
      searchParameters.set('type', parameters.type)
      break
    }
    case 'release': {
      searchParameters.set('id', parameters.id)
      break
    }
  }

  return searchParameters
}

const parseIntentParameters = (parameters: string) =>
  new URLSearchParams(parameters.replaceAll(';', '&'))

const serializeIntentParameters = (parameters: URLSearchParams) =>
  Array.from(
    parameters,
    ([name, value]) => `${encodeURIComponent(name)}=${encodeURIComponent(value)}`,
  ).join(';')

const appendSegments = (url: URL, segments: readonly string[]): URL => {
  const nextUrl = new URL(url)
  if (segments.length === 0) return nextUrl

  nextUrl.pathname = `${nextUrl.pathname.replace(/\/$/, '')}/${segments
    .map(encodeURIComponent)
    .join('/')}`
  return nextUrl
}

/**
 * Base class for immutable URL grammars.
 *
 * @beta
 * @category URLs
 */
export class UrlBuilder implements DashboardUrl {
  readonly #url: URL

  /**
   * Creates an immutable URL builder at the supplied URL.
   *
   * @example
   * ```ts
   * const builder = new UrlBuilder(
   *   new URL('/applications/my-app', 'https://dashboard.sanity.io'),
   * )
   *
   * builder.url() // '/applications/my-app'
   * ```
   */
  constructor(url: URL) {
    this.#url = new URL(url)
  }

  /**
   * Returns a builder with each value appended as one encoded path segment.
   *
   * Route literals and identifiers can be passed together. A slash inside a value stays within
   * that segment instead of creating another route level.
   *
   * @example
   * ```ts
   * class DocumentUrlBuilder extends UrlBuilder {
   *   document(documentId: string) {
   *     return this.append('documents', documentId)
   *   }
   * }
   *
   * const builder = new DocumentUrlBuilder(new URL('https://dashboard.sanity.io'))
   * builder.document('drafts/document-1').url()
   * // '/documents/drafts%2Fdocument-1'
   * ```
   */
  protected append(...segments: string[]): this {
    return this.#create(appendSegments(this.#url, segments))
  }

  /**
   * Returns a builder with changes made through the platform `URL` API.
   *
   * This supports URL details outside the path grammar, including search parameters and hashes.
   *
   * @example
   * ```ts
   * class DocumentUrlBuilder extends UrlBuilder {
   *   perspective(name: string) {
   *     return this.edit((url) => url.searchParams.set('perspective', name))
   *   }
   *
   *   panel(panelId: string) {
   *     return this.edit((url) => {
   *       url.hash = `panel/${panelId}`
   *     })
   *   }
   * }
   * ```
   */
  protected edit(update: (url: URL) => void): this {
    const url = new URL(this.#url)
    update(url)
    return this.#create(url)
  }

  /**
   * Returns another builder type rooted at the appended path segments.
   *
   * Use this inside a custom builder method only when its route enters a child grammar with
   * different methods; use `append` when chaining stays on the current grammar.
   *
   * @example
   * ```ts
   * class DocumentUrlBuilder extends UrlBuilder {
   *   perspective(name: string) {
   *     return this.edit((url) => url.searchParams.set('perspective', name))
   *   }
   * }
   *
   * class ApplicationUrlBuilder extends UrlBuilder {
   *   document(documentId: string) {
   *     return this.transitionTo(DocumentUrlBuilder, 'documents', documentId)
   *   }
   * }
   *
   * const builder = new ApplicationUrlBuilder(new URL('https://dashboard.sanity.io'))
   * builder.document('document-1').perspective('published').url()
   * // '/documents/document-1?perspective=published'
   * ```
   */
  protected transitionTo<Builder extends UrlBuilder>(
    Builder: new (url: URL) => Builder,
    ...segments: string[]
  ): Builder {
    return new Builder(appendSegments(this.#url, segments))
  }

  /**
   * Returns the URL as a relative string by default.
   *
   * Supplying an origin returns an absolute URL string for the same dashboard route.
   *
   * @example
   * ```ts
   * const builder = new UrlBuilder(
   *   new URL('/applications/my-app', 'https://dashboard.sanity.io'),
   * )
   *
   * builder.url() // '/applications/my-app'
   * builder.url({origin: 'https://dashboard.sanity.io'})
   * // 'https://dashboard.sanity.io/applications/my-app'
   * ```
   */
  url(options?: {origin?: string}): string {
    const relativeUrl = this.#relativeUrl()
    return options?.origin === undefined ? relativeUrl : new URL(relativeUrl, options.origin).href
  }

  /**
   * Returns the URL as a platform `URL` object using the supplied origin.
   *
   * @example
   * ```ts
   * const builder = new UrlBuilder(
   *   new URL('/applications/my-app', 'https://dashboard.sanity.io'),
   * )
   *
   * builder.toURL({origin: 'https://dashboard.sanity.io'}).pathname
   * // '/applications/my-app'
   * ```
   */
  toURL({origin}: {origin: string}): URL {
    return new URL(this.#relativeUrl(), origin)
  }

  /**
   * Returns the same relative URL as {@link UrlBuilder.url}.
   *
   * @example
   * ```ts
   * const builder = new UrlBuilder(
   *   new URL('/applications/my-app', 'https://dashboard.sanity.io'),
   * )
   *
   * `${builder}` // '/applications/my-app'
   * ```
   */
  toString(): string {
    return this.url()
  }

  #relativeUrl(): string {
    return `${this.#url.pathname}${this.#url.search}${this.#url.hash}`
  }

  #create(url: URL): this {
    const Builder = this.constructor as new (url: URL) => this
    return new Builder(url)
  }
}

class CoreApplicationUrlBuilder extends UrlBuilder implements CoreApplicationUrl {
  static readonly namespace = 'applications'

  path(...path: string[]): this {
    return this.append(...splitPath(path))
  }

  encodedPath(path: string): this {
    const trimmed = path.replace(/^\/+/, '')
    if (trimmed === '') return this

    // The pathname setter keeps existing escapes and only encodes what a path can't hold.
    return this.edit((url) => {
      url.pathname = `${url.pathname.replace(/\/$/, '')}/${trimmed}`
    })
  }
}

class MediaLibraryUrlBuilder extends UrlBuilder implements MediaLibraryUrl {
  static readonly namespace = 'media'

  asset(assetId: string): DashboardUrl {
    return this.append('assets', assetId)
  }

  collection(collectionId: string): DashboardUrl {
    return this.append('collections', collectionId)
  }
}

class CanvasUrlBuilder extends UrlBuilder implements CanvasUrl {
  static readonly namespace = 'canvas'

  document(documentId: string): DashboardUrl {
    return this.append('doc', documentId)
  }
}

class StudioUrlBuilder
  extends UrlBuilder
  implements StudioUrl, StudioWorkspaceUrl, StudioIntentUrl
{
  static readonly namespace = 'studios'

  workspace({basePath}: Pick<ApplicationWorkspace, 'basePath'>): StudioWorkspaceUrl {
    // A workspace without a base path is the studio's root.
    return basePath === null ? this : this.append(...splitPath([basePath]))
  }

  intent(intent: 'edit', parameters: EditIntentParameters): StudioIntentUrl
  intent(intent: 'create', parameters: CreateIntentParameters): StudioIntentUrl
  intent(intent: 'release', parameters: ReleaseIntentParameters): StudioIntentUrl
  intent(...args: IntentArguments): StudioIntentUrl {
    return this.append('intent', args[0]).edit((url) => {
      url.pathname = `${url.pathname}/${serializeIntentParameters(intentParametersOf(...args))}/`
    })
  }

  perspective(perspective: string): StudioIntentUrl {
    return this.edit((url) => url.searchParams.set('perspective', perspective))
  }

  comment(commentId: string): StudioIntentUrl {
    return this.edit((url) => {
      const segments = url.pathname.split('/')
      const parametersIndex = segments.length - 2
      const parameters = parseIntentParameters(segments[parametersIndex]!)
      parameters.set('inspect', 'sanity/comments')
      parameters.set('comment', commentId)
      segments[parametersIndex] = serializeIntentParameters(parameters)
      url.pathname = segments.join('/')
    })
  }

  task(taskId: string): DashboardUrl {
    return this.edit((url) => url.searchParams.set('selectedTask', taskId))
  }

  path(...path: string[]): DashboardUrl {
    return this.append(...splitPath(path))
  }
}

/**
 * @beta
 * @category URLs
 */
export interface Urls {
  studios(): DashboardUrl
  studios(appIdOrSlug: string): StudioUrl
  applications(): DashboardUrl
  applications(appIdOrSlug: string): CoreApplicationUrl
  installations(slug: string): InstallationUrl
  mediaLibrary(): MediaLibraryUrl
  canvas(): CanvasUrl
  home(): DashboardUrl
  extend<
    const Builders extends Readonly<
      Record<
        string,
        {
          readonly namespace: string
          new (url: URL): UrlBuilder
        }
      >
    >,
  >(
    builders: Builders & Partial<Record<keyof this, never>>,
  ): this & {readonly [Name in keyof Builders]: () => InstanceType<Builders[Name]>}
}

const createRootBuilder = <Builder extends UrlBuilder>(
  Builder: (new (url: URL) => Builder) & {readonly namespace: string},
  ...segments: string[]
): Builder =>
  new Builder(appendSegments(new URL(relativeUrlBase), [Builder.namespace, ...segments]))

const createUrls = <const Builders extends BuilderRegistry>(
  builders: Builders,
): Urls & BuilderMethods<Builders> => {
  function studios(): DashboardUrl
  function studios(appIdOrSlug: string): StudioUrl
  function studios(appIdOrSlug?: string): DashboardUrl | StudioUrl {
    return appIdOrSlug === undefined
      ? new UrlBuilder(new URL('/studios/', relativeUrlBase))
      : createRootBuilder(StudioUrlBuilder, appIdOrSlug)
  }

  function applications(): DashboardUrl
  function applications(appIdOrSlug: string): CoreApplicationUrl
  function applications(appIdOrSlug?: string): DashboardUrl | CoreApplicationUrl {
    return appIdOrSlug === undefined
      ? new UrlBuilder(new URL('/applications/', relativeUrlBase))
      : createRootBuilder(CoreApplicationUrlBuilder, appIdOrSlug)
  }

  const methods = Object.fromEntries(
    Object.entries(builders).map(([name, Builder]) => [name, () => createRootBuilder(Builder)]),
  )

  const urls = {
    studios,
    applications,
    // An installation has no namespace: the Dashboard serves it at its slug.
    installations: (slug: string): InstallationUrl =>
      new CoreApplicationUrlBuilder(appendSegments(new URL(relativeUrlBase), [slug])),
    mediaLibrary: () => createRootBuilder(MediaLibraryUrlBuilder),
    canvas: () => createRootBuilder(CanvasUrlBuilder),
    home: () => new UrlBuilder(new URL(relativeUrlBase)),
    extend<const AddedBuilders extends BuilderRegistry>(addedBuilders: AddedBuilders) {
      const namespaces = new Set([
        '',
        StudioUrlBuilder.namespace,
        CoreApplicationUrlBuilder.namespace,
        MediaLibraryUrlBuilder.namespace,
        CanvasUrlBuilder.namespace,
        ...Object.values(builders).map((Builder) => Builder.namespace),
      ])

      for (const [name, Builder] of Object.entries(addedBuilders)) {
        if (name in urls || name in methods) {
          throw new Error(`URL builder "${name}" already exists`)
        }
        if (namespaces.has(Builder.namespace)) {
          throw new Error(`URL namespace "${Builder.namespace}" already exists`)
        }
        namespaces.add(Builder.namespace)
      }

      return createUrls({...builders, ...addedBuilders})
    },
  }

  return Object.assign(urls, methods) as Urls & BuilderMethods<Builders>
}

/**
 * @beta
 * @category URLs
 */
export const urlFor: Urls = createUrls({})
