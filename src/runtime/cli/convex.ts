#!/usr/bin/env node

import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { realpathSync } from 'node:fs'
import { stat, readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseEnv } from 'node:util'

import { findProductionSettingProblems } from './production-settings'

const AUTHORITY_ENV_FILE = '.env.local'
const LOCAL_BACKEND_STARTUP_TIMEOUT = 'CONVEX_LOCAL_BACKEND_STARTUP_TIMEOUT_SECS'
const MAX_ENV_FILE_BYTES = 64 * 1024
const TOKEN_SELECTORS = ['CONVEX_DEPLOY_KEY', 'CONVEX_DEPLOYMENT_TOKEN'] as const
const SELF_HOSTED_SELECTORS = ['CONVEX_SELF_HOSTED_URL', 'CONVEX_SELF_HOSTED_ADMIN_KEY'] as const
const ALLOWED_CONVEX_FILE_NAMES = new Set([
  ...TOKEN_SELECTORS,
  ...SELF_HOSTED_SELECTORS,
  'CONVEX_DEPLOYMENT',
  'CONVEX_SITE_URL',
  'CONVEX_URL',
])
const DEPLOYMENT_SELECTORS = new Set([
  ...TOKEN_SELECTORS,
  ...SELF_HOSTED_SELECTORS,
  'CONVEX_DEPLOYMENT',
])
const PINNED_CONVEX_AUTHORITY_NAMES = [
  ...TOKEN_SELECTORS,
  ...SELF_HOSTED_SELECTORS,
  'CONVEX_AGENT_MODE',
  'CONVEX_ALLOW_ANONYMOUS',
  // With VERCEL_OIDC_TOKEN, the Convex CLI trades this for a key that replaces the deploy key.
  'CONVEX_DEPLOY_CONFIG',
  'CONVEX_DEPLOYMENT',
  'CONVEX_IMPORT_CHUNK_SIZE',
  'CONVEX_MIN_DOCUMENTS_FOR_INDEX_DELETE_WARNING',
  'CONVEX_OVERRIDE_ACCESS_TOKEN',
  'CONVEX_PROVISION_HOST',
  'CONVEX_RUNNING_LIVE_IN_MONOREPO',
  'CONVEX_SITE_URL',
  'CONVEX_URL',
  'CONVEX_VERBOSE',
  'CONVEX_VERSION_API_ORIGIN',
  'CONVEX_VERSION_OVERRIDE',
] as const
const FORBIDDEN_FILE_BOUND_ARGUMENTS = [
  '--admin-key',
  '--anonymous',
  '--cloud',
  '--configure',
  '--deployment',
  '--deployment-name',
  '--dev-deployment',
  '--env-file',
  '--local',
  '--local-backend-version',
  '--local-dashboard-version',
  '--local-force-upgrade',
  '--override-auth-client',
  '--override-auth-password',
  '--override-auth-url',
  '--override-auth-username',
  '--preview-create',
  '--preview-name',
  '--prod',
  '--project',
  '--team',
  '--type',
  '--url',
] as const
const FILE_BOUND_COMMANDS = new Set([
  'codegen',
  'dashboard',
  'data',
  'deploy',
  'dev',
  'env',
  'logs',
  'run',
])
const DEPLOYMENT_KEY = /^(?:dev|prod):[^:|\s]+\|\S+$/u
const DEPLOYMENT_NAME = /^(?:custom|dev|local|preview|prod):[a-z0-9_-]+$/u

type ConvexAuthorityKind = 'deployment-key' | 'deployment-name' | 'self-hosted'

export interface ConvexAuthoritySnapshot {
  digest: string
  development: boolean
  label: string
}

/**
 * True when `.env.local` selects a deployment, so Convex commands can run file-bound. A missing
 * file, or one without a selector, is false; an invalid file throws like every file-bound command.
 */
export async function hasConvexAuthorityFile(cwd: string): Promise<boolean> {
  if (!(await authorityFileExists(cwd))) return false
  const environment = await readAuthorityFile(resolve(cwd))
  return [...DEPLOYMENT_SELECTORS].some((name) => hasValue(environment, name))
}

