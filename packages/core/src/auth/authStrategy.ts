import {type ClientConfig, type SanityClient} from '@sanity/client'

import {type AuthConfig} from '../config/authConfig'
import {type AuthMethodOptions, type AuthState, type DashboardContext} from './authStore'
import {type OAuthTokens} from './oauth/types'

/**
 * The result returned by each auth strategy's `getInitialState` function.
 * Provides the auth store with the initial auth state and the options needed
 * to run the store.
 *
 * @internal
 */
export interface AuthStrategyResult {
  authState: AuthState
  storageKey: string
  storageArea: Storage | undefined
  authMethod: AuthMethodOptions
  dashboardContext: DashboardContext
  oauthTokens?: OAuthTokens
}

/**
 * Shared options that every auth strategy receives.
 * Extracted from the instance config once and passed through.
 *
 * @internal
 */
export interface AuthStrategyOptions {
  authConfig: AuthConfig
  projectId: string | undefined
  initialLocationHref: string
  clientFactory: (config: ClientConfig) => SanityClient
  /**
   * Whether a Studio workspace gives the SDK its credential (see
   * `hasStudioAuthSource`). When it does, the studio auth strategy follows it
   * instead of discovering tokens from localStorage or cookies.
   */
  hasStudioAuthSource?: boolean
}
