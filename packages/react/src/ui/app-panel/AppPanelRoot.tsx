import {Flex} from '@sanity/ui'
import {type ComponentProps, type ReactNode} from 'react'

import {usePanel} from '../../hooks/dashboard/usePanel'

type AppPanelRootProps = Omit<
  ComponentProps<typeof Flex>,
  'as' | 'flexDirection' | 'height' | 'overflow'
>

export function AppPanelRoot(props: AppPanelRootProps): ReactNode {
  usePanel()

  return <Flex {...props} flexDirection="column" height="100%" overflow="hidden" />
}
