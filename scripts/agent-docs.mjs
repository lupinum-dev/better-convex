// Writes the docs pages into every published package as dist/agent/, exported as
// `<package>/agent-docs`. Coding agents in consuming projects then read documentation that
// matches the installed version.
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'

const content = 'docs/content/docs'
const site = JSON.parse(readFileSync('docs/site.json', 'utf8')).url

// A page keeps the path in the packages that it had before the docs were flat: its first
// `$redirectFrom`. A page without one is `/docs/<name>`. The numbers in the file names set the order.
const field = (text, name) => new RegExp(`^${name}: *["']?(.*?)["']? *$`, 'm').exec(text)?.[1]
const pages = readdirSync(content)
  .filter((name) => name.endsWith('.md'))
  .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
  .map((name) => {
    const [, matter, body] = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(
      readFileSync(join(content, name), 'utf8'),
    )
    const address = `/docs/${name.replace(/^\d+\.|\.md$/g, '')}`
    const route =
      address === '/docs/documentation'
        ? '/docs'
        : (/^\$redirectFrom:\n {2}- (\S+)$/m.exec(matter)?.[1] ?? address)
    return {
      address,
      route,
      file: `${route.slice(1)}.md`,
      title: field(matter, 'title'),
      description: field(matter, 'description'),
      // Markers for tools, such as `<!-- BEGIN:consumer-onboarding -->`, are not for readers.
      body: body.replace(/^<!-- (?:BEGIN|END):.*-->\n+/gm, '').trim(),
    }
  })
for (const { address, title, description } of pages)
  if (!title || !description) throw new Error(`${address} needs a title and a description.`)
// The page that leads to the others comes first.
pages.sort((a, b) => Number(b.route === '/docs') - Number(a.route === '/docs'))

const byRoute = new Map(pages.map((page) => [page.route, page]))
const pageLink = (route) => {
  const page = byRoute.get(route)
  if (!page) throw new Error(`The agent docs entry page links to ${route}, which has no page.`)
  return `[${page.title}](./pages/${page.file})`
}

// Inside the package, the links between pages are relative to each page.
const byAddress = new Map(pages.map((page) => [page.address, page]))
const localLinks = (page) =>
  page.body.replace(/\]\((\/docs\/[^)#\s]+)(#[^)\s]*)?\)/g, (_, address, anchor = '') => {
    const target = byAddress.get(address)
    if (!target) throw new Error(`${page.address} links to a missing page: ${address}`)
    const link = relative(dirname(page.file), target.file).split('\\').join('/')
    return `](${link.startsWith('.') ? link : `./${link}`}${anchor})`
  })

const pageText = (page) =>
  [
    '---',
    `title: ${JSON.stringify(page.title)}`,
    `description: ${JSON.stringify(page.description)}`,
    `url: "${site}${page.address}"`,
    `route: "${page.route}"`,
    'locale: "en"',
    'section: "Documentation"',
    'collection: "docs"',
    'source: "ginko-content"',
    '---',
    '',
    `# ${page.title}`,
    '',
    `> ${page.description}`,
    '',
    localLinks(page),
    '',
  ].join('\n')

const startHere = [
  [
    'Add Better Convex to a Nuxt app',
    [
      '/docs/get-started/installation',
      '/docs/get-started/first-realtime-page',
      '/docs/get-started/complete-and-delete',
    ],
  ],
  ['Use Vue without Nuxt', ['/docs/get-started/plain-vue']],
  [
    'Add sign-in and protect data',
    [
      '/docs/get-started/add-authentication',
      '/docs/get-started/protect-data',
      '/docs/build/authentication/backend-authorization',
    ],
  ],
  [
    'Sign in through a company identity provider (Keycloak, OIDC)',
    ['/docs/build/authentication/company-sign-in'],
  ],
  [
    'Query with changing inputs',
    ['/docs/build/queries/reactive-arguments', '/docs/build/queries/loading-and-stale-data'],
  ],
  ['Load a long list', ['/docs/build/queries/pagination', '/docs/recipes/infinite-scroll']],
  [
    'Update the page before the server answers',
    ['/docs/build/write-data/optimistic-updates', '/docs/recipes/optimistic-todo-list'],
  ],
  ['Upload files', ['/docs/build/files/upload-files', '/docs/recipes/file-upload-form']],
  [
    'Call Convex from Nuxt server routes',
    ['/docs/build/server/server-convex', '/docs/build/server/server-routes'],
  ],
  [
    'Handle errors',
    ['/docs/build/application-behavior/error-handling', '/docs/reference/error-types'],
  ],
  ['Deploy to production', ['/docs/operations/deployment', '/docs/operations/deploy-to-vercel']],
  [
    'Check a setup or find a problem',
    ['/docs/get-started/installation', '/docs/operations/troubleshooting'],
  ],
  ['Upgrade from a beta', ['/docs/operations/upgrade-to-1-0']],
  ['Look up options and return values', ['/docs/reference/composables']],
]

