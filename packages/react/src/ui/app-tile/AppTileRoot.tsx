import {Flex} from '@sanity/ui'
import {type ComponentProps, type ReactNode} from 'react'

import {useTile} from '../../hooks/dashboard/useTile'

type AppTileRootProps = Omit<
  ComponentProps<typeof Flex>,
  'as' | 'flexDirection' | 'height' | 'overflow' | 'radius' | 'shadow' | 'tone'
>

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
