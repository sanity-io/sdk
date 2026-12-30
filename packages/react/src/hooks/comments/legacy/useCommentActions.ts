// fallow-ignore-file code-duplication -- deprecated add-on dataset comments, kept alongside hooks/comments/ until removal in the next major
import {
  type Comment,
  createComment,
  type CreateCommentOptions,
  type DocumentResource,
  type PerspectiveHandle,
  removeComment,
  type RemoveCommentOptions,
  replyToComment,
  type ReplyToCommentOptions,
  setCommentStatus,
  type SetCommentStatusOptions,
  updateComment,
  type UpdateCommentOptions,
} from '@sanity/sdk'
import {useContext, useMemo} from 'react'

import {PerspectiveContext} from '../../../context/PerspectiveContext'
import {useSanityInstance} from '../../context/useSanityInstance'
import {useRunWithResources} from '../../helpers/useNamedResources'
import {
  normalizeResourceOptions,
  useEffectiveContextResource,
  type WithResourceNameSupport,
} from '../../helpers/useNormalizedResourceOptions'
import {trackHookUsage} from '../../helpers/useTrackHookUsage'

/**
 * @public
 * @category Types
 * @deprecated The add-on dataset write actions. See `CommentActions` in
 * `@sanity/sdk-react/collaboration`, which adds reactions and re-anchoring.
 */
export interface CommentActions {
  /** Starts a thread on a document, or on one of its fields. */
  createComment: (options: WithResourceNameSupport<CreateCommentOptions>) => Promise<Comment>
  /** Adds a reply to an existing thread. */
  replyToComment: (options: WithResourceNameSupport<ReplyToCommentOptions>) => Promise<Comment>
  /** Rewrites a comment's message. */
  updateComment: (options: WithResourceNameSupport<UpdateCommentOptions>) => Promise<void>
  /** Resolves or reopens a thread. Pass the thread's first comment. */
  setCommentStatus: (options: WithResourceNameSupport<SetCommentStatusOptions>) => Promise<void>
  /** Deletes a comment, and its replies when it starts a thread. */
  removeComment: (options: WithResourceNameSupport<RemoveCommentOptions>) => Promise<void>
}

type Resolvable = {
  resource?: DocumentResource
  resourceName?: string
  projectId?: string
  dataset?: string
  perspective?: PerspectiveHandle['perspective']
}

/**
 * Returns the five comment write actions, bound to the current instance.
 *
 * Each writes optimistically: the change shows immediately and is rolled back
 * if the server rejects it, so an app can render straight from
 * {@link useComments} without tracking pending state itself.
 *
 * Creating is the exception, and `replyToComment` counts as creating. A comment
 * that fails to post stays on screen carrying `_state.createError` rather than
 * disappearing, so passing the same `commentId` again retries it instead of
 * losing what someone typed.
 *
 * The resource is resolved when an action is called rather than when the hook
 * runs, so one set of callbacks works across several resources. Pass `resource`
 * or `resourceName` per call to choose; otherwise the surrounding
 * `ResourceProvider` decides.
 *
 * @category Comments
 * @function
 * @returns The five write actions
 *
 * @example Resolve a thread
 * ```tsx
 * function ResolveButton({commentId}: {commentId: string}) {
 *   const {setCommentStatus} = useCommentActions()
 *
 *   return (
 *     <button onClick={() => setCommentStatus({commentId, status: 'resolved'})}>
 *       Resolve
 *     </button>
 *   )
 * }
 * ```
 *
 * @public
 * @deprecated Comments have moved to the organization collaboration API. Use
 * `useCommentActions` from `@sanity/sdk-react/collaboration`, which writes inline anchors as an
 * `anchor` of offsets rather than a pre-built `selection`. This add-on dataset hook is
 * removed in the next major.
 */
export function useCommentActions(): CommentActions {
  const instance = useSanityInstance()
  trackHookUsage(instance, 'useCommentActions')

  const run = useRunWithResources()
  const contextResource = useEffectiveContextResource()
  const contextPerspective = useContext(PerspectiveContext)

  return useMemo(() => {
    const resolve = <T extends Resolvable, R>(
      options: T,
      action: (
        sdk: typeof instance,
        options: Omit<T, 'resourceName' | 'projectId' | 'dataset'>,
      ) => Promise<R>,
    ) =>
      run(options, (resources) =>
        action(
          instance,
          normalizeResourceOptions(options, resources, contextResource, contextPerspective),
        ),
      )

    return {
      createComment: (options) => resolve(options, createComment),
      replyToComment: (options) => resolve(options, replyToComment),
      updateComment: (options) => resolve(options, updateComment),
      setCommentStatus: (options) => resolve(options, setCommentStatus),
      removeComment: (options) => resolve(options, removeComment),
    }
  }, [contextPerspective, contextResource, instance, run])
}