const rules = [
  'Convex functions decide what a user may read or change. Check the user and the resource inside every protected query and mutation. The `auth` option of a composable and route middleware only control what the page shows.',
  'Every public Convex function is callable by anyone. In each one that reads or changes protected data, check the caller and that the caller owns the document or is a member of its team or organization. This includes functions that create upload URLs, attach files, and return file URLs. A function that is public on purpose (for example a shared demo list) needs no owner check, but say so in a comment.',
  "Never decide access from an email address that the person has not proven. Password sign-in is off unless you pass `emailAndPassword`. With it, a stranger can still start a sign-up for someone else's address. For access by email (invitations, allow lists, domains), sign people in with email codes (`emailOTP`) and check `user.emailVerified`.",
  'With `oidc`, the IdP access token from `auth.getOidcAccessToken(ctx)` stays inside the action: never return it, log it, pass it to a scheduled function, or give it to an MCP client. Copy IdP roles or groups in `oidc.onSignIn` through an internal mutation, never from client arguments.',
  'A storage ID from the client is only a claim. Before you use it, check that the file exists, meets your size and type rules, and is not attached to another record. Resolve file URLs from a document the caller owns, never from a bare storage ID.',
  'A server route or page that reads auth must not be cached. Keep `/api/**` and every page with user data out of ISR and CDN caching.',
  'Destructure the composables: `const { mutate: createTodo, pending } = useConvexMutation(api.todos.create)`. The 1.0 betas returned a callable handle; that API no longer exists.',
  "Query arguments are a plain object, a ref, a computed value, a getter, or the literal `'skip'`. Each top-level field can also be a ref. Mutations, actions, and forms read their arguments once, when you call them.",
  "`'skip'` stops the query and clears its data, also with `keepPreviousData`.",
  "`null` is a successful query result, not a loading state: compare `data` with `undefined`, never test `!data`. Show the skeleton while `data` is `undefined` and `status` is `'pending'` or `blockedBy` is `'server'`. Fill a form from a query once, when `status === 'success'` and `isStale` is `false`, and keep the user's edits when a live update arrives.",
  'In an optimistic update, read the current result with `store.getQuery()` and IDs from `args`, not from component state, and create complete documents. Convex runs the update again when new server data arrives.',
  'For local development, run `better-convex-nuxt dev` (Convex and Nuxt together; without a deployment in `.env.local` it starts a local backend that needs no account). The command is `better-convex-nuxt`; never run `npx better-convex`, which is an unrelated package.',
]

