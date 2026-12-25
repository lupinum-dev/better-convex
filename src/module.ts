import { existsSync } from 'node:fs'

import {
  defineNuxtModule,
  addPlugin,
  createResolver,
  addTemplate,
  addTypeTemplate,
  addImports,
  addServerHandler,
  addServerImports,
  addNitroPlugin,
  addRouteMiddleware,
  resolvePath,
  useLogger,
} from '@nuxt/kit'
import type { Nuxt } from '@nuxt/schema'
import { defu } from 'defu'

import { registerConvexAliases } from './module-aliases'
import {
  authAutoImports,
  composableAutoImports,
  serverAutoImports,
  type ModuleImportRegistration,
} from './module-api-surface'
import { authCachedRoutesWarning, findAuthCachedRoutePatterns } from './module-route-rules'
import {
  getClientActivationTemplateContents,
  getClientActivationTypeTemplateContents,
  getMissingConvexApiTemplateContents,
  getRouteRulesTypeTemplateContents,
  getTypeAugmentationTemplateContents,
} from './module-templates'
import {
  normalizeConvexAuthConfig,
  isConvexAuthEnabled,
  loopbackProductionOriginWarning,
  omitTrustedClientIpHeader,
  type ConvexAuthOptions,
} from './runtime/utils/auth-config'
import {
  normalizeConvexClientConnect,
  type ConvexClientConnect,
} from './runtime/utils/client-connect'
import { CONVEX_MODULE_DEFAULTS } from './runtime/utils/config-defaults'
import {
  getSiteUrlResolutionHint,
  MISSING_CONVEX_URL_MESSAGE,
  resolveConvexSiteUrl,
} from './runtime/utils/convex-config'
import type { LogLevel } from './runtime/utils/logger'
import { normalizeConvexKeepAlive } from './runtime/utils/runtime-config-normalize'
import { normalizeConvexDeploymentUrl, normalizeConvexSiteUrl } from './runtime/utils/site-url'
import {
  normalizeConvexClientConfig,
  normalizeConvexServerConfig,
} from './runtime/utils/transport-config'

// The root default export is the module; stable public types are
// re-exported here. Do not export the raw `ConvexPublicRuntimeConfig` —
// consumers read `useConvexConfig()`. Each exported name has exactly one
// meaning across the Nuxt and Vue packages: types shared with the Vue package
// are re-exported from it unchanged, and Nuxt-only shapes carry a Nuxt name.
export type { ConvexAuthOptions } from './runtime/utils/auth-config'
export type { ConvexAuthMode, ConvexAuthStatus } from './runtime/utils/auth-status'
export type {
  ConvexCallError,
  ConvexCallErrorCode,
  ConvexCallOutcome,
  ConvexFormError,
  ConvexUploadPhase,
} from './runtime/errors'
export type { ConvexUser } from './runtime/utils/types'
export type { ConvexClientConnect, UseConvexActivationReturn } from './runtime/utils/client-connect'
export type {
  ConvexCallStatus,
  ConvexClientHandle,
  ConvexFormErrorKind,
  ConvexFormErrorMapping,
  ConvexFormIssue,
  ConvexFormSubmitResult,
  ConvexQueryArgs,
  ConvexQueryBlockedBy,
  OptimisticUpdate,
  PaginatedQueryArgs,
  PaginatedQueryItem,
  UseConvexActionReturn,
  UseConvexConnectionStateReturn,
  UseConvexFormReturn,
  UseConvexMutationOptions,
  UseConvexMutationReturn,
  UseConvexPaginatedQueryState,
  UseConvexQueryParameters,
  UseConvexQueryState,
} from '@lupinum/better-convex-vue'
export type { ConvexRuntimeConfig } from './runtime/utils/runtime-config'
export type { UseConvexAuthReturn } from './runtime/utils/auth-contract'
export type {
  AgentConsentError,
  AgentConsentRequest,
  AgentConsentStatus,
  UseAgentConsentOptions,
  UseAgentConsentReturn,
} from './runtime/composables/useAgentConsent'
export type {
  ConvexFileUploadResult,
  UploadComplete,
  UploadCompleteContext,
  UploadProgressInfo,
  UploadUrlMutation,
  UseConvexFileUploadOptions,
  UseConvexFileUploadReturn,
} from './runtime/composables/useConvexFileUpload'
export type {
  ConvexOperation,
  ConvexOperationUploadOptions,
} from './runtime/composables/useConvexOperation'
// The Nuxt query options extend the Vue ones with the SSR policy (`server`,
// `lazy`), so they are exported under their own `UseNuxt*` names.
export type {
  ConvexPaginatedQuery,
  UseNuxtConvexPaginatedQueryOptions,
} from './runtime/composables/useConvexPaginatedQuery'
export type { ConvexQuery, UseNuxtConvexQueryOptions } from './runtime/composables/useConvexQuery'

