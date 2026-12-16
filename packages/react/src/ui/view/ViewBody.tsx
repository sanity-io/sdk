import {Box} from '@sanity/ui'
import {type ComponentProps, type ReactNode} from 'react'

import {bottomEdge, scrollArea, scrollEdge, scroller, topEdge} from './ViewBody.css'

type ViewBodyProps = Omit<ComponentProps<typeof Box>, 'as' | 'flexBasis' | 'flexGrow' | 'overflow'>

/**
 * Renders the view's scrollable content area, between the header and the footer. Shows a shadow
 * on an edge while content overflows past it.
 *
 * @beta
 * @category Components
 */
export function ViewBody({className, hidden, padding = 2, ...props}: ViewBodyProps): ReactNode {
  return (
    <div className={scrollArea}>
      {!hidden && <div className={`${scrollEdge} ${topEdge}`} />}
      <Box
        {...props}
        className={className ? `${scroller} ${className}` : scroller}
        flexBasis="0%"
        flexGrow={1}
        hidden={hidden}
        overflow="auto"
        padding={padding}
      />
      {!hidden && <div className={`${scrollEdge} ${bottomEdge}`} />}
    </div>
  )
}
