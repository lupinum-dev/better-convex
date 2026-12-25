import { randomBytes } from 'node:crypto'
import { appendFile, chmod, mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join, relative } from 'node:path'
import { createInterface } from 'node:readline'
import { parseEnv } from 'node:util'

import { normalizeAuthOrigin } from '../shared/auth-origin'
import { inspectConvexAuthority, runConvexCommand } from './convex'
import { rethrowAuthSchemaImportError } from './optional-auth'

const SIGN_IN_METHODS = ['password', 'email-codes'] as const
type SignInMethod = (typeof SIGN_IN_METHODS)[number]

export interface InitDependencies {
  /** Returns the raw answer; empty means the default. */
  askSignInMethod(message: string): Promise<string>
  confirm(message: string): Promise<boolean>
  prompt(message: string, defaultValue: string): Promise<string>
  readDevelopmentAuthorityLabel(): Promise<string>
  /** `onError` gets what the Convex CLI wrote to stderr. */
  runConvex(
    args: readonly string[],
    input?: string,
    onError?: (output: string) => void,
  ): Promise<number>
  readEnvironmentNames(): Promise<ReadonlySet<string>>
  generateSchema(args: readonly string[]): Promise<number>
  randomSecret(): string
  log(message: string): void
  wait(milliseconds: number): Promise<void>
}

interface PlannedFile {
  path: string
  contents: string
  exists: boolean
}

const authTemplates: Record<SignInMethod, string> = {
  password: `import { createBetterConvexAuth } from '@lupinum/better-convex-nuxt/better-auth/server'

import { components } from './_generated/api'
import type { DataModel } from './_generated/dataModel'

export const auth = createBetterConvexAuth<DataModel>(components.betterAuth, {
  // Password sign-in with verified addresses. Verification links appear in the Convex dev log
  // while SITE_URL is http://localhost; add an \`email\` hook that sends the mail before you deploy.
  // No other sign-in method is on until you name it:
  //   emailOTP: {},                 email codes
  //   socialProviders: { ... },     social sign-in
  emailAndPassword: {},
})
export const createAuth = auth.createAuth
export const { ensureSigningKey, pruneSigningKeys, rotateSigningKey } = auth.jwksOperatorFunctions()
export const { onCreate, onUpdate, onDelete } = auth.triggerFunctions()
`,
  // The file on the tutorial page and in starters/tutorial. It has no `email` hook on purpose: a
  // deployment that is not local then refuses to start, while a hook that throws only logs.
  'email-codes': `import { createBetterConvexAuth } from '@lupinum/better-convex-nuxt/better-auth/server'

import { components } from './_generated/api'
import type { DataModel } from './_generated/dataModel'

export const auth = createBetterConvexAuth<DataModel>(components.betterAuth, {
  // Sign-in with a code sent by email. While SITE_URL is http://localhost, the code appears in
  // the \`pnpm dev\` output. Any other deployment refuses to start until you add the \`email\`
  // hook that sends the mail:
  // https://better-convex.lupinum.com/docs/build/authentication/transactional-email
  emailOTP: {},
  // Put the email address in the session token, so pages can show it.
  defineSessionClaims: ({ user }) => ({ email: user.email }),
})
export const createAuth = auth.createAuth
export const { ensureSigningKey, pruneSigningKeys, rotateSigningKey } = auth.jwksOperatorFunctions()
export const { onCreate, onUpdate, onDelete } = auth.triggerFunctions()
`,
}

const appTemplates = {
  'convex/auth.config.ts': `import { getConvexAuthProvider } from '@lupinum/better-convex-nuxt/better-auth/server'
import type { AuthConfig } from 'convex/server'

export default { providers: [getConvexAuthProvider()] } satisfies AuthConfig
`,
  'convex/http.ts': `import { httpRouter } from 'convex/server'

import { auth } from './auth'

const http = httpRouter()
auth.registerRoutes(http)
export default http
`,
} as const

