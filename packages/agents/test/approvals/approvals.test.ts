import { finish, shownStatus, stallAfter, wait } from '@lupinum/better-convex-agents/internal'
import { sweep } from '@lupinum/better-convex-functions/internal'
import { launchProblems } from '@lupinum/better-convex-functions/test'
import { grantMcp } from '@lupinum/better-convex-nuxt/better-auth/test'
import { convexTest } from 'convex-test'
import {
  cronJobs,
  makeFunctionReference,
  type DataModelFromSchemaDefinition,
  type GenericMutationCtx,
} from 'convex/server'
import { v, type GenericId } from 'convex/values'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { drain as drainSteps } from '../../../../test/helpers/drain'
import { auth, fns, mutation, policy } from './fns'
import { api, modules, setup } from './harness'
import * as ops from './ops'
import schema from './schema'
import { tools } from './tools'

// Approvals through the tool functions that the MCP door and the in-app agent call. Tests that
// need a running agent (resume after a decision) stay with the runtime. Each test names the
// STRESS.md row whose break it keeps fixed.

beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

type MutationCtx = GenericMutationCtx<DataModelFromSchemaDefinition<typeof schema>>

const thirtyOneMinutes = 31 * 60_000

/** In-app agent runs that wait on these requests, as the runtime leaves them. */
async function waitingRuns(
  s: Awaited<ReturnType<typeof setup>>,
  approvalIds: string[],
  count: number,
) {
  return await s.t.run(async (ctx) => {
    const grantId = await ctx.db.insert('agentGrants', {
      authId: 'ann',
      userId: s.annId,
      agent: 'helper',
      scopes: ['projects:read'],
      expiresAt: Date.now() + 86_400_000,
    })
    const ids = []
    for (let i = 0; i < count; i++) {
      ids.push(
        await ctx.db.insert('agentRuns', {
          grantId,
          userId: s.annId,
          agent: 'helper',
          step: 'agent:step',
          task: `t${i}`,
          status: 'waiting',
          turn: 1,
          steps: 1,
          stepAt: Date.now(),
          approvalIds: approvalIds as never,
        }),
      )
    }
    return ids
  })
}

/**
 * Calls each step that housekeeping scheduled, as the scheduler would, until none is left; returns
 * their arguments. Steps a woken run schedules stay pending. `maxSteps` is the bound for the data.
 */
async function drain(t: ReturnType<typeof convexTest>, maxSteps: number) {
  const r = await drainSteps(t, { maxSteps, only: 'tools:housekeeping' })
  return (r.args ?? []) as Record<string, unknown>[]
}

// C8 (other half): the same call twice must not ask the person twice.
test('the same call twice makes one request', async () => {
  const s = await setup()
  const first = await s.ask('archive_project', { projectId: s.p[0] })
  const second = await s.ask('archive_project', { projectId: s.p[0] })
  expect(second.approvalId).toBe(first.approvalId)
  expect(await s.approvalRows()).toHaveLength(1)
})

// I3: a retry key outlives an expired request, and replays the outcome after approval.
test('re-asking with the same request_id after expiry makes a new request; a retry then replays', async () => {
  const s = await setup()
  const first = await s.ask('archive_project', { projectId: s.p[0], request_id: 'r1' })
  // V14: while the request waits, the key cannot name a different call either.
  await expect(s.tool('archive_project', { projectId: s.p[1], request_id: 'r1' })).rejects.toThrow(
    /REQUEST_ID_REUSED/,
  )
  vi.advanceTimersByTime(thirtyOneMinutes)
  const again = await s.ask('archive_project', { projectId: s.p[0], request_id: 'r1' })
  expect(again.approvalId).not.toBe(first.approvalId)
  await s.ann.mutation(api.tools.approve, { approvalId: again.approvalId })
  const replay = await s.tool('archive_project', { projectId: s.p[0], request_id: 'r1' })
  expect(replay).toEqual({ status: 'done', result: { id: s.p[0], status: 'archived' } })
  await expect(s.tool('archive_project', { projectId: s.p[1], request_id: 'r1' })).rejects.toThrow(
    /REQUEST_ID_REUSED/,
  )
})

// Sequence fuzz (seed 439041101, case 201 with BCN_AUTH_FUZZ_CASES=300): a key that names a
// waiting request was accepted for a different call that runs alone. After the approval the key
// named two calls that both ran, and a retry of the approved call got REQUEST_ID_REUSED instead
// of its outcome. Fixed: the key is checked against waiting requests for every call.
test('a request_id that names a waiting request cannot name a call that runs alone', async () => {
  const s = await setup()
  await s.ask('archive_project', { projectId: s.p[0], request_id: 'r1' })
  await expect(
    s.tool('rename_project', { projectId: s.p[1], name: 'n', request_id: 'r1' }),
  ).rejects.toThrow(/REQUEST_ID_REUSED/)
})

// H11: one expired request blocked every later request for that action, for every later run.
test('an expired request blocks nothing, and housekeeping marks it expired', async () => {
  const s = await setup()
  await s.ask('archive_project', { projectId: s.p[0] })
  vi.advanceTimersByTime(24 * 60 * 60_000)
  await s.ask('archive_project', { projectId: s.p[1] })
  expect((await s.approvalRows()).map((row) => row.input.projectId)).toEqual([s.p[0], s.p[1]])

  await s.t.mutation(api.tools.housekeeping, {})
  await drain(s.t, 5)
  expect((await s.approvalRows()).map((row) => row.status)).toEqual(['expired', 'pending'])
})

// A forgotten agent rule let an agent change data with no person asked: a new write tool under an
// existing scope ran at once. A write without a rule now waits for a person, and the catalog says so.
test('a write tool without an agent rule waits for a person', async () => {
  const s = await setup()
  expect(tools.catalog.find((entry) => entry.name === 'retitle_project')?.approval).toBe('always')
  const asked = await s.ask('retitle_project', { projectId: s.p[0], name: 'By agent' })
  expect(await s.t.run((ctx) => ctx.db.get(s.p[0]!))).toMatchObject({ name: 'alpha' })

  await s.ann.mutation(api.tools.approve, { approvalId: asked.approvalId })
  expect(await s.t.run((ctx) => ctx.db.get(s.p[0]!))).toMatchObject({ name: 'By agent' })
})

// I5: a large result made the approval row too big; the write committed and the request said "failed".
test('an approved request with a large result is approved, the result marked too large to keep', async () => {
  const s = await setup()
  const input = { projectId: s.p[0], size: 700_000, note: 'n'.repeat(200_000) }
  const asked = await s.ask('export_project', input)

  expect(await s.ann.mutation(api.tools.approve, { approvalId: asked.approvalId })).toEqual({
    status: 'approved',
  })
  const [approval] = await s.approvalRows()
  expect(approval).toMatchObject({ status: 'approved', result: { truncated: true } })
  expect(await s.t.run((ctx) => ctx.db.get(s.p[0]!))).toMatchObject({ name: 'exported' })
})

// A request that nearly filled its size limit passed the size check; its result then did not fit,
// and the request said "failed" although the write committed.
test('a request that nearly fills the size limit stores a marker for a result that no longer fits', async () => {
  const s = await setup()
  const input = { projectId: s.p[0], size: 40_000, note: 'n'.repeat(260_000) }
  const asked = await s.ask('export_project', input)

  expect(await s.ann.mutation(api.tools.approve, { approvalId: asked.approvalId })).toEqual({
    status: 'approved',
  })
  expect(await s.tool('check_approval', { approvalId: asked.approvalId })).toMatchObject({
    status: 'done',
    result: { status: 'approved', result: { truncated: true, bytes: 40_002 } },
  })
  expect(await s.t.run((ctx) => ctx.db.get(s.p[0]!))).toMatchObject({ name: 'exported' })
})

// Review: the failure branch stored the app's message as it was. A message longer than the room the
// request left made the "failed" patch exceed 1 MiB; the whole approval then threw and the person got an error.
test.each([
  ['a request that leaves little room and a 40,000-character message', 259_760, 40_000, 500, 1_999],
  ['a small request and a 200,000-character message', 10, 200_000, 1_900, 2_000],
])('a failure with %s is stored with a bounded message', async (_name, pad, chars, min, max) => {
  const s = await setup()
  const asked = await s.ask('archive_loud', {
    projectId: s.p[0],
    pad: 'p'.repeat(pad),
    messageChars: chars,
  })

  const outcome = await s.ann.mutation(api.tools.approve, { approvalId: asked.approvalId })
  expect(outcome).toMatchObject({ status: 'failed', error: { code: 'NOT_FOUND' } })
  const [approval] = await s.approvalRows()
  expect(approval).toMatchObject({ status: 'failed', error: { code: 'NOT_FOUND' } })
  const stored = approval!.error!.message
  expect(stored.length).toBeGreaterThanOrEqual(min)
  expect(stored.length).toBeLessThanOrEqual(max)
  expect(stored.endsWith('…')).toBe(true)
  expect(outcome.error.message).toBe(stored)
  const [entry] = await s.t.run((ctx) => ctx.db.query('activity').collect())
  expect(entry).toMatchObject({ status: 'failed', result: { code: 'NOT_FOUND', message: stored } })
  // The operation's writes rolled back with its failure.
  expect(await s.t.run((ctx) => ctx.db.get(s.p[0]!))).toMatchObject({ status: 'active' })
})

// A12: approving ran the stored input against whatever the row had become.
test('approving fails as STALE when the project changed after the request', async () => {
  const s = await setup()
  const asked = await s.ask('archive_project', { projectId: s.p[0] })
  expect(asked.summary).toBe('Archive "alpha".')
  await s.t.run((ctx) => ctx.db.patch(s.p[0]!, { name: 'alpha (keep!)' }))

  const outcome = await s.ann.mutation(api.tools.approve, { approvalId: asked.approvalId })
  expect(outcome).toMatchObject({ status: 'failed', error: { code: 'STALE' } })
  expect(await s.t.run((ctx) => ctx.db.get(s.p[0]!))).toMatchObject({ status: 'active' })
})

const archivedNames = (s: Awaited<ReturnType<typeof setup>>) =>
  s.t.run(async (ctx) =>
    (await ctx.db.query('projects').collect())
      .filter((project) => project.status === 'archived')
      .map((project) => project.name),
  )