const logger = useLogger('@lupinum/better-convex-nuxt')

function hasGeneratedConvexApi(aliasPath: string): boolean {
  return (
    existsSync(aliasPath) ||
    existsSync(`${aliasPath}.ts`) ||
    existsSync(`${aliasPath}.js`) ||
    existsSync(`${aliasPath}.d.ts`)
  )
}

function resolveModuleImports(
  resolver: ReturnType<typeof createResolver>,
  imports: readonly ModuleImportRegistration[],
): ModuleImportRegistration[] {
  return imports.map((entry) => ({
    name: entry.name,
    from: resolver.resolve(entry.from),
  }))
}

/** The one convention filename searched in the host application's `srcDir`. */
const AUTH_CLIENT_CONVENTION_FILENAME = 'convex-auth.ts'

/** Auth-only generated declarations, relative to the Nuxt build directory. */
const AUTH_CLIENT_TYPES_FILENAME = 'types/better-convex-auth-client.d.ts'
const PAGE_META_TYPES_FILENAME = 'types/better-convex-page-meta.d.ts'
const ROUTE_RULES_TYPES_FILENAME = 'types/better-convex-route-rules.d.ts'
const CLIENT_ACTIVATION_TYPES_FILENAME = 'types/better-convex-client-activation.d.ts'

/**
 * Resolve the single auth-client definition module ("Module option").
 *
 * Resolution order is exact:
 *   1. explicit `auth.client` — resolved with Nuxt Kit `resolvePath` using the
 *      host `rootDir` as `cwd` and the host `alias` table, and required to exist
 *      (configuration errors include the original specifier);
 *   2. `<srcDir>/convex-auth.ts` — the one convention filename, searched only in
 *      the host application's `srcDir` (layers/reusable modules always provide an
 *      already-resolved absolute path via explicit `auth.client`, so they are
 *      never convention-scanned);
 *   3. the built-in empty definition shipped with the module.
 */
async function resolveAuthClientDefinitionPath(
  authOptions: ConvexAuthOptions,
  nuxt: Nuxt,
  resolver: ReturnType<typeof createResolver>,
): Promise<string> {
  const explicit = typeof authOptions.client === 'string' ? authOptions.client.trim() : ''
  if (explicit) {
    const resolved = await resolvePath(explicit, {
      cwd: nuxt.options.rootDir,
      alias: nuxt.options.alias,
    })
    if (!existsSync(resolved)) {
      throw new Error(
        `[better-convex-nuxt] auth.client "${explicit}" could not be resolved to an existing file ` +
          `(resolved to "${resolved}"). Provide a path or alias to a module that default-exports a ` +
          `defineConvexAuthClient(...) definition.`,
      )
    }
    return resolved
  }

  const conventionPath = resolver.resolve(nuxt.options.srcDir, AUTH_CLIENT_CONVENTION_FILENAME)
  if (existsSync(conventionPath)) {
    return conventionPath
  }

  return resolver.resolve('./runtime/auth-client/empty-definition')
}

/**
 * Better Convex Nuxt module options.
 *
 * Omitted auth produces a Convex-only build. An object explicitly installs
 * authentication; `false` removes auth inherited from a Nuxt layer.
 */