const PACKAGED_COMPONENT = '@lupinum/better-convex-nuxt/better-auth/convex.config'
const LOCAL_COMPONENT = './betterAuth/convex.config'

const convexConfigTemplate = (componentSource: string) => `import { defineApp } from 'convex/server'

import betterAuth from '${componentSource}'

const app = defineApp()
app.use(betterAuth, { name: 'betterAuth' })
export default app
`

/** Only for plugins that add tables. Every other app uses the component from the package. */
const localComponentTemplates = {
  'convex/betterAuth/adapter.ts': `import { defineAuthAdapterFunctions } from '@lupinum/better-convex-nuxt/better-auth/server'

import schema from './schema'
import schemaMetadata from './schemaMetadata'

// This module is inside the isolated betterAuth component, not the public app API.
export const { consumeOne, consumeRateLimit, count, create, deleteMany, deleteOne, expireSession, expireVerification, findMany, findOne, incrementOne, oauthLiveAccess, pruneRateLimits, pruneSigningKeys, rotateSigningKey, sessionAdmission, updateMany, updateOne } = defineAuthAdapterFunctions({ metadata: schemaMetadata, schema })
`,
  'convex/betterAuth/convex.config.ts': `import { defineComponent } from 'convex/server'

export default defineComponent('betterAuth')
`,
  'convex/betterAuth/schemaPlugins.ts': `import { jwt } from 'better-auth/plugins'

// Plugins that add tables, such as organization() or twoFactor(), go here and in convex/auth.ts.
// Regenerate the schema after a change: pnpm exec better-convex-nuxt auth schema
export function createAuthSchemaPlugins(authIssuer: string) {
  return [
    jwt({
      disableSettingJwtHeader: true,
      jwks: { disablePrivateKeyEncryption: false, gracePeriod: 21 * 60, keyPairConfig: { alg: 'RS256' } },
      jwt: { audience: authIssuer, expirationTime: '10m', issuer: authIssuer },
    }),
  ]
}
`,
  'convex/betterAuth/schemaOptions.ts': `import type { BetterAuthOptions } from 'better-auth'

import { createAuthSchemaPlugins } from './schemaPlugins'

const origin = 'https://schema.invalid'
export default {
  basePath: '/api/auth',
  baseURL: origin,
  plugins: createAuthSchemaPlugins(\`${'${origin}'}/api/auth\`),
  rateLimit: { enabled: true, modelName: 'rateLimit', storage: 'database' },
  secret: 'schema-generation-only-value-never-used-at-runtime',
  verification: { storeIdentifier: 'hashed' },
} satisfies BetterAuthOptions
`,
} as const

const PROXY_SECRET_NAME = 'BCN_AUTH_PROXY_IP_SECRET'
const LOCAL_ENV_FILE = '.env.local'
const UPLOAD_RETRIES = 10
const UPLOAD_RETRY_MS = 2000

const clientTemplates: Record<SignInMethod, string> = {
  password: `import { defineConvexAuthClient } from '@lupinum/better-convex-nuxt/better-auth/client'

export default defineConvexAuthClient()
`,
  'email-codes': `import { defineConvexAuthClient } from '@lupinum/better-convex-nuxt/better-auth/client'
import { emailOTPClient } from 'better-auth/client/plugins'

export default defineConvexAuthClient({
  plugins: [emailOTPClient()],
})
`,
}

/**
 * The module reads `convex-auth.ts` only in Nuxt's source folder. Ask Nuxt for it: in an app that
 * keeps its pages in the root, a new `app/` folder would become the source folder and hide them.
 * `nuxt dev` also reads `$development`, and init is for development only.
 */
async function typedClientPath(root: string): Promise<string> {
  const { loadNuxtConfig } = await import('@nuxt/kit')
  const { srcDir } = await loadNuxtConfig({ cwd: root, envName: 'development' })
  return join(relative(root, srcDir), 'convex-auth.ts')
}

