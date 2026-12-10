import {Button} from '@sanity/ui'
import {type ComponentProps, type ReactNode} from 'react'

type ViewButtonProps = Omit<ComponentProps<typeof Button>, 'level'> & {
  level?: Exclude<ComponentProps<typeof Button>['level'], 'primary'>
}

export function ViewButton({level = 'tertiary', ...props}: ViewButtonProps): ReactNode {
  return <Button {...props} level={level} />
}
