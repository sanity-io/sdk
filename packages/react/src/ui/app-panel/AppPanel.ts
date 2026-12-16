import {ViewBanner} from '../view/ViewBanner'
import {ViewBody} from '../view/ViewBody'
import {ViewButton} from '../view/ViewButton'
import {ViewFooter} from '../view/ViewFooter'
import {AppPanelHeader} from './AppPanelHeader'
import {AppPanelRoot} from './AppPanelRoot'

/**
 * Renders the root of a panel view: a full-height column that keeps `Header`, `Banner`, and
 * `Footer` fixed while `Body` scrolls.
 *
 * @remarks
 * Wrap the `AppPanel.*` components in it. Requires a `SanityApp` or `ResourceProvider`
 * ancestor. Throws outside a panel view.
 *
 * @beta
 * @category Components
 * @example
 * ```tsx
 * import {SanityApp} from '@sanity/sdk-react'
 * import {AppPanel} from '@sanity/sdk-react/components'
 *
 * export default function WatchlistPanel() {
 *   return (
 *     <SanityApp fallback={null}>
 *       <AppPanel>
 *         <AppPanel.Header note="12 documents" />
 *         <AppPanel.Body>…</AppPanel.Body>
 *         <AppPanel.Footer>
 *           <AppPanel.Button text="Clear all" />
 *         </AppPanel.Footer>
 *       </AppPanel>
 *     </SanityApp>
 *   )
 * }
 * ```
 */
export const AppPanel = Object.assign(AppPanelRoot, {
  Banner: ViewBanner,
  Body: ViewBody,
  Button: ViewButton,
  Footer: ViewFooter,
  Header: AppPanelHeader,
})