async function readOptional(path: string): Promise<string | undefined> {
  try {
    return await readFile(path, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
    throw error
  }
}

function defaultDependencies(root: string): InitDependencies & { close(): void } {
  let authorityPromise: ReturnType<typeof inspectConvexAuthority> | undefined
  const developmentAuthority = async () => {
    authorityPromise ??= inspectConvexAuthority(root)
    const authority = await authorityPromise
    if (!authority.development) {
      throw new Error(
        `auth init works only on a development, local, or anonymous deployment. .env.local names ${authority.label}.`,
      )
    }
    return authority
  }
  const runDevelopmentConvex = async (
    args: readonly string[],
    options: {
      input?: string
      onStderr?: (output: string) => void
      onStdout?: (output: string) => void
    } = {},
  ) => {
    const authority = await developmentAuthority()
    return await runConvexCommand(args, {
      ...options,
      cwd: root,
      developmentOnly: true,
      expectedAuthorityDigest: authority.digest,
      quiet: true,
    })
  }
  // One line reader for the whole run. The iterator buffers lines, so answers
  // piped on stdin reach every question instead of only the first.
  let terminal: ReturnType<typeof createInterface> | undefined
  let lines: AsyncIterator<string> | undefined
  async function question(message: string): Promise<string> {
    process.stdout.write(message)
    terminal ??= createInterface({ input: process.stdin, crlfDelay: Infinity })
    lines ??= terminal[Symbol.asyncIterator]()
    const next = await lines.next()
    return next.done ? '' : next.value
  }
  return {
    askSignInMethod: question,
    async confirm(message) {
      const answer = (await question(`${message} [y/N] `)).trim().toLowerCase()
      return answer === 'y' || answer === 'yes'
    },
    async prompt(message, defaultValue) {
      const answer = (await question(`${message} [${defaultValue}] `)).trim()
      return answer || defaultValue
    },
    async readDevelopmentAuthorityLabel() {
      return (await developmentAuthority()).label
    },
    runConvex: async (args, input, onError) =>
      await runDevelopmentConvex(args, { input, onStderr: onError }),
    async readEnvironmentNames() {
      let output = ''
      const status = await runDevelopmentConvex(['env', 'list', '--names-only'], {
        onStdout: (value) => {
          output += value
        },
      })
      if (status !== 0) {
        throw new Error('Could not inspect the development Convex environment; no values changed.')
      }
      const names = output
        .split(/\r?\n/u)
        .map((name) => name.trim())
        .filter(Boolean)
      if (names.some((name) => !/^[A-Z][A-Z0-9_]*$/u.test(name))) {
        throw new Error('Convex returned an invalid environment-name list; no values changed.')
      }
      return new Set(names)
    },
    async generateSchema(args) {
      const { runAuthSchemaCommand } = await import('./auth-schema').catch(
        rethrowAuthSchemaImportError,
      )
      return await runAuthSchemaCommand(args)
    },
    randomSecret: () => randomBytes(32).toString('base64url'),
    log: console.log,
    wait: (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)),
    close: () => terminal?.close(),
  }
}

interface InitArguments {
  help: boolean
  typedClient: boolean
  localComponent: boolean
  signIn?: SignInMethod
  /** Answer yes to every confirmation and use the default for every prompt. */
  yes: boolean
  siteUrl?: string
}

function parseSignInMethod(value: string | undefined): SignInMethod {
  const method = SIGN_IN_METHODS.find((name) => name === value?.trim().toLowerCase())
  if (!method) {
    throw new Error(
      `Unknown sign-in method: ${value || '(none)'}. Use password or email-codes. Nothing was written.`,
    )
  }
  return method
}