async function authorityFileExists(cwd: string): Promise<boolean> {
  try {
    await stat(resolve(cwd, AUTHORITY_ENV_FILE))
    return true
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false
    throw error
  }
}

function hasValue(
  environment: Readonly<Record<string, string | undefined>>,
  name: string,
): boolean {
  return typeof environment[name] === 'string' && environment[name]!.length > 0
}

function isAnonymousDeployment(value: string): boolean {
  const prefix = 'anonymous:anonymous-'
  if (!value.startsWith(prefix) || value.length === prefix.length) return false
  for (const character of value.slice(prefix.length)) {
    const code = character.charCodeAt(0)
    if (
      character === '/' ||
      character === '\\' ||
      character === ':' ||
      code <= 31 ||
      code === 127
    ) {
      return false
    }
  }
  return true
}

/** Validate that the fixed file contains one, and only one, deployment selector class. */
export function assertConvexAuthoritySelection(
  environment: Readonly<Record<string, string>>,
): ConvexAuthorityKind {
  if (
    Object.keys(environment).some(
      (name) => name.toUpperCase().startsWith('CONVEX_') && !ALLOWED_CONVEX_FILE_NAMES.has(name),
    )
  ) {
    throw new Error(
      `.env.local has a Convex setting that this command does not support. Supported: ${[...ALLOWED_CONVEX_FILE_NAMES].join(', ')}.`,
    )
  }
  const tokens = TOKEN_SELECTORS.filter((name) => hasValue(environment, name))
  const hasDeployment = hasValue(environment, 'CONVEX_DEPLOYMENT')
  const selfHosted = SELF_HOSTED_SELECTORS.filter((name) => hasValue(environment, name))

  if (tokens.length > 1) {
    throw new Error(`.env.local sets ${tokens.join(' and ')}. Keep one of them.`)
  }
  if (selfHosted.length === 1) {
    throw new Error(`.env.local needs both ${SELF_HOSTED_SELECTORS.join(' and ')}.`)
  }
  if (tokens.length === 1 && !DEPLOYMENT_KEY.test(environment[tokens[0]!]!)) {
    throw new Error(
      `${tokens[0]} in .env.local is not a deployment key. Use a key of one deployment: it starts with \`dev:\` or \`prod:\`. Project and preview keys do not work here.`,
    )
  }
  if (
    hasDeployment &&
    !DEPLOYMENT_NAME.test(environment.CONVEX_DEPLOYMENT!) &&
    !isAnonymousDeployment(environment.CONVEX_DEPLOYMENT!)
  ) {
    throw new Error(
      'CONVEX_DEPLOYMENT in .env.local is not a valid deployment name. Example: `dev:happy-otter-123`. To choose a deployment, run `better-convex-nuxt convex configure`.',
    )
  }

  const selectorClasses =
    Number(tokens.length === 1) + Number(hasDeployment) + Number(selfHosted.length === 2)
  if (selectorClasses === 0) {
    throw new Error(
      '.env.local names no Convex deployment. Run `better-convex-nuxt dev` first: it starts a local one and writes it to .env.local.',
    )
  }
  if (selectorClasses > 1) {
    throw new Error(
      '.env.local names more than one Convex deployment. Keep one: CONVEX_DEPLOYMENT, a deploy key, or the two CONVEX_SELF_HOSTED settings.',
    )
  }
  if (tokens.length === 1) return 'deployment-key'
  return hasDeployment ? 'deployment-name' : 'self-hosted'
}

/** Build a child environment whose only Convex authority comes from the fixed file. */
export function buildConvexCommandEnvironment(
  inherited: Readonly<Record<string, string | undefined>>,
  authorityFile: Readonly<Record<string, string>>,
): Record<string, string> {
  assertConvexAuthoritySelection(authorityFile)
  const environment = buildClearedConvexEnvironment(inherited)
  for (const [name, value] of Object.entries(authorityFile)) {
    if (DEPLOYMENT_SELECTORS.has(name)) environment[name] = value
  }
  if (authorityFile.CONVEX_DEPLOYMENT?.startsWith('anonymous:anonymous-')) {
    environment.CONVEX_AGENT_MODE = 'anonymous'
    environment.CONVEX_ALLOW_ANONYMOUS = 'true'
  }
  return environment
}

