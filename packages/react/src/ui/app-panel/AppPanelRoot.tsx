import {Flex} from '@sanity/ui'
import {type ComponentProps, type ReactNode, useContext} from 'react'

import {SanityInstanceContext} from '../../context/SanityInstanceContext'
import {usePanel} from '../../hooks/dashboard/usePanel'

type AppPanelRootProps = Omit<
  ComponentProps<typeof Flex>,
  'as' | 'flexDirection' | 'height' | 'overflow'
>

export function AppPanelRoot(props: AppPanelRootProps): ReactNode {
  if (!useContext(SanityInstanceContext)) {
    throw new Error(
      'AppPanel.Root needs a SanityApp or ResourceProvider above it. Render AppPanel.Root inside SanityApp in your panel component.',
    )
  }

  usePanel()

  return <Flex {...props} flexDirection="column" height="100%" overflow="hidden" />
}