function parseArguments(args: readonly string[]): InitArguments {
  const parsed: InitArguments = {
    help: false,
    localComponent: false,
    typedClient: false,
    yes: false,
  }
  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index]!
    if (argument === '--help' || argument === '-h') parsed.help = true
    else if (argument === '--typed-client') parsed.typedClient = true
    else if (argument === '--local-component') parsed.localComponent = true
    else if (argument === '--sign-in' || argument.startsWith('--sign-in=')) {
      parsed.signIn = parseSignInMethod(
        argument === '--sign-in' ? args[(index += 1)] : argument.slice(10),
      )
    } else if (argument === '--yes' || argument === '-y') parsed.yes = true
    else if (argument === '--site-url' || argument.startsWith('--site-url=')) {
      const value = argument === '--site-url' ? args[(index += 1)] : argument.slice(11)
      if (!value) throw new Error('--site-url requires an origin')
      parsed.siteUrl = normalizeAuthOrigin(value, 'SITE_URL')
    } else if (argument === '--prod' || argument === '--production') {
      throw new Error('auth init refuses production provisioning')
    } else throw new Error(`Unknown init argument: ${argument}`)
  }
  return parsed
}

/** The method for a new `convex/auth.ts`. An existing file decides for itself, so nobody is asked. */
async function resolveSignInMethod(
  existingAuth: string | undefined,
  parsed: InitArguments,
  dependencies: InitDependencies,
): Promise<SignInMethod> {
  if (existingAuth !== undefined) {
    if (parsed.signIn && existingAuth !== authTemplates[parsed.signIn]) {
      dependencies.log('Ignoring --sign-in: convex/auth.ts exists and stays as it is.')
    }
    return existingAuth === authTemplates['email-codes'] ? 'email-codes' : 'password'
  }
  if (parsed.signIn) return parsed.signIn
  const answer = await dependencies.askSignInMethod(
    'How do people sign in: password or email-codes? [password] ',
  )
  return parseSignInMethod(answer.trim() || 'password')
}

async function inspectFiles(
  root: string,
  parsed: InitArguments,
  localComponentExists: boolean,
  dependencies: InitDependencies,
): Promise<PlannedFile[]> {
  const existingAuth = await readOptional(join(root, 'convex/auth.ts'))
  const signIn = await resolveSignInMethod(existingAuth, parsed, dependencies)
  const local = localComponentExists || parsed.localComponent
  const entries: Record<string, string> = {}
  // Email codes need the client plugin. It comes before convex/auth.ts, so a run that stops
  // halfway asks for it again.
  const writesClient =
    parsed.typedClient || (existingAuth === undefined && signIn === 'email-codes')
  const clientPath = writesClient ? await typedClientPath(root) : undefined
  if (clientPath) entries[clientPath] = clientTemplates[signIn]
  Object.assign(entries, appTemplates, {
    'convex/auth.ts': authTemplates[signIn],
    'convex/convex.config.ts': convexConfigTemplate(local ? LOCAL_COMPONENT : PACKAGED_COMPONENT),
  })
  if (local) Object.assign(entries, localComponentTemplates)
  const planned: PlannedFile[] = []
  const conflicts: string[] = []
  let missing = 0
  for (const [relativePath, contents] of Object.entries(entries)) {
    const path = join(root, relativePath)
    const existing = await readOptional(path)
    // The typed client, and a whole local component, may be added to an app that is set up.
    const addable =
      relativePath === clientPath ||
      (!localComponentExists && relativePath in localComponentTemplates)
    if (existing === undefined) missing += addable ? 0 : 1
    else if (existing !== contents) conflicts.push(relativePath)
    planned.push({ path, contents, exists: existing === contents })
  }
  if (conflicts.length === 0) return planned
  // Every auth file exists: an app that was set up before (a starter, or a rerun after editing
  // convex/auth.ts). Keep its files, write only the files it can add, and continue with the
  // schema check and the secrets.
  if (missing === 0) {
    dependencies.log(`Keeping the existing auth files: ${conflicts.join(', ')}.`)
    return planned.map((file) =>
      conflicts.includes(relative(root, file.path)) ? { ...file, exists: true } : file,
    )
  }
  throw new Error(
    `initializer found conflicting files and wrote nothing: ${conflicts.join(', ')}. Move your files away, run auth init again, then copy your code into the new files.`,
  )
}

