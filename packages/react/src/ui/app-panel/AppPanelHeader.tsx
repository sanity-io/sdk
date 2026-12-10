import {CloseIcon} from '@sanity/icons/Close'
import {IconButton} from '@sanity/ui'
import {type ReactNode} from 'react'

import {usePanel} from '../../hooks/dashboard/usePanel'
import {ViewHeader, type ViewHeaderProps} from '../view/ViewHeader'

type AppPanelHeaderProps = Omit<ViewHeaderProps, 'title'> & {
  closeLabel?: string
  title?: ReactNode
}

export function AppPanelHeader({
  actions,
  closeLabel = 'Close panel',
  title,
  ...props
}: AppPanelHeaderProps): ReactNode {
  const {view, onClose} = usePanel()

  return (
    <ViewHeader
      {...props}
      actions={
        <>
          {actions}
          <IconButton aria-label={closeLabel} icon={CloseIcon} level="tertiary" onClick={onClose} />
        </>
      }
      title={title ?? view.title}
    />
  )
}
