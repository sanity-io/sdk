import {ViewBanner} from '../view/ViewBanner'
import {ViewBody} from '../view/ViewBody'
import {ViewButton} from '../view/ViewButton'
import {ViewFooter} from '../view/ViewFooter'
import {AppTileHeader} from './AppTileHeader'
import {AppTileRoot} from './AppTileRoot'

/**
 * Renders the root of a tile view: a full-height column that keeps `Header`, `Banner`, and
 * `Footer` fixed while `Body` scrolls.
 *
 * @remarks
 * Wrap the `AppTile.*` components in it. Sets `data-size` to the tile's declared size.
 * Throws outside a tile view.
 *
 * @beta
 * @category Components
 * @example
 * ```tsx
 * import {AppTile} from '@sanity/sdk-react/components'
 *
 * export default function ReleaseStatusTile() {
 *   return (
 *     <AppTile>
 *       <AppTile.Header note="3 releases" />
 *       <AppTile.Body>…</AppTile.Body>
 *     </AppTile>
 *   )
 * }
 * ```
 */
export const AppTile = Object.assign(AppTileRoot, {
  Banner: ViewBanner,
  Body: ViewBody,
  Button: ViewButton,
  Footer: ViewFooter,
  Header: AppTileHeader,
})