function showPlan(
  root: string,
  files: readonly PlannedFile[],
  log: (message: string) => void,
): void {
  const missing = files.filter((file) => !file.exists)
  if (missing.length === 0) {
    log('Local Better Convex auth files are already initialized.')
    return
  }
  log('Proposed files:')
  for (const file of missing) {
    log(`--- /dev/null\n+++ ${relative(root, file.path)}\n${file.contents}`)
  }
}

async function writeMissing(files: readonly PlannedFile[]): Promise<void> {
  for (const file of files) {
    if (file.exists) continue
    await mkdir(dirname(file.path), { recursive: true })
    await writeFile(file.path, file.contents, { encoding: 'utf8', flag: 'wx', mode: 0o644 })
  }
}

function readLocalEnvironmentValue(contents: string, name: string): string | undefined {
  return parseEnv(contents)[name] || undefined
}

/** Append `name=value` to `.env.local` unless the file already sets `name`. */
async function ensureLocalEnvironmentValue(
  root: string,
  name: string,
  createValue: () => string,
  dependencies: InitDependencies,
): Promise<string> {
  const path = join(root, LOCAL_ENV_FILE)
  const contents = (await readOptional(path)) ?? ''
  const existing = readLocalEnvironmentValue(contents, name)
  if (existing !== undefined) return existing
  const value = createValue()
  const separator = contents === '' || contents.endsWith('\n') ? '' : '\n'
  await appendFile(path, `${separator}${name}=${value}\n`, { encoding: 'utf8', mode: 0o600 })
  // The mode above applies only to a new file; the Convex CLI usually created this one first.
  await chmod(path, 0o600)
  dependencies.log(`Wrote ${name} to ${LOCAL_ENV_FILE}.`)
  return value
}

/**
 * Nuxt and Convex must share one proxy secret. Reuse the value in `.env.local` when it
 * exists; otherwise create one and write it to `.env.local` before Convex, so a failed
 * Convex step can be retried with the same value.
 */
function resolveLocalProxySecret(root: string, dependencies: InitDependencies): Promise<string> {
  return ensureLocalEnvironmentValue(
    root,
    PROXY_SECRET_NAME,
    () => dependencies.randomSecret(),
    dependencies,
  )
}

/**
 * `convex dev` uploads the new files while this command goes on. Until it is done, the auth
 * functions do not exist, and setting a variable can fail with a write conflict. A function that
 * ran and failed is a real error: it is not tried again.
 */
async function runWhileUploading(
  args: readonly string[],
  input: string | undefined,
  dependencies: InitDependencies,
): Promise<number> {
  let error = ''
  const attempt = () =>
    dependencies.runConvex(args, input, (output) => {
      error = output
    })
  const mayStillUpload = () =>
    !error.includes('Failed to run function') || error.includes('Could not find function')
  let status = await attempt()
  if (status !== 0 && mayStillUpload()) {
    dependencies.log('Waiting for Convex to upload the auth files. Keep the dev server running.')
    for (let retry = 0; status !== 0 && mayStillUpload() && retry < UPLOAD_RETRIES; retry += 1) {
      await dependencies.wait(UPLOAD_RETRY_MS)
      status = await attempt()
    }
  }
  if (status !== 0 && error.trim()) {
    // The input can be a secret, so it never reaches the terminal, whatever Convex prints.
    dependencies.log(`Convex reports:\n${input ? error.replaceAll(input, '***') : error}`.trim())
  }
  return status
}

