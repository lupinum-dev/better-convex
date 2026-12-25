import { isExactLoopbackHost, normalizeAuthOrigin } from '../shared/auth-origin'
import { requireProxyIpSecret } from '../shared/client-ip'
import { normalizeTrustedClientIpHeader } from '../utils/auth-config'
import { resolveConvexSiteUrl } from '../utils/convex-config'
import { normalizeConvexDeploymentUrl, normalizeConvexSiteUrl } from '../utils/site-url'

interface ConvexNuxtOptions {
  url?: string
  siteUrl?: string
  auth?: false | { origin?: string; trustedClientIpHeader?: string }
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** Why this origin cannot serve visitors, or undefined when it can. */
function publicOriginProblem(
  value: string,
  name: 'auth.origin' | 'convex.url' | 'convex.siteUrl',
): string | undefined {
  try {
    const origin = normalizeAuthOrigin(value, name)
    if (isExactLoopbackHost(new URL(origin).hostname)) {
      return `${origin} is an address of this machine. Use the public HTTPS origin.`
    }
  } catch (error) {
    return `${message(error)}.`
  }
}

/** Like `publicOriginProblem`, and a Convex-hosted address must belong to `deployment`. */
function convexOriginProblem(
  value: string,
  name: 'convex.url' | 'convex.siteUrl',
  deployment: string | undefined,
): string | undefined {
  const problem = publicOriginProblem(value, name)
  if (problem) return problem
  const { hostname } = new URL(value)
  const [suffix, otherSuffix] =
    name === 'convex.url' ? ['.convex.cloud', '.convex.site'] : ['.convex.site', '.convex.cloud']
  if (hostname.endsWith(otherSuffix)) {
    return `this is the \`${otherSuffix}\` address. Use the \`${suffix}\` address.`
  }
  if (deployment && hostname.endsWith(suffix) && hostname.split('.')[0] !== deployment) {
    return `${hostname} is not the deployment of CONVEX_DEPLOY_KEY (${deployment}).`
  }
}

/**
 * Everything the Nuxt application misses to run in production, one line per setting. The values
 * come from `nuxt.config`, because an application can write them there instead of in the
 * environment. No check here prints a secret; an error that `nuxt.config` throws is printed as it is.
 */
export async function findProductionSettingProblems(
  cwd: string,
  environment: Readonly<Record<string, string | undefined>>,
  deployment: string | undefined,
): Promise<string[]> {
  const problems: string[] = []
  const report = (setting: string, problem: string | undefined) => {
    if (problem) problems.push(`${setting}: ${problem}`)
  }

  // The deployed server reads this one itself, so a value in .env does not count.
  const proxySecret = environment.BCN_AUTH_PROXY_IP_SECRET
  let options: ConvexNuxtOptions = {}
  let runtimeOptions: Pick<ConvexNuxtOptions, 'url' | 'siteUrl'> = {}
  const nodeEnvironment = process.env.NODE_ENV
  try {
    const [{ loadNuxtConfig }, { defu }] = await Promise.all([import('@nuxt/kit'), import('defu')])
    // Like `nuxt build`: with NODE_ENV=production, and with .env added to process.env.
    process.env.NODE_ENV = 'production'
    const config = await loadNuxtConfig({ cwd, envName: 'production' })
    const inline = config.modules?.find(
      (entry) => Array.isArray(entry) && entry[0] === '@lupinum/better-convex-nuxt',
    ) as [string, ConvexNuxtOptions?] | undefined
    // Like Nuxt: inline options over `convex`, merged deeply, and undefined overrides nothing.
    options = defu(
      inline?.[1] ?? {},
      (config as { convex?: ConvexNuxtOptions }).convex ?? {},
    ) as ConvexNuxtOptions
    runtimeOptions = (config.runtimeConfig?.public?.convex ?? {}) as typeof runtimeOptions
  } catch (error) {
    report('nuxt.config', `it could not be loaded: ${message(error)}`)
  } finally {
    if (nodeEnvironment === undefined) delete process.env.NODE_ENV
    else process.env.NODE_ENV = nodeEnvironment
  }

  // The module checks its own options in the build, also when the environment replaces them.
  for (const [name, value, normalize] of [
    ['url', options.url, normalizeConvexDeploymentUrl],
    ['siteUrl', options.siteUrl, normalizeConvexSiteUrl],
  ] as const) {
    if (!value) continue
    try {
      normalize(value)
    } catch (error) {
      report(`convex.${name} in nuxt.config`, `${message(error)}.`)
    }
  }

  // The order in which the deployed application reads them. An empty string in the environment
  // or in runtimeConfig wins over what follows it, so only `??` may follow these two.
  const url =
    environment.NUXT_PUBLIC_CONVEX_URL ??
    runtimeOptions.url ??
    (options.url || environment.CONVEX_URL)
  const siteUrl =
    environment.NUXT_PUBLIC_CONVEX_SITE_URL ??
    runtimeOptions.siteUrl ??
    (options.siteUrl || environment.CONVEX_SITE_URL)
  report(
    'NUXT_PUBLIC_CONVEX_URL',
    url ? convexOriginProblem(url, 'convex.url', deployment) : 'missing.',
  )
  if (siteUrl) {
    report(
      'NUXT_PUBLIC_CONVEX_SITE_URL',
      convexOriginProblem(siteUrl, 'convex.siteUrl', deployment),
    )
  }

  if (!options.auth) return problems

  if (url && resolveConvexSiteUrl({ url, siteUrl }).source === 'invalid-derived') {
    report('NUXT_PUBLIC_CONVEX_SITE_URL', 'missing. A custom Convex domain needs it.')
  }
  const { origin, trustedClientIpHeader } = options.auth
  report(
    'SITE_URL',
    origin
      ? publicOriginProblem(origin, 'auth.origin')
      : 'missing. `convex.auth.origin` in nuxt.config has no value.',
  )
  try {
    if (!normalizeTrustedClientIpHeader(trustedClientIpHeader)) {
      report(
        'BCN_AUTH_TRUSTED_CLIENT_IP_HEADER',
        'missing. `convex.auth.trustedClientIpHeader` in nuxt.config has no value.',
      )
    }
  } catch (error) {
    report('BCN_AUTH_TRUSTED_CLIENT_IP_HEADER', `${message(error)}.`)
  }
  if (!proxySecret) {
    report('BCN_AUTH_PROXY_IP_SECRET', 'missing. Use the same value as in the Convex deployment.')
  } else {
    try {
      requireProxyIpSecret(proxySecret)
    } catch {
      report('BCN_AUTH_PROXY_IP_SECRET', 'it must contain 32 to 1024 bytes.')
    }
  }
  return problems
}
