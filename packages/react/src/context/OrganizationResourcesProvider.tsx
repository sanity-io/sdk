import {type DocumentResource} from '@sanity/sdk'
import {type ReactElement, type ReactNode} from 'react'

import {useSanityInstance} from '../hooks/context/useSanityInstance'
import {InferenceContext, ResourcesContext} from './ResourcesContext'

/** Let consumers opt into discovery without waiting for the Dashboard at app startup. */
export function OrganizationResourcesProvider({
  resources = {},
  inferMediaLibraryAndCanvas,
  children,
}: {
  resources?: Record<string, DocumentResource>
  inferMediaLibraryAndCanvas?: boolean
  children: ReactNode
}): ReactElement {
  const instance = useSanityInstance()
  return (
    <InferenceContext.Provider value={inferMediaLibraryAndCanvas ? instance : undefined}>
      <ResourcesContext.Provider value={resources}>{children}</ResourcesContext.Provider>
    </InferenceContext.Provider>
  )
}