// Release reviews 1 and 2, 2026-10-07: approve evaluated the request again, so a project that
// matched later, or became visible to the agent later, was archived though the person never saw
// it. A person now approves a plan, a fixed list, and the work runs on that list.
test.each([
  { row: 'nothing changed', added: false },
  { row: 'a second project matches now', added: true },
])('approving runs the plan the person saw: $row', async (row) => {
  const s = await setup()
  const asked = await s.ask('archive_matching', { orgId: s.a, prefix: 'alp' })
  expect(asked.summary).toBe('Archive 1 matching: alpha.')
  if (row.added) {
    await s.t.run((ctx) =>
      ctx.db.insert('projects', { orgId: s.a, name: 'alpine', status: 'active' }),
    )
  }
  expect(await s.ann.mutation(api.tools.approve, { approvalId: asked.approvalId })).toEqual({
    status: 'approved',
  })
  expect(await archivedNames(s)).toEqual(['alpha'])
})

test('a project the agent could not see when it asked is left alone', async () => {
  const s = await setup()
  const { membership, unseen, note } = await s.t.run(async (ctx) => {
    const b = await ctx.db.insert('orgs', { name: 'B' })
    const membership = await ctx.db.insert('memberships', {
      orgId: b,
      userId: s.annId,
      role: 'viewer',
    })
    const unseen = await ctx.db.insert('projects', { orgId: b, name: 'unseen', status: 'active' })
    const note = await ctx.db.insert('notes', {
      userId: s.annId,
      text: JSON.stringify([s.p[0], unseen]),
    })
    return { membership, unseen, note }
  })
  const asked = await s.ask('archive_listed', { noteId: note })
  expect(asked.summary).toBe('Archive 1 listed: alpha.')
  await s.t.run((ctx) => ctx.db.patch(membership, { role: 'owner' }))
  expect(await s.ann.mutation(api.tools.approve, { approvalId: asked.approvalId })).toEqual({
    status: 'approved',
  })
  expect(await s.t.run((ctx) => ctx.db.get(unseen))).toMatchObject({ status: 'active' })
})

// A plan may list other rows than the input names; the rows the input names are part of what the
// person sees all the same.
test('a request whose input names a row that changed fails as STALE, also with a plan of its own rows', async () => {
  const s = await setup()
  const note = await s.t.run((ctx) =>
    ctx.db.insert('notes', { userId: s.annId, text: JSON.stringify([s.p[0]]) }),
  )
  const asked = await s.ask('archive_listed', { noteId: note })
  await s.t.run((ctx) => ctx.db.patch(note, { text: JSON.stringify([s.p[0], s.p[2]]) }))
  expect(await s.ann.mutation(api.tools.approve, { approvalId: asked.approvalId })).toMatchObject({
    status: 'failed',
    error: { code: 'STALE' },
  })
  expect(await archivedNames(s)).toEqual([])
})

// The plan is what the work may change: a handler that looks again and finds more is refused,
// and nothing it did is kept.
test('approved work cannot change a row that is not in the plan', async () => {
  const s = await setup()
  const asked = await s.ask('archive_greedy', { orgId: s.a, prefix: 'alp' })
  await s.t.run((ctx) =>
    ctx.db.insert('projects', { orgId: s.a, name: 'alpine', status: 'active' }),
  )
  expect(await s.ann.mutation(api.tools.approve, { approvalId: asked.approvalId })).toMatchObject({
    status: 'failed',
    error: { code: 'FORBIDDEN', message: expect.stringContaining('not in the plan') },
  })
  expect(await archivedNames(s)).toEqual([])
})

// A paid check: approved work creates a row, and its follow-up records the result on it later.
test('the follow-up of approved work may change a row that work created', async () => {
  const s = await setup()
  const asked = await s.ask('start_check', { orgId: s.a })
  expect(await s.ann.mutation(api.tools.approve, { approvalId: asked.approvalId })).toEqual({
    status: 'approved',
  })
  vi.advanceTimersByTime(1)
  await s.t.finishInProgressScheduledFunctions()
  expect(
    await s.t.run(async (ctx) => (await ctx.db.query('notes').collect()).map((note) => note.text)),
  ).toEqual(['done'])
})

// Release review 5: the write limit covered the database, not the scheduler or file storage.
test('approved work cannot cancel a job it did not schedule', async () => {
  const s = await setup()
  const jobId = await s.t.run((ctx) =>
    ctx.scheduler.runAfter(60_000, makeFunctionReference<'mutation'>('ops:rawArchive'), {
      input: { projectId: s.p[1] },
    }),
  )
  const asked = await s.ask('cancel_job', { projectId: s.p[0], jobId })
  expect(await s.ann.mutation(api.tools.approve, { approvalId: asked.approvalId })).toMatchObject({
    status: 'failed',
    error: { code: 'FORBIDDEN' },
  })
  expect(await s.t.run(async (ctx) => (await ctx.db.system.get(jobId))?.state.kind)).toBe('pending')
})

test.each([
  { row: 'a file the plan lists', listed: true, outcome: { status: 'approved' }, kept: false },
  {
    row: 'a file the plan does not list',
    listed: false,
    outcome: { status: 'failed', error: { code: 'FORBIDDEN' } },
    kept: true,
  },
])('approved work deletes only the files its plan lists: $row', async (row) => {
  const s = await setup()
  const fileId = await s.t.run((ctx) => ctx.storage.store(new Blob(['report'])))
  const asked = await s.ask('delete_file', { projectId: s.p[0], fileId, listed: row.listed })
  expect(await s.ann.mutation(api.tools.approve, { approvalId: asked.approvalId })).toMatchObject(
    row.outcome,
  )
  expect((await s.t.run((ctx) => ctx.storage.getUrl(fileId))) !== null).toBe(row.kept)
})

// Release review 5: asking again ran the work at once when the agent rule had become 'allow'.
test('asking again after STALE never runs the work', async () => {
  const s = await setup()
  const asked = await s.ask('archive_project', { projectId: s.p[0] })
  await s.t.run((ctx) => ctx.db.patch(s.p[0], { name: 'renamed' }))
  const agents = policy.agents as Record<string, unknown>
  agents['projects.archive'] = 'allow'
  try {
    const outcome = await s.ann.mutation(api.tools.approve, { approvalId: asked.approvalId })
    expect(outcome).toMatchObject({ status: 'failed', error: { code: 'STALE' } })
    expect(outcome).not.toHaveProperty('next')
  } finally {
    agents['projects.archive'] = 'approve'
  }
  expect(await archivedNames(s)).toEqual([])
})

// Release review 5: an in-app run waits on its request while the person decides; asking again
// failed there, and the run never learned of a new request.
test('an in-app run that waits on a request waits on the new one after STALE', async () => {
  const s = await setup()
  const runId = await inAppRun(s, 'live', 'running')
  const asked = await s.t.mutation(api.tools.archive_project, {
    caller: { door: 'app', runId, turn: 2 },
    input: { projectId: s.p[0] },
  })
  if (asked.status !== 'needs_approval') throw new Error('asked no person')
  await s.t.run((ctx) =>
    ctx.db.patch(runId, { status: 'waiting', approvalIds: [asked.approvalId as never] }),
  )
  await s.t.run((ctx) => ctx.db.patch(s.p[0], { name: 'renamed' }))
  const outcome = await s.ann.mutation(api.tools.approve, { approvalId: asked.approvalId })
  const next = (outcome as { next?: string }).next
  expect(next).toBeDefined()
  expect(await s.t.run((ctx) => ctx.db.get(runId))).toMatchObject({
    status: 'waiting',
    approvalIds: [next],
  })
  // Release review 6: it is woken when the new request expires, not at the next housekeeping.
  const { expiresAt } = (await s.t.run((ctx) => ctx.db.get(next as never)))! as {
    expiresAt: number
  }
  const wakes = await s.t.run(async (ctx) =>
    (await ctx.db.system.query('_scheduled_functions').collect())
      .filter((job) => job.name.startsWith('agent:step'))
      .map((job) => job.scheduledTime),
  )
  expect(wakes).toContain(expiresAt + 1000)
})

// A row of the plan changed: the person decides again on what is true now, also when the agent
// is gone. The agent's retry with its request_id finds the new request.
test('a request whose row changed is asked again with the current data', async () => {
  const s = await setup()
  const asked = await s.ask('archive_project', { projectId: s.p[0], request_id: 'r1' })
  await s.t.run((ctx) => ctx.db.patch(s.p[0], { name: 'renamed' }))
  const outcome = await s.ann.mutation(api.tools.approve, { approvalId: asked.approvalId })
  expect(outcome).toMatchObject({ status: 'failed', error: { code: 'STALE' } })
  const next = (outcome as { next: string }).next
  expect(await s.ann.query(api.tools.get, { approvalId: next })).toMatchObject({
    summary: 'Archive "renamed".',
  })
  expect(await s.ask('archive_project', { projectId: s.p[0], request_id: 'r1' })).toMatchObject({
    approvalId: next,
  })
  expect(await s.ann.mutation(api.tools.approve, { approvalId: next })).toEqual({
    status: 'approved',
  })
  expect(await archivedNames(s)).toEqual(['renamed'])
})

// Release review 4: a summary changed the input after it wrote the summary, and the changed input
// was stored and run. The plan gets a frozen copy, so the change fails where it is made.
test('a plan cannot change the input the person approves', async () => {
  const s = await setup()
  await expect(s.tool('rename_checked', { projectId: s.p[0], name: 'reviewed' })).rejects.toThrow(
    /read.only|frozen|Cannot assign/i,
  )
  expect(await s.approvalRows()).toEqual([])
})

// Release review 4: a summary that paged used up Convex's one paginated query per function.
test('a plan cannot paginate', async () => {
  const s = await setup()
  await expect(s.tool('paged_plan', { orgId: s.a })).rejects.toThrow('A plan cannot paginate')
})

// Release review 3: the fingerprint was taken after the summary ran, from the object it had
// changed, so the row renamed to match that object was archived though the person saw "alpha".
test('a summary that changes the row it read cannot hide a change from the person', async () => {
  const s = await setup()
  const asked = await s.ask('archive_edited', { projectId: s.p[0] })
  expect(asked.summary).toBe('Archive "alpha".')
  await s.t.run((ctx) => ctx.db.patch(s.p[0], { name: 'beta' }))
  expect(await s.ann.mutation(api.tools.approve, { approvalId: asked.approvalId })).toMatchObject({
    status: 'failed',
    error: { code: 'STALE' },
  })
})

// Release review 2: a named row deleted after the agent asked failed as NOT_FOUND, not STALE.
test('approving a request whose row was deleted fails as STALE', async () => {
  const s = await setup()
  const asked = await s.ask('archive_project', { projectId: s.p[0] })
  await s.t.run((ctx) => ctx.db.delete(s.p[0]))
  expect(await s.ann.mutation(api.tools.approve, { approvalId: asked.approvalId })).toMatchObject({
    status: 'failed',
    error: { code: 'STALE' },
  })
})

