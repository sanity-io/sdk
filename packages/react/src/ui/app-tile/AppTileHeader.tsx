import {type ReactNode} from 'react'

import {useTile} from '../../hooks/dashboard/useTile'
import {ViewHeader, type ViewHeaderProps} from '../view/ViewHeader'

type AppTileHeaderProps = Omit<ViewHeaderProps, 'title'> & {
  title?: ReactNode
}

export function AppTileHeader({level = 3, title, ...props}: AppTileHeaderProps): ReactNode {
  const {view} = useTile()

  return <ViewHeader {...props} level={level} title={title ?? view.title} />
}