export interface ModuleOptions {
  /** Convex deployment URL (WebSocket) - e.g., https://your-app.convex.cloud */
  url?: string
  /**
   * Convex site URL (HTTP Actions) - e.g., https://your-app.convex.site.
   * If not provided, automatically derived from `url`.
   */
  siteUrl?: string
  /**
   * Authentication installation. An object opts in; omission is off. `false`
   * is the explicit Nuxt-layer tombstone for inherited auth configuration.
   */
  auth?: false | ConvexAuthOptions
  /**
   * Enable module logging.
   * - false: No logs (production default)
   * - 'info': Simple logs for everyday use
   * - 'debug': Detailed logs with timing for deep debugging
   * @default false
   */
  logging?: LogLevel
  /** Experimental: not covered by semver */
  experimental?: { keepAlive?: { ms: number; max: number } }
  /**
   * Options for the browser `ConvexClient`. They apply to every client the
   * module creates, including the anonymous client used by `auth: 'none'`.
   */
  client?: {
    /**
     * When the browser runtime starts. `'eager'` starts the Convex client (and
     * the Better Auth client in auth builds) with the app. `'on-demand'` loads
     * neither and opens no WebSocket until `useConvexActivation().activate()`
     * runs or the route middleware reaches a page that needs authentication.
     * Build-time only. @default 'eager'
     */
    connect?: ConvexClientConnect
    /** Log Convex client debug output. @default false */
    verbose?: boolean
    /** Allow a self-hosted deployment URL that does not look like `*.convex.cloud`. @default false */
    skipConvexDeploymentUrlCheck?: boolean
    /** Prompt before the page unloads while mutations are pending. @default false */
    unsavedChangesWarning?: boolean
  }
  /** Bounds for Convex HTTP calls made during SSR and by `serverConvex`. */
  server?: {
    /** Largest accepted Convex HTTP response body, in bytes. @default 1048576 */
    maxResponseBytes?: number
    /**
     * Deadline for one Convex HTTP query, in milliseconds. Mutations (15 s) and
     * actions (60 s) keep their own deadlines. @default 8000
     */
    queryTimeoutMs?: number
  }
}

