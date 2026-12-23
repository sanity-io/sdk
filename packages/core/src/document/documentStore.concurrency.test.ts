/**
 * Two-client concurrency rig for the document store.
 *
 * Two real store instances (separate optimistic pipelines, like two machines)
 * are connected to a mock Content Lake that:
 *
 * - holds submitted transactions until the test releases them, so both clients
 *   compute their edits against the same base revision (true concurrency)
 * - applies released transactions with `processMutations` (the SDK's own
 *   content-lake-faithful applier) against the current server state
 * - emits listener mutation events carrying the actual submitted mutations
 *   with `transactionId`/`previousRev`/`resultRev`, to every connected client
 *
 * Every scenario runs twice: once with client A's transaction applied first
 * and once with client B's first. After both transactions settle, both
 * clients must converge to the server's state. Scenario-specific assertions
 * then check for data loss (marker survival). Outcomes that are lossy with
 * the current snapshot-diff rebase are documented in `KNOWN_LOSS` so later
 * phases (DMP squashing, operational rebase) can flip them deliberately.
 */
import {
  type BaseActionOptions,
  type ListenEvent,
  type MutationEvent,
  type SanityClient,
  type WelcomeEvent,
} from '@sanity/client'
import {makePatches, stringifyPatches} from '@sanity/diff-match-patch'
import {DocumentId, getDraftId, getPublishedId} from '@sanity/id-utils'
import {type Mutation, type PatchOperations, type SanityDocument} from '@sanity/types'
import {
  defer,
  delay,
  first,
  firstValueFrom,
  from,
  Observable,
  of,
  ReplaySubject,
  Subject,
} from 'rxjs'
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'

import {getClientState} from '../client/clientStore'
import {type DocumentHandle} from '../config/sanityConfig'
import {bindActionByResource} from '../store/createActionBinder'
import {createSanityInstance, type SanityInstance} from '../store/createSanityInstance'
import {type StateSource} from '../store/createStateSourceAction'
import {randomUuid} from '../utils/ids'
import {editDocument, publishDocument} from './actions'
import {applyDocumentActions} from './applyDocumentActions'
import {
  documentStore,
  getDocumentState,
  getDocumentSyncStatus,
  resolveDocument,
} from './documentStore'
import {engineForHandle} from './engineDocuments'
import {type DatasetAcl} from './permissions'
import {type DocumentSet, getDocumentIds, processMutations} from './processMutations'
import {type HttpAction} from './reducers'
import {createFetchDocument, createSharedListener} from './sharedListener'

vi.mock('../client/clientStore.ts', () => ({
  getClientState: vi.fn().mockReturnValue({observable: new ReplaySubject(1)}),
}))

vi.mock('./sharedListener.ts', () => ({
  createSharedListener: vi.fn(),
  createFetchDocument: vi.fn(),
}))

vi.mock('./documentConstants.ts', async (importOriginal) => {
  const original = await importOriginal<typeof import('./documentConstants')>()
  return {
    ...original,
    EDIT_BATCH_INTERVAL: 0,
    DOCUMENT_STATE_CLEAR_DELAY: 25,
    OUT_OF_SYNC_RETRY_BASE_DELAY: 0,
    OUT_OF_SYNC_RETRY_MAX_DELAY: 0,
  }
})

interface Span {
  _key: string
  _type: 'span'
  text: string
  marks: string[]
}

interface Block {
  _key: string
  _type: 'block'
  style: 'normal'
  children: Span[]
  markDefs: {_key: string; _type: string; href?: string}[]
}

interface RigDocument extends SanityDocument {
  title?: string
  subtitle?: string
  count?: number
  content?: Block[]
}

interface HeldSubmission {
  transactionId: string
  actions: HttpAction[]
  resolve: (result: {transactionId: string}) => void
}

interface MockContentLake {
  connect: () => {
    events: Observable<ListenEvent<SanityDocument>>
    dispose: () => void
  }
  getDocument: (id: string) => SanityDocument | null
  seed: (docs: DocumentSet) => void
  holdSubmissions: () => void
  /** Adds Mendoza effects to listener events, as Content Lake does for `effectFormat=mendoza`. */
  sendEffects: () => void
  submitActions: (actions: HttpAction[], transactionId: string) => Promise<{transactionId: string}>
  release: (transactionId: string) => Promise<void>
  pendingTransactionIds: () => string[]
}

