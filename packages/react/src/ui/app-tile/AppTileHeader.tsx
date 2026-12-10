import {type ReactNode} from 'react'

import {useTile} from '../../hooks/dashboard/useTile'
import {ViewHeader, type ViewHeaderProps} from '../view/ViewHeader'

export function AppTileHeader({level = 3, title, ...props}: Partial<ViewHeaderProps>): ReactNode {
  const {view} = useTile()

  return <ViewHeader {...props} level={level} title={title ?? view.title} />
}
