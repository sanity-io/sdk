import {isDashboardEnvironment, isStudioConfig} from '@sanity/sdk/_internal'
import {useCallback} from 'react'

import {useLogOut} from '../../hooks/auth/useLogOut'
import {useSanityInstance} from '../../hooks/context/useSanityInstance'

/**
 * Returns a handler that signs out and resets the error boundary, or
 * `undefined` when signing out can't switch the account.
 */
export function useSwitchAccount(
  resetErrorBoundary: () => void,
): (() => Promise<void>) | undefined {
  const logout = useLogOut()
  const instance = useSanityInstance()

  const handleSignOut = useCallback(async () => {
    await logout()
    resetErrorBoundary()
  }, [logout, resetErrorBoundary])

  // Signing out only helps when the SDK owns the session. The dashboard and
  // Studio own theirs, and a static token survives logout.
  const ownsSession = !(
    isDashboardEnvironment(instance) ||
    isStudioConfig(instance.config) ||
    instance.config.auth?.token
  )
  if (!ownsSession) {
    return undefined
  }

  return handleSignOut
}
