// The session's rules, checked with fast-check: several instances share one storage and one
// token server, and do sign-ins, renewals, rejections and sign-outs in any order, some at the same
// time, while storage fails now and then and some instances never hear of the others' changes.
// When a rule breaks, fast-check shrinks the run to the shortest one that still breaks it, and
// prints the seed and path to replay it.
//
// The rules:
// 1. A rejected request is only ever retried as the same sign-in. A token the session hands out
//    for a rejected one comes from the same sign-in, never from one that replaced it, which may
//    be someone else's.
// 2. A refresh token is never redeemed twice.
// 3. What happens to one sign-in's tokens never ends or replaces another sign-in.
// 4. A step that fails because storage failed to read leaves the stored pair as it was.
// 5. Storage never holds a pair whose refresh token was used or revoked.
//
// Rules 2, 3 and 5 don't count a pair that storage kept because it refused the write that would
// have replaced or cleared it: the session can't do better than end its sign-in.
import * as fc from 'fast-check'
import {asapScheduler, NEVER, Subject} from 'rxjs'
import {filter, map, observeOn} from 'rxjs/operators'
import {describe, it, onTestFinished, vi} from 'vitest'

import {createOAuthSessionInternal} from './createOAuthSession'
import {OAuthTokenRequestError, type OAuthTokenResponse} from './endpoints'
import {type OAuthSessionInternal, type OAuthSessionSharedStorage} from './types'

// Raise it locally for a deeper search: 20,000 runs take a few minutes.
const RUNS = 300
const STORAGE_KEY = 'oauth-session-rules'
const INSTANCES = 3

interface IssuedToken {
  signIn: number
  used: boolean
  revoked: boolean
}

/** A token server that knows which sign-in every token it issued belongs to. */
function createServer() {
  const tokens = new Map<string, IssuedToken>()
  let issued = 0
  let signIns = 0
  const server = {
    tokens,
    reusedRefreshTokens: [] as string[],
    issue(signIn: number): OAuthTokenResponse {
      issued++
      const access = `access-${issued}`
      const refresh = `refresh-${issued}`
      tokens.set(access, {signIn, used: false, revoked: false})
      tokens.set(refresh, {signIn, used: false, revoked: false})
      return {access_token: access, refresh_token: refresh, token_type: 'bearer', expires_in: 3600}
    },
    signIn: () => server.issue(++signIns),
    refresh: async ({refreshToken}: {refreshToken: string}) => {
      await Promise.resolve()
      const token = tokens.get(refreshToken)
      if (token?.used) server.reusedRefreshTokens.push(refreshToken)
      if (!token || token.used || token.revoked) {
        throw new OAuthTokenRequestError(400, {error: 'invalid_grant'})
      }
      token.used = true
      return server.issue(token.signIn)
    },
    revoke: async ({token}: {token: string}) => {
      await Promise.resolve()
      const known = tokens.get(token)
      if (known) known.revoked = true
    },
  }
  return server
}

interface Faults {
  readFails: boolean
  writeFails: boolean
}

/** Storage every instance shares, with a real lock, and faults that a step switches on. */
function createBacking() {
  const items = new Map<string, string>()
  const writes = new Subject<{key: string; from: number}>()
  let queue: Promise<unknown> = Promise.resolve()
  const withLock = <T>(_name: string, task: () => Promise<T>): Promise<T> => {
    const turn = queue.then(task)
    queue = turn.catch(() => {})
    return turn
  }
  return {
    items,
    connect(id: number, faults: Faults, hearsOthers: boolean): OAuthSessionSharedStorage {
      const write = (key: string, change: () => void) => {
        if (faults.writeFails) throw new Error('The storage refused the write.')
        change()
        writes.next({key, from: id})
      }
      return {
        getItem(key) {
          if (faults.readFails) throw new Error('The storage failed to read.')
          return items.get(key) ?? null
        },
        setItem: (key, value) => write(key, () => items.set(key, value)),
        removeItem: (key) => write(key, () => items.delete(key)),
        withLock,
        changes: hearsOthers
          ? writes.pipe(
              filter((change) => change.from !== id),
              map((change) => change.key),
              observeOn(asapScheduler),
            )
          : NEVER,
        close() {},
      }
    },
  }
}

