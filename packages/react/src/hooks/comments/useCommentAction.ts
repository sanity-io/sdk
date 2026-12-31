import {type DocumentResource, type PerspectiveHandle, type SanityInstance} from '@sanity/sdk'
import {useCallback, useContext} from 'react'

import {PerspectiveContext} from '../../context/PerspectiveContext'
import {useSanityInstance} from '../context/useSanityInstance'
import {useRunWithResources} from '../helpers/useNamedResources'
import {
  normalizeResourceOptions,
  useEffectiveContextResource,
} from '../helpers/useNormalizedResourceOptions'
import {trackHookUsage} from '../helpers/useTrackHookUsage'

type Resolvable = {
  resource?: DocumentResource
  resourceName?: string
  projectId?: string
  dataset?: string
  perspective?: PerspectiveHandle['perspective']
}

type RunCommentAction = <T extends Resolvable, R>(
  options: T,
  action: (
    sdk: SanityInstance,
    options: Omit<T, 'resourceName' | 'projectId' | 'dataset'>,
  ) => Promise<R>,
) => Promise<R>

/** Resolve the target at call time for both comment APIs. */
export function useCommentAction(): RunCommentAction {
  const instance = useSanityInstance()
  trackHookUsage(instance, 'useCommentActions')
  const run = useRunWithResources()
  const resource = useEffectiveContextResource()
  const perspective = useContext(PerspectiveContext)

  return useCallback<RunCommentAction>(
    (options, action) =>
      run(options, (resources) =>
        action(instance, normalizeResourceOptions(options, resources, resource, perspective)),
      ),
    [instance, run, resource, perspective],
  )
}
