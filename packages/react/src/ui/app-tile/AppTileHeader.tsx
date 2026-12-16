import {type ReactNode} from 'react'

import {useTile} from '../../hooks/dashboard/useTile'
import {ViewHeader, type ViewHeaderProps} from '../view/ViewHeader'

/**
 * Renders the tile's title as an `h3`, and its actions.
 *
 * @remarks
 * `title` defaults to the view's title.
 *
 * @beta
 * @category Components
 */
export function AppTileHeader({level = 3, title, ...props}: Partial<ViewHeaderProps>): ReactNode {
  const {view} = useTile()

  return <ViewHeader {...props} level={level} title={title ?? view.title} />
}