type Action =
  | {kind: 'sign-in'}
  | {kind: 'sign-out'}
  | {kind: 'rejected'; token: number; code: 'SIO-401-AEX' | 'SIO-401-ANF' | undefined}
  | {kind: 'renew'; token: number}

interface Op {
  instance: number
  action: Action
  readFails: boolean
  writeFails: boolean
}

/** One step: one operation, or a few that run at the same time. */
type Step = Op[]

const actionArb: fc.Arbitrary<Action> = fc.oneof(
  fc.constant({kind: 'sign-in' as const}),
  fc.constant({kind: 'sign-out' as const}),
  fc.record({
    kind: fc.constant('rejected' as const),
    token: fc.nat(),
    code: fc.constantFrom('SIO-401-AEX' as const, 'SIO-401-ANF' as const, undefined),
  }),
  fc.record({kind: fc.constant('renew' as const), token: fc.nat()}),
)
const opArb: fc.Arbitrary<Op> = fc.record({
  instance: fc.nat(INSTANCES - 1),
  action: actionArb,
  // Storage fails now and then: about one operation in ten fails to read, one in fifteen to write.
  readFails: fc.nat(9).map((n) => n === 0),
  writeFails: fc.nat(14).map((n) => n === 0),
})
const stepArb: fc.Arbitrary<Step> = fc.oneof(
  {weight: 3, arbitrary: opArb.map((op) => [op])},
  {weight: 1, arbitrary: fc.array(opArb, {minLength: 2, maxLength: 3})},
)
const runArb = fc.record({
  // Whether each instance hears of the others' changes. The first always does.
  hears: fc.tuple(fc.constant(true), fc.boolean(), fc.boolean()),
  steps: fc.array(stepArb, {minLength: 1, maxLength: 40}),
})