export default defineNuxtModule<ModuleOptions>({
  meta: {
    name: '@lupinum/better-convex-nuxt',
    configKey: 'convex',
    compatibility: {
      // Where the code runs, wider on purpose than the peer range (4.6.4, D82): Nuxt disables a module
      // outside this range with only a warning, so an app on 4.6.2 would lose Convex and its auth.
      nuxt: '^4.6.0 || ^5.0.0-0',
      // Our runtime is written against `nuxt/server` and web Request/Response, so Nuxt 5 must not
      // run it through its Nitro v2 compatibility layer. Nuxt 4.6 types this field and ignores it.
      server: 'nuxt',
    },
  },
  defaults: {
    url: process.env.NUXT_PUBLIC_CONVEX_URL || process.env.CONVEX_URL,
    siteUrl: process.env.NUXT_PUBLIC_CONVEX_SITE_URL || process.env.CONVEX_SITE_URL,
    // Auth is intentionally omitted: an ordinary Convex application has no
    // Better Auth build graph unless it opts in with an auth object.
    logging: CONVEX_MODULE_DEFAULTS.logging,
  },
  async setup(options, nuxt) {
    const resolver = createResolver(import.meta.url)
    const generatedConvexApiAlias = resolver.resolve(nuxt.options.rootDir, 'convex/_generated/api')
    const missingConvexApiTemplate = addTemplate({
      filename: '@lupinum/better-convex-nuxt/convex-api-missing.ts',
      write: true,
      getContents: getMissingConvexApiTemplateContents,
    })
    const convexApiAlias = hasGeneratedConvexApi(generatedConvexApiAlias)
      ? generatedConvexApiAlias
      : missingConvexApiTemplate.dst

    const resolvedUrl = options.url ? normalizeConvexDeploymentUrl(options.url) : undefined

    const siteUrlResolution = resolveConvexSiteUrl({
      url: resolvedUrl,
      siteUrl: options.siteUrl,
    })
    const resolvedSiteUrl = siteUrlResolution.siteUrl

    if (resolvedSiteUrl) normalizeConvexSiteUrl(resolvedSiteUrl)

    // Single build-time auth resolution: one discriminated value drives every
    // plugin/handler/middleware registration decision (architecture invariant).
    const typesOnly = Boolean(nuxt.options._prepare)
    const normalizedAuthConfig = normalizeConvexAuthConfig(options.auth, { typesOnly })
    if (typesOnly && options.auth && !options.auth.origin) {
      logger.warn(
        'auth.origin is missing. Types are generated, but `nuxt dev` and `nuxt build` need it: set SITE_URL in the environment or pass the public origin.',
      )
    }
    const isAuthEnabled = isConvexAuthEnabled(normalizedAuthConfig)
    if (isConvexAuthEnabled(normalizedAuthConfig)) {
      // `nuxi prepare` and `nuxt typecheck` build nothing that serves visitors.
      const loopbackWarning = loopbackProductionOriginWarning(
        normalizedAuthConfig,
        nuxt.options.dev || nuxt.options._prepare,
      )
      if (loopbackWarning) logger.warn(loopbackWarning)
    }

    if (isAuthEnabled && !resolvedSiteUrl) {
      logger.warn(
        `Authentication is enabled but no usable siteUrl was resolved. ${getSiteUrlResolutionHint(resolvedUrl)}`,
      )
    }

    // Validate transport options at build time so a typo fails `nuxi build`
    // rather than the first request. Runtime normalization repeats the checks
    // for deploy-time `NUXT_PUBLIC_CONVEX_*` overrides.
    const { connect: connectOption, ...clientOptions } = options.client ?? {}
    const connect = normalizeConvexClientConnect(connectOption)
    const clientConfig = normalizeConvexClientConfig(clientOptions)
    const serverConfig = normalizeConvexServerConfig(options.server)
    const keepAlive = normalizeConvexKeepAlive(options.experimental?.keepAlive)

    // Public runtime config. Normalized auth build policy is materialized
    // internally; build-only client selection never enters runtime config.
    const convexConfig = {
      ...defu(nuxt.options.runtimeConfig.public.convex as Record<string, unknown> | undefined, {
        url: resolvedUrl || '',
        // Only an explicit site URL is stored. Without one, the runtime derives it
        // from the effective deployment URL, so a deploy-time URL override also
        // moves the auth target.
        siteUrl: siteUrlResolution.source === 'explicit' ? resolvedSiteUrl : '',
        logging: options.logging ?? CONVEX_MODULE_DEFAULTS.logging,
        client: { ...clientConfig },
        server: { ...serverConfig },
        // Nuxt serializes an unset key as "", so write keepAlive only when it is set.
        experimental: keepAlive ? { keepAlive } : {},
      }),
      // Auth is build policy, not a deploy-time/public runtime override. The
      // trusted client IP header is server-only: the browser never needs it and
      // the page payload must not tell an attacker which header to forge.
      auth: isConvexAuthEnabled(normalizedAuthConfig)
        ? omitTrustedClientIpHeader(normalizedAuthConfig)
        : normalizedAuthConfig,
    }
    nuxt.options.runtimeConfig.public.convex = convexConfig as never
    if (isConvexAuthEnabled(normalizedAuthConfig)) {
      nuxt.options.runtimeConfig.convex = {
        ...(nuxt.options.runtimeConfig.convex as Record<string, unknown> | undefined),
        trustedClientIpHeader: normalizedAuthConfig.trustedClientIpHeader,
      } as never
    }
    // A deploy can still supply NUXT_PUBLIC_CONVEX_URL at runtime, so warn, not fail.
    if (!convexConfig.url) logger.warn(MISSING_CONVEX_URL_MESSAGE)
    registerConvexAliases({
      nuxt,
      resolver,
      convexApiAlias,
      convexDataModelAlias: resolver.resolve(nuxt.options.rootDir, 'convex/_generated/dataModel'),
    })
    // Nuxt 4.6, still in 4.6.4 (nuxt/nuxt#36309 with nitropack 2.13.4), inlines `convex/browser` into the
    // server build with a broken import path, so SSR pages that load Convex answer 500. Remove
    // this when the lowest supported Nuxt bundles `convex` correctly without it. It must be a
    // string: Nitro reads only string entries into `externals.inline`. Side effect: in dev the
    // browser loads convex unbundled (Vite leaves transpiled packages out of `optimizeDeps`).
    if (!nuxt.options.build.transpile.includes('convex'))
      nuxt.options.build.transpile.push('convex')
    // In dev, Vite pre-bundles the Vue package for the client plugin but serves the `/internal`
    // entry that the composables import as a plain file. Each copy has its own injection key, so
    // every composable failed with "plugin is not installed". Serving the package unbundled keeps
    // one copy; its own dependencies (`convex`, `vue`, `ohash`) are ESM or already transpiled.
    // Typed here because Nuxt 5 types these resolved options as always set, and Nuxt 4 does not.
    const app: { vite?: { optimizeDeps?: { include?: string[]; exclude?: string[] } } } =
      nuxt.options
    const optimizeDeps = ((app.vite ??= {}).optimizeDeps ??= {})
    optimizeDeps.exclude ??= []
    if (!optimizeDeps.exclude.includes('@lupinum/better-convex-vue'))
      optimizeDeps.exclude.push('@lupinum/better-convex-vue')
    // An app's own include would pre-bundle the package again.
    optimizeDeps.include = optimizeDeps.include?.filter((id) => id !== '@lupinum/better-convex-vue')

    // Exactly one browser-runtime entry exists. The auth-disabled entry has no
    // Better Auth imports; the auth-enabled entry constructs the same Vue-owned
    // runtime with the first-party provider adapter. An eager build installs it
    // as a client plugin; an on-demand build loads it only on activation.
    const browserRuntimePath = resolver.resolve(
      isAuthEnabled ? './runtime/plugin.auth.client' : './runtime/plugin.client',
    )
    if (connect === 'eager') addPlugin({ src: browserRuntimePath, mode: 'client' })
    const clientActivationTemplate = addTemplate({
      filename: '@lupinum/better-convex-nuxt/client-activation.mjs',
      write: true,
      getContents: () => getClientActivationTemplateContents(connect),
    })
    nuxt.options.alias['#convex/client-activation'] = clientActivationTemplate.dst
    nuxt.options.alias['#convex/browser-runtime'] = browserRuntimePath
    // One declaration for both modes, so code type-checks the same in each.
    addTypeTemplate({
      filename: CLIENT_ACTIVATION_TYPES_FILENAME,
      getContents: getClientActivationTypeTemplateContents,
    })

    // Universal ConvexCallError payload plugin. Registered on both
    // server and client with a negative order so the reviver is installed before
    // Nuxt parses the SSR payload. The framework-free `/errors` entry stays
    // unaware of Nuxt; this Nuxt-aware plugin bridges the two.
    addPlugin({
      src: resolver.resolve('./runtime/plugins/convex-call-error-payload'),
      mode: 'all',
      order: -50,
    })

    // 2. Auth-enabled-only plugins. When auth is disabled the module adds NO
    //    Better Auth client, engine, proxy handler, or middleware to the build
    //    graph (architecture invariant).
    if (isAuthEnabled) {
      // Typed auth-client definition plumbing. Resolve the single
      // definition module, expose it to the auth-enabled client plugin through
      // the `#convex/auth-client` virtual module, and generate the consumer type
      // registry so `useConvexAuth().client` is typed to the resolved plugins.
      //
      // `options.auth` is an object here (isAuthEnabled ⇒ `auth !== false`); the
      // build-only `auth.client` path is resolved for templates only and never
      // reaches `runtimeConfig` (it was excluded from `convexConfig` above).
      const authClientDefinitionPath = await resolveAuthClientDefinitionPath(
        options.auth as ConvexAuthOptions,
        nuxt,
        resolver,
      )

      // Re-export the resolved definition. Aliased as `#convex/auth-client`
      // (the module's established namespace), NOT `#build/*`: Nuxt's built-in
      // `#build` prefix resolves independently of this template destination.
      const authClientTemplate = addTemplate({
        filename: '@lupinum/better-convex-nuxt/better-auth/client.mjs',
        write: true,
        getContents: () => `export { default } from ${JSON.stringify(authClientDefinitionPath)}\n`,
      })
      // Nuxt writes every `nuxt.options.alias` entry into the generated tsconfig `paths`, so the
      // auth-enabled client plugin's import also typechecks in consumer projects.
      nuxt.options.alias['#convex/auth-client'] = authClientTemplate.dst

      // Register a declaration that augments the auth-client registry with the
      // resolved definition's type ("Generated type registry"). The
      // augmentation targets `@lupinum/better-convex-nuxt/better-auth/client` — the module where
      // `ConvexAuthClientRegistry` and `InferRegisteredConvexAuthClient` are
      // declared — so the inference reads the merged registry (covered by the
      // packed auth-client typing fixture). `addTypeTemplate` registers the
      // reference for us.
      addTypeTemplate({
        filename: AUTH_CLIENT_TYPES_FILENAME,
        getContents: () =>
          [
            `import type definition from ${JSON.stringify(authClientDefinitionPath)}`,
            ``,
            `declare module '@lupinum/better-convex-nuxt/better-auth/client' {`,
            `  interface ConvexAuthClientRegistry {`,
            `    definition: typeof definition`,
            `  }`,
            `}`,
            ``,
          ].join('\n'),
      })

      // Auth-enabled-only server plugin resolves SSR identity.
      addPlugin({
        src: resolver.resolve('./runtime/plugin.server'),
        mode: 'server',
      })
      // Copies the `convex: { ssrAuth }` route rule onto each request.
      addNitroPlugin(resolver.resolve('./runtime/server/plugins/ssr-auth-route'))
      addTypeTemplate(
        {
          filename: ROUTE_RULES_TYPES_FILENAME,
          getContents: () =>
            getRouteRulesTypeTemplateContents(resolver.resolve('./runtime/utils/ssr-auth')),
        },
        { nuxt: true, nitro: true, node: true },
      )

      addRouteMiddleware({
        name: 'convex-auth',
        path: resolver.resolve('./runtime/middleware/convex-auth.global'),
        global: true,
      })

      // Auth proxy. `/api/auth/**` also answers the bare `/api/auth` path: rou3 (Nitro 3) matches
      // it, and kit >=4.6.1 registers the base route itself on nitropack 2.
      addServerHandler({
        route: '/api/auth/jwks',
        handler: resolver.resolve('./runtime/server/api/auth/jwks'),
      })
      addServerHandler({
        route: '/api/auth/**',
        handler: resolver.resolve('./runtime/server/api/auth/[...]'),
      })
      addServerHandler({
        route: '/.well-known/oauth-authorization-server/api/auth',
        handler: resolver.resolve('./runtime/server/api/auth/authorization-server-metadata'),
      })

      // Auth-only page metadata. A no-auth build does not advertise a policy it
      // cannot execute. `addTypeTemplate` references the declaration from
      // `.nuxt/nuxt.d.ts`, so `definePageMeta({ convexAuth })` is type-checked.
      addTypeTemplate({
        filename: PAGE_META_TYPES_FILENAME,
        getContents: () =>
          getTypeAugmentationTemplateContents(
            resolver.resolve('./runtime/utils/auth-route-protection'),
          ),
      })
      addImports(resolveModuleImports(resolver, authAutoImports))
    }

    // 3. Core composables are available in every build. Auth APIs are
    // registered only in the auth-enabled block above.
    addImports(resolveModuleImports(resolver, composableAutoImports))

    // 4. Auto-import server utilities.
    addServerImports(resolveModuleImports(resolver, serverAutoImports))

    // 5. Nuxt DevTools integration (dev mode only).
    if (nuxt.options.dev) {
      setupDevTools(nuxt, resolver)
    }

    // 6. Warn about route rules that cache signed-in SSR pages (no runtime enforcement).
    if (isConvexAuthEnabled(normalizedAuthConfig)) {
      const cachedPatterns = findAuthCachedRoutePatterns(
        [nuxt.options.routeRules, nuxt.options.nitro?.routeRules],
        normalizedAuthConfig.ssr,
      )
      if (cachedPatterns.length > 0) logger.warn(authCachedRoutesWarning(cachedPatterns))
    }
  },
})

/**
 * Setup Nuxt DevTools integration. Only called in dev mode.
 */
function setupDevTools(nuxt: Nuxt, resolver: ReturnType<typeof createResolver>): void {
  const devtoolsOutputPath = resolver.resolve('./runtime/devtools/ui/dist')
  nuxt.options.runtimeConfig.convexDevtoolsPath = devtoolsOutputPath

  ;(
    nuxt as Nuxt & {
      hook: (
        name: 'devtools:customTabs',
        cb: (tabs: Array<Record<string, unknown>>) => void,
      ) => void
    }
  ).hook('devtools:customTabs', (tabs) => {
    tabs.push({
      name: 'convex',
      title: 'Convex',
      icon: '/__convex_devtools__/convex-logo.svg',
      category: 'app',
      view: {
        type: 'iframe',
        src: '/__convex_devtools__',
        persistent: true,
      },
    })
  })

  addServerHandler({
    route: '/__convex_devtools__/**',
    handler: resolver.resolve('./runtime/devtools/server'),
  })

  logger.info('Nuxt DevTools integration enabled')
}