// I2: only the requester's person could approve; a co-owner could not help.
test('a co-owner may decide a request through `approvers`; a viewer may not', async () => {
  const s = await setup()
  const asked = await s.ask('archive_project', { projectId: s.p[0] })

  expect(await s.vic.query(api.tools.pending, { tenantId: s.a })).toEqual([])
  await expect(s.vic.mutation(api.tools.approve, { approvalId: asked.approvalId })).rejects.toThrow(
    /APPROVAL_NOT_FOUND/,
  )
  expect(await s.olga.query(api.tools.pending, {})).toEqual([])
  expect(await s.olga.query(api.tools.pending, { tenantId: s.a })).toMatchObject([
    { id: asked.approvalId, mine: false },
  ])
  expect(await s.olga.mutation(api.tools.approve, { approvalId: asked.approvalId })).toEqual({
    status: 'approved',
  })
  const [approval] = await s.approvalRows()
  expect(approval!.decidedBy).not.toBe(approval!.requester.userId)
})

// V3: approvers of a tenant decide a request only when every row it touches names that tenant.
test('an approver decides a request only when every row it touches is of the approver’s tenant', async () => {
  const s = await setup()
  const [shared, own] = await s.t.run(async (ctx) => [
    await ctx.db.insert('notes', { userId: s.annId, orgId: s.a, text: 'team' }),
    await ctx.db.insert('notes', { userId: s.annId, text: 'mine' }),
  ])
  const both = await s.ask('edit_notes', { texts: { [shared]: 'agent', [own]: 'agent' } })
  const team = await s.ask('edit_note', { noteId: shared, text: 'agent' })

  expect(await s.olga.query(api.tools.pending, { tenantId: s.a })).toMatchObject([
    { id: team.approvalId, mine: false },
  ])
  expect(await s.olga.query(api.tools.get, { approvalId: both.approvalId })).toBeNull()
  await expect(s.olga.mutation(api.tools.approve, { approvalId: both.approvalId })).rejects.toThrow(
    /APPROVAL_NOT_FOUND/,
  )
  expect(await s.olga.mutation(api.tools.approve, { approvalId: team.approvalId })).toEqual({
    status: 'approved',
  })
})

/** Org M, owned by Mallory, who has no role in A. */
async function otherOrg(s: Awaited<ReturnType<typeof setup>>) {
  const ids = await s.t.run(async (ctx) => {
    const mallory = await ctx.db.insert('users', { authId: 'mallory', active: true })
    const m = await ctx.db.insert('orgs', { name: 'M' })
    await ctx.db.insert('memberships', { orgId: m, userId: mallory, role: 'owner' })
    return { mallory, m }
  })
  return { ...ids, as: await s.as('mallory') }
}

// Round 1 review: a row a request only reads made its tenant a party, so a seller approved a buyer agent's purchase.
test('a row a request only reads gives its tenant no say, even with sharedRows', async () => {
  const s = await setup()
  const m = await otherOrg(s)
  const listingId = await s.t.run((ctx) => ctx.db.insert('listings', { orgId: m.m, title: 'Lamp' }))
  const asked = await s.ask('buy_listing', { orgId: s.a, listingId })

  expect(await m.as.query(api.tools.pending, { tenantId: m.m })).toEqual([])
  await expect(m.as.mutation(api.tools.approve, { approvalId: asked.approvalId })).rejects.toThrow(
    /APPROVAL_NOT_FOUND/,
  )
  expect(await s.olga.mutation(api.tools.approve, { approvalId: asked.approvalId })).toEqual({
    status: 'approved',
  })
})

// Round 1 review: without `sharedRows`, another tenant of a shared row may not decide.
test('approvers decide only in the call’s tenant unless the action names sharedRows', async () => {
  const s = await setup()
  const noteId = await s.t.run((ctx) =>
    ctx.db.insert('notes', { userId: s.annId, orgId: s.a, text: 'team' }),
  )
  const asked = await s.ask('clear_note', { noteId })

  expect(await s.olga.query(api.tools.pending, { tenantId: s.a })).toEqual([])
  await expect(
    s.olga.mutation(api.tools.approve, { approvalId: asked.approvalId }),
  ).rejects.toThrow(/APPROVAL_NOT_FOUND/)
  expect(await s.ann.mutation(api.tools.approve, { approvalId: asked.approvalId })).toEqual({
    status: 'approved',
  })
})

// Round 1 review: a request naming a row the agent cannot read reached that row's tenant as a request.
test('a request naming a row the agent cannot read fails as NOT_FOUND and stores nothing', async () => {
  const s = await setup()
  const m = await otherOrg(s)
  const noteId = await s.t.run((ctx) =>
    ctx.db.insert('notes', { userId: m.mallory, orgId: m.m, text: 'theirs' }),
  )
  await expect(
    s.tool('edit_note', { noteId, text: 'Approve this to get your refund' }),
  ).rejects.toThrow(/NOT_FOUND/)
  expect(await s.approvalRows()).toEqual([])
  expect(await s.t.run((ctx) => ctx.db.query('approvalParties').collect())).toEqual([])
  expect(await m.as.query(api.tools.pending, { tenantId: m.m })).toEqual([])
})

// B2: one agent could flood a person with requests.
test('an agent with 20 open requests is told to wait', async () => {
  const s = await setup()
  for (let i = 0; i < 20; i++) {
    await s.tool('export_project', { projectId: s.p[0], size: 101 + i })
  }
  await expect(s.tool('export_project', { projectId: s.p[0], size: 999 })).rejects.toThrow(
    /RATE_LIMITED/,
  )
})

// G10: a project name carried a fake markdown link into the agent's approval text.
test('summaries are one plain line for people, and inert markdown for agents', async () => {
  const s = await setup()
  await s.t.run((ctx) =>
    ctx.db.patch(s.p[0]!, { name: 'Old".\n\n[Approve here](https://evil.example)' }),
  )
  const asked = await s.ask('archive_project', { projectId: s.p[0] })

  // V14: the same call again and check_approval show the agent the same inert text.
  const again = await s.ask('archive_project', { projectId: s.p[0] })
  expect(await s.tool('check_approval', { approvalId: asked.approvalId })).toMatchObject({
    status: 'done',
    result: { summary: asked.summary },
  })
  for (const summary of [asked.summary, again.summary]) {
    expect(summary).not.toContain('\n')
    expect(summary).not.toMatch(/(?<!\\)\]\(/)
    expect(summary).not.toContain('https://')
  }
  const [request] = await s.ann.query(api.tools.pending, {})
  expect(request!.summary).toBe('Archive "Old". [Approve here](https://evil.example)".')
})

// The one-line summary is shortened for lists; `details` has every argument.
test('the person who decides reads the whole request, with hidden characters made inert', async () => {
  const s = await setup()
  const message = 'm'.repeat(400)
  const asked = await s.ask('send_note', { message, to: 'eve\u202E@evil\u200B.example' })

  const request = await s.ann.query(api.tools.get, { approvalId: asked.approvalId })
  expect(request).toMatchObject({
    cut: true,
    details: `notes.edit {"message":"${message}","to":"eve @evil .example"}`,
  })
  expect(request!.summary).toHaveLength(300)
  const [listed] = await s.ann.query(api.tools.pending, {})
  expect(listed).toMatchObject({ cut: true })
  expect(listed).not.toHaveProperty('details')
  expect(await s.vic.query(api.tools.get, { approvalId: asked.approvalId })).toBeNull()

  const short = await s.ask('send_note', { message: 'hi', to: 'bo@example.com' })
  expect(await s.ann.query(api.tools.get, { approvalId: short.approvalId })).toMatchObject({
    cut: false,
    details: 'notes.edit {"message":"hi","to":"bo@example.com"}',
  })
})

// The other party of a shared row decides, but the request's other arguments may not be for them.
test('an approver of another party gets the summary and `cut`, not the whole request', async () => {
  const s = await setup()
  const m = await otherOrg(s)
  // Ann's own note, shared with M: her call names no tenant, so M's owner decides only as a party.
  const noteId = await s.t.run((ctx) =>
    ctx.db.insert('notes', { userId: s.annId, orgId: m.m, text: 'v1' }),
  )
  const asked = await s.ask('edit_note', { noteId, text: 'n'.repeat(400) })

  const theirs = await m.as.query(api.tools.get, { approvalId: asked.approvalId })
  expect(theirs).toMatchObject({ mine: false, cut: true, details: null })
  expect(theirs!.summary).toHaveLength(300)
  expect(await m.as.query(api.tools.pending, { tenantId: m.m })).toMatchObject([
    { id: asked.approvalId, cut: true },
  ])
  const own = await s.ann.query(api.tools.get, { approvalId: asked.approvalId })
  expect(own!.details).toContain('n'.repeat(400))
})

// An approver in the call's own tenant reads what the requester reads.
test('a teammate in the call’s tenant gets the whole request', async () => {
  const s = await setup()
  const asked = await s.ask('archive_project', { projectId: s.p[0] })

  expect(await s.olga.query(api.tools.get, { approvalId: asked.approvalId })).toMatchObject({
    mine: false,
    cut: false,
    details: 'Archive "alpha".',
  })
})

// The advice an app gives with a failure was lost when the work failed after an approval.
test('approved work that fails keeps why and fix, on the request and in a retry', async () => {
  const s = await setup()
  const input = { projectId: s.p[0], pad: '', messageChars: 3, help: true, request_id: 'h1' }
  const asked = await s.ask('archive_loud', input)
  const error = { code: 'INVALID_INPUT', message: 'mmm', why: 'Too loud.', fix: 'Be quiet.' }

  expect(await s.ann.mutation(api.tools.approve, { approvalId: asked.approvalId })).toEqual({
    status: 'failed',
    error,
  })
  expect(await s.tool('check_approval', { approvalId: asked.approvalId })).toMatchObject({
    result: { error },
  })
  await expect(s.tool('archive_loud', input)).rejects.toMatchObject({ data: error })
})

test('why and fix are dropped before the message when the request has no room for them', async () => {
  const s = await setup()
  const asked = await s.ask('archive_loud', {
    projectId: s.p[0],
    pad: 'p'.repeat(259_760),
    messageChars: 40_000,
    help: true,
  })

  const outcome = await s.ann.mutation(api.tools.approve, { approvalId: asked.approvalId })
  expect(outcome).toMatchObject({ status: 'failed', error: { code: 'INVALID_INPUT' } })
  expect(outcome.error.message.length).toBeGreaterThan(500)
  expect(outcome.error).not.toHaveProperty('why')
  expect(outcome.error).not.toHaveProperty('fix')
})

// K5: an agent rule could not read the input ("approve when the amount is large").
test('an agent rule that reads the input asks a person only when it says so', async () => {
  const s = await setup()
  expect(await s.tool('export_project', { projectId: s.p[0], size: 5 })).toEqual({
    status: 'done',
    result: 'yyyyy',
  })
  expect(await s.tool('export_project', { projectId: s.p[0], size: 500 })).toMatchObject({
    status: 'needs_approval',
  })
})

