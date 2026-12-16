import {Box, Flex, Text} from '@sanity/ui'
import {type ReactNode} from 'react'

export interface ViewHeaderProps {
  /**
   * Controls for the whole view, such as refresh. Render at the end of the title row.
   */
  actions?: ReactNode
  /**
   * Content under the title row, such as tabs or a search field.
   */
  below?: ReactNode
  /**
   * Heading level of the title, `h2` to `h4`.
   */
  level?: 2 | 3 | 4
  /**
   * Secondary text after the title, such as a document count.
   * @remarks Rendered outside the heading, so it isn't part of the title's accessible name.
   */
  note?: ReactNode
  /**
   * Heading text.
   */
  title: ReactNode
}

export function ViewHeader({actions, below, level = 2, note, title}: ViewHeaderProps): ReactNode {
  return (
    <Box flexShrink={0} padding={2}>
      <Flex alignItems="center">
        <Flex alignItems="center" flexBasis="0%" flexGrow={1} gap={1} minWidth="0" padding={3}>
          <Box minWidth="0">
            <Text as={`h${level}`} size={1} truncate={1} weight="medium">
              {title}
            </Text>
          </Box>

          {note && (
            <Box minWidth="0">
              <Text muted size={1} truncate={1}>
                <span aria-hidden="true">&middot;</span> {note}
              </Text>
            </Box>
          )}
        </Flex>

        {actions && (
          <Flex flexShrink={0} gap={1}>
            {actions}
          </Flex>
        )}
      </Flex>

      {below && <Box padding={1}>{below}</Box>}
    </Box>
  )
}
