import { v } from 'convex/values'
import { expect, test } from 'vitest'

import { defineFunctions } from '../src/functions'
import { can, decide, definePolicy, type Asker } from '../src/policy'

const policy = definePolicy({
  actions: ['organizations.list', 'projects.search', 'projects.create', 'projects.archive'],
  roles: {
    signedIn: ['organizations.list'],
    owner: ['*'],
    member: ['projects.search', 'projects.create'],
    viewer: ['projects.search'],
  },
  scopes: {
    'projects:read': {
      label: 'Read',
      actions: ['organizations.list', 'projects.search'],
    },
    'projects:write': {
      label: 'Write',
      actions: ['projects.create', 'projects.archive'],
    },
  },
  agents: { 'projects.archive': 'approve' },
})

const person: Asker = { kind: 'person' }
const writer: Asker = {
  kind: 'agent',
  scopes: ['projects:read', 'projects:write'],
}
const reader: Asker = { kind: 'agent', scopes: ['projects:read'] }

// Catches: an agent getting more than its person, its grant, or its rule allows.
test.each([
  [person, 'owner', 'projects.archive', 'allow'],
  [person, 'member', 'projects.archive', 'deny'],
  [person, 'viewer', 'projects.create', 'deny'],
  [person, null, 'projects.search', 'deny'],
  [writer, 'owner', 'projects.archive', 'approve'],
  [writer, 'member', 'projects.archive', 'deny'],
  [writer, 'member', 'projects.create', 'approve'],
  [reader, 'owner', 'projects.create', 'deny'],
  [reader, 'viewer', 'projects.search', 'allow'],
  [{ kind: 'system' }, null, 'projects.archive', 'allow'],
] as const)(
  'decide intersects role, grant and agent rule: %j as %s for %s is %s',
  (asker, role, action, expected) => {
    expect(
      decide(policy, {
        asker,
        role,
        action,
        writes: action !== 'projects.search',
      }),
    ).toBe(expected)
  },
)

// A forgotten agent rule let an agent change data with no person asked: a new write action under an
// existing scope ran on its own. A missing rule asks a person for a write and allows a read.
test.each([
  ['invoices.void', true, 'approve'],
  ['invoices.list', false, 'allow'],
] as const)('an agent action without a rule (%s, writes %s) is %s', (action, writes, expected) => {
  const invoices = definePolicy({
    actions: ['invoices.list', 'invoices.void'],
    roles: { owner: ['*'] },
    scopes: { invoices: { label: 'Invoices', actions: ['invoices.*'] } },
  })
  const asker: Asker = { kind: 'agent', scopes: ['invoices'] }
  expect(decide(invoices, { action, asker, role: 'owner', writes })).toBe(expected)
})

// Catches: what every signed-in person may do (the role roleOf gives outside a tenant) letting an
// agent past its grant or a visitor in, or no role at all passing.
test.each([
  [person, 'signedIn', 'allow'],
  [reader, 'signedIn', 'allow'],
  [{ kind: 'agent', scopes: [] }, 'signedIn', 'deny'],
  [{ kind: 'visitor' }, 'signedIn', 'deny'],
  [person, null, 'deny'],
] as const)('organizations.list for %j with role %s is %s', (asker, role, expected) => {
  expect(
    decide(policy, {
      asker,
      role,
      action: 'organizations.list',
      writes: false,
    }),
  ).toBe(expected)
})

// K1: a role named like a prototype key threw a TypeError instead of denying.
test.each(['superuser', 'toString', 'constructor', '__proto__'])(
  'the unknown role or scope %j grants nothing',
  (name) => {
    expect(can(policy, 'projects.search', name as never)).toBe(false)
    expect(
      decide(policy, {
        asker: { kind: 'agent', scopes: [name] },
        role: 'owner',
        action: 'projects.search',
        writes: false,
      }),
    ).toBe('deny')
  },
)

// E13: three-part prefixes match only their own actions; the type accepts them too (types.test.ts).
test('a two-segment prefix matches only its own actions', () => {
  const billing = definePolicy({
    actions: ['billing.invoices.create', 'billing.plans.read'],
    roles: { accountant: ['billing.invoices.*'] },
    scopes: {},
  })
  expect(can(billing, 'billing.invoices.create', 'accountant')).toBe(true)
  expect(can(billing, 'billing.plans.read', 'accountant')).toBe(false)
})

// Class 4 tables: a decision the policy reads that is outside its type at runtime (no decision, a
// near-miss string, a truthy object, an unawaited promise, an error) must never count as "allow".
// Codex round 2: a rule like `(input) => decisions[input.mode]` returned undefined, and the agent
// ran without approval.
const agent: Asker = { kind: 'agent', scopes: ['all'] }
const withAgentRule = (rule: unknown) =>
  definePolicy({
    actions: ['projects.archive'],
    roles: { owner: ['*'] },
    scopes: { all: { label: 'All', actions: ['*'] } },
    agents: { 'projects.archive': rule as 'allow' },
  })
const archiveAsAgent = (policy: ReturnType<typeof withAgentRule>) =>
  decide(policy, {
    action: 'projects.archive',
    asker: agent,
    role: 'owner',
    input: { mode: 'x' },
    writes: true,
  })

test.each([
  ['undefined', undefined, 'approve'],
  ['null', null, 'approve'],
  ["'ALLOW'", 'ALLOW', 'approve'],
  ["'allow '", 'allow ', 'approve'],
  ['1', 1, 'approve'],
  ['{}', {}, 'approve'],
  ['a Promise of undefined', Promise.resolve(undefined), 'approve'],
  ["a Promise of 'allow'", Promise.resolve('allow'), 'approve'],
  ["'allow'", 'allow', 'allow'],
  ["'deny'", 'deny', 'deny'],
] as const)('an agent rule that returns no decision asks a person: %s', (_, value, expected) => {
  expect(archiveAsAgent(withAgentRule(() => value))).toBe(expected)
})