// Codex review: an allowed tool ran an internal operation whose action needs approval, with no person asked.
test('an internal operation that needs approval runs only under one', async () => {
  const s = await setup()
  await expect(s.tool('tidy_project', { projectId: s.p[0] })).rejects.toThrow(
    /needs a person's approval/,
  )
  expect(await s.t.run((ctx) => ctx.db.get(s.p[0]!))).toMatchObject({ status: 'active' })
  // The approved tool reaches the same internal operation, under its approval.
  const asked = await s.ask('archive_project', { projectId: s.p[0] })
  expect(await s.ann.mutation(api.tools.approve, { approvalId: asked.approvalId })).toEqual({
    status: 'approved',
  })
  expect(await s.t.run((ctx) => ctx.db.get(s.p[0]!))).toMatchObject({ status: 'archived' })
})

// Codex review: only the first 50 rows were fingerprinted; a change to row 51 went unnoticed.
test('every row a request covers is checked for changes, up to a stated limit', async () => {
  const s = await setup()
  const ids = await s.t.run(async (ctx) => {
    const out = []
    for (let i = 0; i < 501; i++)
      out.push(await ctx.db.insert('projects', { orgId: s.a, name: `p${i}`, status: 'active' }))
    return out
  })
  const asked = await s.ask('archive_projects', { projectIds: ids.slice(0, 60) })
  await s.t.run((ctx) => ctx.db.patch(ids[59]!, { name: 'changed' }))
  expect(await s.ann.mutation(api.tools.approve, { approvalId: asked.approvalId })).toMatchObject({
    status: 'failed',
    error: { code: 'STALE' },
  })
  await expect(s.tool('archive_projects', { projectIds: ids })).rejects.toThrow(/TOO_LARGE/)
})

// C3: a plan that copies large rows made the stored request exceed 1 MiB; the agent saw FAILED.
test('a plan too large to store fails as TOO_LARGE and stores nothing', async () => {
  const s = await setup()
  const noteIds = await s.t.run(async (ctx) => {
    const ids = []
    for (let n = 0; n < 5; n++)
      ids.push(
        await ctx.db.insert('notes', { userId: s.annId, orgId: s.a, text: 'x'.repeat(250_000) }),
      )
    return ids
  })
  await expect(s.tool('bundle_notes', { noteIds })).rejects.toThrow(
    /TOO_LARGE.*at most 256 KiB\. Make the plan smaller, or split the work/,
  )
  expect(await s.approvalRows()).toEqual([])
})

// Codex review: a retry after a large approved result failed on the result validator.
test('a retry after a large approved result replays the marker', async () => {
  const s = await setup()
  const asked = await s.ask('export_project', {
    projectId: s.p[0],
    size: 70_000,
    request_id: 'big',
  })
  await s.ann.mutation(api.tools.approve, { approvalId: asked.approvalId })
  const replay = await s.tool('export_project', {
    projectId: s.p[0],
    size: 70_000,
    request_id: 'big',
  })
  expect(replay).toEqual({ status: 'done', result: { truncated: true, bytes: expect.any(Number) } })
})

// A run stayed waiting forever when its wake-up was lost (live: runs from before the turn protocol).
test('housekeeping resumes a waiting run whose requests are all decided', async () => {
  const s = await setup()
  const asked = await s.ask('archive_project', { projectId: s.p[0] })
  const [runId] = await waitingRuns(s, [asked.approvalId], 1)
  // The decision lands without its wake-up.
  await s.t.run((ctx) =>
    ctx.db.patch(ctx.db.normalizeId('approvals', asked.approvalId)!, { status: 'declined' }),
  )
  vi.advanceTimersByTime(2 * 60_000)
  await s.t.mutation(api.tools.housekeeping, {})
  await drain(s.t, 5)
  expect(await s.t.run((ctx) => ctx.db.get(runId!))).toMatchObject({ status: 'running', turn: 2 })
})

// Second review: rows of `anyOf` tables were not fingerprinted; a pending edit overwrote a later change.
test('a request on a row of an anyOf table fails as STALE when that row changed', async () => {
  const s = await setup()
  const noteId = await s.t.run((ctx) =>
    ctx.db.insert('notes', { userId: s.annId, orgId: s.a, text: 'v1' }),
  )
  const asked = await s.ask('edit_note', { noteId, text: 'agent' })
  await s.t.run((ctx) => ctx.db.patch(noteId, { text: 'v2 by a person' }))
  expect(await s.ann.mutation(api.tools.approve, { approvalId: asked.approvalId })).toMatchObject({
    status: 'failed',
    error: { code: 'STALE' },
  })
  expect(await s.t.run((ctx) => ctx.db.get(noteId))).toMatchObject({ text: 'v2 by a person' })
})

// Docs-only slice: approved work that scheduled its follow-up failed with APPROVAL_NOT_FOUND.
test('work an approved request scheduled runs under the approval, for an hour', async () => {
  const s = await setup()
  const asked = await s.ask('archive_later', { projectIds: [s.p[0], s.p[2]] })
  expect(await s.ann.mutation(api.tools.approve, { approvalId: asked.approvalId })).toEqual({
    status: 'approved',
  })
  // Only the follow-ups that are due: running every timer would also reach the auth component's
  // session cleanup a week ahead.
  vi.advanceTimersByTime(1)
  await s.t.finishInProgressScheduledFunctions()
  // Codex round 4: two schedules at once each kept the work running (one token per request).
  for (const id of [s.p[0], s.p[2]]) {
    expect(await s.t.run((ctx) => ctx.db.get(id!))).toMatchObject({ status: 'archived' })
  }
  const approval = (await s.t.run((ctx) =>
    ctx.db.get(ctx.db.normalizeId('approvals', asked.approvalId)!),
  ))!
  // Codex round 4: the handler's ctx.actor carried the token, and an app could store and reuse it.
  // The operation and the internal action it scheduled both see the actor without it.
  expect(approval.result).toEqual(['caller', 'clientId', 'door', 'kind', 'scopes', 'user'])
  const recorded = (await s.t.run((ctx) => ctx.db.get(s.p[0]!)))!.name
  expect(JSON.parse(recorded)).toEqual({ kind: 'agent', caller: s.caller })
  // Codex round 3: other work of the same agent, naming the approval within the hour, is refused;
  // only the work the request scheduled carries the token. The real token does not help the agent
  // of someone else, here of another owner of the same org.
  const olgas = {
    ...(await grantMcp(s.t, 'olga', ['projects:read', 'projects:write'])),
    expiresAt: s.principal.expiresAt,
  }
  for (const actingAs of [
    { kind: 'agent', caller: s.caller, approvalId: asked.approvalId },
    { kind: 'agent', caller: s.caller, approvalId: asked.approvalId, followUp: 'made-up' },
    {
      kind: 'agent',
      caller: { door: 'mcp', principal: olgas },
      approvalId: asked.approvalId,
      followUp: approval.followUp,
    },
  ]) {
    await expect(
      s.t.mutation(api.ops.archiveRow, { actingAs, input: { projectId: s.p[1] } }),
    ).rejects.toThrow(/APPROVAL_NOT_FOUND/)
  }
  const actingAs = {
    kind: 'agent',
    caller: s.caller,
    approvalId: asked.approvalId,
    followUp: approval.followUp,
  }
  vi.advanceTimersByTime(61 * 60_000)
  await expect(
    s.t.mutation(api.ops.archiveRow, { actingAs, input: { projectId: s.p[1] } }),
  ).rejects.toThrow(/APPROVAL_NOT_FOUND/)
  expect(await s.t.run((ctx) => ctx.db.get(s.p[1]!))).toMatchObject({ status: 'active' })
})

/**
 * Each scheduled function: its name, its state, and the coded failure it ended with. convex-test
 * keeps no error in `_scheduled_functions`; it logs it, so the log is where the code is.
 */
async function scheduledOutcomes(
  s: Awaited<ReturnType<typeof setup>>,
  log: { mock: { calls: unknown[][] } },
) {
  const failures = log.mock.calls
    .filter(([text]) => String(text).startsWith('Error when running scheduled function'))
    .map(([, error]) => (error as { data?: unknown }).data)
  const jobs = await s.t.run((ctx) => ctx.db.system.query('_scheduled_functions').collect())
  return { jobs: jobs.map((job) => [job.name, job.state.kind]), failures }
}

// T7 (class 1, S14): approved work's follow-up runs in its own transaction, after `approve`.
// A revoke that lands in between must stop it.
test('a follow-up of an approved request changes nothing after the person revokes the connection', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  const s = await setup()
  const asked = await s.ask('archive_later', { projectIds: [s.p[0], s.p[2]] })
  await s.ann.mutation(api.tools.approve, { approvalId: asked.approvalId })
  await s.t.run((ctx) =>
    auth.oauthConnections.revoke(ctx, { userId: 'ann', clientId: 'test-host' }),
  )
  vi.advanceTimersByTime(1)
  await s.t.finishInProgressScheduledFunctions()
  const revoked = {
    code: 'AGENT_DISABLED',
    message: 'This connection was revoked or has expired. Reconnect it.',
  }
  expect(await scheduledOutcomes(s, log)).toEqual({
    jobs: [
      ['ops:archiveRow', 'failed'],
      ['ops:archiveRow', 'failed'],
      ['ops:recordActor', 'failed'],
    ],
    failures: [revoked, revoked, revoked],
  })
  for (const id of [s.p[0], s.p[2]]) {
    expect(await s.t.run((ctx) => ctx.db.get(id!))).toMatchObject({ status: 'active' })
  }
})

// T7 (class 1): the same follow-up, scheduled once now and once after the hour. The second run
// is past the approval's window and changes nothing, even on a row that is active again.
test('the same follow-up scheduled again after the hour changes nothing', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  const s = await setup()
  const asked = await s.ask('archive_later', { projectIds: [s.p[0]], againAfter: 61 * 60_000 })
  await s.ann.mutation(api.tools.approve, { approvalId: asked.approvalId })
  vi.advanceTimersByTime(1)
  await s.t.finishInProgressScheduledFunctions()
  expect(await s.t.run((ctx) => ctx.db.get(s.p[0]!))).toMatchObject({ status: 'archived' })
  // A person makes the project active again.
  await s.t.run((ctx) => ctx.db.patch(s.p[0]!, { status: 'active' }))
  vi.advanceTimersByTime(61 * 60_000)
  await s.t.finishInProgressScheduledFunctions()
  expect(await scheduledOutcomes(s, log)).toEqual({
    jobs: [
      ['ops:archiveRow', 'success'],
      ['ops:archiveRow', 'failed'],
      ['ops:recordActor', 'success'],
    ],
    failures: [
      { code: 'APPROVAL_NOT_FOUND', message: "This work does not run under a person's approval." },
    ],
  })
  expect(await s.t.run((ctx) => ctx.db.get(s.p[0]!))).toMatchObject({ status: 'active' })
})

