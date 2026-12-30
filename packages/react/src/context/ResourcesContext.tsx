import {type DocumentResource, type SanityInstance} from '@sanity/sdk'
import {createContext} from 'react'

/** Context for resources.
 * @beta
 */
export const ResourcesContext = createContext<Record<string, DocumentResource>>({})

/** The app's instance, only when organization resource inference is enabled. */
export const InferenceContext = createContext<SanityInstance | undefined>(undefined)