function createMockContentLake(): MockContentLake {
  let documents: DocumentSet = {}
  const connections: Subject<ListenEvent<SanityDocument>>[] = []
  let holding = false
  let effects = false
  const held: HeldSubmission[] = []

  function convertAction(action: HttpAction, current: DocumentSet): Mutation[] {
    switch (action.actionType) {
      case 'sanity.action.document.edit': {
        const source = (action.draftId && current[action.draftId]) ?? current[action.publishedId]
        if (!source) {
          throw new Error(
            `Mock backend: no document found for edit (draftId: ${action.draftId}, publishedId: ${action.publishedId})`,
          )
        }
        return [
          {createIfNotExists: {...source, _id: action.draftId}},
          {patch: {id: action.draftId, ...action.patch}},
        ]
      }
      case 'sanity.action.document.publish': {
        const draft = current[action.draftId]
        if (!draft) {
          throw new Error(`Mock backend: cannot publish, draft ${action.draftId} not found`)
        }
        // NOTE: the real Actions API enforces the optimistic lock
        // (`ifDraftRevisionId`); this mock intentionally ignores it so the
        // matrix can observe client-side conflict behavior in isolation
        return [
          {delete: {id: action.draftId}},
          {createOrReplace: {...draft, _id: action.publishedId}},
        ]
      }
      default:
        throw new Error(`Mock backend: unsupported action type ${action.actionType}`)
    }
  }

  function mutationTargets(mutation: Mutation): string[] {
    if ('patch' in mutation) return getDocumentIds(mutation.patch)
    if ('delete' in mutation) return getDocumentIds(mutation.delete)
    if ('create' in mutation && mutation.create._id) return [mutation.create._id]
    if ('createOrReplace' in mutation) return [mutation.createOrReplace._id]
    if ('createIfNotExists' in mutation) return [mutation.createIfNotExists._id]
    return []
  }

  async function apply(submission: HeldSubmission): Promise<void> {
    const {transactionId, actions} = submission
    const timestamp = new Date().toISOString()
    const prior = {...documents}
    let next = {...documents}
    const allMutations: Mutation[] = []

    for (const action of actions) {
      const mutations = convertAction(action, next)
      next = processMutations({
        documents: next,
        mutations,
        transactionId,
        timestamp,
      })
      allMutations.push(...mutations)
    }

    documents = next

    const touchedIds = Array.from(new Set(allMutations.flatMap(mutationTargets)))
    const events: MutationEvent[] = []
    let transactionCurrentEvent = 0

    for (const id of touchedIds) {
      const before = prior[id]
      const after = next[id]
      if (!before && !after) continue
      transactionCurrentEvent++
      const mutationsForDoc = allMutations.filter((m) => mutationTargets(m).includes(id))
      events.push({
        type: 'mutation',
        documentId: id,
        eventId: `${transactionId}#${id}`,
        identity: 'remote-user',
        mutations: mutationsForDoc,
        timestamp,
        transactionId,
        transactionCurrentEvent,
        transactionTotalEvents: 0, // patched below once we know the count
        transition: before && after ? 'update' : after ? 'appear' : 'disappear',
        visibility: 'query',
        ...(before && {previousRev: before._rev}),
        ...(after && {resultRev: transactionId}),
        // A whole-value Mendoza patch (`[0, value]`), computed without `_rev` as Content Lake does.
        ...(effects && {effects: {apply: [0, withoutRev(after)], revert: [0, withoutRev(before)]}}),
      })
    }
    for (const event of events) event.transactionTotalEvents = events.length

    // let the store's submission bookkeeping settle before the echo arrives
    await new Promise((resolve) => setTimeout(resolve, 0))

    for (const event of events) {
      for (const connection of connections) connection.next(event)
    }

    // ack after the listener echo, mirroring async visibility
    await new Promise((resolve) => setTimeout(resolve, 0))
    submission.resolve({transactionId})
  }

  return {
    connect() {
      const subject = new Subject<ListenEvent<SanityDocument>>()
      connections.push(subject)
      const welcome: WelcomeEvent = {
        type: 'welcome',
        listenerName: `mock-listener-${connections.length}`,
      }
      return {
        events: new Observable<ListenEvent<SanityDocument>>((observer) => {
          observer.next(welcome)
          return subject.subscribe(observer)
        }),
        dispose: () => {
          const index = connections.indexOf(subject)
          if (index !== -1) connections.splice(index, 1)
        },
      }
    },
    getDocument: (id) => documents[id] ?? null,
    seed(docs) {
      documents = {...documents, ...docs}
    },
    holdSubmissions() {
      holding = true
    },
    sendEffects() {
      effects = true
    },
    submitActions(actions, transactionId) {
      return new Promise<{transactionId: string}>((resolve, reject) => {
        const submission: HeldSubmission = {transactionId, actions, resolve}
        if (holding) {
          held.push(submission)
        } else {
          apply(submission).catch(reject)
        }
      })
    },
    async release(transactionId) {
      const index = held.findIndex((s) => s.transactionId === transactionId)
      if (index === -1) throw new Error(`No held submission with transaction ID ${transactionId}`)
      const [submission] = held.splice(index, 1)
      await apply(submission)
    },
    pendingTransactionIds: () => held.map((s) => s.transactionId),
  }
}

function withoutRev(doc: SanityDocument | null | undefined): Omit<SanityDocument, '_rev'> | null {
  if (!doc) return null
  const {_rev, ...rest} = doc
  return rest
}

function createMockClient(server: MockContentLake): SanityClient {
  const datasetAcl: DatasetAcl = [
    {filter: 'true', permissions: ['create', 'history', 'read', 'update']},
  ]

  const action = vi.fn(async (input: HttpAction | HttpAction[], options?: BaseActionOptions) => {
    const actions = Array.isArray(input) ? input : [input]
    return server.submitActions(actions, options?.transactionId ?? randomUuid())
  })

  const request = vi.fn(async () => {
    await new Promise((resolve) => setTimeout(resolve, 10))
    return datasetAcl
  })

  const fetch = vi.fn(async () => {
    throw new Error('Mock client: fetch is not supported in the concurrency rig')
  })

  return {
    action,
    request,
    fetch,
    observable: {
      action: (...args: Parameters<typeof action>) => from(action(...args)),
      request: (...args: Parameters<typeof request>) => from(request(...args)),
      fetch: (...args: Parameters<typeof fetch>) => from(fetch(...args)),
    },
  } as unknown as SanityClient
}

function span(key: string, text: string, marks: string[] = []): Span {
  return {_key: key, _type: 'span', text, marks}
}

function block(key: string, spanKey: string, text: string): Block {
  return {
    _key: key,
    _type: 'block',
    style: 'normal',
    children: [span(spanKey, text)],
    markDefs: [],
  }
}

const DOCUMENT_ID = DocumentId('rig-doc')
const DRAFT_ID = getDraftId(DOCUMENT_ID)
const PUBLISHED_ID = getPublishedId(DOCUMENT_ID)
const handle = {documentId: DOCUMENT_ID, documentType: 'article'}

const TITLE = 'The quick brown fox jumps over the lazy dog'

function seedDocument(): SanityDocument {
  return {
    _id: DRAFT_ID,
    _type: 'article',
    _rev: 'seed-rev',
    _createdAt: '2026-01-01T00:00:00.000Z',
    _updatedAt: '2026-01-01T00:00:00.000Z',
    title: TITLE,
    subtitle: 'original subtitle',
    count: 0,
    content: [
      block('blkA', 'spA', 'alpha bravo charlie delta'),
      block('blkB', 'spB', 'echo foxtrot golf hotel'),
    ],
  }
}

interface ClientContext {
  instance: SanityInstance
  resource: {projectId: string; dataset: string}
}

type Act = (client: ClientContext) => Promise<unknown>

interface CollisionResult {
  serverDraft: RigDocument | null
  serverPublished: RigDocument | null
  /** the local view (draft and published) each client settled on */
  local: {
    A: {draft: RigDocument | null; published: RigDocument | null}
    B: {draft: RigDocument | null; published: RigDocument | null}
  }
}

interface Scenario {
  id: string
  title: string
  actA: Act
  actB: Act
  /**
   * Scenario-specific assertions on the settled state. `firstWriter` is which
   * client's transaction the server applied first.
   */
  verify: (result: CollisionResult, firstWriter: 'A' | 'B') => void
}

const editField = (patches: PatchOperations, transactionId: string): Act => {
  return ({instance, resource}) =>
    applyDocumentActions(instance, {
      actions: [editDocument(handle, patches)],
      resource,
      transactionId,
    })
}