async function provisionDevelopment(root: string, dependencies: InitDependencies): Promise<void> {
  const environmentNames = new Set(await dependencies.readEnvironmentNames())
  const localSiteUrl = readLocalEnvironmentValue(
    (await readOptional(join(root, LOCAL_ENV_FILE))) ?? '',
    'SITE_URL',
  )
  // A `${...}` reference is expanded by Nuxt's env loader, not here.
  const localSiteUrlIsLiteral = localSiteUrl !== undefined && !localSiteUrl.includes('$')
  const siteUrl = await dependencies.prompt(
    'Development site URL',
    localSiteUrlIsLiteral ? localSiteUrl : 'http://localhost:3000',
  )
  // Stop at a wrong answer, such as "y", before it is stored in Convex and in .env.local.
  normalizeAuthOrigin(siteUrl, 'SITE_URL')
  // nuxt.config reads SITE_URL for `convex.auth.origin`; Convex and Nuxt must agree.
  if (environmentNames.has('SITE_URL')) {
    // Convex keeps its value; init cannot read it back to compare.
    if (localSiteUrl === undefined) {
      dependencies.log(
        `SITE_URL is set in Convex but not in ${LOCAL_ENV_FILE}. Add the same value to ${LOCAL_ENV_FILE}, or Nuxt uses http://localhost:3000 as its origin.`,
      )
    }
  } else if (localSiteUrl !== undefined && !localSiteUrlIsLiteral) {
    dependencies.log(
      `Kept SITE_URL in ${LOCAL_ENV_FILE}. It must resolve to ${siteUrl}, the value set in Convex.`,
    )
  } else {
    if (localSiteUrl !== undefined && localSiteUrl !== siteUrl) {
      throw new Error(
        `${LOCAL_ENV_FILE} sets SITE_URL=${localSiteUrl}, but you entered ${siteUrl}. Nuxt and Convex must use the same origin: change ${LOCAL_ENV_FILE} or enter ${localSiteUrl}, then rerun auth init.`,
      )
    }
    await ensureLocalEnvironmentValue(root, 'SITE_URL', () => siteUrl, dependencies)
  }
  const completed: string[] = []
  const set = async (name: string, value: string) => {
    if (environmentNames.has(name)) return
    const status = await runWhileUploading(['env', 'set', name], value, dependencies)
    if (status !== 0) {
      throw new Error(
        `development provisioning stopped after: ${completed.join(', ') || 'no external steps'}. Failed to set ${name}; rerun auth init to continue.`,
      )
    }
    environmentNames.add(name)
    completed.push(name)
  }
  await set('SITE_URL', siteUrl)
  await set('BETTER_AUTH_SECRETS', `0:${dependencies.randomSecret()}`)
  if (environmentNames.has(PROXY_SECRET_NAME)) {
    const local = readLocalEnvironmentValue(
      (await readOptional(join(root, LOCAL_ENV_FILE))) ?? '',
      PROXY_SECRET_NAME,
    )
    if (local === undefined) {
      dependencies.log(
        `${PROXY_SECRET_NAME} is set in Convex but not in ${LOCAL_ENV_FILE}. Add the same value to ${LOCAL_ENV_FILE}, or the Nuxt auth proxy rejects every request.`,
      )
    }
  } else {
    await set(PROXY_SECRET_NAME, await resolveLocalProxySecret(root, dependencies))
  }
  const ensured = await runWhileUploading(
    ['run', 'auth:ensureSigningKey', '{}'],
    undefined,
    dependencies,
  )
  if (ensured !== 0) {
    throw new Error(
      `development provisioning stopped after: ${completed.join(', ') || 'no external steps'}. Signing-key provisioning failed; fix the error that Convex reports, wait until \`pnpm dev\` shows "Convex functions ready!", then rerun auth init to continue.`,
    )
  }
  completed.push('signing key')
  dependencies.log(`Development provisioning complete: ${completed.join(', ')}.`)
}