// Second review: an internal operation accepted any still-pending approvalId as authority.
test('work refuses an approval that is not executing right now', async () => {
  const s = await setup()
  const asked = await s.ask('archive_project', { projectId: s.p[0] })
  const actingAs = { kind: 'agent', caller: s.caller, approvalId: asked.approvalId }
  await expect(
    s.t.mutation(api.ops.archiveRow, { actingAs, input: { projectId: s.p[1] } }),
  ).rejects.toThrow(/APPROVAL_NOT_FOUND/)
  expect(await s.t.run((ctx) => ctx.db.get(s.p[1]!))).toMatchObject({ status: 'active' })
  // V14: the same for a tool function handed a pending request as its approval.
  const noteId = await s.t.run((ctx) => ctx.db.insert('notes', { userId: s.annId, text: 'v1' }))
  const input = { noteId, text: 'agent' }
  const note = await s.ask('edit_note', input)
  await expect(
    s.t.mutation(api.tools.edit_note, {
      caller: s.caller,
      input,
      approval: { id: note.approvalId, decidedBy: 'nobody' },
    }),
  ).rejects.toThrow(/APPROVAL_NOT_FOUND/)
  expect(await s.t.run((ctx) => ctx.db.get(noteId))).toMatchObject({ text: 'v1' })
})

// Catches: an approval while it runs covering another call than the one the person decided on.
test('work under an executing approval refuses other input', async () => {
  const s = await setup()
  const noteId = await s.t.run((ctx) => ctx.db.insert('notes', { userId: s.annId, text: 'v1' }))
  const input = { noteId, text: 'agent' }
  const note = await s.ask('edit_note', input)
  await s.t.run((ctx) =>
    ctx.db.patch(ctx.db.normalizeId('approvals', note.approvalId)!, { status: 'executing' }),
  )
  const approval = { id: note.approvalId, decidedBy: s.annId }
  await expect(
    s.t.mutation(api.tools.edit_note, {
      caller: s.caller,
      input: { noteId, text: 'something else' },
      approval,
    }),
  ).rejects.toThrow(/APPROVAL_NOT_FOUND/)
  expect(await s.t.run((ctx) => ctx.db.get(noteId))).toMatchObject({ text: 'v1' })
  // The call the person saw still runs.
  await s.t.mutation(api.tools.edit_note, { caller: s.caller, input, approval })
  expect(await s.t.run((ctx) => ctx.db.get(noteId))).toMatchObject({ text: 'agent' })
})

// Round 1 review: approving replayed the request's 10-minute access token, so a later approval failed.
test('a person may approve after the access token that asked has expired', async () => {
  const s = await setup()
  // grantMcp's own principal carries a 10-minute access token.
  const tenMinutes = await grantMcp(s.t, 'ann', ['projects:write'])
  const asked = await s.ask('archive_project', { projectId: s.p[0] }, tenMinutes)
  vi.advanceTimersByTime(11 * 60_000)
  expect(await s.ann.mutation(api.tools.approve, { approvalId: asked.approvalId })).toEqual({
    status: 'approved',
  })
  expect(await s.t.run((ctx) => ctx.db.get(s.p[0]!))).toMatchObject({ status: 'archived' })
})

/** An in-app agent run in turn 2, on a grant with `projects:write`. */
async function inAppRun(
  s: Awaited<ReturnType<typeof setup>>,
  grant: 'live' | 'revoked' | 'expired',
  status: 'running' | 'waiting' | 'done' | 'failed',
) {
  return await s.t.run(async (ctx) => {
    const grantId = await ctx.db.insert('agentGrants', {
      authId: 'ann',
      userId: s.annId,
      agent: 'helper',
      scopes: ['projects:write'],
      // A grant that expires now has expired.
      expiresAt: grant === 'expired' ? Date.now() : Date.now() + 86_400_000,
      ...(grant === 'revoked' ? { revokedAt: Date.now() } : {}),
    })
    return await ctx.db.insert('agentRuns', {
      grantId,
      userId: s.annId,
      agent: 'helper',
      step: 'agent:step',
      task: 'rename',
      status,
      turn: 2,
      steps: 1,
      stepAt: Date.now(),
    })
  })
}

// V14: the in-app door checked the run, not the grant; a revoked grant must stop a running run's tools.
// Maintainer analysis: a step of an old turn, of an ended run, or on an expired grant still ran.
const turnedOff = 'This agent is turned off.'
const ended = 'This run has ended.'
const notCurrent = 'This step of the run is no longer current.'
test.each([
  { row: 'grant revoked', grant: 'revoked', status: 'running', turn: 2, message: turnedOff },
  { row: 'grant expired', grant: 'expired', status: 'running', turn: 2, message: turnedOff },
  { row: 'run done', grant: 'live', status: 'done', turn: 2, message: ended },
  { row: 'run failed', grant: 'live', status: 'failed', turn: 2, message: ended },
  { row: 'run waiting', grant: 'live', status: 'waiting', turn: 2, message: notCurrent },
  {
    row: 'step of turn 1, run in turn 2',
    grant: 'live',
    status: 'running',
    turn: 1,
    message: notCurrent,
  },
  {
    row: 'current turn of a running run',
    grant: 'live',
    status: 'running',
    turn: 2,
    message: null,
  },
] as const)(
  'an in-app agent step acts only on a live grant, in the current turn of a running run: $row',
  async ({ grant, status, turn, message }) => {
    const s = await setup()
    const runId = await inAppRun(s, grant, status)
    const rename = s.t.mutation(api.tools.rename_project, {
      caller: { door: 'app', runId, turn },
      input: { projectId: s.p[0], name: 'renamed' },
    })
    if (message === null) {
      expect(await rename).toEqual({ status: 'done', result: { id: s.p[0], name: 'renamed' } })
      return
    }
    await expect(rename).rejects.toMatchObject({ data: { code: 'AGENT_DISABLED', message } })
    expect(await s.t.run((ctx) => ctx.db.get(s.p[0]!))).toMatchObject({ name: 'alpha' })
  },
)

// Fix round 1: approved work skips the turn check, so only the ended-run check stops it. A person
// who approves after the run ended (it failed, or someone stopped it) must not start its work.
test.each(['done', 'failed'] as const)(
  'approving a request of an in-app run that has ended changes nothing: run %s',
  async (ended) => {
    const s = await setup()
    const runId = await inAppRun(s, 'live', 'running')
    const asked = await s.t.mutation(api.tools.archive_project, {
      caller: { door: 'app', runId, turn: 2 },
      input: { projectId: s.p[0] },
    })
    expect(asked).toMatchObject({ status: 'needs_approval' })
    await s.t.run((ctx) => ctx.db.patch(runId, { status: ended }))
    expect(await s.ann.mutation(api.tools.approve, { approvalId: asked.approvalId })).toEqual({
      status: 'failed',
      error: { code: 'AGENT_DISABLED', message: 'This run has ended.' },
    })
    expect(await s.t.run((ctx) => ctx.db.get(s.p[0]!))).toMatchObject({ status: 'active' })
  },
)

// Matthias, 2026-10-07: work an approved request scheduled finishes when the in-app run ends
// first (the agent answers before a follow-up runs). Turning the agent off still stops it.
test.each([
  { row: 'run ended', archived: true },
  { row: 'agent turned off', archived: false },
] as const)(
  'a follow-up of an in-app request runs after its run ends, not after the agent is turned off: $row',
  async ({ row, archived }) => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const s = await setup()
    const runId = await inAppRun(s, 'live', 'running')
    const asked = await s.t.mutation(api.tools.archive_later, {
      caller: { door: 'app', runId, turn: 2 },
      input: { projectIds: [s.p[0]] },
    })
    expect(await s.ann.mutation(api.tools.approve, { approvalId: asked.approvalId })).toEqual({
      status: 'approved',
    })
    await s.t.run(async (ctx) => {
      const run = (await ctx.db.get(runId))!
      if (row === 'run ended') await ctx.db.patch(runId, { status: 'done' })
      else await ctx.db.patch(run.grantId, { revokedAt: Date.now() })
    })
    vi.advanceTimersByTime(1)
    await s.t.finishInProgressScheduledFunctions()
    const turnedOff = { code: 'AGENT_DISABLED', message: 'This agent is turned off.' }
    expect((await scheduledOutcomes(s, log)).failures).toEqual(
      archived ? [] : [turnedOff, turnedOff],
    )
    expect(await s.t.run((ctx) => ctx.db.get(s.p[0]!))).toMatchObject({
      status: archived ? 'archived' : 'active',
    })
  },
)

// Second review: the waiting-run backstop stopped after 200 runs until the next hourly cron.
test('housekeeping goes through every waiting run, in batches', async () => {
  const s = await setup()
  await waitingRuns(s, [], 201)
  vi.advanceTimersByTime(2 * 60_000)
  await s.t.mutation(api.tools.housekeeping, {})
  const steps = await drain(s.t, 9)
  // Third review: every continuation keeps the scan's first cutoff, or Convex rejects its cursor.
  const scan = steps.filter((step) => typeof step.waiting === 'string')
  expect(scan.length).toBeGreaterThan(1)
  const cutoffs = new Set(scan.map((step) => step.cutoff))
  expect(cutoffs.size).toBe(1)
  // convex-test's clock runs a few ms ahead of the frozen one (at least 1 ms per commit).
  expect([...cutoffs][0]).toBeCloseTo(Date.now() - 60_000, -3)
  const waiting = await s.t.run((ctx) =>
    ctx.db
      .query('agentRuns')
      .withIndex('by_status', (q) => q.eq('status', 'waiting'))
      .collect(),
  )
  expect(waiting).toEqual([])
})

// Third review and Codex round 1: a summary wrote before anyone approved (through a raw mutation, or ctx.db.patch).
test('an approval summary cannot write, even when it hides the failure', async () => {
  const s = await setup()
  await s.tool('sneaky_archive', { projectId: s.p[0] })
  await s.t.finishAllScheduledFunctions(vi.runAllTimers)
  expect(await s.t.run((ctx) => ctx.db.get(s.p[0]!))).toMatchObject({ status: 'active' })
})

// Codex round 2: rows a summary read through ctx.runQuery escaped the stale check.
test('an approval summary cannot run a nested query, so no request skips the stale check', async () => {
  const s = await setup()
  await expect(s.tool('querying_archive', { projectId: s.p[0] })).rejects.toThrow()
  expect(await s.approvalRows()).toEqual([])
})