const editPreserved = (patches: PatchOperations[], transactionId: string): Act => {
  return ({instance, resource}) =>
    applyDocumentActions(instance, {
      actions: [editDocument(handle, patches, {preserveOperations: true})],
      resource,
      transactionId,
    })
}

const getSpanText = (doc: RigDocument | null, blockKey: string): string | undefined => {
  const blockNode = doc?.content?.find((b) => b._key === blockKey)
  return blockNode?.children[0]?.text
}

/** concatenated text of every span in a block, in child order */
const blockText = (doc: RigDocument | null, blockKey: string): string | undefined => {
  const blockNode = doc?.content?.find((b) => b._key === blockKey)
  return blockNode?.children.map((child) => child.text).join('')
}

/** diff-match-patch payload transforming `before` into `after` */
const dmp = (before: string, after: string): string => stringifyPatches(makePatches(before, after))

const getSpanMarks = (doc: RigDocument | null, blockKey: string): string[] | undefined => {
  const blockNode = doc?.content?.find((b) => b._key === blockKey)
  return blockNode?.children[0]?.marks
}

/**
 * Outcomes that are known to lose data with the current snapshot-diff
 * pipeline. Each entry documents the current (lossy) behavior; later phases
 * are expected to remove entries from this list and flip the assertions.
 * Keyed by `scenarioId` with an optional restriction on which apply order
 * exhibits the loss.
 */
const KNOWN_LOSS: {
  scenario: string
  firstWriter?: 'A' | 'B'
  reason: string
}[] = [
  {
    scenario: 'preserved-set-text-vs-typing',
    reason:
      'preserveOperations forwards whole-value sets verbatim, so whichever preserved set lands second overwrites the concurrent one (server-side last-write-wins)',
  },
]

const isKnownLoss = (scenarioId: string, firstWriter: 'A' | 'B'): boolean =>
  KNOWN_LOSS.some(
    (entry) =>
      entry.scenario === scenarioId && (!entry.firstWriter || entry.firstWriter === firstWriter),
  )

/**
 * Cases where a client's local copy is known to diverge from the server after
 * everything settles. The rig asserts the divergence so the entry must be
 * removed (flipping the assertion to convergence) once a later phase fixes it.
 */
const KNOWN_DIVERGENCE: {
  scenario: string
  firstWriter: 'A' | 'B'
  client: 'A' | 'B'
  documentId: string
  reason: string
}[] = []

const isKnownDivergence = (
  scenarioId: string,
  firstWriter: 'A' | 'B',
  client: 'A' | 'B',
  documentId: string,
): boolean =>
  KNOWN_DIVERGENCE.some(
    (entry) =>
      entry.scenario === scenarioId &&
      entry.firstWriter === firstWriter &&
      entry.client === client &&
      entry.documentId === documentId,
  )