// The functions and agents packages open with their own tasks and rules; the full page index
// follows on every entry page.
const focus = {
  // The Vue package gets the default rules; only the Nuxt package has server routes.
  '@lupinum/better-convex-nuxt': {
    startHere,
    rules: [
      ...rules,
      'In Nuxt server routes, import `defineEventHandler`, `createError`, `readBody`, `readValidatedBody`, `getRequestHeader` and `useRuntimeConfig` from `nuxt/server`, never from `h3`, and import `serverConvex`, `getConvexUser`, `requireConvexUser` and `toConvexH3Error` from `#convex/server`. Call `useRuntimeConfig()` without an event, set response headers with `event.res.headers.set()`, read a raw body with `await event.req.text()`, and check errors with `isNuxtError(error)` and `error.status`.',
    ],
  },
  '@lupinum/better-convex-functions': {
    startHere: [
      [
        'Check who may do what in every Convex function',
        [
          '/docs/build/functions/start-here',
          '/docs/build/functions/policy-and-roles',
          '/docs/build/functions/row-rules',
        ],
      ],
      [
        'Run follow-up work, outside calls, public actions and crons',
        ['/docs/build/functions/internal-operations'],
      ],
      [
        'Prove that nothing leaks and calls stay cheap',
        ['/docs/build/functions/testing', '/docs/build/functions/cost'],
      ],
      ['Know what is and is not protected', ['/docs/build/functions/threat-model']],
      [
        'Limit calls, audit changes and send call events to a log service',
        ['/docs/build/functions/limits-and-audit', '/docs/operations/log-streams'],
      ],
      ['Handle an error code', ['/docs/reference/operation-error-codes']],
    ],
    rules: [
      'Build every Convex function with `query`, `mutation`, `action`, `internalQuery`, `internalMutation`, `internalAction` or `job` from `defineFunctions`, never from `./_generated/server`. Create `action` once with `fns.action(internal.functions.authorizeAction)` and export `authorizeAction` from `fns`. Wrap a function that must skip the library in `trusted(reason, fn)`, and keep the `unguardedFunctions` test green.',
      'Add an action to `policy.actions` before an operation uses it. Give every table a row rule; do not check membership in the handler.',
      'A `custom` row rule for a row of a tenant checks both `ctx.allows(tenant)` and that `ctx.tenant` is `undefined` or that tenant, as `tenant()` does. Without the second check, a call in one organization reaches rows of another where the caller has the same role.',
      'Never check a role in a handler or in a wrapper around the builders. `roleOf` gives every role: for the tenant a call names, and for `null` (a call that names none) the role outside any tenant, such as `signedIn`, or the role of the member in an app with one workspace. Answer `null` for a tenant you do not handle.',
      'Read rows by an index that starts with the field the table rule checks (the tenant or owner field, or the `publicRead` condition). A query that returns a row the caller may not read fails.',
      'An operation on an `anyOf` table names its tenant in its own arguments (`organizationId`).',
      'Fail with `fail(code, message)` and an `ErrorCode`. Any other error reaches callers as a generic message.',
      'Call follow-up work with `ctx.runQuery`, `ctx.runMutation` or `ctx.scheduler` from the handler, and build the target with `internalQuery`, `internalMutation` or `internalAction` from `defineFunctions`.',
      'Start a `job` only from a cron or another job. A call or schedule of a job from an operation or an internal action is a type error; write a row that the job reads at its next run instead.',
    ],
  },
  '@lupinum/better-convex-agents': {
    startHere: [
      [
        'Let agents call your operations',
        ['/docs/build/functions/start-here', '/docs/build/agents/tools-and-approvals'],
      ],
      [
        'Serve the tools to ChatGPT and Claude',
        ['/docs/build/agents/mcp-door', '/docs/build/agents/connect-chatgpt-and-claude'],
      ],
      [
        'Know the limits and the risks',
        ['/docs/build/agents/limits', '/docs/build/functions/threat-model'],
      ],
      [
        'Register MCP tools by hand',
        ['/docs/build/agents/mcp', '/docs/build/agents/mcp-application'],
      ],
      ['Handle an error code', ['/docs/reference/operation-error-codes']],
    ],
    rules: [
      "Give the agent rule `'approve'` to every action that deletes, archives, publishes, sends, spends or changes access, and an `approval` function that names the rows in one sentence.",
      'Export every tool function from the module that calls `defineTools`: `export const { <tool names>, check_approval, housekeeping } = tools.functions`, and pass `internal.<that module>` as `functions`.',
      'Change a tool only by adding optional arguments. A breaking change gets a new tool name.',
      'Set `SITE_URL` on the Convex deployment, run `housekeeping` from a cron, and call `tools.disconnected` next to the revoke of a host.',
      'Never pass the bearer token to a Convex function. Tools receive the verified principal and check the grant again.',
    ],
  },
}

// The folder of the page. A page without one belongs to the section before it.
const sectionName = (route) => {
  const [, , folder, name] = route.split('/')
  if (!folder) return 'Overview'
  if (!name) return section
  return folder.charAt(0).toUpperCase() + folder.slice(1).replaceAll('-', ' ')
}
const index = []
let section
for (const page of pages) {
  const name = sectionName(page.route)
  if (name !== section) {
    section = name
    index.push('', `### ${name}`, '')
  }
  index.push(`- [${page.title}](./pages/${page.file})`)
}

const entryPage = (pkg) => {
  const own = focus[pkg.name] ?? { startHere, rules }
  return [
    `# ${pkg.name} ${pkg.version} documentation`,
    '',
    `These pages describe the installed version ${pkg.version}. Prefer them over the`,
    'website and over knowledge of earlier versions: the API changed during the 1.0 betas.',
    '',
    '## Start here',
    '',
    '| Task | Read in this order |',
    '| ---- | ------------------ |',
    ...own.startHere.map(([task, routes]) => `| ${task} | ${routes.map(pageLink).join(' → ')} |`),
    '',
    '## Rules',
    '',
    ...own.rules.map((rule) => `- ${rule}`),
    '',
    '## All pages',
    ...index,
    '',
  ].join('\n')
}

const directories = [
  '.',
  ...(existsSync('packages') ? readdirSync('packages').map((name) => join('packages', name)) : []),
]
for (const directory of directories) {
  if (!existsSync(join(directory, 'package.json'))) continue
  const pkg = JSON.parse(readFileSync(join(directory, 'package.json'), 'utf8'))
  if (pkg.private) continue
  const output = join(directory, 'dist', 'agent')
  rmSync(output, { recursive: true, force: true })
  for (const page of pages) {
    const file = join(output, 'pages', page.file)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, pageText(page))
  }
  writeFileSync(join(output, 'AGENTS.md'), entryPage(pkg))
}
