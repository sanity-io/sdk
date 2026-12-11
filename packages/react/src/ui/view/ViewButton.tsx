import {Button} from '@sanity/ui'
import {type ComponentProps, type ReactNode} from 'react'

type ViewButtonProps = Omit<ComponentProps<typeof Button>, 'level'> & {
  level?: Exclude<ComponentProps<typeof Button>['level'], 'primary'>
}

/**
 * Renders a Sanity UI `Button` for header, banner, and footer controls.
 *
 * @remarks
 * Defaults to `level="tertiary"`. Doesn't accept `primary`, so controls fit visually with the
 * view.
 *
 * @beta
 * @category Components
 */
export function ViewButton({level = 'tertiary', ...props}: ViewButtonProps): ReactNode {
  return <Button {...props} level={level} />
}