const scenarios: Scenario[] = [
  {
    id: 'string-disjoint-inserts',
    title: 'A and B insert into the same string at different offsets',
    actA: editField({set: {title: TITLE.replace('quick ', 'quick oneA ')}}, 'txn-a'),
    actB: editField({set: {title: TITLE.replace('lazy ', 'lazy twoB ')}}, 'txn-b'),
    verify: ({serverDraft}) => {
      expect(serverDraft?.title).toContain('oneA')
      expect(serverDraft?.title).toContain('twoB')
    },
  },
  {
    id: 'string-same-offset-inserts',
    title: 'A and B insert into the same string at the same offset',
    actA: editField({set: {title: TITLE.replace('quick ', 'quick oneA ')}}, 'txn-a'),
    actB: editField({set: {title: TITLE.replace('quick ', 'quick twoB ')}}, 'txn-b'),
    verify: ({serverDraft}) => {
      expect(serverDraft?.title).toContain('oneA')
      expect(serverDraft?.title).toContain('twoB')
    },
  },
  {
    id: 'string-delete-vs-insert-inside',
    title: 'A deletes a range while B inserts inside that range',
    actA: editField({set: {title: TITLE.replace('brown fox ', '')}}, 'txn-a'),
    actB: editField({set: {title: TITLE.replace('fox ', 'fox twoB ')}}, 'txn-b'),
    verify: ({serverDraft}) => {
      // deletion vs insert-inside has no universally correct answer; require
      // convergence and that the title is still a single coherent string
      expect(typeof serverDraft?.title).toBe('string')
      expect(serverDraft?.title).toContain('quick')
      expect(serverDraft?.title).toContain('lazy dog')
    },
  },
  {
    id: 'counter-inc-inc',
    title: 'A and B both increment the same counter',
    actA: editField({inc: {count: 1}}, 'txn-a'),
    actB: editField({inc: {count: 1}}, 'txn-b'),
    verify: ({serverDraft}, firstWriter) => {
      if (isKnownLoss('counter-inc-inc', firstWriter)) {
        expect(serverDraft?.count).toBe(1)
      } else {
        expect(serverDraft?.count).toBe(2)
      }
    },
  },
  {
    id: 'different-fields',
    title: 'A and B set different fields',
    actA: editField({set: {title: 'title set by A'}}, 'txn-a'),
    actB: editField({set: {subtitle: 'subtitle set by B'}}, 'txn-b'),
    verify: ({serverDraft}) => {
      expect(serverDraft?.title).toBe('title set by A')
      expect(serverDraft?.subtitle).toBe('subtitle set by B')
    },
  },
  {
    id: 'different-blocks-text',
    title: 'A and B type into different blocks of the same array',
    actA: editField(
      {
        set: {
          'content[_key=="blkA"].children[_key=="spA"].text': 'alpha oneA bravo charlie delta',
        },
      },
      'txn-a',
    ),
    actB: editField(
      {
        set: {
          'content[_key=="blkB"].children[_key=="spB"].text': 'echo foxtrot twoB golf hotel',
        },
      },
      'txn-b',
    ),
    verify: ({serverDraft}) => {
      expect(getSpanText(serverDraft, 'blkA')).toContain('oneA')
      expect(getSpanText(serverDraft, 'blkB')).toContain('twoB')
    },
  },
  {
    id: 'same-span-disjoint-offsets',
    title: 'A and B type into the same span at different offsets',
    actA: editField(
      {
        set: {
          'content[_key=="blkA"].children[_key=="spA"].text': 'alpha oneA bravo charlie delta',
        },
      },
      'txn-a',
    ),
    actB: editField(
      {
        set: {
          'content[_key=="blkA"].children[_key=="spA"].text': 'alpha bravo charlie twoB delta',
        },
      },
      'txn-b',
    ),
    verify: ({serverDraft}) => {
      const text = getSpanText(serverDraft, 'blkA')
      expect(text).toContain('oneA')
      expect(text).toContain('twoB')
    },
  },
  {
    id: 'append-block-vs-append-block',
    title: 'A and B each append a different block via whole-array set',
    actA: ({instance, resource}) => {
      const current = getDocumentState<RigDocument>(instance, handle).getCurrent()
      const content = [...(current?.content ?? []), block('blkC', 'spC', 'appended by A')]
      return applyDocumentActions(instance, {
        actions: [editDocument(handle, {set: {content}})],
        resource,
        transactionId: 'txn-a',
      })
    },
    actB: ({instance, resource}) => {
      const current = getDocumentState<RigDocument>(instance, handle).getCurrent()
      const content = [...(current?.content ?? []), block('blkD', 'spD', 'appended by B')]
      return applyDocumentActions(instance, {
        actions: [editDocument(handle, {set: {content}})],
        resource,
        transactionId: 'txn-b',
      })
    },
    verify: ({serverDraft}) => {
      const keys = serverDraft?.content?.map((b) => b._key)
      expect(keys).toContain('blkC')
      expect(keys).toContain('blkD')
    },
  },
  {
    id: 'delete-block-vs-edit-within',
    title: 'A deletes a block while B types inside it',
    actA: ({instance, resource}) => {
      const current = getDocumentState<RigDocument>(instance, handle).getCurrent()
      const content = (current?.content ?? []).filter((b) => b._key !== 'blkB')
      return applyDocumentActions(instance, {
        actions: [editDocument(handle, {set: {content}})],
        resource,
        transactionId: 'txn-a',
      })
    },
    actB: editField(
      {
        set: {
          'content[_key=="blkB"].children[_key=="spB"].text': 'echo foxtrot twoB golf hotel',
        },
      },
      'txn-b',
    ),
    verify: ({serverDraft}) => {
      // delete-vs-edit has no universally correct answer; require convergence
      // and that surviving blocks are intact
      expect(getSpanText(serverDraft, 'blkA')).toBe('alpha bravo charlie delta')
      const blkB = serverDraft?.content?.find((b) => b._key === 'blkB')
      if (blkB) {
        expect(blkB.children).toHaveLength(1)
        expect(typeof blkB.children[0].text).toBe('string')
      }
    },
  },
  {
    id: 'preserved-keyed-inserts',
    title: 'A and B insert different blocks with preserveOperations',
    actA: editPreserved(
      [
        {
          insert: {
            after: 'content[_key=="blkA"]',
            items: [block('blkC', 'spC', 'inserted by A')],
          },
        },
      ],
      'txn-a',
    ),
    actB: editPreserved(
      [
        {
          insert: {
            after: 'content[_key=="blkB"]',
            items: [block('blkD', 'spD', 'inserted by B')],
          },
        },
      ],
      'txn-b',
    ),
    verify: ({serverDraft}) => {
      const keys = serverDraft?.content?.map((b) => b._key)
      expect(keys).toContain('blkC')
      expect(keys).toContain('blkD')
    },
  },
  {
    id: 'preserved-set-text-vs-typing',
    title: 'A and B type into the same span via preserveOperations sets (PTE plugin path)',
    actA: editPreserved(
      [
        {
          set: {
            'content[_key=="blkA"].children[_key=="spA"].text': 'alpha oneA bravo charlie delta',
          },
        },
      ],
      'txn-a',
    ),
    actB: editPreserved(
      [
        {
          set: {
            'content[_key=="blkA"].children[_key=="spA"].text': 'alpha bravo charlie twoB delta',
          },
        },
      ],
      'txn-b',
    ),
    verify: ({serverDraft}, firstWriter) => {
      const text = getSpanText(serverDraft, 'blkA')
      const winner = firstWriter === 'A' ? 'twoB' : 'oneA'
      const loser = firstWriter === 'A' ? 'oneA' : 'twoB'
      if (isKnownLoss('preserved-set-text-vs-typing', firstWriter)) {
        // whichever set lands second overwrites the whole string
        expect(text).toContain(winner)
        expect(text).not.toContain(loser)
      } else {
        expect(text).toContain('oneA')
        expect(text).toContain('twoB')
      }
    },
  },
  {
    id: 'format-vs-typing',
    title: 'A formats a span (marks) while B types into it',
    actA: editField(
      {
        set: {
          'content[_key=="blkA"].children[_key=="spA"].marks': ['strong'],
        },
      },
      'txn-a',
    ),
    actB: editField(
      {
        set: {
          'content[_key=="blkA"].children[_key=="spA"].text': 'alpha bravo twoB charlie delta',
        },
      },
      'txn-b',
    ),
    verify: ({serverDraft}) => {
      expect(getSpanMarks(serverDraft, 'blkA')).toEqual(['strong'])
      expect(getSpanText(serverDraft, 'blkA')).toContain('twoB')
    },
  },
  {
    id: 'publish-vs-edit',
    title: 'A publishes while B edits the draft',
    actA: ({instance, resource}) =>
      applyDocumentActions(instance, {
        actions: [publishDocument(handle)],
        resource,
        transactionId: 'txn-a',
      }),
    actB: editField({set: {title: `${TITLE} twoB`}}, 'txn-b'),
    verify: ({serverDraft, serverPublished}, firstWriter) => {
      if (firstWriter === 'A') {
        // publish happened against the pre-edit draft; B's edit then
        // recreated the draft (from the published copy) and applied on top
        expect(serverPublished?.title).toBe(TITLE)
        expect(serverDraft?.title).toBe(`${TITLE} twoB`)
      } else {
        // B's edit landed first, so the publish carried it along and the
        // draft was consumed by the publish
        expect(serverPublished?.title).toBe(`${TITLE} twoB`)
        expect(serverDraft).toBeNull()
      }
    },
  },
]

let server: MockContentLake
let clientA: ClientContext
let clientB: ClientContext

beforeEach(() => {
  server = createMockContentLake()

  const client$ = (getClientState as unknown as () => StateSource<SanityClient>)()
    .observable as ReplaySubject<SanityClient>
  client$.next(createMockClient(server))

  vi.mocked(createSharedListener).mockImplementation(() => server.connect())
  vi.mocked(createFetchDocument).mockImplementation(
    () => (id: string) => defer(() => of(server.getDocument(id))).pipe(delay(0)),
  )

  clientA = createRigClient('rig-a')
  clientB = createRigClient('rig-b')
})

