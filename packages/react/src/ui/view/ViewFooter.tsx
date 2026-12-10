import {Box} from '@sanity/ui'
import {type ComponentProps, type ReactNode} from 'react'

type ViewFooterProps = Omit<ComponentProps<typeof Box>, 'as' | 'flexShrink'>

export function ViewFooter({padding = 2, ...props}: ViewFooterProps): ReactNode {
  return <Box padding={padding} {...props} flexShrink={0} />
}
