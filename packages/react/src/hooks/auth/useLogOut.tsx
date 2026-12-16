import {logout, type SanityInstance} from '@sanity/sdk'

import {createCallbackHook} from '../helpers/createCallbackHook'

/**
 * Hook to log out of the current session. The function takes no arguments, so it can be passed
 * straight to an `onClick`, which would otherwise hand it the click event as options.
 * @internal
 * @returns A function to log out of the current session
 */
export const useLogOut = createCallbackHook((instance: SanityInstance) => logout(instance))