function createRigClient(dataset: string, experimental_documentSync = false): ClientContext {
  return {
    instance: createSanityInstance({projectId: 'p', dataset, experimental_documentSync}),
    resource: {projectId: 'p', dataset},
  }
}

/**
 * Runs the scenario's clients on the document-sync engine: replaces both clients with ones that
 * have `experimental_documentSync` on, and has the server send Mendoza effects, which the engine
 * builds its remote documents from.
 */
function useDocumentSyncEngine() {
  clientA.instance.dispose()
  clientB.instance.dispose()
  clientA = createRigClient('rig-a', true)
  clientB = createRigClient('rig-b', true)
  server.sendEffects()
}

/** Whether the client's store has a document-sync engine with a snapshot for the rig document. */
const hasReadyEngine = bindActionByResource(
  documentStore,
  ({state}, doc: DocumentHandle) => engineForHandle(state.get(), doc) !== undefined,
)

/** Waits until both clients' engines have a snapshot: an edit made before that goes to the queue. */
function waitForEngines() {
  return vi.waitFor(() => {
    expect(hasReadyEngine(clientA.instance, handle)).toBe(true)
    expect(hasReadyEngine(clientB.instance, handle)).toBe(true)
  })
}

/**
 * Checks what the hooks read for the rig document against the server: the engine's local view with
 * the engine on, the transaction queue's otherwise.
 */
function expectHookViewsMatchServer(...states: StateSource<RigDocument | null | undefined>[]) {
  const serverView = server.getDocument(DRAFT_ID) ?? server.getDocument(PUBLISHED_ID)
  for (const state of states) {
    expect(withoutUpdatedAt(state.getCurrent() ?? null)).toEqual(withoutUpdatedAt(serverView))
  }
}

/**
 * Runs an act and returns the id of the transaction it submitted, which the server holds. The
 * engine picks its own transaction ids, so the rig releases transactions by these ids rather than
 * by the ids the scenario passes.
 */
async function actAndHold(act: Act, client: ClientContext): Promise<string> {
  const before = server.pendingTransactionIds()
  await act(client)
  return vi.waitFor(() => {
    const submitted = server.pendingTransactionIds().find((id) => !before.includes(id))
    expect(submitted).toBeDefined()
    return submitted!
  })
}

afterEach(() => {
  clientA.instance.dispose()
  clientB.instance.dispose()
})

const localDoc = (client: ClientContext, id: string): RigDocument | null | undefined =>
  getDocumentState<RigDocument>(client.instance, {
    documentId: id,
    documentType: 'article',
    liveEdit: true,
  }).getCurrent() as RigDocument | null | undefined

/**
 * Drops `_updatedAt` before convergence comparison. When a client's own
 * transaction echo fast-forwards, its optimistic `local` keeps the timestamp
 * computed client-side while the server stamped its own time; the content is
 * identical. Only content convergence matters to the matrix.
 */
const withoutUpdatedAt = (doc: RigDocument | SanityDocument | null): unknown => {
  if (!doc) return doc
  const {_updatedAt, ...rest} = doc
  return rest
}

async function runCollision(
  scenario: Scenario,
  order: 'a-first' | 'b-first',
  documentSync: boolean,
): Promise<CollisionResult> {
  if (documentSync) useDocumentSyncEngine()
  server.seed({[DRAFT_ID]: seedDocument()})

  const stateA = getDocumentState<RigDocument>(clientA.instance, handle)
  const stateB = getDocumentState<RigDocument>(clientB.instance, handle)
  const unsubscribeA = stateA.subscribe()
  const unsubscribeB = stateB.subscribe()

  try {
    await firstValueFrom(stateA.observable.pipe(first((doc) => doc !== undefined)))
    await firstValueFrom(stateB.observable.pipe(first((doc) => doc !== undefined)))

    if (documentSync) await waitForEngines()

    // hold submissions so both clients edit against the same base revision
    server.holdSubmissions()

    const txnA = await actAndHold(scenario.actA, clientA)
    const txnB = await actAndHold(scenario.actB, clientB)
    // Both the queue and the engine send under the ids the scenario passes.
    expect([txnA, txnB]).toContain('txn-a')

    const [firstTxn, secondTxn] = order === 'a-first' ? [txnA, txnB] : [txnB, txnA]
    await server.release(firstTxn)
    await server.release(secondTxn)

    const syncA = getDocumentSyncStatus(clientA.instance, handle)
    const syncB = getDocumentSyncStatus(clientB.instance, handle)

    const firstWriter = order === 'a-first' ? 'A' : 'B'
    const clients = [
      {label: 'A' as const, context: clientA},
      {label: 'B' as const, context: clientB},
    ]

    await vi.waitFor(
      () => {
        expect(syncA.getCurrent()).toBe(true)
        expect(syncB.getCurrent()).toBe(true)
        expectHookViewsMatchServer(stateA, stateB)
        for (const id of [DRAFT_ID, PUBLISHED_ID]) {
          const serverDoc = withoutUpdatedAt(server.getDocument(id))
          for (const {label, context} of clients) {
            if (isKnownDivergence(scenario.id, firstWriter, label, id)) continue
            expect(withoutUpdatedAt(localDoc(context, id) ?? null)).toEqual(serverDoc)
          }
        }
      },
      {timeout: 3000},
    )

    // assert the documented divergences still diverge, so fixing one forces
    // its KNOWN_DIVERGENCE entry to be removed
    for (const id of [DRAFT_ID, PUBLISHED_ID]) {
      const serverDoc = withoutUpdatedAt(server.getDocument(id))
      for (const {label, context} of clients) {
        if (!isKnownDivergence(scenario.id, firstWriter, label, id)) continue
        expect(withoutUpdatedAt(localDoc(context, id) ?? null)).not.toEqual(serverDoc)
      }
    }

    return {
      serverDraft: server.getDocument(DRAFT_ID) as RigDocument | null,
      serverPublished: server.getDocument(PUBLISHED_ID) as RigDocument | null,
      local: {
        A: {
          draft: localDoc(clientA, DRAFT_ID) ?? null,
          published: localDoc(clientA, PUBLISHED_ID) ?? null,
        },
        B: {
          draft: localDoc(clientB, DRAFT_ID) ?? null,
          published: localDoc(clientB, PUBLISHED_ID) ?? null,
        },
      },
    }
  } finally {
    unsubscribeA()
    unsubscribeB()
  }
}

