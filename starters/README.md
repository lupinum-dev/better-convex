# Better Convex Nuxt Starters

Start with one of these two:

- `tutorial`: a live todo list with sign-in by email code. It is the finished app
  of the [quick start](https://better-convex.lupinum.com/docs/get-started/installation).
- `mcp-oauth-agent`: the full example with Better Auth, OAuth, and MCP.

`team` and `agency` show two ways to model permissions. Read them when you need
one of these models; they are not a first step.

The shared identity rule across the repo is narrower and deliberate: **Better
Auth owns human identity and sessions; Convex product data refers to people by
Better Auth logical string IDs.** Tenant authorization has one explicit owner
per starter. `team` uses the Better Auth Organization plugin; `agency` models
its product-specific client/workspace delegation directly in Convex. None keeps
a second copy of Better Auth user or session state.

| Starter           | Permissions                      | Use it for                       |
| ----------------- | -------------------------------- | -------------------------------- |
| `tutorial`        | each todo belongs to one user    | The first app                    |
| `mcp-oauth-agent` | delegated OAuth + MCP            | An app that AI hosts connect to  |
| `team`            | Better Auth Organization         | Organizations with fixed roles   |
| `agency`          | app-owned client/workspace graph | Access delegated between clients |

## `team`

The canonical B2B SaaS baseline built on the Better Auth Organization plugin
with static roles (`owner`/`admin`/`member`/`viewer`) and teams.

- **Owns:** product tables (`projects`, `auditEvents`, a rebuildable `users`
  projection) keyed by Better Auth string IDs. Backend authorization reads
  the role from the Better Auth `member` row and checks it against the shared static role table
  (`convex/lib/authz.ts`). Only `cancelInvitation` calls `auth.api.hasPermission`.
- **Does not own:** organizations, members, roles, invitations, or teams — all
  live in the Better Auth component. There is no app-owned `organizations` table
  and no `role` column on `users`. Enforced by
  `test/unit/starter-organization-ownership.test.ts`.

## `agency`

An agency/client workspace starter with explicit organization links and
delegated project access.

- **Owns:** app-owned `organizations` and `memberships` tables, organization
  links, delegated project access, and access-path audit.
- **Does not own:** Better Auth identity/session. It does **not** enable the
  Better Auth Organization plugin because its client/workspace links are the
  canonical product-authorization graph, not a mirror of Better Auth tenant
  rows. Logical Better Auth user IDs identify the humans in that graph.

## Starter-family design principles

- **Never duplicate a product function per caller.** Nuxt UI, Nitro routes,
  MCP tools, and Convex Agent tools must all call the same Convex
  query/mutation/action and the same actor/access/audit logic — never
  `projects.update` plus a parallel `projects.updateForMcp`.
- **Tool listings are advisory only.** MCP/agent tool metadata is a hint for
  the caller; the Convex handler always re-checks current authority
  regardless of what a tool listing implied.
- **Approval binds to specifics, not just an actor.** A destructive-write
  approval record binds actor, organization/workspace, action/tool id, a
  normalized args hash, expiry, and single-use consumed state — not just "this
  user approved something."
- **Compose Convex Agent before inventing agent state.** Do not build a
  generic agent-persistence/tool-approval component until a concrete starter
  proves Convex Agent cannot express its actor/workspace/approval model.
- **Duplication beats premature extraction.** See the shared-package rule
  above — it was the one research conclusion important enough to promote into
  this file directly.

The starters intentionally duplicate some backend access code. Do not extract a
shared B2B package until two starters have the same tested invariant and the
extracted API is smaller than the duplicated code.

Each starter ships tiny bootstrap files under `convex/_generated` (generic `any`
exports) so `pnpm test`, `pnpm typecheck`, and Nuxt builds work before you
configure a Convex deployment. They are not the schema source of truth — the
file-bound `pnpm convex:dev`/`pnpm convex:codegen` commands replace them. Do
not hand-edit them for application behavior; domain state and invariants belong
in `convex/schema.ts` and product modules.
