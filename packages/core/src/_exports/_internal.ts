export {getApplicationOrigin} from '../applications/applicationOrigin'
export {toAuthError} from '../auth/authError'
export {isStudioConfig} from '../auth/authMode'
export {getClientAuthState} from '../auth/authStore'
export {
  getProjectAccessErrorDetails,
  getSignInMethodLabel,
  type ProjectAccessErrorDetails,
} from '../auth/projectAccessError'
export {type ApiErrorBody, getClientErrorApiBody} from '../auth/utils'
export {retryRead, retryWithCredential} from '../client/retry'
// only used for memoizing in React, not needed for actual functionality
export {
  getCommentsQueryOptionsKey,
  getDocumentCommentsOptionsKey,
  parseCommentsQueryOptionsKey,
  parseDocumentCommentsOptionsKey,
} from '../comments/commentsOptions'
// only used for memoizing in React, not needed for actual functionality
export {getCommentsOptionsKey, parseCommentsOptionsKey} from '../comments/legacy/commentsOptions'
export {toDashboardApplications, toDashboardViews} from '../dashboard/applications'
export {
  installMessageBus,
  type InstallMessageBusOptions,
  resetMessageBus,
  workerMessages,
} from '../dashboard/messageBus/bus'
export {isMessageBusEnvironment} from '../dashboard/messageBus/environment'
export {
  getDashboardMessageBus,
  isDashboardEnvironment,
  requireDashboardMessageBus,
} from '../dashboard/messageBus/store'
export type {ApplicationStatus, ApplicationStatusUpdate} from '../dashboard/messageBus/topics'
export {getTopicState, resolveTopic} from '../dashboard/messageBus/topicStore'
export {getWorkerClient, type WorkerConnection} from '../dashboard/messageBus/workerStore'
export {DatasetAccessError} from '../document/datasetAccessError'
export {reportError} from '../errorReporting/errorReporter'
export {markSdkError} from '../errorReporting/sdkErrorOrigin'
export {getBusFavoriteState, resolveBusFavorite, setBusFavorite} from '../favorites/busFavorites'
export {buildHistoryChanges, type HistoryChangesOptions} from '../history/historyChanges'
export type {HistoryEventRange} from '../history/historyEventMeta'
export {
  type HistoryEventTransactions,
  observeHistoryEventTransactions,
} from '../history/historyEventTransactions'
// only used for memoizing in React, not needed for actual functionality
export {
  getDocumentHistoryOptionsKey,
  parseDocumentHistoryOptionsKey,
} from '../history/historyOptions'
export {
  getDocumentHistoryErrorState,
  getDocumentHistoryHasMoreState,
  getDocumentHistoryState,
  loadMoreDocumentHistory,
  refetchDocumentHistory,
  resolveDocumentHistory,
} from '../history/historyStore'
export type {HistoryWindowLoadResult} from '../history/historyWindowLoader'
export {type HistoryWindowOptions, loadHistoryWindow} from '../history/historyWindowStore'
export type {
  DocumentHistoryAction,
  DocumentHistoryAuthor,
  DocumentHistoryChange,
  DocumentHistoryChangeAction,
  DocumentHistoryChanges,
  DocumentHistoryEffect,
  DocumentHistoryEvent,
  DocumentHistoryOptions,
  DocumentHistoryRevision,
  DocumentHistoryState,
} from '../history/types'
export {PREVIEW_PROJECTION} from '../preview/previewConstants'
export {transformProjectionToPreview} from '../preview/previewProjectionUtils'
export {getQueryKey, parseQueryKey} from '../query/queryStore' // only used for memoizing in React, not needed for actual functionality
export {
  type CacheTag,
  type CacheWriter,
  type CursorPage,
  defineFetcher,
  defineMutation,
  definePagedFetcher,
  type Fetcher,
  type FetcherDefinition,
  type FetcherSnapshot,
  type MutationDefinition,
  type MutationResult,
  type PagedFetcher,
  type PagedFetcherDefinition,
} from '../store/fetcherStore'
export {getTelemetryManager, initTelemetry, trackHookMounted} from '../telemetry/initTelemetry'
export {getUsersKey, parseUsersKey} from '../users/reducers' // only used for memoizing in React, not needed for actual functionality
export {createGroqSearchFilter} from '../utils/createGroqSearchFilter'
export {randomId, randomUuid} from '../utils/ids'
export {createLogger} from '../utils/logger'
export {isDeepEqual, pickProperties} from '../utils/object'