describe.each([
  {store: 'transaction queue', documentSync: false},
  {store: 'document-sync engine', documentSync: true},
])('collision matrix on the $store', ({documentSync}) => {
  describe.each([
    {order: 'a-first' as const, firstWriter: 'A' as const},
    {order: 'b-first' as const, firstWriter: 'B' as const},
  ])('$order', ({order, firstWriter}) => {
    it.each(scenarios)('$id: $title', async (scenario) => {
      const result = await runCollision(scenario, order, documentSync)
      scenario.verify(result, firstWriter)
    })
  })
})

/**
 * Rebase scenarios: client A has an in-flight transaction (txn-a1, held by
 * the server) plus a second transaction (txn-a2) still in the `applied`
 * queue when client B's foreign transaction lands. This forces
 * `applyRemoteDocument` to rebase txn-a2 over the new remote.
 *
 * These scenarios pin the rebase's 3-way-merge behavior: each pending
 * transaction is re-derived from its original captured base (isolating the
 * user's intent as diff-match-patch and keyed operations) and applied onto
 * the new remote, so B's concurrent edit must survive A's rebased
 * whole-value sets. This was the load-bearing finding that made replacing
 * the rebase engine unnecessary; if it ever regresses to a re-diff against
 * the new remote, these assertions fail.
 */
interface RebaseScenario {
  id: string
  title: string
  /** custom seed; defaults to `seedDocument()` */
  seed?: () => SanityDocument
  /** first edit from A; becomes the in-flight (held) txn-a1 */
  actA1: Act
  /** second edit from A; stays in `applied` until txn-a1 clears */
  actA2: Act
  /** optional third edit from A, queued behind txn-a2 (txn-a3) */
  actA3?: Act
  /** concurrent edit from B (txn-b) */
  actB: Act
  /** optional second edit from B, applied after the first releases (txn-b2) */
  actB2?: Act
  verify: (result: CollisionResult, firstWriter: 'A' | 'B') => void
}

/**
 * The exact three transactions a live portabletext/editor client pushed
 * while a user toggled bold on "armadillo" twice (select word, bold,
 * unbold), captured from a two-client harness trace that ended with the
 * store scrambling the fragment order. Each transaction is a span split or
 * merge: dmp-trim a span, insert keyed fragments after it, set marks, and
 * on merge extend a fragment and unset its siblings. Applied in sequence
 * (verified against real Content Lake) they reconstruct the seed sentence
 * exactly.
 */
const LIVE_SPLIT_SENTENCE = 'A: There is an armadillo in the restaurant and it wants a taco '
// prettier-ignore
const LIVE_SPLIT_PUSHES: PatchOperations[][] = [
  [
    {diffMatchPatch: {'content[_key=="blockA"].children[_key=="spanA"].text': '@@ -53,11 +53,4 @@\n nts \n-a taco \n'}},
    {setIfMissing: {'content[_key=="blockA"].children': []}},
    {insert: {after: 'content[_key=="blockA"].children[_key=="spanA"]', items: [{_key: '31f77137d3fb', _type: 'span', marks: [], text: 'a taco '}]}},
    {diffMatchPatch: {'content[_key=="blockA"].children[_key=="spanA"].text': '@@ -44,13 +44,4 @@\n and \n-it wants \n'}},
    {setIfMissing: {'content[_key=="blockA"].children': []}},
    {insert: {after: 'content[_key=="blockA"].children[_key=="spanA"]', items: [{_key: '6d39d5732d93', _type: 'span', marks: [], text: 'it wants '}]}},
    {set: {'content[_key=="blockA"].children[_key=="6d39d5732d93"].marks': ['strong']}},
  ],
  [
    {diffMatchPatch: {'content[_key=="blockA"].children[_key=="spanA"].text': '@@ -35,13 +35,4 @@\n stau\n-rant and \n'}},
    {setIfMissing: {'content[_key=="blockA"].children': []}},
    {insert: {after: 'content[_key=="blockA"].children[_key=="spanA"]', items: [{_key: 'a014aab8b2c6', _type: 'span', marks: [], text: 'rant and '}]}},
    {set: {'content[_key=="blockA"].children[_key=="a014aab8b2c6"].marks': ['strong']}},
    {diffMatchPatch: {'content[_key=="blockA"].children[_key=="a014aab8b2c6"].text': '@@ -2,8 +2,17 @@\n ant and \n+it wants \n'}},
    {unset: ['content[_key=="blockA"].children[_key=="6d39d5732d93"]']},
  ],
  [
    {diffMatchPatch: {'content[_key=="blockA"].children[_key=="a014aab8b2c6"].text': '@@ -1,18 +1,4 @@\n rant\n- and it wants \n'}},
    {setIfMissing: {'content[_key=="blockA"].children': []}},
    {insert: {after: 'content[_key=="blockA"].children[_key=="a014aab8b2c6"]', items: [{_key: '0ebc53c64b6c', _type: 'span', marks: ['strong'], text: ' and it wants '}]}},
    {diffMatchPatch: {'content[_key=="blockA"].children[_key=="spanA"].text': '@@ -30,9 +30,4 @@\n he r\n-estau\n'}},
    {setIfMissing: {'content[_key=="blockA"].children': []}},
    {insert: {after: 'content[_key=="blockA"].children[_key=="spanA"]', items: [{_key: 'f508bf653099', _type: 'span', marks: [], text: 'estau'}]}},
    {set: {'content[_key=="blockA"].children[_key=="f508bf653099"].marks': ['strong']}},
    {set: {'content[_key=="blockA"].children[_key=="a014aab8b2c6"].marks': ['strong']}},
    {diffMatchPatch: {'content[_key=="blockA"].children[_key=="f508bf653099"].text': '@@ -1,5 +1,9 @@\n estau\n+rant\n'}},
    {unset: ['content[_key=="blockA"].children[_key=="a014aab8b2c6"]']},
    {diffMatchPatch: {'content[_key=="blockA"].children[_key=="f508bf653099"].text': '@@ -2,8 +2,22 @@\n staurant\n+ and it wants \n'}},
    {unset: ['content[_key=="blockA"].children[_key=="0ebc53c64b6c"]']},
  ],
]

function liveSplitSeed(): SanityDocument {
  return {
    ...seedDocument(),
    content: [block('blockA', 'spanA', LIVE_SPLIT_SENTENCE), block('blockB', 'spanB', 'B: ')],
  }
}

