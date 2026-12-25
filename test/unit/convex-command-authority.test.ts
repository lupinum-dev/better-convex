import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  assertConvexAuthoritySelection,
  buildConvexCommandEnvironment,
  inspectConvexAuthority,
  runConvexCommand,
} from '../../src/runtime/cli/convex'

/** Runs `check` in a temporary project with the given files, then removes it. */
async function withProject(files: Record<string, string>, check: (cwd: string) => Promise<void>) {
  const cwd = mkdtempSync(join(tmpdir(), 'bcn-convex-authority-'))
  for (const [name, contents] of Object.entries(files)) {
    mkdirSync(dirname(join(cwd, name)), { recursive: true })
    writeFileSync(join(cwd, name), contents, { mode: 0o600 })
  }
  try {
    await check(cwd)
  } finally {
    rmSync(cwd, { force: true, recursive: true })
  }
}

const CLI = 'node_modules/convex/bin/main.js'

describe('checked Convex CLI deployment authority', () => {
  it.each(['--help', '-h'])('prints help through the consolidated CLI: %s', async (flag) => {
    const output = vi.spyOn(console, 'log').mockImplementation(() => undefined)

    await expect(runConvexCommand([flag])).resolves.toBe(0)
    expect(output).toHaveBeenCalledWith(expect.stringContaining('Usage:'))
    output.mockRestore()
  })

  it.each([
    { CONVEX_DEPLOYMENT: 'local:fixture' },
    { CONVEX_DEPLOYMENT: 'local:local-team_project-fixture' },
    { CONVEX_DEPLOYMENT: 'anonymous:anonymous-fixture workspace' },
    { CONVEX_DEPLOY_KEY: 'dev:fixture-deployment|fixture-key' },
    { CONVEX_DEPLOYMENT_TOKEN: 'prod:fixture-deployment|fixture-token' },
    {
      CONVEX_SELF_HOSTED_ADMIN_KEY: 'fixture-admin',
      CONVEX_SELF_HOSTED_URL: 'http://127.0.0.1:3210',
    },
  ] as ReadonlyArray<Readonly<Record<string, string>>>)(
    'accepts one explicit selector class: %#',
    (environment) => {
      expect(() => assertConvexAuthoritySelection(environment)).not.toThrow()
    },
  )

  it.each([
    {},
    { CONVEX_DEPLOY_KEY: 'one', CONVEX_DEPLOYMENT_TOKEN: 'two' },
    { CONVEX_DEPLOY_KEY: 'fixture-key' },
    { CONVEX_DEPLOY_KEY: 'project:fixture|fixture-key' },
    { CONVEX_DEPLOY_KEY: 'preview:team:project|fixture-key' },
    { CONVEX_DEPLOYMENT: 'local:one', CONVEX_DEPLOY_KEY: 'two' },
    { CONVEX_SELF_HOSTED_URL: 'http://127.0.0.1:3210' },
    { CONVEX_SELF_HOSTED_ADMIN_KEY: 'fixture-admin' },
    { CONVEX_DEPLOYMENT: 'local:one', CONVEX_OVERRIDE_ACCESS_TOKEN: 'hidden' },
    { CONVEX_DEPLOYMENT: 'local:one', CONVEX_PROVISION_HOST: 'https://wrong.invalid' },
    {
      CONVEX_DEPLOYMENT: 'local:one',
      CONVEX_LOCAL_BACKEND_STARTUP_TIMEOUT_SECS: '120',
    },
    {
      CONVEX_DEPLOYMENT: 'dev:safe-deployment',
      convex_deploy_key: 'prod:wrong-deployment|hidden',
    },
    { CONVEX_DEPLOYMENT: 'anonymous:fixture' },
    { CONVEX_DEPLOYMENT: 'anonymous:anonymous-fixture/../../outside' },
    { CONVEX_DEPLOYMENT: 'anonymous:anonymous-fixture\\..\\outside' },
    {
      CONVEX_DEPLOYMENT: 'local:one',
      CONVEX_SELF_HOSTED_ADMIN_KEY: 'fixture-admin',
      CONVEX_SELF_HOSTED_URL: 'http://127.0.0.1:3210',
    },
  ] as ReadonlyArray<Readonly<Record<string, string>>>)(
    'rejects missing, incomplete, conflicting, or hidden selectors: %#',
    (environment) => {
      expect(() => assertConvexAuthoritySelection(environment)).toThrow(
        /in \.env\.local|^\.env\.local/u,
      )
    },
  )

  it('removes every ambient Convex authority and installs only file-owned selection', () => {
    const result = buildConvexCommandEnvironment(
      {
        PATH: '/safe/bin',
        CONVEX_DEPLOY_KEY: 'ambient-key',
        convex_override_access_token: 'ambient-override',
        CONVEX_PROVISION_HOST: 'https://ambient.invalid',
      },
      {
        CONVEX_DEPLOYMENT: 'local:file-owned',
        CONVEX_SITE_URL: 'http://127.0.0.1:3211',
        CONVEX_URL: 'http://127.0.0.1:3210',
      },
    )

    expect(result.PATH).toBe('/safe/bin')
    expect(result.CONVEX_DEPLOYMENT).toBe('local:file-owned')
    for (const name of [
      'CONVEX_DEPLOY_KEY',
      'CONVEX_DEPLOYMENT_TOKEN',
      'CONVEX_OVERRIDE_ACCESS_TOKEN',
      'CONVEX_PROVISION_HOST',
      'CONVEX_SELF_HOSTED_ADMIN_KEY',
      'CONVEX_SELF_HOSTED_URL',
    ]) {
      expect(result[name], name).toBe('')
    }
    expect(result.CONVEX_AGENT_MODE).toBe('')
    expect(result.CONVEX_ALLOW_ANONYMOUS).toBe('')
  })

  it.each([
    { label: 'absent', inherited: {}, expected: undefined },
    {
      label: 'empty',
      inherited: { CONVEX_LOCAL_BACKEND_STARTUP_TIMEOUT_SECS: '' },
      expected: undefined,
    },
    {
      label: 'positive',
      inherited: { CONVEX_LOCAL_BACKEND_STARTUP_TIMEOUT_SECS: '120' },
      expected: '120',
    },
    {
      label: 'fractional positive',
      inherited: { CONVEX_LOCAL_BACKEND_STARTUP_TIMEOUT_SECS: '0.5' },
      expected: '0.5',
    },
  ])('treats the local-backend timeout as optional non-authority tuning: $label', (input) => {
    const result = buildConvexCommandEnvironment(input.inherited, {
      CONVEX_DEPLOYMENT: 'local:file-owned',
    })

    expect(result.CONVEX_LOCAL_BACKEND_STARTUP_TIMEOUT_SECS).toBe(input.expected)
  })

  it.each(['not-a-number', '0', '-1', 'Infinity'])(
    'rejects an invalid local-backend timeout before spawning Convex: %s',
    (value) => {
      expect(() =>
        buildConvexCommandEnvironment(
          { CONVEX_LOCAL_BACKEND_STARTUP_TIMEOUT_SECS: value },
          { CONVEX_DEPLOYMENT: 'local:file-owned' },
        ),
      ).toThrow('local Convex backend startup timeout must be a positive number')
    },
  )

  it('preserves non-authority timeout tuning with deployment-key authority', () => {
    const result = buildConvexCommandEnvironment(
      { CONVEX_LOCAL_BACKEND_STARTUP_TIMEOUT_SECS: '90' },
      { CONVEX_DEPLOY_KEY: 'dev:fixture-deployment|fixture-key' },
    )

    expect(result.CONVEX_DEPLOY_KEY).toBe('dev:fixture-deployment|fixture-key')
    expect(result.CONVEX_LOCAL_BACKEND_STARTUP_TIMEOUT_SECS).toBe('90')
  })

  it('derives anonymous mode only from an accepted anonymous deployment selector', () => {
    const result = buildConvexCommandEnvironment(
      { CONVEX_AGENT_MODE: 'wrong', CONVEX_ALLOW_ANONYMOUS: 'false' },
      { CONVEX_DEPLOYMENT: 'anonymous:anonymous-safe fixture' },
    )

    expect(result.CONVEX_DEPLOYMENT).toBe('anonymous:anonymous-safe fixture')
    expect(result.CONVEX_AGENT_MODE).toBe('anonymous')
    expect(result.CONVEX_ALLOW_ANONYMOUS).toBe('true')
  })

  it.each([
    ['--deployment', 'prod'],
    '--admin-key=secret',
    '--anonymous',
    '--cloud',
    '--configure=existing',
    '--deployment=prod',
    '--deployment-name=wrong-deployment',
    '--dev-deployment=cloud',
    '--env-file=wrong.env',
    '--local',
    '--local-backend-version=attacker-version',
    '--override-auth-url=https://wrong.invalid',
    '--preview-create=wrong-preview',
    '--preview-name=wrong-preview',
    '--prod',
    '--project=wrong-project',
    '--team=wrong-team',
    '--type=prod',
    '--url=https://wrong.invalid',
  ])('rejects a target or hidden authority override before starting the CLI: %s', async (flag) => {
    await expect(
      runConvexCommand(['run', 'fixture:read', '{}', ...[flag].flat()], {
        cwd: process.cwd(),
      }),
      // Only the name of the option: its value can be a secret.
    ).rejects.toThrow(`${[flag].flat()[0]!.split('=')[0]} is not supported: this command`)
  })

  it.each([
    [
      'CONVEX_DEPLOYMENT=dev:safe\nCONVEX_DEPLOY_KEY: prod:wrong|secret\n',
      'write CONVEX_DEPLOY_KEY=value',
    ],
    [
      'CONVEX_DEPLOYMENT=dev:safe\nIGNORED=x\rCONVEX_DEPLOY_KEY=prod:wrong|secret\n',
      'old Mac line breaks',
    ],
    [
      'CONVEX_DEPLOYMENT=dev:expected\nCONVEX_DEPLOYMENT=prod:other\n',
      'sets CONVEX_DEPLOYMENT twice',
    ],
    ['SITE_URL=http://localhost:3000\n', 'Run `better-convex-nuxt dev` first'],
  ])('refuses a file that two parsers read differently, and says why', async (source, message) => {
    await withProject({ '.env.local': source }, async (cwd) => {
      await expect(runConvexCommand(['run', 'fixture:read', '{}'], { cwd })).rejects.toThrow(
        message,
      )
    })
  })

  it('names the missing file and the command that creates it', async () => {
    await withProject({}, async (cwd) => {
      await expect(runConvexCommand(['env', 'list'], { cwd })).rejects.toThrow(
        /\.env\.local does not exist.*`better-convex-nuxt dev`/u,
      )
    })
  })

  it.each([
    [
      'CONVEX_DEPLOYMENT=prod:fixture\n',
      ['dev', '--once'],
      'Dev needs a development, local, or anonymous deployment. .env.local names prod:fixture',
    ],
    ['CONVEX_DEPLOYMENT=prod:fixture\n', ['deploy'], 'CONVEX_DEPLOYMENT is not enough'],
    [
      'CONVEX_DEPLOY_KEY=dev:fixture-deployment|fixture-key\n',
      ['deploy'],
      'must start with `prod:`',
    ],
    [
      'CONVEX_DEPLOY_KEY=prod:fixture-deployment|fixture-key\n',
      ['dev', '--once'],
      'must start with `dev:`',
    ],
  ])(
    'enforces command-specific authority classes before spawning Convex: %s %j',
    async (env, args, message) => {
      await withProject({ '.env.local': env }, async (cwd) => {
        await expect(runConvexCommand(args, { cwd })).rejects.toThrow(message)
      })
    },
  )

  it('pins development-only commands to one confirmed authority snapshot', async () => {
    const files = {
      '.env.local': 'CONVEX_DEPLOYMENT=dev:confirmed\n',
      [CLI]: 'process.exitCode = 0\n',
    }
    await withProject(files, async (cwd) => {
      const authority = await inspectConvexAuthority(cwd)
      expect(authority).toMatchObject({ development: true, label: 'dev:confirmed' })
      await expect(
        runConvexCommand(['env', 'list', '--names-only'], {
          cwd,
          developmentOnly: true,
          expectedAuthorityDigest: authority.digest,
          quiet: true,
        }),
      ).resolves.toBe(0)

      writeFileSync(join(cwd, '.env.local'), 'CONVEX_DEPLOYMENT=dev:changed\n', { mode: 0o600 })
      await expect(
        runConvexCommand(['env', 'list', '--names-only'], {
          cwd,
          developmentOnly: true,
          expectedAuthorityDigest: authority.digest,
          quiet: true,
        }),
      ).rejects.toThrow('names another deployment')

      writeFileSync(join(cwd, '.env.local'), 'CONVEX_DEPLOY_KEY=prod:production|secret\n', {
        mode: 0o600,
      })
      await expect(
        runConvexCommand(['run', 'auth:ensureSigningKey', '{}'], {
          cwd,
          developmentOnly: true,
          quiet: true,
        }),
      ).rejects.toThrow('needs a development, local, or anonymous deployment')
    })
  })

  it('executes the pinned CLI with the fixed file authority and no ambient Convex values', async () => {
    const files = {
      '.env.local': 'CONVEX_DEPLOYMENT=local:file-owned\n',
      '.env':
        'CONVEX_DEPLOY_KEY=sibling-key\nCONVEX_OVERRIDE_ACCESS_TOKEN=sibling-override\nCONVEX_PROVISION_HOST=https://sibling.invalid\n',
      [CLI]: [
        "process.loadEnvFile('.env')",
        "const valid = process.argv.slice(2).join(' ') === 'codegen --dry-run'",
        "  && process.env.CONVEX_DEPLOYMENT === 'local:file-owned'",
        "  && process.env.CONVEX_DEPLOY_KEY === ''",
        "  && process.env.CONVEX_OVERRIDE_ACCESS_TOKEN === ''",
        "  && process.env.CONVEX_PROVISION_HOST === ''",
        'process.exitCode = valid ? 0 : 41',
      ].join('\n'),
    }

    await withProject(files, async (cwd) => {
      await expect(
        runConvexCommand(['codegen', '--dry-run'], {
          cwd,
          inheritedEnvironment: {
            CONVEX_DEPLOY_KEY: 'ambient-key',
            CONVEX_OVERRIDE_ACCESS_TOKEN: 'ambient-override',
            CONVEX_PROVISION_HOST: 'https://ambient.invalid',
          },
        }),
      ).resolves.toBe(0)
    })
  })

  it.each([[['logs', '--history', '5']], [['data', 'messages', '--limit', '3']]])(
    'passes read-only %j through with the file authority',
    async (args) => {
      const cwd = mkdtempSync(join(tmpdir(), 'bcn-convex-passthrough-'))
      const cliDirectory = join(cwd, 'node_modules/convex/bin')
      mkdirSync(cliDirectory, { recursive: true })
      writeFileSync(join(cwd, '.env.local'), 'CONVEX_DEPLOYMENT=dev:file-owned\n', { mode: 0o600 })
      writeFileSync(
        join(cliDirectory, 'main.js'),
        [
          `const valid = process.argv.slice(2).join(' ') === ${JSON.stringify(args.join(' '))}`,
          "  && process.env.CONVEX_DEPLOYMENT === 'dev:file-owned'",
          'process.exitCode = valid ? 0 : 41',
        ].join('\n'),
      )
      try {
        await expect(runConvexCommand(args, { cwd, quiet: true })).resolves.toBe(0)
        await expect(runConvexCommand([...args, '--prod'], { cwd })).rejects.toThrow(
          '--prod is not supported',
        )
      } finally {
        rmSync(cwd, { force: true, recursive: true })
      }
    },
  )

  it('clears dotenv and ambient authority for configuration and anonymous development', async () => {
    const files = {
      '.env.local':
        'CONVEX_DEPLOYMENT=prod:stale\nCONVEX_AGENT_MODE=anonymous\nCONVEX_ALLOW_ANONYMOUS=true\n',
      '.env':
        'CONVEX_OVERRIDE_ACCESS_TOKEN=sibling-override\nCONVEX_PROVISION_HOST=https://sibling.invalid\n',
      [CLI]: [
        "process.loadEnvFile('.env.local')",
        "process.loadEnvFile('.env')",
        "const args = process.argv.slice(2).join(' ')",
        "const mode = args === 'dev --configure'",
        "  ? process.env.CONVEX_AGENT_MODE === '' && process.env.CONVEX_ALLOW_ANONYMOUS === ''",
        "  : args === 'dev --local-cloud-port 43210 --local-site-port 43211 --once'",
        "    && process.env.CONVEX_AGENT_MODE === 'anonymous'",
        "    && process.env.CONVEX_ALLOW_ANONYMOUS === 'true'",
        "const valid = mode && process.env.CONVEX_DEPLOYMENT === ''",
        "  && process.env.CONVEX_OVERRIDE_ACCESS_TOKEN === ''",
        "  && process.env.CONVEX_PROVISION_HOST === ''",
        "  && (args === 'dev --configure'",
        '    ? process.env.CONVEX_LOCAL_BACKEND_STARTUP_TIMEOUT_SECS === undefined',
        "    : process.env.CONVEX_LOCAL_BACKEND_STARTUP_TIMEOUT_SECS === '45')",
        'process.exitCode = valid ? 0 : 42',
      ].join('\n'),
    }

    await withProject(files, async (cwd) => {
      await expect(
        runConvexCommand(['configure'], {
          cwd,
          inheritedEnvironment: {
            CONVEX_AGENT_MODE: 'anonymous',
            CONVEX_ALLOW_ANONYMOUS: 'true',
            CONVEX_OVERRIDE_ACCESS_TOKEN: 'ambient-override',
          },
        }),
      ).resolves.toBe(0)
      await expect(
        runConvexCommand(
          [
            'dev',
            '--anonymous',
            '--local-cloud-port',
            '43210',
            '--local-site-port',
            '43211',
            '--once',
          ],
          {
            cwd,
            inheritedEnvironment: {
              CONVEX_DEPLOY_KEY: 'ambient-key',
              CONVEX_DEPLOYMENT: 'prod:ambient',
              CONVEX_LOCAL_BACKEND_STARTUP_TIMEOUT_SECS: '45',
            },
          },
        ),
      ).resolves.toBe(0)
    })
  })
})