test('an agent rule that throws asks a person', () => {
  const rule = () => {
    throw new Error('The rule broke.')
  }
  expect(archiveAsAgent(withAgentRule(rule))).toBe('approve')
})

// The same values written as the rule itself, not returned by a function.
test.each([
  ["'ALLOW'", 'ALLOW'],
  ["'allow '", 'allow '],
  ['1', 1],
  ['{}', {}],
  ['a Promise of undefined', Promise.resolve(undefined)],
])('an agent rule that is no decision asks a person: %s', (_, value) => {
  expect(archiveAsAgent(withAgentRule(value))).toBe('approve')
})

// Callback table, 2026-10-07: `?? 'allow'` treated an explicit null like a missing rule. A read
// without a rule is allowed, so the read shows the difference.
test('an agent rule that is null asks a person', () => {
  expect(archiveAsAgent(withAgentRule(null))).toBe('approve')
  expect(
    decide(withAgentRule(null), {
      action: 'projects.archive',
      asker: agent,
      role: 'owner',
      writes: false,
    }),
  ).toBe('approve')
})

// A query cannot wait for approval, and a misspelled rule means "ask a person": it must not be
// built as if it allowed the read.
test.each([['approve'], ['dney'], [null], [1]])(
  'a query with the agent rule %s is refused',
  (rule) => {
    const fns = defineFunctions({
      auth: {} as never,
      policy: definePolicy({
        actions: ['projects.read'],
        roles: { owner: ['*'] },
        scopes: {},
        agents: { 'projects.read': rule as 'allow' },
      }),
      user: async () => null,
      roleOf: async () => null,
      rules: {},
    })
    expect(() =>
      fns.query({
        action: 'projects.read',
        args: {},
        returns: v.null(),
        handler: async () => null,
      }),
    ).toThrow(/cannot wait for approval/)
  },
)

// A role's patterns that are not a list of action patterns grant nothing: a list that is missing
// denies, anything else that is not a list of strings throws (the call fails, nothing runs).
test.each([
  ['undefined', 'deny', undefined],
  ['null', 'deny', null],
  ["'*'", 'throws', '*'],
  ["'ALLOW'", 'throws', 'ALLOW'],
  ['1', 'throws', 1],
  ['{}', 'throws', {}],
  ['a Promise of a list', 'throws', Promise.resolve(['*'])],
  ['[undefined]', 'throws', [undefined]],
  ['[null]', 'throws', [null]],
  ["['ALLOW']", 'deny', ['ALLOW']],
  ["['allow ']", 'deny', ['allow ']],
  ['[1]', 'throws', [1]],
  ['[{}]', 'throws', [{}]],
] as const)('a role whose patterns are %s grants nothing: %s', (_, expected, patterns) => {
  const odd = definePolicy({
    actions: ['projects.archive'],
    roles: { owner: patterns as never },
    scopes: {},
  })
  const decided = () =>
    decide(odd, {
      action: 'projects.archive',
      asker: person,
      role: 'owner',
      writes: true,
    })
  if (expected === 'throws') expect(decided).toThrow(TypeError)
  else expect(decided()).toBe(expected)
})

// Catches: a policy written in JavaScript, past the types, that names an action the policy does not
// list, or gives an empty list, and grants something because of it. Each row is one such policy;
// the first rows are the controls that must be allowed.
const listed = ['a.read', 'a.write']
const decideFor = (extra: object, asker: Asker, role: 'owner' | null = 'owner') =>
  decide(
    definePolicy({
      actions: listed,
      roles: { owner: ['a.read'] },
      scopes: {},
      ...extra,
    } as never),
    { action: 'a.read', asker, role, writes: false } as never,
  )
const scoped = (scope: string): Asker => ({ kind: 'agent', scopes: [scope] })

test.each([
  ['control: the role names the action', {}, person, 'allow'],
  [
    'control: the scope names the action',
    { scopes: { s: { label: 'S', actions: ['a.*'] } } },
    scoped('s'),
    'allow',
  ],
  ['control: public names the action', { public: ['a.read'] }, { kind: 'visitor' }, 'allow'],
  ['a role pattern for an unlisted action', { roles: { owner: ['a.nope'] } }, person, 'deny'],
  ['a role with an empty list', { roles: { owner: [] } }, person, 'deny'],
  ['a role with an empty pattern', { roles: { owner: [''] } }, person, 'deny'],
  [
    'a scope pattern for an unlisted action',
    { scopes: { s: { label: 'S', actions: ['a.nope'] } } },
    scoped('s'),
    'deny',
  ],
  ['a scope with no actions', { scopes: { s: { label: 'S', actions: [] } } }, scoped('s'), 'deny'],
  [
    'a scope with an empty pattern',
    { scopes: { s: { label: 'S', actions: [''] } } },
    scoped('s'),
    'deny',
  ],
  [
    'an agent with no scopes',
    { scopes: { s: { label: 'S', actions: ['a.*'] } } },
    { kind: 'agent', scopes: [] },
    'deny',
  ],
  ['a public list with an unlisted action', { public: ['a.nope'] }, { kind: 'visitor' }, 'deny'],
  ['an empty public list', { public: [] }, { kind: 'visitor' }, 'deny'],
  [
    'an agent rule for an unlisted action',
    { agents: { 'a.nope': 'deny' } },
    { kind: 'agent', scopes: 'all' },
    'allow',
  ],
] as const)('a policy with %s decides as stated', (_name, extra, asker, expected) => {
  expect(decideFor(extra, asker as Asker)).toBe(expected)
})