const rebaseScenarios: RebaseScenario[] = [
  {
    id: 'rebase-live-span-split-capture',
    title: 'the captured live bold-toggle transaction chain survives interleaved foreign edits',
    seed: liveSplitSeed,
    actA1: editPreserved(LIVE_SPLIT_PUSHES[0], 'txn-a1'),
    actA2: editPreserved(LIVE_SPLIT_PUSHES[1], 'txn-a2'),
    actA3: editPreserved(LIVE_SPLIT_PUSHES[2], 'txn-a3'),
    actB: editField(
      {
        set: {
          'content[_key=="blockB"].children[_key=="spanB"].text': 'B: coverage ',
        },
      },
      'txn-b',
    ),
    actB2: editField(
      {
        set: {
          'content[_key=="blockB"].children[_key=="spanB"].text': 'B: coverage exclusive ',
        },
      },
      'txn-b2',
    ),
    verify: ({serverDraft, local}) => {
      // Formatting toggles must never change the text, on the server or in
      // either client's local view.
      expect(blockText(serverDraft, 'blockA')).toBe(LIVE_SPLIT_SENTENCE)
      expect(blockText(local.A.draft, 'blockA')).toBe(LIVE_SPLIT_SENTENCE)
      expect(blockText(local.B.draft, 'blockA')).toBe(LIVE_SPLIT_SENTENCE)
      expect(blockText(serverDraft, 'blockB')).toBe('B: coverage exclusive ')
    },
  },
  {
    id: 'rebase-pending-set-stomps-remote',
    title: "A's pending whole-string set is re-applied over B's concurrent insert",
    actA1: editField({set: {title: TITLE.replace('brown ', 'oneA brown ')}}, 'txn-a1'),
    actA2: ({instance, resource}) => {
      const current = getDocumentState<RigDocument>(instance, handle).getCurrent()
      return applyDocumentActions(instance, {
        actions: [editDocument(handle, {set: {title: `${current?.title} moreA`}})],
        resource,
        transactionId: 'txn-a2',
      })
    },
    actB: editField({set: {title: TITLE.replace('lazy ', 'twoB lazy ')}}, 'txn-b'),
    verify: ({serverDraft}) => {
      expect(serverDraft?.title).toContain('oneA')
      expect(serverDraft?.title).toContain('moreA')
      // the rebase must not re-apply A's whole-title set verbatim; the 3-way
      // merge re-derives it as a string diff, which preserves B's insert
      expect(serverDraft?.title).toContain('twoB')
    },
  },
  {
    id: 'rebase-pending-span-set-stomps-remote',
    title: "A's pending span text set is re-applied over B's concurrent typing in the same span",
    actA1: editField(
      {
        set: {
          'content[_key=="blkA"].children[_key=="spA"].text': 'alpha oneA bravo charlie delta',
        },
      },
      'txn-a1',
    ),
    actA2: ({instance, resource}) => {
      const current = getDocumentState<RigDocument>(instance, handle).getCurrent()
      const text = getSpanText(current ?? null, 'blkA')
      return applyDocumentActions(instance, {
        actions: [
          editDocument(handle, {
            set: {
              'content[_key=="blkA"].children[_key=="spA"].text': `${text} moreA`,
            },
          }),
        ],
        resource,
        transactionId: 'txn-a2',
      })
    },
    actB: editField(
      {
        set: {
          'content[_key=="blkA"].children[_key=="spA"].text': 'alpha bravo charlie twoB delta',
        },
      },
      'txn-b',
    ),
    verify: ({serverDraft}) => {
      const text = getSpanText(serverDraft, 'blkA')
      expect(text).toContain('oneA')
      expect(text).toContain('moreA')
      // same 3-way-merge guarantee as above, one level deeper in the tree
      expect(text).toContain('twoB')
    },
  },
  {
    id: 'rebase-different-fields',
    title: "A's pending title edit is rebased over B's concurrent subtitle edit",
    actA1: editField({set: {title: 'title A1'}}, 'txn-a1'),
    actA2: editField({set: {title: 'title A2'}}, 'txn-a2'),
    actB: editField({set: {subtitle: 'subtitle from B'}}, 'txn-b'),
    verify: ({serverDraft}) => {
      expect(serverDraft?.title).toBe('title A2')
      expect(serverDraft?.subtitle).toBe('subtitle from B')
    },
  },
  {
    id: 'rebase-pte-span-split',
    title:
      "A's pending span-split (bold toggle) is rebased over B's concurrent typing in another block",
    // Mirrors the patch language portabletext/editor emits when a user
    // selects a word and toggles bold: dmp-trim the span, insert keyed
    // fragments anchored after it, set marks — then (second transaction)
    // merge back: extend a fragment with dmp and unset its sibling. Captured
    // from a live two-client trace where the store settled on scrambled
    // fragment order while the editor's local application was correct.
    actA1: editPreserved(
      [
        {
          diffMatchPatch: {
            [`content[_key=="blkA"].children[_key=="spA"].text`]: dmp(
              'alpha bravo charlie delta',
              'alpha bravo charlie ',
            ),
          },
        },
        {setIfMissing: {[`content[_key=="blkA"].children`]: []}},
        {
          insert: {
            after: `content[_key=="blkA"].children[_key=="spA"]`,
            items: [span('fragTail', 'delta')],
          },
        },
        {
          diffMatchPatch: {
            [`content[_key=="blkA"].children[_key=="spA"].text`]: dmp(
              'alpha bravo charlie ',
              'alpha bravo ',
            ),
          },
        },
        {setIfMissing: {[`content[_key=="blkA"].children`]: []}},
        {
          insert: {
            after: `content[_key=="blkA"].children[_key=="spA"]`,
            items: [span('fragBold', 'charlie ')],
          },
        },
        {
          set: {
            [`content[_key=="blkA"].children[_key=="fragBold"].marks`]: ['strong'],
          },
        },
      ],
      'txn-a1',
    ),
    // second toggle: unbold and merge the fragments back
    actA2: editPreserved(
      [
        {
          set: {
            [`content[_key=="blkA"].children[_key=="fragBold"].marks`]: [],
          },
        },
        {
          diffMatchPatch: {
            [`content[_key=="blkA"].children[_key=="fragBold"].text`]: dmp(
              'charlie ',
              'charlie delta',
            ),
          },
        },
        {unset: [`content[_key=="blkA"].children[_key=="fragTail"]`]},
      ],
      'txn-a2',
    ),
    actB: editField(
      {
        set: {
          'content[_key=="blkB"].children[_key=="spB"].text': 'echo foxtrot twoB golf hotel',
        },
      },
      'txn-b',
    ),
    verify: ({serverDraft}) => {
      // Formatting toggles must never change the text: block A reads exactly
      // the seed sentence, in order, regardless of apply order.
      expect(blockText(serverDraft, 'blkA')).toBe('alpha bravo charlie delta')
      // and B's concurrent edit in the other block survives
      expect(blockText(serverDraft, 'blkB')).toBe('echo foxtrot twoB golf hotel')
    },
  },
  {
    id: 'rebase-preserved-keyed-inserts',
    title: "A's pending preserveOperations insert is rebased over B's concurrent keyed insert",
    actA1: editPreserved(
      [
        {
          insert: {
            after: 'content[_key=="blkA"]',
            items: [block('blkC', 'spC', 'inserted by A1')],
          },
        },
      ],
      'txn-a1',
    ),
    actA2: editPreserved(
      [
        {
          insert: {
            after: 'content[_key=="blkC"]',
            items: [block('blkE', 'spE', 'inserted by A2')],
          },
        },
      ],
      'txn-a2',
    ),
    actB: editPreserved(
      [
        {
          insert: {
            after: 'content[_key=="blkB"]',
            items: [block('blkD', 'spD', 'inserted by B')],
          },
        },
      ],
      'txn-b',
    ),
    verify: ({serverDraft}) => {
      const keys = serverDraft?.content?.map((b) => b._key)
      expect(keys).toContain('blkC')
      expect(keys).toContain('blkD')
      expect(keys).toContain('blkE')
    },
  },
]