interface Instance {
  id: number
  session: OAuthSessionInternal
  faults: Faults
  /** Access tokens this instance handed out, as the tokens its requests would have carried. */
  handedOut: string[]
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

async function run({hears, steps}: {hears: boolean[]; steps: Step[]}): Promise<void> {
  const server = createServer()
  const backing = createBacking()
  const log: string[] = []
  const fail = (rule: string, detail: string): never => {
    throw new Error(`Broke rule ${rule}: ${detail}\n${log.join('\n')}`)
  }
  const instances: Instance[] = hears.map((hearsOthers, id) => {
    const faults = {readFails: false, writeFails: false}
    const session = createOAuthSessionInternal({
      clientId: 'oc-rules',
      storageKey: STORAGE_KEY,
      endpoints: {refresh: server.refresh, revoke: server.revoke},
      storage: backing.connect(id, faults, hearsOthers),
    })
    return {id, session, faults, handedOut: []}
  })
  // Refresh tokens left in storage because storage refused a write; see the header.
  const abandoned = new Set<string>()

  const stored = () => {
    const value = backing.items.get(STORAGE_KEY)
    return value === undefined
      ? undefined
      : (JSON.parse(value) as {accessToken: string; refreshToken?: string})
  }
  const signInOf = (token: string | undefined) =>
    token === undefined ? undefined : server.tokens.get(token)?.signIn
  const sentBy = (instance: Instance, index: number) =>
    instance.handedOut.length ? instance.handedOut[index % instance.handedOut.length] : undefined
  // Rule 1
  const checkSameSignIn = (sent: string, handed: string | undefined) => {
    if (handed !== undefined && signInOf(handed) !== signInOf(sent)) {
      fail(
        '1',
        `${handed} (sign-in ${signInOf(handed)}) handed out for ${sent} (sign-in ${signInOf(sent)})`,
      )
    }
  }

  const describeOp = (op: Op) => {
    const instance = instances[op.instance]
    const {action} = op
    const faults = `${op.readFails ? ' [read fails]' : ''}${op.writeFails ? ' [write fails]' : ''}`
    if (action.kind === 'rejected' || action.kind === 'renew') {
      const sent = sentBy(instance, action.token) ?? 'nothing'
      const code = action.kind === 'rejected' ? ` (${action.code ?? 'no code'})` : ''
      return `${op.instance} ${action.kind} ${sent}${code}${faults}`
    }
    return `${op.instance} ${action.kind}${faults}`
  }

  const perform = async (op: Op): Promise<void> => {
    const instance = instances[op.instance]
    const {session} = instance
    const {action} = op
    if (action.kind === 'sign-in') {
      const signedIn = await session.beginSignIn().complete(server.signIn())
      if (signedIn) instance.handedOut.push(signedIn.accessToken)
      return
    }
    if (action.kind === 'sign-out') {
      await session.end()
      return
    }
    const sent = sentBy(instance, action.token)
    if (sent === undefined) return
    if (action.kind === 'rejected') {
      const answer = await session.rejected(sent, action.code ? {code: action.code} : {})
      if (answer.type === 'renewed') {
        checkSameSignIn(sent, answer.token)
        instance.handedOut.push(answer.token)
      }
      return
    }
    const renewed = await session.renew(sent)
    checkSameSignIn(sent, renewed?.accessToken)
    if (renewed) instance.handedOut.push(renewed.accessToken)
  }

  try {
    for (const step of steps) {
      for (const op of step) {
        instances[op.instance].faults.readFails ||= op.readFails
        instances[op.instance].faults.writeFails ||= op.writeFails
      }
      const before = stored()
      // Which sign-in a single renew or rejected step is about, read before it adds tokens.
      const [first] = step
      const about =
        step.length === 1 && (first.action.kind === 'rejected' || first.action.kind === 'renew')
          ? signInOf(sentBy(instances[first.instance], first.action.token))
          : undefined
      log.push(step.map(describeOp).join(' | '))
      const results = await Promise.allSettled(step.map(perform))
      for (const result of results) {
        if (result.status === 'rejected' && String(result.reason).includes('Broke rule')) {
          throw result.reason
        }
      }
      for (const instance of instances) {
        instance.faults.readFails = false
        instance.faults.writeFails = false
      }
      await settle()
      const after = stored()
      log.push(`  stored: ${before?.accessToken ?? 'none'} -> ${after?.accessToken ?? 'none'}`)

      if (step.some((op) => op.writeFails) && after?.refreshToken !== undefined) {
        abandoned.add(after.refreshToken)
      }
      // Rule 2
      const reused = server.reusedRefreshTokens.filter((token) => !abandoned.has(token))
      if (reused.length) fail('2', `redeemed again: ${reused.join(', ')}`)
      // Rule 5
      if (after?.refreshToken !== undefined && !abandoned.has(after.refreshToken)) {
        const token = server.tokens.get(after.refreshToken)
        if (token?.used || token?.revoked) {
          fail('5', `stored ${after.refreshToken} is ${token.used ? 'used' : 'revoked'}`)
        }
      }
      if (step.length !== 1) continue
      const [result] = results
      // Rule 3: a step about one sign-in's token leaves another sign-in's stored pair as it was.
      const storedSignIn = signInOf(before?.accessToken)
      const dead = before?.refreshToken !== undefined && abandoned.has(before.refreshToken)
      if (
        !dead &&
        about !== undefined &&
        storedSignIn !== undefined &&
        about !== storedSignIn &&
        after?.accessToken !== before?.accessToken
      ) {
        fail(
          '3',
          `sign-in ${storedSignIn}'s pair ${before?.accessToken} became ${after?.accessToken ?? 'none'}`,
        )
      }
      // Rule 4
      const failedOnRead =
        result.status === 'rejected' && String(result.reason).includes('failed to read')
      if (failedOnRead && after?.accessToken !== before?.accessToken) {
        fail('4', `${before?.accessToken ?? 'none'} became ${after?.accessToken ?? 'none'}`)
      }
    }
  } finally {
    for (const instance of instances) instance.session.dispose()
  }
}

describe('the OAuth session rules', () => {
  it(`hold across ${RUNS} generated runs`, {timeout: Math.max(60_000, RUNS * 400)}, async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    onTestFinished(() => consoleError.mockRestore())
    await fc.assert(fc.asyncProperty(runArb, run), {numRuns: RUNS})
  })
})