function buildClearedConvexEnvironment(
  inherited: Readonly<Record<string, string | undefined>>,
): Record<string, string> {
  const localBackendStartupTimeout = inherited[LOCAL_BACKEND_STARTUP_TIMEOUT]
  if (localBackendStartupTimeout) {
    const seconds = Number(localBackendStartupTimeout)
    if (!Number.isFinite(seconds) || seconds <= 0) {
      throw new Error('The local Convex backend startup timeout must be a positive number.')
    }
  }
  const environment = Object.fromEntries(
    Object.entries(inherited).filter(
      (entry): entry is [string, string] =>
        entry[1] !== undefined && !entry[0].toUpperCase().startsWith('CONVEX_'),
    ),
  )
  // Convex loads both .env.local and .env without overriding existing values.
  // Empty definitions prevent a sibling file from restoring hidden or
  // higher-precedence authority after inherited values have been removed.
  for (const name of PINNED_CONVEX_AUTHORITY_NAMES) environment[name] = ''
  // This is a bounded startup-tuning input, not deployment authority. Preserve
  // a valid inherited value without pinning an empty definition that Convex
  // interprets as zero.
  if (localBackendStartupTimeout) {
    environment[LOCAL_BACKEND_STARTUP_TIMEOUT] = localBackendStartupTimeout
  }
  return environment
}

/** True in a Vercel build that is not the production build, such as a preview. */
function isVercelNonProductionBuild(
  inherited: Readonly<Record<string, string | undefined>>,
): boolean {
  return Boolean(inherited.VERCEL || inherited.VERCEL_ENV) && inherited.VERCEL_ENV !== 'production'
}

/**
 * The child environment of a deploy in a build without `.env.local`. The deployment comes from one
 * production CONVEX_DEPLOY_KEY of the process. Throws one error that names every missing or wrong
 * setting, so that a first production build does not fail once per setting.
 */
async function buildEnvironmentKeyDeploy(
  cwd: string,
  inherited: Readonly<Record<string, string | undefined>>,
): Promise<Record<string, string>> {
  // Before the settings check, which adds the values of .env to process.env.
  const environment = buildClearedConvexEnvironment(inherited)
  const problems: string[] = []
  const key = inherited.CONVEX_DEPLOY_KEY
  const usable = key !== undefined && key.startsWith('prod:') && DEPLOYMENT_KEY.test(key)
  if (!key) {
    problems.push('CONVEX_DEPLOY_KEY: missing. Set a production deploy key.')
  } else if (!usable) {
    problems.push(
      'CONVEX_DEPLOY_KEY: it is not a production deploy key. The key must start with `prod:`. Development, preview and project keys do not work here.',
    )
  }
  if (SELF_HOSTED_SELECTORS.some((name) => hasValue(inherited, name))) {
    throw new Error(
      `Nothing was deployed. To deploy to a self-hosted backend, write ${SELF_HOSTED_SELECTORS.join(' and ')} to ${resolve(cwd, AUTHORITY_ENV_FILE)}.`,
    )
  }
  for (const name of DEPLOYMENT_SELECTORS) {
    if (name !== 'CONVEX_DEPLOY_KEY' && hasValue(inherited, name)) {
      problems.push(`${name}: remove it. Only CONVEX_DEPLOY_KEY can select the deployment here.`)
    }
  }
  const deployment = usable ? key.slice('prod:'.length, key.indexOf('|')) : undefined
  problems.push(...(await findProductionSettingProblems(cwd, inherited, deployment)))
  if (problems.length > 0) {
    throw new Error(
      [
        `Nothing was deployed. ${resolve(cwd, AUTHORITY_ENV_FILE)} does not exist, so deploy uses the environment of this process. Fix these settings:`,
        ...problems.map((problem) => `  - ${problem}`),
      ].join('\n'),
    )
  }
  environment.CONVEX_DEPLOY_KEY = key!
  return environment
}

