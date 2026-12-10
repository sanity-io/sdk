import {Button} from '@sanity/ui'
import {type ComponentProps, type ReactNode} from 'react'

type ViewButtonProps = Omit<ComponentProps<typeof Button>, 'level'> & {
  level?: 'secondary' | 'tertiary'
}

export function ViewButton({level = 'tertiary', ...props}: ViewButtonProps): ReactNode {
  return <Button {...props} level={level} />
}
