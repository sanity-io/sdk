import {type DatasetAccessError} from '@sanity/sdk/_internal'

import {Error} from '../errors/Error'
import styles from '../errors/Error.styles'
import {useSwitchAccount} from './useSwitchAccount'

interface DatasetAccessErrorScreenProps {
  error: DatasetAccessError
  resetErrorBoundary: () => void
}

/**
 * Explains a `DatasetAccessError`: the signed-in account can't read the
 * dataset. The API doesn't say whether the account is missing from the
 * project or has a role without permissions on the dataset, so the screen
 * names neither cause.
 *
 * @internal
 */
export function DatasetAccessErrorScreen({
  error,
  resetErrorBoundary,
}: DatasetAccessErrorScreenProps): React.ReactNode {
  const onSignOut = useSwitchAccount(resetErrorBoundary)

  return (
    <Error
      heading="You don't have access to this dataset"
      cta={onSignOut ? {text: 'Sign out and switch account', onClick: onSignOut} : undefined}
    >
      <p style={styles['paragraph']}>
        {"The account you're signed in with can't read dataset "}
        <code style={styles['code']}>{error.dataset}</code> in project{' '}
        <code style={styles['code']}>{error.projectId}</code>.
      </p>
      <p style={styles['paragraph']}>
        Ask a project administrator for access, or sign in with an account that has it.
      </p>
    </Error>
  )
}
