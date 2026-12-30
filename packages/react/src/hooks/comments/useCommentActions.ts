import {type DocumentResource, type PerspectiveHandle} from '@sanity/sdk'
import {
  addReaction,
  type Comment,
  createComment,
  type CreateCommentOptions,
  type ReactionOptions,
  removeComment,
  type RemoveCommentOptions,
  removeReaction,
  replyToComment,
  type ReplyToCommentOptions,
  setCommentStatus,
  type SetCommentStatusOptions,
  updateComment,
  updateCommentAnchor,
  type UpdateCommentAnchorOptions,
  type UpdateCommentOptions,
} from '@sanity/sdk/collaboration'
import {useContext, useMemo} from 'react'

import {PerspectiveContext} from '../../context/PerspectiveContext'
import {useSanityInstance} from '../context/useSanityInstance'
import {useRunWithResources} from '../helpers/useNamedResources'
import {
  normalizeResourceOptions,
  useEffectiveContextResource,
  type WithResourceNameSupport,
} from '../helpers/useNormalizedResourceOptions'
import {trackHookUsage} from '../helpers/useTrackHookUsage'

/**
 * @beta
 * @category Types
 * @category Comments
 */
export interface CommentActions {
  /** Starts a thread on one of a document's fields. */
  createComment: (options: WithResourceNameSupport<CreateCommentOptions>) => Promise<Comment>
  /** Adds a reply to an existing thread. */
  replyToComment: (options: WithResourceNameSupport<ReplyToCommentOptions>) => Promise<Comment>
  /** Rewrites a comment's message. */
  updateComment: (options: WithResourceNameSupport<UpdateCommentOptions>) => Promise<void>
  /**
   * Re-anchors a comment to a different run of text, without marking it edited.
   */
  updateCommentAnchor: (
    options: WithResourceNameSupport<UpdateCommentAnchorOptions>,
  ) => Promise<void>
  /** Resolves or reopens a thread. Pass the thread's first comment. */
  setCommentStatus: (options: WithResourceNameSupport<SetCommentStatusOptions>) => Promise<void>
  /** Deletes a comment, and its replies when it starts a thread. */
  removeComment: (options: WithResourceNameSupport<RemoveCommentOptions>) => Promise<void>
  /** Adds the current user's reaction to a comment. */
  addReaction: (options: WithResourceNameSupport<ReactionOptions>) => Promise<void>
  /** Removes the current user's reaction from a comment. */
  removeReaction: (options: WithResourceNameSupport<ReactionOptions>) => Promise<void>
}

type Resolvable = {
  resource?: DocumentResource
  resourceName?: string
  projectId?: string
  dataset?: string
  perspective?: PerspectiveHandle['perspective']
}

/**
 * Returns the comment write actions, bound to the current instance.
 *
 * Each writes optimistically: the change shows immediately and is rolled back
 * if the server rejects it, so an app can render straight from
 * {@link useCommentThreads} without tracking pending state itself.
 *
 * Creating is the exception, and `replyToComment` counts as creating. A comment
 * that fails to post stays on screen carrying `state.createError` rather than
 * disappearing, so passing the same `commentId` again retries it instead of
 * losing what someone typed.
 *
 * The resource is resolved when an action is called rather than when the hook
 * runs, so one set of callbacks works across several resources. Pass `resource`
 * or `resourceName` per call to choose; otherwise the surrounding
 * `ResourceProvider` decides. The organization the comments live in is
 * resolved per call as well: the one the Dashboard opened the app in, else
 * `organizationId` on the Sanity config, else the organization owning the
 * resource's project. It cannot be passed on the call.
 *
 * @category Comments
 * @function
 * @returns The write actions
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
 * @beta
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
      updateCommentAnchor: (options) => resolve(options, updateCommentAnchor),
      setCommentStatus: (options) => resolve(options, setCommentStatus),
      removeComment: (options) => resolve(options, removeComment),
      addReaction: (options) => resolve(options, addReaction),
      removeReaction: (options) => resolve(options, removeReaction),
    }
  }, [contextPerspective, contextResource, instance, run])
}
