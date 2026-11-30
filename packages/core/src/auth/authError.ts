/**
 * Signing in failed. `AuthBoundary` throws every sign-in failure as one. Subclasses, such as
 * {@link OAuthError}, describe a specific failure; any other error is wrapped, with the original
 * as `cause`.
 *
 * @public
 */
export class AuthError extends Error {
  /** Creates an error with the standard `cause` option. */
  constructor(message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'AuthError'
  }
}

/**
 * Returns `error` if it's already an `AuthError`, otherwise wraps it in one.
 *
 * @internal
 */
export function toAuthError(error: unknown): AuthError {
  if (error instanceof AuthError) return error
  const message =
    typeof error === 'object' && !!error && 'message' in error && typeof error.message === 'string'
      ? error.message
      : ''
  return new AuthError(message, {cause: error})
}