describe('deploy in a production build without .env.local', () => {
  const KEY = 'prod:happy-otter-123|deploy-key-secret'
  const PROXY_SECRET = 'proxy-secret-that-is-longer-than-32-bytes'
  const SETTINGS = {
    VERCEL: '1',
    VERCEL_ENV: 'production',
    CONVEX_DEPLOY_KEY: KEY,
    SITE_URL: 'https://app.example.com',
    NUXT_PUBLIC_CONVEX_URL: 'https://happy-otter-123.convex.cloud',
    NUXT_PUBLIC_CONVEX_SITE_URL: 'https://happy-otter-123.convex.site',
    BCN_AUTH_PROXY_IP_SECRET: PROXY_SECRET,
    BCN_AUTH_TRUSTED_CLIENT_IP_HEADER: 'x-real-ip',
  }
  const FILES = {
    'nuxt.config.ts': `export default defineNuxtConfig({
      convex: {
        auth: {
          origin: process.env.SITE_URL,
          trustedClientIpHeader: process.env.BCN_AUTH_TRUSTED_CLIENT_IP_HEADER,
        },
      },
    })`,
    [CLI]: `require('node:fs').writeFileSync('started.json', JSON.stringify({
      args: process.argv.slice(2),
      env: Object.fromEntries(Object.entries(process.env).filter(([name]) => name.startsWith('CONVEX_'))),
    }))`,
  }

  // The real process environment: nuxt.config reads it too.
  beforeEach(() => {
    for (const name of ['CONVEX_DEPLOYMENT', 'CONVEX_DEPLOYMENT_TOKEN', 'CONVEX_URL']) {
      vi.stubEnv(name, undefined)
    }
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  async function deploy(
    settings: Record<string, string | undefined>,
    files: Record<string, string> = {},
    args: string[] = ['deploy'],
  ) {
    for (const [name, value] of Object.entries({ ...SETTINGS, ...settings })) {
      vi.stubEnv(name, value)
    }
    let started: { args: string[]; env: Record<string, string> } | undefined
    let error = ''
    let status: number | undefined
    await withProject({ ...FILES, ...files }, async (cwd) => {
      try {
        status = await runConvexCommand(args, { cwd, quiet: true })
      } catch (caught) {
        error = (caught as Error).message
      }
      const report = join(cwd, 'started.json')
      if (existsSync(report)) started = JSON.parse(readFileSync(report, 'utf8'))
    })
    return { error, started, status }
  }

  it('deploys with the production key of the environment and no other Convex setting', async () => {
    const { error, started, status } = await deploy(
      {
        CONVEX_DEPLOY_CONFIG: 'ambient-config',
        CONVEX_OVERRIDE_ACCESS_TOKEN: 'ambient-override',
        CONVEX_PROVISION_HOST: 'https://ambient.invalid',
      },
      {},
      ['deploy', '--typecheck', 'enable'],
    )

    expect(error).toBe('')
    expect(status).toBe(0)
    expect(started?.args).toEqual(['deploy', '--typecheck', 'enable'])
    expect(Object.entries(started!.env).filter(([, value]) => value !== '')).toEqual([
      ['CONVEX_DEPLOY_KEY', KEY],
    ])
    // Pinned empty: a .env file next to it cannot bring it back.
    expect(started?.env.CONVEX_DEPLOY_CONFIG).toBe('')
  })

  it.each([
    'dev:happy-otter-123|deploy-key-secret',
    'preview:team:project|deploy-key-secret',
    'project:team:project|deploy-key-secret',
    'prod:|deploy-key-secret',
    'deploy-key-secret',
  ])('refuses a key that is not a production deploy key: %s', async (key) => {
    const { error, started } = await deploy({ CONVEX_DEPLOY_KEY: key })

    expect(started).toBeUndefined()
    expect(error).toContain('CONVEX_DEPLOY_KEY: it is not a production deploy key')
    expect(error).not.toContain('deploy-key-secret')
  })

  it.each(['CONVEX_DEPLOYMENT', 'CONVEX_DEPLOYMENT_TOKEN'])(
    'refuses a second deployment in the environment: %s',
    async (name) => {
      const { error, started } = await deploy({ [name]: 'prod:other-otter-456|second-secret' })

      expect(started).toBeUndefined()
      expect(error).toContain(`${name}: remove it`)
      expect(error).not.toContain('second-secret')
    },
  )

  it('accepts the key only for deploy', async () => {
    const { error, started } = await deploy({}, {}, ['run', 'auth:ensureSigningKey', '{}'])

    expect(started).toBeUndefined()
    expect(error).toContain('.env.local does not exist')
  })

  it('refuses a key next to a .env.local that selects a deployment, and names both', async () => {
    const files = { '.env.local': 'CONVEX_DEPLOY_KEY=prod:file-otter-789|file-secret\n' }
    const conflict = await deploy({}, files)

    expect(conflict.started).toBeUndefined()
    expect(conflict.error).toContain('CONVEX_DEPLOY_KEY is set in the environment')
    expect(conflict.error).toContain('.env.local names prod:file-otter-789')
    expect(conflict.error).not.toMatch(/file-secret|deploy-key-secret/u)

    const fileOnly = await deploy({ CONVEX_DEPLOY_KEY: undefined }, files)
    expect(fileOnly.started?.env.CONVEX_DEPLOY_KEY).toBe('prod:file-otter-789|file-secret')

    // A build that writes its own key into .env.local: the file wins, as without the key.
    const same = await deploy({ CONVEX_DEPLOY_KEY: 'prod:file-otter-789|deploy-key-secret' }, files)
    expect(same.error).toBe('')
    expect(same.started?.env.CONVEX_DEPLOY_KEY).toBe('prod:file-otter-789|file-secret')
  })

  it('does not use the key when .env.local exists without a deployment', async () => {
    const { error, started } = await deploy({}, { '.env.local': 'SITE_URL=https://a.example\n' })

    expect(started).toBeUndefined()
    expect(error).toContain('.env.local names no Convex deployment')
  })

  it('names every missing setting in one error', async () => {
    const { error, started } = await deploy(
      Object.fromEntries(
        Object.keys(SETTINGS)
          .filter((name) => !name.startsWith('VERCEL'))
          .map((name) => [name, undefined]),
      ),
    )

    expect(started).toBeUndefined()
    for (const name of [
      'CONVEX_DEPLOY_KEY',
      'NUXT_PUBLIC_CONVEX_URL',
      'SITE_URL',
      'BCN_AUTH_TRUSTED_CLIENT_IP_HEADER',
      'BCN_AUTH_PROXY_IP_SECRET',
    ]) {
      expect(error).toContain(`- ${name}: missing`)
    }
  })

  it('names every wrong setting in one error, without a secret', async () => {
    const { error, started } = await deploy({
      SITE_URL: 'http://localhost:3000',
      NUXT_PUBLIC_CONVEX_URL: 'https://your-deployment.convex.cloud',
      NUXT_PUBLIC_CONVEX_SITE_URL: 'https://happy-otter-123.convex.cloud',
      BCN_AUTH_PROXY_IP_SECRET: 'short-secret',
      BCN_AUTH_TRUSTED_CLIENT_IP_HEADER: 'x-bcn-client-ip',
    })

    expect(started).toBeUndefined()
    expect(error).toContain('- SITE_URL: http://localhost:3000 is an address of this machine')
    expect(error).toContain('- NUXT_PUBLIC_CONVEX_URL: your-deployment.convex.cloud is not')
    expect(error).toContain('- NUXT_PUBLIC_CONVEX_SITE_URL: this is the `.convex.cloud` address')
    expect(error).toContain('- BCN_AUTH_PROXY_IP_SECRET: it must contain 32 to 1024 bytes')
    expect(error).toContain('- BCN_AUTH_TRUSTED_CLIENT_IP_HEADER: auth.trustedClientIpHeader must')
    expect(error).not.toMatch(/short-secret|deploy-key-secret/u)
  })

  it('needs NUXT_PUBLIC_CONVEX_SITE_URL only when a custom Convex domain hides it', async () => {
    const settings = { NUXT_PUBLIC_CONVEX_SITE_URL: undefined, CONVEX_SITE_URL: undefined }
    expect((await deploy(settings)).status).toBe(0)

    const custom = await deploy({
      ...settings,
      NUXT_PUBLIC_CONVEX_URL: 'https://convex.example.com',
    })
    expect(custom.error).toContain('- NUXT_PUBLIC_CONVEX_SITE_URL: missing')
  })

  it('asks an application without auth only for the Convex URL', async () => {
    const { error, status } = await deploy(
      {
        SITE_URL: undefined,
        BCN_AUTH_PROXY_IP_SECRET: undefined,
        BCN_AUTH_TRUSTED_CLIENT_IP_HEADER: undefined,
      },
      { 'nuxt.config.ts': 'export default defineNuxtConfig({})' },
    )
    expect(error).toBe('')
    expect(status).toBe(0)
  })

  it('reads nuxt.config like `nuxt build`: with .env and NODE_ENV=production', async () => {
    const files = {
      'nuxt.config.ts': `export default defineNuxtConfig({
        convex: {
          auth: {
            origin: process.env.NODE_ENV === 'production' ? 'https://app.example.com' : 'http://localhost:3000',
            trustedClientIpHeader: 'x-real-ip',
          },
        },
      })`,
      '.env': `NUXT_PUBLIC_CONVEX_URL=https://happy-otter-123.convex.cloud
CONVEX_DEPLOY_KEY=prod:other-otter-456|other-secret
BCN_AUTH_PROXY_IP_SECRET=${PROXY_SECRET}`,
    }
    const { error, started } = await deploy({ NUXT_PUBLIC_CONVEX_URL: undefined }, files)
    expect(error).toBe('')
    expect(started?.env.CONVEX_DEPLOY_KEY).toBe(KEY)

    // The deployed server does not read .env.
    const noSecret = await deploy({ BCN_AUTH_PROXY_IP_SECRET: undefined }, files)
    expect(noSecret.error).toContain('- BCN_AUTH_PROXY_IP_SECRET: missing')
  })

  it.each([
    `runtimeConfig: { public: { convex: { url: 'https://happy-otter-123.convex.cloud' } } }`,
    `modules: [['@lupinum/better-convex-nuxt', { url: 'https://happy-otter-123.convex.cloud' }]]`,
  ])('accepts a Convex URL that nuxt.config sets in another place: %s', async (config) => {
    const { error } = await deploy(
      { NUXT_PUBLIC_CONVEX_URL: undefined, NUXT_PUBLIC_CONVEX_SITE_URL: undefined },
      { 'nuxt.config.ts': `export default defineNuxtConfig({ ${config} })` },
    )
    expect(error).toBe('')
  })

  it('deploys nothing in a Vercel preview build that wrote a production key to .env.local', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined)
    const { error, started, status } = await deploy(
      { VERCEL_ENV: 'preview', CONVEX_DEPLOY_KEY: undefined },
      { '.env.local': `CONVEX_DEPLOY_KEY=${KEY}` },
    )
    expect(error).toBe('')
    expect(status).toBe(0)
    expect(started).toBeUndefined()
  })

  it('merges inline module options with `convex` like Nuxt does', async () => {
    const { error } = await deploy(
      {},
      {
        'nuxt.config.ts': `export default defineNuxtConfig({
          modules: [['@lupinum/better-convex-nuxt', { auth: { origin: undefined, trustedClientIpHeader: 'x-real-ip' } }]],
          convex: { auth: { origin: 'https://app.example.com' } },
        })`,
      },
    )
    expect(error).toBe('')
  })

  it('keeps an empty URL of runtimeConfig, like the deployed application', async () => {
    const settings = { NUXT_PUBLIC_CONVEX_URL: undefined, NUXT_PUBLIC_CONVEX_SITE_URL: undefined }
    const config = (key: 'url' | 'siteUrl', value: string) => ({
      'nuxt.config.ts': `export default defineNuxtConfig({
        convex: { url: 'https://happy-otter-123.convex.cloud', ${key === 'siteUrl' ? `siteUrl: '${value}'` : ''} },
        runtimeConfig: { public: { convex: { ${key}: '' } } },
      })`,
    })

    const noUrl = await deploy(settings, config('url', ''))
    expect(noUrl.started).toBeUndefined()
    expect(noUrl.error).toContain('- NUXT_PUBLIC_CONVEX_URL: missing')

    // An empty site URL is derived from the deployment URL, not taken from the module option.
    const derived = await deploy(settings, config('siteUrl', 'http://localhost:3211'))
    expect(derived.error).toBe('')
  })

  it('keeps an empty URL of the environment, like the deployed application', async () => {
    const { error, started } = await deploy(
      { NUXT_PUBLIC_CONVEX_URL: '' },
      {
        'nuxt.config.ts': `export default defineNuxtConfig({
          convex: { url: 'https://happy-otter-123.convex.cloud' },
        })`,
      },
    )
    expect(started).toBeUndefined()
    expect(error).toContain('- NUXT_PUBLIC_CONVEX_URL: missing')
  })

  // The build comes after the deploy, so its own check would be too late.
  it.each([
    ['url', "url: 'http://backend.example.com'"],
    ['siteUrl', "url: 'https://happy-otter-123.convex.cloud', siteUrl: 'http://site.example.com'"],
  ])(
    'refuses a convex.%s that stops the build, also with a correct environment',
    async (name, options) => {
      const { error, started } = await deploy(
        {},
        { 'nuxt.config.ts': `export default defineNuxtConfig({ convex: { ${options} } })` },
      )
      expect(started).toBeUndefined()
      expect(error).toContain(`- convex.${name} in nuxt.config: `)
    },
  )

  it.each(['production', 'preview'])(
    'refuses --cmd, which a preview build would skip: %s',
    async (environment) => {
      const { error, started } = await deploy({ VERCEL_ENV: environment }, {}, [
        'deploy',
        '--cmd',
        'nuxt build',
      ])
      expect(started).toBeUndefined()
      expect(error).toContain('--cmd is not supported without .env.local')
    },
  )

  it('tells a self-hosted project to use .env.local', async () => {
    const { error, started } = await deploy({
      CONVEX_DEPLOY_KEY: undefined,
      CONVEX_SELF_HOSTED_URL: 'https://convex.example.com',
      CONVEX_SELF_HOSTED_ADMIN_KEY: 'admin-secret',
    })
    expect(started).toBeUndefined()
    expect(error).toContain('To deploy to a self-hosted backend, write CONVEX_SELF_HOSTED_URL')
    expect(error).not.toContain('admin-secret')
  })

  it('names the other settings when nuxt.config stops on its own check', async () => {
    const { error, started } = await deploy(
      { NUXT_PUBLIC_CONVEX_URL: undefined },
      { 'nuxt.config.ts': "throw new Error('APP_SETTING is required')" },
    )
    expect(started).toBeUndefined()
    expect(error).toContain('- nuxt.config: it could not be loaded: APP_SETTING is required')
    expect(error).toContain('- NUXT_PUBLIC_CONVEX_URL: missing')
  })

  it.each(['preview', 'development', undefined])(
    'deploys nothing in a Vercel build for VERCEL_ENV=%s, and lets the build go on',
    async (environment) => {
      const log = vi.spyOn(console, 'log').mockImplementation(() => undefined)
      const { started, status } = await deploy({ VERCEL_ENV: environment })

      expect(status).toBe(0)
      expect(started).toBeUndefined()
      expect(log).toHaveBeenCalledWith(
        expect.stringContaining(`VERCEL_ENV is ${environment ?? 'not set'}`),
      )
    },
  )
})