export async function runInitCommand(
  args: readonly string[],
  overrides: Partial<InitDependencies> = {},
): Promise<number> {
  const parsed = parseArguments(args)
  if (parsed.help) {
    console.log(
      [
        'Usage: better-convex-nuxt auth init [--sign-in <method>] [--local-component] [--typed-client] [--yes] [--site-url <origin>]',
        '',
        '  --sign-in <method>   password or email-codes, for a new convex/auth.ts. Default: password.',
        '  --local-component    Write the auth component to convex/betterAuth. Only for plugins that',
        '                       add tables: organizations, two-factor, guests.',
        '  --typed-client       Also write convex-auth.ts in the Nuxt source folder, usually app/.',
        '                       Email codes always write it.',
        '  --yes, -y            Accept every step without asking (for scripts and CI).',
        '  --site-url <origin>  Development site URL. Default: http://localhost:3000.',
      ].join('\n'),
    )
    return 0
  }
  const root = process.cwd()
  const defaults = defaultDependencies(root)
  const answers: Partial<InitDependencies> = {
    ...(parsed.yes ? { askSignInMethod: async () => '', confirm: async () => true } : {}),
    ...(parsed.siteUrl || parsed.yes
      ? { prompt: async (_message, defaultValue) => parsed.siteUrl ?? defaultValue }
      : {}),
  }
  const dependencies: InitDependencies = { ...defaults, ...answers, ...overrides }
  try {
    return await initialize(root, parsed, dependencies)
  } finally {
    defaults.close()
  }
}

async function initialize(
  root: string,
  parsed: InitArguments,
  dependencies: InitDependencies,
): Promise<number> {
  const schemaPath = join(root, 'convex/betterAuth/schema.ts')
  const metadataPath = join(root, 'convex/betterAuth/schemaMetadata.ts')
  const [schema, metadata] = await Promise.all([
    readOptional(schemaPath),
    readOptional(metadataPath),
  ])
  if ((schema === undefined) !== (metadata === undefined)) {
    throw new Error(
      'initializer found an incomplete generated auth schema and wrote nothing. Remove the incomplete generated file, then rerun.',
    )
  }
  const componentFiles = await Promise.all(
    Object.keys(localComponentTemplates).map((path) => readOptional(join(root, path))),
  )
  const localComponentExists =
    schema !== undefined || componentFiles.some((contents) => contents !== undefined)
  if (localComponentExists) {
    dependencies.log(
      'Keeping the local auth component in convex/betterAuth. It needs no change. New apps use the component from the package; auth init does not move an existing app to it.',
    )
  } else if (parsed.localComponent) {
    const config = await readOptional(join(root, 'convex/convex.config.ts'))
    if (config?.includes(PACKAGED_COMPONENT)) {
      throw new Error(
        `convex/convex.config.ts mounts the auth component from the package. Import betterAuth from '${LOCAL_COMPONENT}' there instead, then rerun auth init --local-component. Nothing was written.`,
      )
    }
  }
  const files = await inspectFiles(root, parsed, localComponentExists, dependencies)
  showPlan(root, files, dependencies.log)
  if (files.some((file) => !file.exists)) {
    if (!(await dependencies.confirm('Write these development files?'))) {
      dependencies.log('Stopped. No files were written. To run without questions, add --yes.')
      return 0
    }
    await writeMissing(files)
  }
  if (localComponentExists || parsed.localComponent) {
    if (schema === undefined) {
      dependencies.log('Missing generated files: convex/betterAuth/schema.ts and schemaMetadata.ts')
      if (!(await dependencies.confirm('Generate the reviewed auth schema files?'))) return 0
    }
    const schemaArguments = [
      '--config',
      join(root, 'convex/betterAuth/schemaOptions.ts'),
      '--output',
      join(root, 'convex/betterAuth'),
    ]
    const schemaStatus = await dependencies.generateSchema(
      schema === undefined ? schemaArguments : [...schemaArguments, '--check'],
    )
    if (schemaStatus !== 0) {
      throw new Error(
        'Generated auth schema conflicts with the reviewed plugin profile. Run better-convex-nuxt auth schema and review the diff manually.',
      )
    }
  }
  const authorityLabel = await dependencies.readDevelopmentAuthorityLabel()
  if (
    !(await dependencies.confirm(
      `Provision development secrets and the first signing key in ${authorityLabel}?`,
    ))
  ) {
    dependencies.log(
      'Stopped. The secrets and the signing key are not set. Run auth init again to continue, or add --yes to run without questions.',
    )
    return 0
  }
  await provisionDevelopment(root, dependencies)
  return 0
}
