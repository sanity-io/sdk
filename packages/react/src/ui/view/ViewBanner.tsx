import {Box, Card, Flex, Icon, Text} from '@sanity/ui'
import {type ComponentProps, type ReactNode} from 'react'

type ViewBannerProps = Omit<ComponentProps<typeof Card>, 'children' | 'tone'> & {
  action?: ReactNode
  children: ReactNode
  icon?: ComponentProps<typeof Icon>['icon']
  tone?: Exclude<ComponentProps<typeof Card>['tone'], 'default'>
}

/**
 * Renders a status message for the whole view, with an optional icon and action.
 *
 * @remarks
 * Place it between `Header` and `Body`. `tone` sets the color and defaults to `neutral`.
 *
 * @beta
 * @category Components
 */
export function ViewBanner({
  action,
  children,
  icon,
  tone = 'neutral',
  ...props
}: ViewBannerProps): ReactNode {
  return (
    <Box flexShrink={0}>
      <Card density="compact" {...props} tone={tone}>
        <Flex alignItems="center" gap={2}>
          <Flex alignItems="flex-start" flexGrow={1} gap={3}>
            {icon && <Icon icon={icon} size={1} />}
            <Box flexGrow={1} minWidth="0">
              <Text size={1}>{children}</Text>
            </Box>
          </Flex>

          {action && <Box flexShrink={0}>{action}</Box>}
        </Flex>
      </Card>
    </Box>
  )
}
