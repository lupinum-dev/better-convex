import { mkdtemp, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { runInitCommand, type InitDependencies } from '../../src/runtime/cli/init'

interface Harness {
  confirmations: string[]
  convexCalls: Array<{ args: readonly string[]; input?: string }>
  environment: Map<string, string>
  logs: string[]
  dependencies: InitDependencies
}

function createHarness(confirmations: boolean[] = [true, true, true]): Harness {
  const environment = new Map<string, string>()
  const logs: string[] = []
  const convexCalls: Array<{ args: readonly string[]; input?: string }> = []
  const confirmationMessages: string[] = []
  const answers = [...confirmations]
  const dependencies: InitDependencies = {
    askSignInMethod: async () => '',
    async confirm(message) {
      confirmationMessages.push(message)
      return answers.shift() ?? false
    },
    async prompt() {
      return 'http://localhost:4173'
    },
    async readDevelopmentAuthorityLabel() {
      return 'dev:fixture'
    },
    async runConvex(args, input) {
      convexCalls.push({ args, input })
      if (args[0] === 'env' && args[1] === 'set') {
        environment.set(args[2]!, input ?? '')
        return 0
      }
      return 0
    },
    async readEnvironmentNames() {
      return new Set(environment.keys())
    },
    async generateSchema(args) {
      const output = args[args.indexOf('--output') + 1]!
      if (args.includes('--check')) return 0
      await mkdir(output, { recursive: true })
      await writeFile(join(output, 'schema.ts'), 'generated schema\n')
      await writeFile(join(output, 'schemaMetadata.ts'), 'generated metadata\n')
      return 0
    },
    randomSecret: () => 'SENTINEL_SECRET_DO_NOT_LOG',
    wait: async () => {},
    log(message) {
      logs.push(message)
    },
  }
  return {
    confirmations: confirmationMessages,
    convexCalls,
    environment,
    logs,
    dependencies,
  }
}

describe.sequential('better-convex-nuxt auth init', () => {
  let root: string
  let previousCwd: string

  beforeEach(async () => {
    previousCwd = process.cwd()
    root = await mkdtemp(join(tmpdir(), 'better-convex-init-'))
    process.chdir(root)
    await mkdir(join(root, 'app'))
    await writeFile(join(root, 'app/app.vue'), '<template><NuxtPage /></template>\n')
  })

  afterEach(async () => {
    process.chdir(previousCwd)
    await rm(root, { recursive: true, force: true })
  })

  const read = (file: string) => readFile(join(root, file), 'utf8')
  const expectMissing = (file: string) =>
    expect(read(file)).rejects.toMatchObject({ code: 'ENOENT' })

  it('creates the reviewed files and provisions development without logging secrets', async () => {
    const harness = createHarness()

    await expect(
      runInitCommand(['--typed-client', '--local-component'], harness.dependencies),
    ).resolves.toBe(0)

    const generatedAuth = await read('convex/auth.ts')
    expect(generatedAuth).toContain('createBetterConvexAuth')
    // Password sign-in is the one method init names, with verification on by default.
    expect(generatedAuth).toMatch(/^ {2}emailAndPassword: \{\},$/m)
    expect(generatedAuth).not.toContain('requireEmailVerification')
    expect(await read('app/convex-auth.ts')).toContain('defineConvexAuthClient')
    expect(await read('convex/betterAuth/schema.ts')).toBe('generated schema\n')
    expect(harness.environment.get('SITE_URL')).toBe('http://localhost:4173')
    expect(harness.environment.has('BCN_AUTH_INITIALIZED')).toBe(false)
    expect(harness.convexCalls.some(({ args }) => args[1] === 'auth:ensureSigningKey')).toBe(true)
    expect(JSON.stringify(harness.logs)).not.toContain('SENTINEL_SECRET_DO_NOT_LOG')
    expect(JSON.stringify(harness.convexCalls.map(({ args }) => args))).not.toContain(
      'SENTINEL_SECRET_DO_NOT_LOG',
    )
    expect(harness.confirmations.at(-1)).toContain('dev:fixture')
  })

  it('mounts the component from the package and writes no local component', async () => {
    const harness = createHarness([true, true])

    await expect(runInitCommand([], harness.dependencies)).resolves.toBe(0)

    expect(await read('convex/convex.config.ts')).toContain(
      "import betterAuth from '@lupinum/better-convex-nuxt/better-auth/convex.config'",
    )
    await expect(stat(join(root, 'convex/betterAuth'))).rejects.toMatchObject({ code: 'ENOENT' })
    expect(harness.environment.get('BETTER_AUTH_SECRETS')).toBeTruthy()
  })

  // Catches generated files that differ from the starter CI type-checks and builds.
  it.each([
    ['the --sign-in option', ['--sign-in', 'email-codes'], ''],
    ['the answer to the question', [], 'email-codes'],
  ])('writes the email-code files of starters/tutorial from %s', async (_name, args, answer) => {
    const harness = createHarness([true, true])
    harness.dependencies.askSignInMethod = async () => answer

    await expect(runInitCommand(args, harness.dependencies)).resolves.toBe(0)

    const starter = join(previousCwd, 'starters/tutorial')
    for (const file of ['convex/auth.ts', 'app/convex-auth.ts', 'convex/http.ts']) {
      expect(await read(file), file).toBe(await readFile(join(starter, file), 'utf8'))
    }
  })

  // Catches a new app/ folder that becomes Nuxt's source folder and hides the pages of the app.
  it.each([
    ['its pages in the root', '', 'convex-auth.ts'],
    ['its own srcDir', "export default { srcDir: 'client' }\n", 'client/convex-auth.ts'],
    [
      'another srcDir in development',
      "export default { $development: { srcDir: 'client' } }\n",
      'client/convex-auth.ts',
    ],
  ])('writes the auth client where Nuxt reads it, for an app with %s', async (_, config, path) => {
    await rm(join(root, 'app'), { recursive: true })
    await mkdir(join(root, 'pages'))
    if (config) await writeFile(join(root, 'nuxt.config.mjs'), config)

    await expect(
      runInitCommand(['--sign-in', 'email-codes'], createHarness([true, true]).dependencies),
    ).resolves.toBe(0)

    expect(await read(path)).toContain('emailOTPClient')
    await expectMissing('app/convex-auth.ts')
  })

  it('writes nothing for an unknown sign-in method', async () => {
    const harness = createHarness()
    harness.dependencies.askSignInMethod = async () => 'y'

    await expect(runInitCommand([], harness.dependencies)).rejects.toThrow('email-codes')
    await expect(runInitCommand(['--sign-in', 'sms'], harness.dependencies)).rejects.toThrow('sms')

    await expectMissing('convex/auth.ts')
  })

  // Catches a rerun that moves an app with stored users to another component.
  it('leaves an app with a local component as it is and says so', async () => {
    await runInitCommand(['--local-component'], createHarness().dependencies)
    const configBefore = await read('convex/convex.config.ts')
    const harness = createHarness()
    harness.dependencies.askSignInMethod = async () => {
      throw new Error('asked about an existing convex/auth.ts')
    }

    await expect(runInitCommand(['--sign-in', 'email-codes'], harness.dependencies)).resolves.toBe(
      0,
    )

    expect(configBefore).toContain('./betterAuth/convex.config')
    expect(await read('convex/convex.config.ts')).toBe(configBefore)
    expect(await read('convex/auth.ts')).toContain('emailAndPassword')
    await expectMissing('app/convex-auth.ts')
    expect(harness.logs.join('\n')).toContain('Keeping the local auth component')
    expect(harness.logs.join('\n')).toContain('Ignoring --sign-in')
  })

  it('adds a local component to an app that used the packaged one', async () => {
    await runInitCommand([], createHarness().dependencies)
    await writeFile(join(root, 'convex/auth.ts'), 'application-owned auth\n')
    const packaged = await read('convex/convex.config.ts')

    await expect(
      runInitCommand(['--local-component'], createHarness().dependencies),
    ).rejects.toThrow("Import betterAuth from './betterAuth/convex.config'")
    await expectMissing('convex/betterAuth/adapter.ts')

    await writeFile(
      join(root, 'convex/convex.config.ts'),
      packaged.replace(
        '@lupinum/better-convex-nuxt/better-auth/convex.config',
        './betterAuth/convex.config',
      ),
    )
    await expect(runInitCommand(['--local-component'], createHarness().dependencies)).resolves.toBe(
      0,
    )
    expect(await read('convex/betterAuth/schema.ts')).toBe('generated schema\n')
    expect(await read('convex/auth.ts')).toBe('application-owned auth\n')
  })

  it('E04 provisions missing secrets and signing keys despite an old init marker', async () => {
    const harness = createHarness()
    harness.environment.set('BCN_AUTH_INITIALIZED', '1')
    await expect(runInitCommand([], harness.dependencies)).resolves.toBe(0)
    expect(harness.environment.get('SITE_URL')).toBe('http://localhost:4173')
    expect(harness.environment.get('BETTER_AUTH_SECRETS')).toBe('0:SENTINEL_SECRET_DO_NOT_LOG')
    expect(harness.environment.get('BCN_AUTH_PROXY_IP_SECRET')).toBe('SENTINEL_SECRET_DO_NOT_LOG')
    expect(
      harness.convexCalls.filter(({ args }) => args[1] === 'auth:ensureSigningKey'),
    ).toHaveLength(1)
    expect(harness.logs.join(' ')).not.toContain('already provisioned')
  })

  it('writes the same site URL and proxy secret to .env.local and Convex', async () => {
    const harness = createHarness()
    // The Convex CLI creates .env.local before init runs, readable by others.
    await writeFile(join(root, '.env.local'), 'CONVEX_URL=https://fixture.convex.cloud', {
      mode: 0o644,
    })

    await expect(runInitCommand([], harness.dependencies)).resolves.toBe(0)

    expect(await read('.env.local')).toBe(
      'CONVEX_URL=https://fixture.convex.cloud\nSITE_URL=http://localhost:4173\nBCN_AUTH_PROXY_IP_SECRET=SENTINEL_SECRET_DO_NOT_LOG\n',
    )
    // Catches: the proxy secret landing in a file other local users can read.
    if (process.platform !== 'win32') {
      expect((await stat(join(root, '.env.local'))).mode & 0o777).toBe(0o600)
    }
    expect(harness.environment.get('BCN_AUTH_PROXY_IP_SECRET')).toBe('SENTINEL_SECRET_DO_NOT_LOG')
    expect(JSON.stringify(harness.logs)).not.toContain('SENTINEL_SECRET_DO_NOT_LOG')
  })

  it('reuses the proxy secret already in .env.local', async () => {
    const harness = createHarness()
    const local =
      'SITE_URL=http://localhost:4173\nBCN_AUTH_PROXY_IP_SECRET="existing-local-secret"\n'
    await writeFile(join(root, '.env.local'), local)

    await expect(runInitCommand([], harness.dependencies)).resolves.toBe(0)

    expect(await read('.env.local')).toBe(local)
    expect(harness.environment.get('BCN_AUTH_PROXY_IP_SECRET')).toBe('existing-local-secret')
  })

  it.each([
    'SITE_URL=http://localhost:4173 # local app\n',
    'SITE_URL=http://localhost:4173# local app\n',
    'SITE_URL="http://localhost:4173" # local app\n',
  ])('reads an existing .env.local value like dotenv: %s', async (local) => {
    const harness = createHarness()
    await writeFile(join(root, '.env.local'), local)

    await expect(runInitCommand([], harness.dependencies)).resolves.toBe(0)

    expect(harness.environment.get('SITE_URL')).toBe('http://localhost:4173')
  })

  it('provisions the last SITE_URL assignment like the app environment loader', async () => {
    const harness = createHarness()
    await writeFile(
      join(root, '.env.local'),
      'SITE_URL=http://localhost:3000\nSITE_URL=http://localhost:4173\n',
    )
    await expect(runInitCommand([], harness.dependencies)).resolves.toBe(0)
    expect(harness.environment.get('SITE_URL')).toBe('http://localhost:4173')
  })

  it('keeps .env.local unchanged and says what to add when Convex already has SITE_URL', async () => {
    const harness = createHarness()
    harness.environment.set('SITE_URL', 'http://localhost:5000')

    await expect(runInitCommand([], harness.dependencies)).resolves.toBe(0)

    expect(await read('.env.local')).not.toContain('SITE_URL=')
    expect(harness.logs.join('\n')).toContain('SITE_URL is set in Convex but not in .env.local')
  })

  it('keeps an interpolated .env.local SITE_URL and reminds that it must match', async () => {
    const harness = createHarness()
    const local = 'SITE_URL=http://localhost:${PORT}\n'
    await writeFile(join(root, '.env.local'), local)

    await expect(runInitCommand([], harness.dependencies)).resolves.toBe(0)

    expect(await read('.env.local')).toContain(local)
    expect(harness.environment.get('SITE_URL')).toBe('http://localhost:4173')
    expect(harness.logs.join('\n')).toContain('It must resolve to http://localhost:4173')
  })

  it('stops before provisioning when the entered site URL differs from .env.local', async () => {
    const harness = createHarness()
    await writeFile(join(root, '.env.local'), 'SITE_URL=http://localhost:3000\n')

    await expect(runInitCommand([], harness.dependencies)).rejects.toThrow(
      'SITE_URL=http://localhost:3000',
    )

    expect(harness.environment.has('SITE_URL')).toBe(false)
    expect(await read('.env.local')).toBe('SITE_URL=http://localhost:3000\n')
  })

  it('writes nothing when the file plan is cancelled', async () => {
    const harness = createHarness([false])

    await expect(runInitCommand([], harness.dependencies)).resolves.toBe(0)

    await expectMissing('convex/auth.ts')
    expect(harness.convexCalls).toHaveLength(0)
  })

  it('does not provision when schema generation is cancelled separately', async () => {
    const harness = createHarness([true, false])

    await expect(runInitCommand(['--local-component'], harness.dependencies)).resolves.toBe(0)

    expect(await read('convex/auth.ts')).toContain('createBetterConvexAuth')
    await expectMissing('convex/betterAuth/schema.ts')
    expect(harness.convexCalls).toHaveLength(0)
  })

  it.each(['schema.ts', 'schemaMetadata.ts'])(
    'writes nothing when only generated %s exists',
    async (generatedFile) => {
      const harness = createHarness()
      await mkdir(join(root, 'convex/betterAuth'), { recursive: true })
      await writeFile(join(root, 'convex/betterAuth', generatedFile), 'incomplete schema\n')

      await expect(runInitCommand([], harness.dependencies)).rejects.toThrow(
        'incomplete generated auth schema',
      )

      await expectMissing('convex/auth.ts')
      expect(harness.convexCalls).toHaveLength(0)
    },
  )

  it('does not change external state when environment inspection fails', async () => {
    const harness = createHarness()
    harness.dependencies.readEnvironmentNames = async () => {
      throw new Error('Could not inspect the development Convex environment; no values changed.')
    }

    await expect(runInitCommand([], harness.dependencies)).rejects.toThrow('no values changed')

    expect(harness.environment.size).toBe(0)
    expect(harness.convexCalls).toHaveLength(0)
  })

  it('reruns without rewriting files or secrets and rechecks the signing key', async () => {
    const harness = createHarness()
    await runInitCommand([], harness.dependencies)
    const authBefore = await read('convex/auth.ts')
    const envBefore = await read('.env.local')
    const completedCalls = harness.convexCalls.length
    harness.confirmations.length = 0
    const rerun = { ...harness.dependencies, confirm: async () => true }

    await expect(runInitCommand([], rerun)).resolves.toBe(0)

    expect(await read('convex/auth.ts')).toBe(authBefore)
    expect(await read('.env.local')).toBe(envBefore)
    expect(harness.convexCalls.slice(completedCalls)).toEqual([
      { args: ['run', 'auth:ensureSigningKey', '{}'], input: undefined },
    ])
    expect(harness.logs.at(-1)).toBe('Development provisioning complete: signing key.')
  })

  // Catches a rerun that fails after the tutorial's edit of convex/auth.ts, or in a starter
  // that ships its own auth files.
  it('keeps edited auth files when every file exists and still provisions', async () => {
    const harness = createHarness()
    await runInitCommand([], harness.dependencies)
    await writeFile(join(root, 'convex/auth.ts'), 'application-owned auth\n')
    const fresh = createHarness()

    await expect(runInitCommand([], fresh.dependencies)).resolves.toBe(0)

    expect(await read('convex/auth.ts')).toBe('application-owned auth\n')
    expect(fresh.logs).toContain('Keeping the existing auth files: convex/auth.ts.')
    expect(fresh.environment.get('SITE_URL')).toBe('http://localhost:4173')
    expect(fresh.environment.get('BETTER_AUTH_SECRETS')).toBeTruthy()
    expect(fresh.environment.get('BCN_AUTH_PROXY_IP_SECRET')).toBeTruthy()
    expect(fresh.convexCalls.some(({ args }) => args[1] === 'auth:ensureSigningKey')).toBe(true)
  })

  it('adds the typed client to a setup with edited auth files', async () => {
    const harness = createHarness()
    await runInitCommand([], harness.dependencies)
    await writeFile(join(root, 'convex/auth.ts'), 'application-owned auth\n')

    await expect(runInitCommand(['--typed-client'], createHarness().dependencies)).resolves.toBe(0)

    expect(await read('convex/auth.ts')).toBe('application-owned auth\n')
    expect(await read('app/convex-auth.ts')).toContain('defineConvexAuthClient')
  })

  // Catches a path outside the project that is compared in another spelling: the write then failed.
  it('keeps an edited typed client in a source folder outside the project', async () => {
    const config = "export default { srcDir: '../shared' }\n"
    const project = join(root, 'project')
    await mkdir(join(project, 'convex'), { recursive: true })
    await writeFile(join(project, 'nuxt.config.mjs'), config)
    process.chdir(project)
    await runInitCommand(['--typed-client'], createHarness().dependencies)
    const client = join(root, 'shared/convex-auth.ts')
    await writeFile(client, 'application-owned client\n')

    await expect(runInitCommand(['--typed-client'], createHarness().dependencies)).resolves.toBe(0)

    expect(await readFile(client, 'utf8')).toBe('application-owned client\n')
  })

  // Catches a "y" for a question that a rerun no longer asks, stored as the address of the site.
  it('stores no answer that is not a site URL', async () => {
    const harness = createHarness()
    harness.dependencies.prompt = async () => 'y'

    await expect(runInitCommand([], harness.dependencies)).rejects.toThrow('SITE_URL')

    expect(harness.environment.has('SITE_URL')).toBe(false)
    await expectMissing('.env.local')
  })

  it('stops before all writes when an existing setup conflicts', async () => {
    await mkdir(join(root, 'convex'), { recursive: true })
    await writeFile(join(root, 'convex/auth.ts'), 'application-owned auth\n')
    const harness = createHarness()

    await expect(runInitCommand([], harness.dependencies)).rejects.toThrow('convex/auth.ts')

    await expectMissing('convex/http.ts')
    expect(harness.convexCalls).toHaveLength(0)
  })

  it('reports partial external completion and safely continues on rerun', async () => {
    const harness = createHarness()
    let failProxySecret = true
    const runConvex = harness.dependencies.runConvex
    harness.dependencies.runConvex = async (args, input) => {
      if (args[0] === 'env' && args[1] === 'set' && args[2] === 'BCN_AUTH_PROXY_IP_SECRET') {
        if (failProxySecret) return 1
      }
      return await runConvex(args, input)
    }

    await expect(runInitCommand([], harness.dependencies)).rejects.toThrow(
      'SITE_URL, BETTER_AUTH_SECRETS',
    )
    expect(harness.environment.get('BETTER_AUTH_SECRETS')).toBe('0:SENTINEL_SECRET_DO_NOT_LOG')

    failProxySecret = false
    await expect(
      runInitCommand([], { ...harness.dependencies, confirm: async () => true }),
    ).resolves.toBe(0)
    expect(harness.environment.has('BCN_AUTH_INITIALIZED')).toBe(false)
    expect(JSON.stringify(harness.logs)).not.toContain('SENTINEL_SECRET_DO_NOT_LOG')
  })

  // Catches a scripted run that goes on before `convex dev` has uploaded convex/auth.ts.
  it.each([
    ['env', 'set', 'BCN_AUTH_PROXY_IP_SECRET'],
    ['run', 'auth:ensureSigningKey'],
  ])('waits for the upload when this step fails: %s %s', async (...step: string[]) => {
    const harness = createHarness()
    let uploaded = false
    harness.dependencies.wait = async () => {
      uploaded = true
    }
    const runConvex = harness.dependencies.runConvex
    harness.dependencies.runConvex = async (args, input) =>
      step.every((part, index) => args[index] === part) && !uploaded
        ? 1
        : await runConvex(args, input)

    await expect(runInitCommand([], harness.dependencies)).resolves.toBe(0)
    expect(harness.logs.at(-1)).toContain('signing key')

    harness.dependencies.runConvex = async (args, input) =>
      args[0] === 'run' ? 1 : await runConvex(args, input)
    await expect(
      runInitCommand([], { ...harness.dependencies, confirm: async () => true }),
    ).rejects.toThrow('Convex functions ready!')
  })

  // Catches a wait of 20 seconds that ends with advice about the upload, for a bad secret.
  it('shows the error of a function that ran and failed, and does not try it again', async () => {
    const harness = createHarness()
    const runConvex = harness.dependencies.runConvex
    let runs = 0
    harness.dependencies.runConvex = async (args, input, onError) => {
      if (args[0] !== 'run') return await runConvex(args, input)
      runs += 1
      onError?.('Failed to run function "auth:ensureSigningKey":\nError: AUTH_CONFIG_INVALID')
      return 1
    }

    await expect(runInitCommand([], harness.dependencies)).rejects.toThrow('Signing-key')

    expect(runs).toBe(1)
    expect(harness.logs.at(-1)).toContain('AUTH_CONFIG_INVALID')
  })

  it('runs without questions with --yes and takes the site URL from --site-url', async () => {
    const harness = createHarness([])
    const {
      askSignInMethod: _ask,
      confirm: _confirm,
      prompt: _prompt,
      ...scripted
    } = harness.dependencies

    await expect(
      runInitCommand(['--yes', '--site-url', 'https://preview.example.test'], scripted),
    ).resolves.toBe(0)

    expect(await readFile(join(root, 'convex/auth.ts'), 'utf8')).toContain('createBetterConvexAuth')
    expect(harness.environment.get('SITE_URL')).toBe('https://preview.example.test')
    expect(harness.confirmations).toEqual([])
  })

  it('uses the default site URL with --yes alone', async () => {
    const harness = createHarness([])
    const {
      askSignInMethod: _ask,
      confirm: _confirm,
      prompt: _prompt,
      ...scripted
    } = harness.dependencies

    await expect(runInitCommand(['-y'], scripted)).resolves.toBe(0)

    expect(harness.environment.get('SITE_URL')).toBe('http://localhost:3000')
  })

  it.each([['--site-url'], ['--site-url=https://app.example.test/path'], ['--site-url=nope']])(
    'rejects an invalid --site-url before any change: %s',
    async (...args) => {
      const harness = createHarness()
      await expect(runInitCommand(args, harness.dependencies)).rejects.toThrow()
      expect(harness.convexCalls).toHaveLength(0)
    },
  )

  it('refuses production provisioning flags', async () => {
    await expect(runInitCommand(['--prod'], createHarness().dependencies)).rejects.toThrow(
      'refuses production',
    )
  })

  it('refuses production authority before starting a provisioning command', async () => {
    await mkdir(join(root, 'node_modules/convex/bin'), { recursive: true })
    await writeFile(
      join(root, '.env.local'),
      'CONVEX_DEPLOY_KEY=prod:fixture-production|not-a-real-credential\n',
      { mode: 0o600 },
    )
    await writeFile(
      join(root, 'node_modules/convex/bin/main.js'),
      "require('node:fs').writeFileSync('production-command-started', 'unsafe')\n",
    )

    await expect(
      runInitCommand([], {
        askSignInMethod: async () => '',
        confirm: async () => true,
        generateSchema: async () => 0,
        log: () => undefined,
        prompt: async (_message, defaultValue) => defaultValue,
        randomSecret: () => 'fixture-generated-secret-never-real',
      }),
    ).rejects.toThrow('works only on a development, local, or anonymous deployment')
    await expectMissing('production-command-started')
  })
})