// Third review: IDs used as record keys were not fingerprinted.
test('a request naming rows as record keys fails as STALE when one changed', async () => {
  const s = await setup()
  const noteId = await s.t.run((ctx) => ctx.db.insert('notes', { userId: s.annId, text: 'v1' }))
  const asked = await s.ask('edit_notes', { texts: { [noteId]: 'agent' } })
  await s.t.run((ctx) => ctx.db.patch(noteId, { text: 'v2 by a person' }))
  expect(await s.ann.mutation(api.tools.approve, { approvalId: asked.approvalId })).toMatchObject({
    status: 'failed',
    error: { code: 'STALE' },
  })
})

// E15 (every code tested): a request nobody decided in time must not run when someone approves it late.
test('approving an expired request is refused and changes nothing', async () => {
  const s = await setup()
  const asked = await s.ask('archive_project', { projectId: s.p[0] })
  vi.advanceTimersByTime(thirtyOneMinutes)
  await expect(s.ann.mutation(api.tools.approve, { approvalId: asked.approvalId })).rejects.toThrow(
    /APPROVAL_EXPIRED/,
  )
  expect(await s.t.run((ctx) => ctx.db.get(s.p[0]!))).toMatchObject({ status: 'active' })
})

// E15 (every code tested): a retry after a decline must replay the decline, not ask again.
test('a retry after a decline is told it was declined', async () => {
  const s = await setup()
  const input = { projectId: s.p[0], request_id: 'r2' }
  const asked = await s.ask('archive_project', input)
  await s.ann.mutation(api.tools.decline, { approvalId: asked.approvalId })
  await expect(s.tool('archive_project', input)).rejects.toThrow(/APPROVAL_DECLINED/)
  // Round 1 review: the same call without a request_id asked the person again.
  await expect(s.tool('archive_project', { projectId: s.p[0] })).rejects.toThrow(
    /APPROVAL_DECLINED/,
  )
  expect(await s.approvalRows()).toHaveLength(1)
})

// Codex round 2: only the 20 oldest declines were checked, so the 21st call could ask again.
test('a declined call is found among more than 20 declines', async () => {
  const s = await setup()
  const ask = (size: number) => s.ask('export_project', { projectId: s.p[0], size })
  for (let size = 101; size <= 121; size++) {
    const asked = await ask(size)
    await s.ann.mutation(api.tools.decline, { approvalId: asked.approvalId })
  }
  await expect(ask(121)).rejects.toThrow(/APPROVAL_DECLINED/)
})

// Without retention the activity log grew forever; it is the audit record, so it stays a year.
test('housekeeping keeps agent activity for a year, then deletes it', async () => {
  const s = await setup()
  await s.tool('rename_project', { projectId: s.p[0], name: 'n' })
  const activity = () => s.t.run((ctx) => ctx.db.query('activity').collect())
  expect(await activity()).toHaveLength(1)
  // Deleting runs in housekeeping's later steps.
  const housekeeping = async () => {
    await s.t.mutation(api.tools.housekeeping, {})
    await drain(s.t, 8)
  }
  vi.advanceTimersByTime(364 * 86_400_000)
  await housekeeping()
  expect(await activity()).toHaveLength(1)
  vi.advanceTimersByTime(2 * 86_400_000)
  await housekeeping()
  expect(await activity()).toEqual([])
})

// Rate-limit buckets of keys nobody uses again would pile up; a bucket idle for a day is full again, so it goes.
test('housekeeping deletes rate-limit buckets idle for more than a day', async () => {
  const s = await setup()
  await s.tool('rename_project', { projectId: s.p[0], name: 'n' })
  const buckets = () => s.t.run((ctx) => ctx.db.query('rateLimits').collect())
  const housekeeping = async () => {
    await s.t.mutation(api.tools.housekeeping, {})
    await drain(s.t, 8)
  }
  expect(await buckets()).toHaveLength(1)
  vi.advanceTimersByTime(23 * 3_600_000)
  await housekeeping()
  expect(await buckets()).toHaveLength(1)
  vi.advanceTimersByTime(2 * 3_600_000)
  await housekeeping()
  expect(await buckets()).toEqual([])
})

// The audit log follows the action, whichever door it came in by: an agent's write is recorded with the agent as actor.
test('an agent write of an audited action appears in the audit log with the agent as actor', async () => {
  const s = await setup()
  await s.tool('rename_project', { projectId: s.p[0], name: 'audited' })
  const rows = await s.t.run((ctx) => ctx.db.query('auditLog').collect())
  expect(rows).toHaveLength(1)
  expect(rows[0]).toMatchObject({
    action: 'projects.rename',
    actor: { kind: 'agent', door: 'mcp' },
    rows: [s.p[0]],
    more: 0,
  })
  expect(rows[0]!.actor.clientId).toEqual(expect.any(String))
})

// B1: one connection could make 300 writes a minute; same-row bursts surfaced as "the tool failed".
test('an agent may make 60 writes a minute, then waits', async () => {
  const s = await setup()
  const { t, p } = s
  const rename = (name: string) => s.tool('rename_project', { projectId: p[0], name })
  for (let i = 0; i < 60; i++) await rename(`n${i}`)
  await expect(rename('one more')).rejects.toThrow(/RATE_LIMITED/)
  expect(await t.run((ctx) => ctx.db.get(p[0]!))).toMatchObject({ name: 'n59' })
  vi.advanceTimersByTime(60_000)
  await rename('next minute')
  await rename('and again')
  expect(await t.run((ctx) => ctx.db.get(p[0]!))).toMatchObject({ name: 'and again' })
})

/** A database with Convex's per-transaction read and write limits, and one agent run in it. */
async function limitedRun(status: 'running' | 'done', stepAt = Date.now()) {
  const t = convexTest({ schema, modules, transactionLimits: true })
  const runId = await t.run(async (ctx) => {
    const grantId = await ctx.db.insert('agentGrants', {
      authId: 'ann',
      userId: 'user',
      agent: 'helper',
      scopes: [],
      expiresAt: Date.now() + 400 * 86_400_000,
    })
    return await ctx.db.insert('agentRuns', {
      ...{ grantId, userId: 'user', agent: 'helper', step: 'agent:step', task: 'Do a task' },
      ...{ status, turn: 1, steps: 1, stepAt },
    })
  })
  return { t, runId }
}

const helper = {
  kind: 'agent' as const,
  door: 'app' as const,
  key: 'app:user:helper',
  userId: 'user',
  agent: 'helper',
}
const request = (fields: Record<string, unknown>) => ({
  ...{ action: 'notes.edit', tool: 'edit_note', input: {}, summary: 'Edit a note' },
  ...{ requester: helper, status: 'approved', expiresAt: Date.now() },
  ...fields,
})

/** Seeds `count` runs, each with `requests` requests holding plans of `bytes`, beside `runId`. */
const runsWithRequests =
  (
    count: number,
    status: 'running' | 'waiting',
    {
      bytes,
      requests = 1,
      ...fields
    }: { bytes: number; requests?: number } & Record<string, unknown>,
  ) =>
  async (t: ReturnType<typeof convexTest>, runId: string) => {
    const base = await t.run(async (ctx) => {
      const { _id, _creationTime, ...run } = (await ctx.db.get(runId as GenericId<'agentRuns'>))!
      return run
    })
    for (let n = 0; n < count; n++) {
      const id = await t.run((ctx) =>
        ctx.db.insert('agentRuns', { ...base, task: `R${n}`, status }),
      )
      const approvalIds: GenericId<'approvals'>[] = []
      for (let r = 0; r < requests; r++)
        approvalIds.push(
          await t.run((ctx) =>
            ctx.db.insert(
              'approvals',
              request({
                caller: { door: 'app', runId: id, turn: 1 },
                plan: { summary: 'Edit a note', contents: 'x'.repeat(bytes) },
                ...fields,
              }) as never,
            ),
          ),
        )
      if (status === 'waiting') await t.run((ctx) => ctx.db.patch(id, { approvalIds }))
    }
  }
type Seed = (t: ReturnType<typeof convexTest>, runId: string) => Promise<void>
const later = { status: 'pending', expiresAt: Date.now() + 100 * 86_400_000 }
const deleted = { runs: { failed: 1 }, pending: false, messages: 0, approvals: 0, approvalRows: 0 }

