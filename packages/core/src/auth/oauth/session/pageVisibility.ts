import {defer, fromEvent, NEVER} from 'rxjs'
import {distinctUntilChanged, map} from 'rxjs/operators'

import {type OAuthSessionHost} from './types'

/**
 * A browser page as a session's host: idle while the page is hidden. Outside a browser it is
 * never idle.
 *
 * @beta
 */
export const pageVisibilityHost: OAuthSessionHost = {
  isIdle: () => typeof document !== 'undefined' && document.hidden,
  // Read when subscribed, so a document stubbed or created later counts.
  idleChanges: defer(() =>
    typeof document === 'undefined'
      ? NEVER
      : fromEvent(document, 'visibilitychange').pipe(
          map(() => document.hidden),
          distinctUntilChanged(),
        ),
  ),
}