async function runRebaseCollision(
  scenario: RebaseScenario,
  order: 'a-first' | 'b-first',
  documentSync: boolean,
): Promise<CollisionResult> {
  if (documentSync) useDocumentSyncEngine()
  server.seed({[DRAFT_ID]: (scenario.seed ?? seedDocument)()})

  const stateA = getDocumentState<RigDocument>(clientA.instance, handle)
  const stateB = getDocumentState<RigDocument>(clientB.instance, handle)
  const unsubscribeA = stateA.subscribe()
  const unsubscribeB = stateB.subscribe()

  try {
    await firstValueFrom(stateA.observable.pipe(first((doc) => doc !== undefined)))
    await firstValueFrom(stateB.observable.pipe(first((doc) => doc !== undefined)))

    if (documentSync) await waitForEngines()

    server.holdSubmissions()

    // wait until txn-a1 is submitted (and held) so the follow-up edit stays in
    // the applied queue instead of batching into the same outgoing transaction
    const txnA1 = await actAndHold(scenario.actA1, clientA)
    await scenario.actA2(clientA)
    await scenario.actA3?.(clientA)
    const txnB = await actAndHold(scenario.actB, clientB)
    const txnsB = [txnB]
    // Both the queue and the engine send under the ids the scenario passes.
    expect(txnA1).toBe('txn-a1')

    const [firstTxn, secondTxn] = order === 'a-first' ? [txnA1, txnB] : [txnB, txnA1]
    await server.release(firstTxn)
    await server.release(secondTxn)

    const pendingFromA = () => server.pendingTransactionIds().filter((id) => !txnsB.includes(id))
    // txn-a1's ack clears A's outgoing slot; the queued edits submit next,
    // either individually or batched into one outgoing transaction (queued
    // applied edits coalesce, and the batch carries the last transactionId)
    await vi.waitFor(() => {
      expect(pendingFromA().length).toBeGreaterThan(0)
    })
    // B's second edit (if any) lands while A's follow-up is in flight, so
    // any remaining rebase happens over a remote that already contains it
    if (scenario.actB2) {
      const txnB2 = await actAndHold(scenario.actB2, clientB)
      txnsB.push(txnB2)
      await server.release(txnB2)
    }
    // release A transactions until none remain pending or queued
    for (;;) {
      const pendingA = pendingFromA()
      if (pendingA.length === 0) break
      await server.release(pendingA[0])
      // let the store submit the next queued transaction, if any
      await new Promise((resolve) => setTimeout(resolve, 25))
    }

    const syncA = getDocumentSyncStatus(clientA.instance, handle)
    const syncB = getDocumentSyncStatus(clientB.instance, handle)

    await vi.waitFor(
      () => {
        expect(syncA.getCurrent()).toBe(true)
        expect(syncB.getCurrent()).toBe(true)
        expectHookViewsMatchServer(stateA, stateB)
        for (const id of [DRAFT_ID, PUBLISHED_ID]) {
          const serverDoc = withoutUpdatedAt(server.getDocument(id))
          expect(withoutUpdatedAt(localDoc(clientA, id) ?? null)).toEqual(serverDoc)
          expect(withoutUpdatedAt(localDoc(clientB, id) ?? null)).toEqual(serverDoc)
        }
      },
      {timeout: 3000},
    )

    return {
      serverDraft: server.getDocument(DRAFT_ID) as RigDocument | null,
      serverPublished: server.getDocument(PUBLISHED_ID) as RigDocument | null,
      local: {
        A: {
          draft: localDoc(clientA, DRAFT_ID) ?? null,
          published: localDoc(clientA, PUBLISHED_ID) ?? null,
        },
        B: {
          draft: localDoc(clientB, DRAFT_ID) ?? null,
          published: localDoc(clientB, PUBLISHED_ID) ?? null,
        },
      },
    }
  } finally {
    unsubscribeA()
    unsubscribeB()
  }
}

describe.each([
  {store: 'transaction queue', documentSync: false},
  {store: 'document-sync engine', documentSync: true},
])('rebase matrix on the $store', ({documentSync}) => {
  describe.each([
    {order: 'a-first' as const, firstWriter: 'A' as const},
    {order: 'b-first' as const, firstWriter: 'B' as const},
  ])('$order', ({order, firstWriter}) => {
    it.each(rebaseScenarios)('$id: $title', async (scenario) => {
      const result = await runRebaseCollision(scenario, order, documentSync)
      scenario.verify(result, firstWriter)
    })
  })
})

describe('resolveDocument with experimental_documentSync', () => {
  it('resolves once the engine is ready, so a write made then goes through the engine', async () => {
    useDocumentSyncEngine()
    server.seed({[DRAFT_ID]: seedDocument()})
    await resolveDocument(clientA.instance, handle)
    expect(hasReadyEngine(clientA.instance, handle)).toBe(true)
  })
})
