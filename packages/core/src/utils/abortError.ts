/**
 * A cancellation error recognized by name across runtimes and libraries.
 *
 * @internal
 */
export class AbortError extends Error {
  /** Creates a cancellation error with an optional explanation. */
  constructor(message = 'The operation was aborted.') {
    super(message)
    this.name = 'AbortError'
  }
}
