import {Flex} from '@sanity/ui'
import {type ComponentProps, type ReactNode, useContext} from 'react'

import {SanityInstanceContext} from '../../context/SanityInstanceContext'
import {usePanel} from '../../hooks/dashboard/usePanel'

type AppPanelRootProps = Omit<
  ComponentProps<typeof Flex>,
  'as' | 'flexDirection' | 'height' | 'overflow'
>

/**
 * Renders the root of a panel view: a full-height column that keeps `Header`, `Banner`, and
 * `Footer` fixed while `Body` scrolls.
 *
 * @remarks
 * Wrap the other `AppPanel` components in it. Requires a `SanityApp` or `ResourceProvider`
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
 *       <AppPanel.Root>
 *         <AppPanel.Header note="12 documents" />
 *         <AppPanel.Body>…</AppPanel.Body>
 *         <AppPanel.Footer>
 *           <AppPanel.Button text="Clear all" />
 *         </AppPanel.Footer>
 *       </AppPanel.Root>
 *     </SanityApp>
 *   )
 * }
 * ```
 */
export function AppPanelRoot(props: AppPanelRootProps): ReactNode {
  if (!useContext(SanityInstanceContext)) {
    throw new Error(
      'AppPanel.Root needs a SanityApp or ResourceProvider above it. Render AppPanel.Root inside SanityApp in your panel component.',
    )
  }

  usePanel()

  return <Flex {...props} flexDirection="column" height="100%" overflow="hidden" />
}
