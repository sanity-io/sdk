import {SanityApp} from '@sanity/sdk-react'
import {AppPanel} from '@sanity/sdk-react/components'
import {List} from '@sanity/ui'
import {type JSX} from 'react'

const DOCUMENTS = ['Trailhead Shell Jacket', 'Ridgeline Down Vest', 'Summit Merino Base Layer']

export default function WatchlistPanel(): JSX.Element {
  return (
    <SanityApp fallback={null}>
      <AppPanel.Root>
        <AppPanel.Header />
        <AppPanel.Body>
          <List>
            {DOCUMENTS.map((title) => (
              <List.Item key={title}>
                <List.ItemButton text={title} />
              </List.Item>
            ))}
          </List>
        </AppPanel.Body>
      </AppPanel.Root>
    </SanityApp>
  )
}