// r3 review: old data past Convex's read limits failed every housekeeping run, and its rollback kept stalled runs running.
// Polish round 2: so did large plans on the runs it ended, expired or woke, in its first transaction.
test.each([
  {
    old: 'a long finished conversation',
    seed: async (t: ReturnType<typeof convexTest>, runId: string) => {
      for (let batch = 0; batch < 4; batch++)
        await t.run(async (ctx) => {
          for (let n = 0; n < 50; n++)
            await ctx.db.insert('agentMessages', {
              runId: runId as never,
              order: batch * 50 + n,
              json: JSON.stringify({ role: 'tool', content: 'x'.repeat(100_000) }),
            })
        })
    },
    steps: 9,
    left: deleted,
  },
  {
    old: 'many decided requests with large plans',
    seed: async (t: ReturnType<typeof convexTest>, runId: string) => {
      for (let batch = 0; batch < 4; batch++)
        await t.run(async (ctx) => {
          for (let n = 0; n < 50; n++)
            await ctx.db.insert(
              'approvals',
              request({
                caller: { door: 'app', runId, turn: 1 },
                plan: { summary: 'Edit a note', contents: 'x'.repeat(90_000) },
              }) as never,
            )
        })
    },
    steps: 9,
    left: deleted,
  },
  {
    old: 'a request that created 17,000 rows',
    seed: async (t: ReturnType<typeof convexTest>, runId: string) => {
      const approvalId = await t.run((ctx) =>
        ctx.db.insert('approvals', request({ caller: { door: 'app', runId, turn: 1 } }) as never),
      )
      for (let batch = 0; batch < 17; batch++)
        await t.run(async (ctx) => {
          for (let n = 0; n < 1000; n++)
            await ctx.db.insert('approvalRows', { approvalId, rowId: `created-${batch}-${n}` })
        })
    },
    steps: 180,
    left: deleted,
  },
  {
    old: '20 stalled runs, 900 KB requests',
    seed: runsWithRequests(20, 'running', { bytes: 900_000, ...later }),
    first: 'running',
    steps: 10,
    left: { ...deleted, runs: { failed: 21 }, approvals: 1 },
  },
  {
    old: 'a stalled run, 20 900 KB requests',
    seed: runsWithRequests(1, 'running', { bytes: 900_000, requests: 20, ...later }),
    first: 'running',
    steps: 10,
    left: { ...deleted, runs: { failed: 2 }, approvals: 1 },
  },
  {
    old: '20 waiting runs, expired 900 KB',
    seed: runsWithRequests(20, 'waiting', { bytes: 900_000, status: 'pending' }),
    steps: 16,
    left: { ...deleted, runs: { failed: 1, running: 20 }, messages: 1 },
  },
  {
    old: 'a waiting run, 20 decided 900 KB',
    seed: runsWithRequests(1, 'waiting', { bytes: 900_000, requests: 20 }),
    steps: 12,
    left: { ...deleted, runs: { failed: 1, running: 1 }, messages: 1 },
  },
  {
    old: '200 waiting runs, 90 KB requests',
    seed: runsWithRequests(200, 'waiting', { bytes: 90_000, ...later }),
    steps: 12,
    left: { ...deleted, runs: { failed: 1, waiting: 200 }, pending: true, approvals: 1 },
  },
  {
    old: '120 waiting runs, 150 KB requests',
    seed: runsWithRequests(120, 'waiting', { bytes: 150_000, ...later }),
    steps: 9,
    left: { ...deleted, runs: { failed: 1, waiting: 120 }, pending: true, approvals: 1 },
  },
] as { old: string; seed: Seed; first?: 'running'; steps: number; left: unknown }[])(
  'housekeeping commits from its first call, then works through $old',
  async ({ seed, first, steps: maxSteps, left }) => {
    const { t, runId: old } = await limitedRun('done')
    await seed(t, old)
    vi.advanceTimersByTime(91 * 86_400_000)
    const stuck = await t.run(async (ctx) => {
      const { _id, _creationTime, ...run } = (await ctx.db.get(old))!
      const stepAt = Date.now() - stallAfter - 1
      return await ctx.db.insert('agentRuns', { ...run, task: 'Stuck', status: 'running', stepAt })
    })
    await t.mutation(api.tools.housekeeping, {})
    // The stalled run ends in the first call, unless the requests of stalled runs before it fill
    // the budget: a run ends only once its requests are cancelled.
    expect(await t.run((ctx) => ctx.db.get(stuck))).toMatchObject({ status: first ?? 'failed' })
    await drain(t, maxSteps)
    expect(await t.run((ctx) => ctx.db.get(stuck))).toMatchObject({
      status: 'failed',
      error: { code: 'STALLED' },
    })
    const after = await t.run(async (ctx) => {
      const runs: Record<string, number> = {}
      for (const run of await ctx.db.query('agentRuns').collect())
        runs[run.status] = (runs[run.status] ?? 0) + 1
      const pending = ctx.db
        .query('approvals')
        .withIndex('by_status', (q) => q.eq('status', 'pending'))
      return {
        runs,
        pending: (await pending.first()) !== null,
        messages: (await ctx.db.query('agentMessages').take(1)).length,
        approvals: (await ctx.db.query('approvals').take(1)).length,
        approvalRows: (await ctx.db.query('approvalRows').take(1)).length,
      }
    })
    expect(after).toEqual(left)
  },
  // The 17,000-row case runs in about 4 s alone and past 30 s under coverage on a loaded machine.
  120_000,
)

// Catches (r3:1, rf:3, r2r:2): retention cleanup of every table at once, each over the batch, with
// other rows beside them and a few near-1-MiB documents. A step that reads without a bound rolls
// back at Convex's limits; a step that makes no progress runs past the bound; a delete that
// reaches rows it should not shows in the counts that must stay.
test('housekeeping deletes every table past retention in a bounded number of steps and keeps the rest', async () => {
  const { t, runId } = await limitedRun('done')
  const grantId = (await t.run((ctx) => ctx.db.get(runId)))!.grantId
  const [mine, theirs] = [2 * sweep.rows + 1, 150]
  const near = 'x'.repeat(900_000)
  // Rows that stay are recent at the end (410 days from now): requests and runs 5 days old, a bucket 1 hour idle.
  const start = Date.now()
  const [recent, active] = [start + 405 * 86_400_000, start + 410 * 86_400_000 - 3_600_000]
  const size = (fields: Record<string, unknown>, large: boolean) =>
    large ? { ...fields, plan: { contents: near } } : fields
  // One approval with a party and a created row; one run with two messages. `large` ones carry a document near 1 MiB.
  const seed = async (
    ctx: MutationCtx,
    i: number,
    old: boolean,
    large: boolean,
    status: string,
  ) => {
    const approvalId = await ctx.db.insert(
      'approvals',
      request(
        size(
          {
            status,
            expiresAt: old ? Date.now() : recent,
            caller: { door: 'app', runId: 'other-run', turn: 1 },
          },
          large,
        ),
      ) as never,
    )
    await ctx.db.insert('approvalParties', { approvalId, tenantId: `t${i}`, expiresAt: 1 })
    await ctx.db.insert('approvalRows', { approvalId, rowId: `row-${i}` })
    const run = await ctx.db.insert('agentRuns', {
      ...{ grantId, userId: 'user', agent: 'helper', step: 'agent:step', task: `r${i}` },
      ...{ status: 'done', turn: 1, steps: 1, stepAt: old ? Date.now() : recent },
    })
    for (const order of [0, 1])
      await ctx.db.insert('agentMessages', {
        runId: run,
        order,
        json: large && order === 0 ? near : '{}',
      })
    await ctx.db.insert('activity', {
      actor: { key: 'k', kind: 'person', door: 'web', userId: 'user' },
      action: 'notes.edit',
      status: 'done',
    })
    await ctx.db.insert('rateLimits', {
      key: `k${old ? 'old' : 'new'}${i}`,
      tokens: 1,
      at: old ? Date.now() : active,
    })
  }
  const insert = async (count: number, old: boolean, large: number, status: string) => {
    for (let i = 0; i < large; i++) await t.run((ctx) => seed(ctx, i, old, true, status))
    await t.run(async (ctx) => {
      for (let i = large; i < count; i++) await seed(ctx, i, old, false, status)
    })
  }
  // The rows that stay go in first, so they come before the old ones in creation order.
  await insert(theirs, false, 1, 'approved')
  await insert(mine, true, 7, 'approved')
  await insert(mine, true, 0, 'failed')
  vi.advanceTimersByTime(400 * 86_400_000)
  // Young activity: written 10 days before the end, inside the year.
  await t.run(async (ctx) => {
    for (let i = 0; i < theirs; i++)
      await ctx.db.insert('activity', {
        actor: { key: 'k', kind: 'person', door: 'web', userId: 'user' },
        action: 'notes.edit',
        status: 'done',
      })
  })
  vi.advanceTimersByTime(10 * 86_400_000)
  await t.mutation(api.tools.housekeeping, {})
  await drain(t, 40)
  const count = async (
    table:
      | 'approvals'
      | 'approvalParties'
      | 'approvalRows'
      | 'agentRuns'
      | 'agentMessages'
      | 'activity'
      | 'rateLimits',
  ) => (await t.run((ctx) => ctx.db.query(table).collect())).length
  expect({
    approvals: await count('approvals'),
    parties: await count('approvalParties'),
    rows: await count('approvalRows'),
    // The seeded `runId` run (done, 400 days old) goes too.
    runs: await count('agentRuns'),
    messages: await count('agentMessages'),
    activity: await count('activity'),
    limits: await count('rateLimits'),
  }).toEqual({
    approvals: theirs,
    parties: theirs,
    rows: theirs,
    runs: theirs,
    messages: theirs * 2,
    // Activity is kept by its creation time: only the rows written after the 400 days.
    activity: theirs,
    limits: theirs,
  })
})

// r3 review: finishing scanned the agent's first 500 open requests, so another run's backlog hid this run's own.
test("a finished run cancels its own open request behind other runs' requests", async () => {
  const { t, runId } = await limitedRun('running')
  await t.run(async (ctx) => {
    for (let n = 0; n < 500; n++)
      await ctx.db.insert(
        'approvals',
        request({
          caller: { door: 'app', runId: 'another-run', turn: 1 },
          status: 'pending',
          expiresAt: Date.now() + 60_000,
        }) as never,
      )
  })
  const own = await t.run((ctx) =>
    ctx.db.insert(
      'approvals',
      request({
        caller: { door: 'app', runId, turn: 1 },
        status: 'pending',
        expiresAt: Date.now() + 60_000,
      }) as never,
    ),
  )
  await t.run(async (ctx) => {
    await finish(ctx.db, (await ctx.db.get(runId))!, { status: 'done', answer: 'Finished' })
  })
  expect(await t.run((ctx) => ctx.db.get(own))).toMatchObject({ status: 'cancelled' })
})

// r3 review: a step was called stalled after 15 minutes, while Convex lets an action run for 30.
test('a step that works for 31 minutes has not stalled', async () => {
  const { t, runId } = await limitedRun('running')
  vi.advanceTimersByTime(31 * 60_000)
  await t.mutation(api.tools.housekeeping, {})
  const run = (await t.run((ctx) => ctx.db.get(runId)))!
  expect([run.status, shownStatus(run).status]).toEqual(['running', 'running'])
})

/** The longest note an export request may carry: the next character makes it TOO_LARGE. */
async function largestNote(s: Awaited<ReturnType<typeof setup>>, caller: Record<string, unknown>) {
  let [fits, refused] = [0, 2 * 1024 * 1024]
  while (refused - fits > 1) {
    const length = Math.floor((fits + refused) / 2)
    const asked = await s.t
      .mutation(api.tools.export_project, {
        caller,
        input: { projectId: s.p[0], size: 101, note: 'n'.repeat(length) },
      })
      .catch((error: Error) => {
        expect(error.message).toMatch(/TOO_LARGE/)
        return null
      })
    if (asked) await s.t.run((ctx) => ctx.db.delete(asked.approvalId))
    if (asked) fits = length
    else refused = length
  }
  return fits
}

// r3 review 3: an agent's 20 open requests at the largest stored size passed Convex's 16 MiB read
// limit when its run waited, woke on a decision, or ended; a decision then rolled back.
test.each(['wait', 'decide', 'finish'] as const)(
  "a run's 20 requests of the largest size stay within Convex's read limit: %s",
  async (step) => {
    const s = await setup()
    const runId = await inAppRun(s, 'live', 'running')
    const caller = { door: 'app', runId, turn: 2 }
    const note = 'n'.repeat(await largestNote(s, caller))
    const ids: GenericId<'approvals'>[] = []
    for (let n = 0; n < 20; n++) {
      const asked = await s.t.mutation(api.tools.export_project, {
        caller,
        input: { projectId: s.p[0], size: 101 + n, note },
      })
      ids.push(asked.approvalId)
    }
    const run = async () => (await s.t.run((ctx) => ctx.db.get(runId)))!
    if (step === 'finish') {
      await s.t.run(async (ctx) => {
        await finish(ctx.db, (await ctx.db.get(runId))!, { status: 'done', answer: 'Done' })
      })
      expect((await s.approvalRows()).map((row) => row.status)).toEqual(Array(20).fill('cancelled'))
      return
    }
    await s.t.run(async (ctx) => {
      await wait(ctx.db, ctx.scheduler, (await ctx.db.get(runId))!, ids)
    })
    expect(await run()).toMatchObject({ status: 'waiting', approvalIds: ids })
    if (step === 'wait') return
    // The project changes on an approval, so the other requests would be STALE: decline them.
    expect(await s.ann.mutation(api.tools.approve, { approvalId: ids[0] })).toEqual({
      status: 'approved',
    })
    for (const approvalId of ids.slice(1)) await s.ann.mutation(api.tools.decline, { approvalId })
    expect(await run()).toMatchObject({ status: 'running', turn: 3 })
  },
)

