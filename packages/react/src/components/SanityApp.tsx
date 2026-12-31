import {type DocumentResource, type SanityConfig} from '@sanity/sdk'
import {isMessageBusEnvironment, isStudioConfig} from '@sanity/sdk/_internal'
import {type ReactElement, useContext, useEffect, useMemo} from 'react'

import {SDKStudioContext, type StudioWorkspaceHandle} from '../context/SDKStudioContext'
import {SDKProvider} from './SDKProvider'
import {isInIframe, isLocalUrl} from './utils'

/**
 * @public
 * @category Types
 * @category Components
 */
export interface SanityAppProps {
  /**
   * One or more SanityConfig objects providing a project ID and dataset name.
   * Optional when `SanityApp` is rendered inside an `SDKStudioContext` provider
   * (e.g. inside Sanity Studio) — the config is derived from the workspace
   * automatically.
   */
  config?: SanityConfig | SanityConfig[]
  resources?: Record<string, DocumentResource>
  children: React.ReactNode
  /* Fallback content to show when child components are suspending. Same as the `fallback` prop for React Suspense. */
  fallback: React.ReactNode
  /**
   * Set this to automatically fetch and register the organization's media library and canvas as named resources.
   * These resources will be available to hooks as `media-library` and `canvas`.
   *
   * The SDK App must be running in the organization's Dashboard to use this feature.
   *
   * @example
   * ```tsx
   *
   * const MyApp = () => {
   *   // should "just work" because of inferMediaLibraryAndCanvas.
   *   const {data: assets} = useDocuments({
   *     documentType: 'sanity.asset',
   *     resourceName: 'media-library',
   *   })
   *   return (
   *     <div>
   *       {assets.map((asset) => (
   *         <div key={asset._id}>{asset.originalFilename}</div>
   *       ))}
   *     </div>
   *   )
   * }
   * <SanityApp inferMediaLibraryAndCanvas>
   *   <MyApp />
   * </SanityApp>
   * ```
   */
  inferMediaLibraryAndCanvas?: boolean
}

const REDIRECT_URL = 'https://sanity.io/welcome'

/**
 * Derive a SanityConfig from a Studio workspace handle.
 * Maps the workspace's projectId, dataset, and reactive credential into
 * the SDK's config shape.
 */
function deriveConfigFromWorkspace(workspace: StudioWorkspaceHandle): SanityConfig {
  const {token, credential} = workspace.auth
  return {
    projectId: workspace.projectId,
    dataset: workspace.dataset,
    studio: {
      authenticated: workspace.authenticated,
      // `credential` is what the Studio gives its own clients as `auth`. Older Studios only give a token.
      auth: credential ?? (token ? {token} : undefined),
    },
  }
}

/**
 * @public
 *
 * The SanityApp component provides your Sanity application with access to your Sanity configuration,
 * as well as application context and state which is used by the Sanity React hooks. Your application
 * must be wrapped with the SanityApp component to function properly.
 *
 * The `config` prop on the SanityApp component accepts either a single {@link SanityConfig} object, or an array of them.
 * This allows your app to work with one or more of your organization's datasets.
 *
 * When rendered inside a Sanity Studio that provides `SDKStudioContext`, the `config` prop is
 * optional — `SanityApp` will automatically derive `projectId`, `dataset`, and auth from the
 * Studio workspace.
 *
 * @remarks
 * When passing multiple SanityConfig objects to the `config` prop, the first configuration in the array becomes the default
 * configuration used by the App SDK Hooks.
 *
 * When both `config` and `SDKStudioContext` are available, the explicit `config` takes precedence.
 *
 * @category Components
 * @param props - Your Sanity configuration and the React children to render
 * @returns Your Sanity application, integrated with your Sanity configuration and application context
 *
 * @example
 * ```tsx
 * import { SanityApp, type SanityConfig } from '@sanity/sdk-react'
 *
 * import MyAppRoot from './Root'
 *
 * // Single project configuration
 * const mySanityConfig: SanityConfig = {
 *   projectId: 'my-project-id',
 *   dataset: 'production',
 * }
 *
 * // Or multiple project configurations
 * const multipleConfigs: SanityConfig[] = [
 *   // Configuration for your main project. This will be used as the default project for hooks.
 *   {
 *     projectId: 'marketing-website-project',
 *     dataset: 'production',
 *   },
 *   // Configuration for a separate blog project
 *   {
 *     projectId: 'blog-project',
 *     dataset: 'production',
 *   },
 *   // Configuration for a separate ecommerce project
 *   {
 *     projectId: 'ecommerce-project',
 *     dataset: 'production',
 *   }
 * ]
 *
 * export default function MyApp() {
 *   return (
 *     <SanityApp config={mySanityConfig} fallback={<div>Loading…</div>}>
 *       <MyAppRoot />
 *     </SanityApp>
 *   )
 * }
 * ```
 */
export function SanityApp({
  children,
  fallback,
  config: configProp,
  ...props
}: SanityAppProps): ReactElement {
  const studioWorkspace = useContext(SDKStudioContext)

  // Derive config: explicit config takes precedence, then Studio context
  const resolvedConfig = useMemo(() => {
    if (configProp) return configProp
    if (studioWorkspace) return deriveConfigFromWorkspace(studioWorkspace)
    return []
  }, [configProp, studioWorkspace])

  const shouldRedirect = !isInIframe() && !isMessageBusEnvironment() && !isLocalUrl(window)

  useEffect(() => {
    let timeout: NodeJS.Timeout | undefined
    const primaryConfig = Array.isArray(resolvedConfig) ? resolvedConfig[0] : resolvedConfig
    const shouldRedirectWithoutConfig =
      configProp === undefined && !studioWorkspace && !primaryConfig

    if (
      shouldRedirect &&
      (shouldRedirectWithoutConfig || (!!primaryConfig && !isStudioConfig(primaryConfig)))
    ) {
      // If the app is not running in an iframe and is not a local url, redirect to core.
      timeout = setTimeout(() => {
        // eslint-disable-next-line no-console
        console.warn('Redirecting to core', REDIRECT_URL)
        window.location.replace(REDIRECT_URL)
      }, 1000)
    }
    return () => clearTimeout(timeout)
  }, [configProp, resolvedConfig, shouldRedirect, studioWorkspace])

  return (
    <SDKProvider {...props} fallback={fallback} config={resolvedConfig}>
      {children}
    </SDKProvider>
  )
}
