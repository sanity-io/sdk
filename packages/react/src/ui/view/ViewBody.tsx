import {Box} from '@sanity/ui'
import {type ComponentProps, type ReactNode} from 'react'

type ViewBodyProps = Omit<ComponentProps<typeof Box>, 'as' | 'flexBasis' | 'flexGrow' | 'overflow'>

export function ViewBody({className, hidden, padding = 2, ...props}: ViewBodyProps): ReactNode {
  return (
    <div className="sanity-sdk-scroll-area">
      {!hidden && <div className="sanity-sdk-scroll-edge" data-edge="top" />}
      <Box
        {...props}
        className={className ? `sanity-sdk-scroller ${className}` : 'sanity-sdk-scroller'}
        flexBasis="0%"
        flexGrow={1}
        hidden={hidden}
        overflow="auto"
        padding={padding}
      />
      {!hidden && <div className="sanity-sdk-scroll-edge" data-edge="bottom" />}
    </div>
  )
}
