import {randomId} from '../../utils/ids'
import {type OAuthTokens} from './types'

// Ids for tokens stored without one, until their first refresh stores it
const unstoredSignInIds = new WeakMap<OAuthTokens, string>()

/** A new id for a sign-in. */
export function newSignInId(): string {
  return randomId(16)
}

/**
 * The id of the sign-in `tokens` descend from. Tokens stored with an id carry it. Tokens an
 * older SDK stored without one use their sign-in time, and without that an id made up here,
 * which the next refresh in this tab stores with the new tokens.
 */
export function signInIdOf(tokens: OAuthTokens): string {
  if (tokens.signInId !== undefined) return tokens.signInId
  if (tokens.signedInAt !== undefined) return String(tokens.signedInAt)
  let id = unstoredSignInIds.get(tokens)
  if (!id) {
    id = newSignInId()
    unstoredSignInIds.set(tokens, id)
  }
  return id
}
