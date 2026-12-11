import {CloseIcon} from '@sanity/icons/Close'
import {IconButton} from '@sanity/ui'
import {type ReactNode} from 'react'

import {usePanel} from '../../hooks/dashboard/usePanel'
import {ViewHeader, type ViewHeaderProps} from '../view/ViewHeader'

type AppPanelHeaderProps = Partial<ViewHeaderProps> & {
  /**
   * `aria-label` of the close button.
   * @remarks Set it to translate the label.
   */
  closeLabel?: string
}

/**
 * Renders the panel's title as an `h2`, its actions, and a button that closes the panel.
 *
 * @remarks
 * `title` defaults to the view's title. `actions` render before the close button.
 *
 * @beta
 * @category Components
 */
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
