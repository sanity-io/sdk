import {Flex} from '@sanity/ui'
import {type ComponentProps, type ReactNode} from 'react'

import {useTile} from '../../hooks/dashboard/useTile'

type AppTileRootProps = Omit<
  ComponentProps<typeof Flex>,
  'as' | 'flexDirection' | 'height' | 'overflow' | 'radius' | 'shadow' | 'tone'
>

/**
 * Renders the root of a tile view: a full-height column that keeps `Header`, `Banner`, and
 * `Footer` fixed while `Body` scrolls.
 *
 * @remarks
 * Wrap the other `AppTile` components in it. Sets `data-size` to the tile's declared size.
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
 *     <AppTile.Root>
 *       <AppTile.Header note="3 releases" />
 *       <AppTile.Body>…</AppTile.Body>
 *     </AppTile.Root>
 *   )
 * }
 * ```
 */
export function AppTileRoot(props: AppTileRootProps): ReactNode {
  const {view} = useTile()

  return (
    <Flex
      data-size={view.metadata.size}
      {...props}
      flexDirection="column"
      height="100%"
      overflow="hidden"
      radius={5}
      shadow={1}
      tone="default"
    />
  )
}
