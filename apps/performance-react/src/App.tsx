import {type DocumentResource, SanityApp} from '@sanity/sdk-react'
import {type ReactNode} from 'react'

import {PerformanceHarness, PerformanceScreen} from './PerformanceScreen'

const options = window.__SDK_PERFORMANCE__ ?? {screen: 'dataset'}
const resources: Record<string, DocumentResource> = {
  default: {
    projectId: import.meta.env['SANITY_APP_E2E_PROJECT_ID'],
    dataset: import.meta.env['SANITY_APP_E2E_DATASET_0'],
  },
}
if (options.explicitOrgResources) {
  resources['media-library'] = {mediaLibraryId: import.meta.env['SANITY_APP_E2E_MEDIA_LIBRARY_ID']}
  resources['canvas'] = {canvasId: import.meta.env['SANITY_APP_E2E_CANVAS_ID']}
}

/** Isolated SDK workloads, mounted by a measured click after the app's modules load. */
export default function App(): ReactNode {
  return (
    <PerformanceHarness>
      <SanityApp
        config={{auth: {apiHost: 'https://api.sanity.work'}}}
        resources={resources}
        inferMediaLibraryAndCanvas={options.inferResources}
        fallback={<p>Loading SDK</p>}
      >
        <PerformanceScreen options={options} />
      </SanityApp>
    </PerformanceHarness>
  )
}