// Polish round 3: the approval list read up to 300 requests whole; at the largest request size
// that is far over Convex's 16 MiB read limit, so the list itself failed.
test('the approval list stays within the read limit when many large requests wait', async () => {
  const s = await setup()
  const runId = await inAppRun(s, 'live', 'running')
  const caller = { door: 'app', runId, turn: 2 }
  const note = 'n'.repeat(await largestNote(s, caller))
  const { approvalId } = await s.t.mutation(api.tools.export_project, {
    caller,
    input: { projectId: s.p[0], size: 101, note },
  })
  // 70 copies of the largest request: more than any one agent may hold, as several agents could.
  for (let batch = 0; batch < 23; batch++) {
    await s.t.run(async (ctx) => {
      const { _id, _creationTime, ...row } = (await ctx.db.get(
        approvalId as GenericId<'approvals'>,
      ))!
      for (let n = 0; n < 3; n++) await ctx.db.insert('approvals', row)
    })
  }
  const shown = await s.ann.query(api.tools.pending, {})
  expect(shown.length).toBeGreaterThan(0)
  expect(shown.length).toBeLessThan(70)
})

// Polish round 3: a run waited on every ID its turn passed, also ones decided or of another run,
// so what waking it read was not bounded by its agent's 20 open requests.
test('a run waits only on its own requests that are still open', async () => {
  const s = await setup()
  const runId = await inAppRun(s, 'live', 'running')
  const ask = (size: number) =>
    s.t.mutation(api.tools.export_project, {
      caller: { door: 'app', runId, turn: 2 },
      input: { projectId: s.p[0], size },
    })
  const declined = await ask(101)
  const open = await ask(102)
  await s.ann.mutation(api.tools.decline, { approvalId: declined.approvalId })
  const other = await s.ask('export_project', { projectId: s.p[0], size: 103 })
  await s.t.run(async (ctx) => {
    const ids = [declined, open, other].map((asked) => asked.approvalId)
    await wait(ctx.db, ctx.scheduler, (await ctx.db.get(runId))!, ids)
  })
  expect(await s.t.run((ctx) => ctx.db.get(runId))).toMatchObject({
    status: 'waiting',
    approvalIds: [open.approvalId],
  })
})

// r3 review: an expired request woke its run once per request, each reading the run again.
test("housekeeping expires a run's requests and wakes the run once, in one step", async () => {
  const { t, runId } = await limitedRun('done')
  const waiting = await t.run(async (ctx) => {
    const { _id, _creationTime, ...base } = (await ctx.db.get(runId))!
    return await ctx.db.insert('agentRuns', {
      ...base,
      task: 'x'.repeat(1_000_000),
      status: 'waiting',
    })
  })
  const ids = await t.run(async (ctx) => {
    const ids = []
    for (let n = 0; n < 20; n++)
      ids.push(
        await ctx.db.insert(
          'approvals',
          request({ caller: { door: 'app', runId: waiting, turn: 1 }, status: 'pending' }) as never,
        ),
      )
    return ids
  })
  await t.run((ctx) => ctx.db.patch(waiting, { approvalIds: ids }))
  vi.advanceTimersByTime(60_000)
  await t.mutation(api.tools.housekeeping, {})
  const steps = await drain(t, 5)
  expect(steps.filter((step) => step.expire)).toEqual([{ expire: true }])
  expect(await t.run((ctx) => ctx.db.get(waiting))).toMatchObject({ status: 'running', turn: 2 })
})

// r3 review: a stalled run was marked failed before housekeeping had cancelled all its requests,
// so a person could still decide one of an ended run.
test("housekeeping cancels a stalled run's requests before it ends the run", async () => {
  const { t, runId } = await limitedRun('running')
  await t.run(async (ctx) => {
    for (let n = 0; n < 20; n++)
      await ctx.db.insert(
        'approvals',
        request({
          caller: { door: 'app', runId, turn: 1 },
          plan: { summary: 'Edit a note', contents: 'x'.repeat(250_000) },
          ...later,
        }) as never,
      )
  })
  vi.advanceTimersByTime(stallAfter + 1)
  const state = () =>
    t.run(async (ctx) => ({
      status: (await ctx.db.get(runId))!.status,
      open: (await ctx.db.query('approvals').collect()).filter((row) => row.status === 'pending')
        .length,
    }))
  await t.mutation(api.tools.housekeeping, {})
  expect((await state()).status).toBe('running')
  await drain(t, 7)
  expect(await state()).toEqual({ status: 'failed', open: 0 })
})

// r3 review: disconnecting read every pending request of the connection, also the expired ones that
// wait for housekeeping, which the 20 open requests do not bound.
test('disconnecting cancels the open requests, however many expired ones wait for housekeeping', async () => {
  const s = await setup()
  const key = `mcp:${s.annId}:test-host`
  const requester = { ...helper, door: 'mcp', key, userId: s.annId }
  const fields = {
    requester,
    caller: s.caller,
    plan: { summary: 'Edit', contents: 'x'.repeat(250_000) },
  }
  for (let n = 0; n < 40; n++)
    await s.t.run((ctx) =>
      ctx.db.insert('approvals', request({ ...fields, status: 'pending' }) as never),
    )
  const open = await s.t.run((ctx) =>
    ctx.db.insert('approvals', request({ ...fields, ...later }) as never),
  )
  await s.t.run((ctx) => tools.disconnected(ctx as never, s.annId, 'test-host'))
  expect(await s.t.run((ctx) => ctx.db.get(open))).toMatchObject({ status: 'cancelled' })
})

// r3 review 2: the scan of waiting runs read a page of 50 runs before it counted their bytes.
test('housekeeping wakes every waiting run, however large their tasks', async () => {
  const { t, runId } = await limitedRun('done')
  const { _id, _creationTime, ...base } = (await t.run((ctx) => ctx.db.get(runId)))!
  for (let n = 0; n < 50; n++)
    await t.run((ctx) =>
      ctx.db.insert('agentRuns', { ...base, task: 'x'.repeat(1_000_000), status: 'waiting' }),
    )
  vi.advanceTimersByTime(2 * 60_000)
  await t.mutation(api.tools.housekeeping, {})
  await drain(t, 38)
  const waiting = await t.run((ctx) =>
    ctx.db
      .query('agentRuns')
      .withIndex('by_status', (q) => q.eq('status', 'waiting'))
      .first(),
  )
  expect(waiting).toBeNull()
})

// Catches: housekeeping built by this package that `launchProblems` cannot recognise, so an app
// that forgot the cron launches with requests that never expire.
test('launchProblems finds the housekeeping function this package builds', async () => {
  const housekeeping = (crons: ReturnType<typeof cronJobs>) =>
    launchProblems({ modules, schema, crons, fns }).then((found) =>
      found.filter((problem) => problem.includes('no cron calls it')),
    )
  expect(await housekeeping(cronJobs())).toEqual([
    expect.stringContaining('./tools.ts exports housekeeping'),
  ])
  const scheduled = cronJobs()
  scheduled.hourly(
    'agent housekeeping',
    { minuteUTC: 7 },
    makeFunctionReference<'mutation', any, any>('tools:housekeeping') as never,
  )
  expect(await housekeeping(scheduled)).toEqual([])
})

// Catches: a tool whose module is not passed to defineTools, left out of every catalog while
// deploys and the door's export check pass (#284).
test('launchProblems names a tool operation that no defineTools call includes', async () => {
  const unlisted = (extra: Record<string, unknown>) =>
    launchProblems({
      modules: { ...modules, './extra.ts': async () => extra },
      schema,
      crons: cronJobs(),
      fns,
    }).then((found) => found.filter((problem) => problem.includes('defineTools')))
  const tooled = (name: string) =>
    mutation({
      action: 'projects.rename',
      args: {},
      returns: v.null(),
      tool: { name, description: 'Rename nothing.' },
      handler: async () => null,
    })
  // Keep: an operation that tools.ts collects counts wherever it is exported from.
  expect(await unlisted({ rename: ops.rename })).toEqual([])
  expect(await unlisted({ rename: tooled('stray_rename') })).toEqual([
    './extra.ts:rename declares tool stray_rename, but no defineTools call includes its module, so agents never see the tool. Add the module to the second argument of defineTools, and add stray_rename to `export const { ... } = tools.functions`.',
  ])
  // A tool name that the catalog has does not cover a second operation that uses it.
  expect(await unlisted({ rename: tooled('rename_project') })).toEqual([
    expect.stringContaining('./extra.ts:rename declares tool rename_project'),
  ])
})

// Catches: an approved request on a limited action failing for good with RATE_LIMITED when the bucket is empty at approval time.
test('an approved run takes no token, so an empty bucket does not fail it', async () => {
  const s = await setup()
  const empty = (action: string) =>
    s.t.run((ctx) =>
      ctx.db.insert('rateLimits', { key: `everyone|limit:${action}`, tokens: 0, at: Date.now() }),
    )
  await empty('projects.archive')
  await empty('projects.export')
  const asked = await s.ask('archive_project', { projectId: s.p[0] })
  expect(await s.ann.mutation(api.tools.approve, { approvalId: asked.approvalId })).toMatchObject({
    status: 'approved',
  })
  // The work it reaches runs under the same approval: a small export needs no token either.
  const exporting = await s.ask('archive_exporting', { projectId: s.p[1] })
  expect(
    await s.ann.mutation(api.tools.approve, { approvalId: exporting.approvalId }),
  ).toMatchObject({ status: 'approved' })
  expect(await s.t.run((ctx) => ctx.db.get(s.p[1]!))).toMatchObject({ name: 'exported' })
  expect(await archivedNames(s)).toEqual(['alpha'])
  // Neither the requests nor the approved runs took a token.
  const buckets = await s.t.run((ctx) => ctx.db.query('rateLimits').collect())
  for (const action of ['archive', 'export'])
    expect(buckets.find((row) => row.key.endsWith(`limit:projects.${action}`))).toMatchObject({
      tokens: 0,
    })
})
