import {type AuthSource, type TokenSource} from '@sanity/sdk'
import {createContext} from 'react'

/**
 * Minimal duck-typed interface representing a Sanity Studio workspace.
 * The Studio's `Workspace` type satisfies this naturally — no import
 * dependency on the `sanity` package is required.
 *
 * @public
 * @category Types
 * @category Components
 */
export interface StudioWorkspaceHandle {
  /** The Sanity project ID for this workspace. */
  projectId: string
  /** The dataset name for this workspace. */
  dataset: string
  /**
   * Whether the Studio has determined the user is authenticated.
   * When `true` and the token source emits `null`, the SDK infers
   * cookie-based auth is in use and skips the logged-out state.
   */
  authenticated?: boolean
  /** Authentication state for this workspace. */
  auth: {
    /**
     * Reactive token source from the Studio's auth store.
     * When present, the SDK subscribes for ongoing token sync — the Studio
     * is the single authority for auth and handles token refresh.
     *
     * Optional because Studios before Aug 2022 may not expose it. When
     * absent, the SDK falls back to localStorage/cookie discovery.
     *
     * @deprecated Give `credential`, which `SanityApp` passes instead when
     * both are there. Older Studios only give `token`.
     */
    token?: TokenSource
    /**
     * The Studio's credential, in the shape `@sanity/client` takes for its
     * reactive `auth` option. Wins over `token` when present, and lets the
     * SDK's clients follow renewals without being rebuilt.
     *
     * Optional because older Studios do not expose it.
     */
    credential?: AuthSource
  }
}

/**
 * React context that allows the SDK to auto-detect when it is running
 * inside a Sanity Studio. The Studio provides a workspace handle via this
 * context, and `SanityApp` reads it to derive `projectId`, `dataset`, and
 * a reactive auth token — eliminating the need for manual configuration.
 *
 * @remarks
 * This context is defined in `@sanity/sdk-react` and provided by the Studio.
 * The Studio imports it from this package and wraps its component tree:
 *
 * ```tsx
 * import {SDKStudioContext} from '@sanity/sdk-react'
 *
 * function StudioRoot({children}) {
 *   const workspace = useWorkspace()
 *   return (
 *     <SDKStudioContext.Provider value={workspace}>
 *       {children}
 *     </SDKStudioContext.Provider>
 *   )
 * }
 * ```
 *
 * When `SanityApp` is rendered inside this provider, it auto-configures
 * without any `config` prop:
 *
 * ```tsx
 * <SanityApp fallback={<Loading />}>
 *   <MyComponent />
 * </SanityApp>
 * ```
 *
 * @public
 * @category Components
 */
export const SDKStudioContext = createContext<StudioWorkspaceHandle | null>(null)
SDKStudioContext.displayName = 'SDKStudioContext'
