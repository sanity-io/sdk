import {SanityApp} from '@sanity/sdk-react'
import {AppTile} from '@sanity/sdk-react/components'
import {type JSX} from 'react'

export default function ReleaseStatusTile(): JSX.Element {
  return (
    <SanityApp fallback={null}>
      <AppTile>
        <AppTile.Header />
        <AppTile.Body>Spring drop: 3 documents left to review</AppTile.Body>
      </AppTile>
    </SanityApp>
  )
}