/** Options of a deploy without `.env.local`. */
function assertBuildDeployArguments(arguments_: readonly string[]): void {
  assertFileBoundArguments(arguments_)
  // A preview build deploys nothing, so it would skip this command and still succeed.
  if (arguments_.some((argument) => /^--cmd(?:=|$)/u.test(argument))) {
    throw new Error(
      '--cmd is not supported without .env.local or in a Vercel preview build. Run the build after the deploy: `better-convex-nuxt convex deploy && nuxt build`.',
    )
  }
}

function assertFileBoundArguments(arguments_: readonly string[]): void {
  for (const argument of arguments_) {
    if (
      FORBIDDEN_FILE_BOUND_ARGUMENTS.some(
        (name) => argument === name || argument.startsWith(`${name}=`),
      )
    ) {
      throw new Error(
        `${argument.split('=')[0]} is not supported: this command does not let an option choose the deployment.`,
      )
    }
  }
}

async function readAuthorityFile(cwd: string): Promise<Record<string, string>> {
  const path = resolve(cwd, AUTHORITY_ENV_FILE)
  const invalid = (reason: string) => new Error(`${path} cannot be used: ${reason}`)
  let source: string
  try {
    const file = await stat(path)
    if (!file.isFile()) throw invalid('it is not a file.')
    if (file.size > MAX_ENV_FILE_BYTES) {
      throw invalid(`it is larger than ${MAX_ENV_FILE_BYTES} bytes.`)
    }
    source = await readFile(path, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    throw new Error(
      `${path} does not exist. Run this command in the folder of the app. If the app has no deployment yet, run \`better-convex-nuxt dev\` first: it starts a local one and writes the file.`,
      { cause: error },
    )
  }
  if (source.replaceAll('\r\n', '').includes('\r')) {
    throw invalid('it has old Mac line breaks (CR). Save it with LF or CRLF.')
  }
  const convexAssignments = new Set<string>()
  for (const line of source.split(/\r?\n/u)) {
    const assignment = /^\s*(?:export\s+)?([A-Za-z_]\w*)\s*([=:])/u.exec(line)
    const name = assignment?.[1]
    const separator = assignment?.[2]
    if (name?.toUpperCase().startsWith('CONVEX_')) {
      if (name !== name.toUpperCase()) throw invalid(`write ${name} in capital letters.`)
      if (separator !== '=') throw invalid(`write ${name}=value, not ${name}: value.`)
      if (convexAssignments.has(name)) throw invalid(`it sets ${name} twice.`)
      convexAssignments.add(name)
    }
  }
  const parsed = parseEnv(source)
  const environment: Record<string, string> = {}
  for (const [name, value] of Object.entries(parsed)) {
    if (value === undefined) throw invalid(`${name} has no value.`)
    environment[name] = value
  }
  return environment
}

function snapshotAuthority(environment: Readonly<Record<string, string>>): ConvexAuthoritySnapshot {
  const kind = assertConvexAuthoritySelection(environment)
  const selector =
    TOKEN_SELECTORS.map((name) => environment[name]).find(Boolean) ??
    environment.CONVEX_DEPLOYMENT ??
    'self-hosted'
  const publicSelector = selector.includes('|')
    ? selector.slice(0, selector.indexOf('|'))
    : selector
  const development =
    (kind === 'deployment-key' && publicSelector.startsWith('dev:')) ||
    (kind === 'deployment-name' && /^(?:anonymous:anonymous-|dev:|local:)/u.test(publicSelector))
  const canonicalAuthority = Object.entries(environment)
    .filter(([name]) => ALLOWED_CONVEX_FILE_NAMES.has(name))
    .sort(([left], [right]) => left.localeCompare(right))
  return {
    digest: createHash('sha256').update(JSON.stringify(canonicalAuthority)).digest('hex'),
    development,
    label: kind === 'self-hosted' ? 'self-hosted deployment' : publicSelector,
  }
}

export async function inspectConvexAuthority(
  cwd: string = process.cwd(),
): Promise<ConvexAuthoritySnapshot> {
  return snapshotAuthority(await readAuthorityFile(resolve(cwd)))
}

function usage(): string {
  return [
    'Run the Convex CLI of this project on the deployment in .env.local.',
    'In a build without that file, deploy uses a production CONVEX_DEPLOY_KEY.',
    '',
    'Usage:',
    '  better-convex-nuxt convex configure',
    '  better-convex-nuxt convex dev --anonymous [options]',
    '  better-convex-nuxt convex <codegen|dashboard|data|deploy|dev|env|logs|run> [options]',
    '  better-convex-nuxt convex deployment select <selector>',
    '',
    'Convex settings of the shell and of other .env files are ignored. Configure,',
    'anonymous dev, and deployment select write the deployment to .env.local.',
  ].join('\n')
}

interface ConvexCommandOptions {
  cwd?: string
  developmentOnly?: boolean
  expectedAuthorityDigest?: string
  inheritedEnvironment?: NodeJS.ProcessEnv
}

export interface ConvexInvocation {
  /** `node` arguments that start the project's own Convex CLI. */
  readonly args: readonly string[]
  readonly cwd: string
  readonly env: Record<string, string>
}

/** Check a Convex command and build the process that runs it, without starting it. */
export async function resolveConvexInvocation(
  arguments_: readonly string[],
  options: ConvexCommandOptions = {},
): Promise<ConvexInvocation> {
  const cwd = resolve(options.cwd ?? process.cwd())
  const inherited = options.inheritedEnvironment ?? process.env
  const [command, ...commandArguments] = arguments_
  let convexArguments: string[]
  let environment: Record<string, string>

  if (command === 'configure') {
    if (commandArguments.length > 0) throw new Error('Configure does not accept extra arguments.')
    convexArguments = ['dev', '--configure']
    environment = buildClearedConvexEnvironment(inherited)
  } else if (command === 'deployment' && commandArguments[0] === 'select') {
    if (
      commandArguments.length !== 2 ||
      !commandArguments[1] ||
      commandArguments[1].startsWith('-')
    ) {
      throw new Error('Name the deployment: `better-convex-nuxt convex deployment select dev`.')
    }
    convexArguments = [command, ...commandArguments]
    environment = buildClearedConvexEnvironment(inherited)
  } else if (command === 'dev' && commandArguments.includes('--anonymous')) {
    if (commandArguments.filter((argument) => argument === '--anonymous').length !== 1) {
      throw new Error('Anonymous development accepts exactly one --anonymous flag.')
    }
    const forwardedArguments = commandArguments.filter((argument) => argument !== '--anonymous')
    assertFileBoundArguments(forwardedArguments)
    convexArguments = [command, ...forwardedArguments]
    environment = buildClearedConvexEnvironment(inherited)
    environment.CONVEX_AGENT_MODE = 'anonymous'
    environment.CONVEX_ALLOW_ANONYMOUS = 'true'
  } else if (
    command === 'deploy' &&
    !options.developmentOnly &&
    options.expectedAuthorityDigest === undefined &&
    !(await authorityFileExists(cwd))
  ) {
    assertBuildDeployArguments(commandArguments)
    environment = await buildEnvironmentKeyDeploy(cwd, inherited)
    convexArguments = [command, ...commandArguments]
  } else if (command && FILE_BOUND_COMMANDS.has(command)) {
    assertFileBoundArguments(commandArguments)
    const authorityFile = await readAuthorityFile(cwd)
    const authorityKind = assertConvexAuthoritySelection(authorityFile)
    const authority = snapshotAuthority(authorityFile)
    if (options.developmentOnly && !authority.development) {
      throw new Error(
        `This command needs a development, local, or anonymous deployment. .env.local names ${authority.label}.`,
      )
    }
    if (
      options.expectedAuthorityDigest !== undefined &&
      authority.digest !== options.expectedAuthorityDigest
    ) {
      throw new Error(
        '.env.local names another deployment than the one you confirmed. Run the command again.',
      )
    }
    // A key of the same deployment is no conflict: a build can write its key into .env.local.
    const environmentKey = TOKEN_SELECTORS.find(
      (name) => hasValue(inherited, name) && inherited[name]!.split('|')[0] !== authority.label,
    )
    if (command === 'deploy' && environmentKey) {
      throw new Error(
        `Two deployments are selected: ${environmentKey} is set in the environment, and .env.local names ${authority.label}. Unset ${environmentKey} to deploy to the deployment in .env.local, or remove .env.local to use the key.`,
      )
    }
    const deploymentKey = TOKEN_SELECTORS.map((name) => authorityFile[name]).find(Boolean)
    if (command === 'deploy' && authorityKind === 'deployment-name') {
      throw new Error(
        'Deploy needs CONVEX_DEPLOY_KEY with a production key in .env.local, or a self-hosted deployment. CONVEX_DEPLOYMENT is not enough.',
      )
    }
    if (command === 'deploy' && deploymentKey && !deploymentKey.startsWith('prod:')) {
      throw new Error(
        'Deploy needs a production key: CONVEX_DEPLOY_KEY in .env.local must start with `prod:`.',
      )
    }
    if (
      command === 'dev' &&
      authorityKind === 'deployment-name' &&
      !/^(?:anonymous:anonymous-|dev:|local:)/u.test(authorityFile.CONVEX_DEPLOYMENT!)
    ) {
      throw new Error(
        `Dev needs a development, local, or anonymous deployment. .env.local names ${authority.label}.`,
      )
    }
    if (command === 'dev' && deploymentKey && !deploymentKey.startsWith('dev:')) {
      throw new Error('Dev needs a development key: the key in .env.local must start with `dev:`.')
    }
    environment = buildConvexCommandEnvironment(inherited, authorityFile)
    convexArguments = [command, ...commandArguments]
  } else {
    throw new Error(
      `Unsupported Convex command${command ? `: ${command}` : ''}. Run \`better-convex-nuxt convex --help\` for the list.`,
    )
  }

  const convexCli = resolve(cwd, 'node_modules/convex/bin/main.js')
  return { args: ['--', convexCli, ...convexArguments], cwd, env: environment }
}

export async function runConvexCommand(
  arguments_: readonly string[],
  options: ConvexCommandOptions & {
    input?: string
    onStderr?: (output: string) => void
    onStdout?: (output: string) => void
    quiet?: boolean
  } = {},
): Promise<number> {
  if (arguments_.length === 1 && (arguments_[0] === '--help' || arguments_[0] === '-h')) {
    console.log(usage())
    return 0
  }
  const inherited = options.inheritedEnvironment ?? process.env
  // Before .env.local is looked at: an earlier build step can write that file with a production key.
  if (arguments_[0] === 'deploy' && isVercelNonProductionBuild(inherited)) {
    assertBuildDeployArguments(arguments_.slice(1))
    console.log(
      `[better-convex-nuxt] Convex is not deployed: this is not a Vercel production build (VERCEL_ENV is ${inherited.VERCEL_ENV || 'not set'}).`,
    )
    return 0
  }
  const invocation = await resolveConvexInvocation(arguments_, options)
  const result = spawnSync(process.execPath, invocation.args, {
    cwd: invocation.cwd,
    env: invocation.env,
    input: options.input,
    stdio: options.quiet ? ['pipe', 'pipe', 'pipe'] : 'inherit',
  })
  if (result.error || result.status === null) {
    throw new Error('The Convex CLI could not be started or did not exit normally.')
  }
  if (options.onStdout) {
    const stdout =
      typeof result.stdout === 'string' ? result.stdout : result.stdout?.toString('utf8')
    options.onStdout(stdout ?? '')
  }
  options.onStderr?.(result.stderr?.toString('utf8') ?? '')
  return result.status
}

let invokedAsScript = false
if (process.argv[1]) {
  try {
    invokedAsScript = realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))
  } catch {
    // An unresolved entry path cannot identify this module as the executable.
  }
}

if (invokedAsScript) {
  try {
    process.exitCode = await runConvexCommand(process.argv.slice(2))
  } catch (error) {
    console.error(`[better-convex-nuxt] ${error instanceof Error ? error.message : 'failed'}`)
    process.exitCode = 1
  }
}
