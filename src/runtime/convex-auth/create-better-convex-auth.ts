import type { GenericEndpointContext } from '@better-auth/core'
import { oauthProvider as createOAuthProvider } from '@better-auth/oauth-provider'
import type {
  Auth,
  AuthContext,
  BetterAuthOptions,
  BetterAuthPlugin,
  InferAPI,
  User,
} from 'better-auth'
import { APIError, betterAuth } from 'better-auth'
import {
  anonymous,
  emailOTP,
  organization,
  twoFactor,
  type AnonymousOptions,
  type EmailOTPOptions,
  type OrganizationEndpoints,
  type OrganizationOptions,
  type TeamEndpoints,
  type TwoFactorOptions,
} from 'better-auth/plugins'
import type {
  GenericActionCtx,
  GenericDataModel,
  HttpRouter,
  PublicHttpAction,
} from 'convex/server'
import { ConvexError } from 'convex/values'

import { createAuthJwtPlugin } from './auth-jwt'
import { isWritableAuthCtx, type AuthCtx, type WritableAuthCtx } from './context'
import { createAuthComponent, type BetterConvexSessionHttpHandler } from './create-auth-component'
import { devOutbox, isLoopbackSiteUrl } from './dev-outbox'
import {
  AUTH_EMAIL_DELIVERY_FAILED,
  authConfigFailure,
  logAuthEmailFailure,
  logOidcFailure,
  sanitizeAuthCause,
  type AuthConfigSubCode,
} from './diagnostics'
import { createEmailCodeAddressLimitPlugin } from './email-code-limit'
import {
  createGuestSignInLimitPlugin,
  GUEST_SIGN_IN_LIMIT_BOUNDS,
  GUEST_SIGN_IN_LIMIT_DEFAULT,
  type GuestSignInLimit,
} from './guest-sign-in-limit'
import {
  assertVerifiedUnlessPasswordSignUp,
  createIdentityGuardsPlugin,
  createRevokeEarlierSessionsHooks,
} from './identity-guards'
import { requireMcpPrincipal, type BetterConvexMcpPrincipal } from './mcp-principal'
import {
  canonicalAuthIssuer,
  resolveMcpProfile,
  resolveMcpResource,
  type BetterConvexMcpOptions,
  type ResolvedMcpProfile,
} from './mcp-profile'
import { createOAuthConnections, type BetterConvexOAuthConnections } from './oauth-connections'
import { createOAuthOperator, type BetterConvexOAuthOperator } from './oauth-operator'
import {
  createBetterAuthMcpAccessVerifier,
  type BetterAuthMcpAccessVerifierOptions,
  type BetterConvexMcpAccessVerifier,
} from './oauth-resource'
import type { PinnedOAuthProviderProfile } from './oauth-security'
import {
  OIDC_PROVIDER_ID,
  resolveOidcConfig,
  type BetterConvexOidcAccessToken,
  type BetterConvexOidcClaims,
  type BetterConvexOidcOptions,
  type ResolvedOidcConfig,
} from './oidc-options'
import { createOidcPlugin, readOidcGrantCheck, type OidcRuntime } from './oidc-plugin'
import { isOwnedOidcProvider } from './oidc-provider'
import type { OidcRefreshOutcome } from './oidc-upstream'
import { normalizeAuthOrigin, requireAuthOrigin } from './origin'
import { convexAuth, LIBRARY_RATE_LIMIT_RULES } from './plugin'
import { getConvexAuthProvider } from './provider'
import { createConvexAuthRateLimitStorage } from './rate-limit-storage'
import type {
  AuthAdapterComponentApi,
  AuthComponentTriggers,
  AuthFunctions,
  BetterConvexAuthUser,
  CreateAuth,
} from './types'
import { parseVersionedSecrets } from './versioned-secrets'

export { MAX_SESSION_CLAIMS_BYTES } from './plugin'

type BetterAuthEmailAndPasswordOptions = NonNullable<BetterAuthOptions['emailAndPassword']>
type EmailVerificationOptions = NonNullable<BetterAuthOptions['emailVerification']>
type BetterAuthSessionOptions = NonNullable<BetterAuthOptions['session']>
type SocialProviders = NonNullable<BetterAuthOptions['socialProviders']>

type BetterConvexUserCreateDecision =
  | { readonly allowed: false }
  | {
      readonly allowed: true
      readonly user?: {
        /** Only the same address in other letter case; it is stored in lower case. */
        readonly email?: string
        readonly id?: string
      }
    }

// Better Auth assigns the user id after this hook, so the pending user has none.
type BetterConvexPendingUser = Readonly<
  Pick<User, 'email' | 'emailVerified' | 'image' | 'name'> & {
    /**
     * `true` for a guest that `experimental.anonymous` creates. A guest has a
     * generated address that nobody proved. Always `false` without that option.
     */
    isAnonymous: boolean
  }
>

const reviewedPasswordOptionKeys = [
  'disableSignUp',
  'maxPasswordLength',
  'onExistingUserSignUp',
  'onPasswordReset',
  'requireEmailVerification',
  'resetPasswordTokenExpiresIn',
  'revokeSessionsOnPasswordReset',
] as const

const reviewedEmailVerificationOptionKeys = [
  'afterEmailVerification',
  'autoSignInAfterVerification',
  'beforeEmailVerification',
  'expiresIn',
  'sendOnSignIn',
  'sendOnSignUp',
] as const

type ReviewedEmailAndPasswordOptions = Partial<
  Pick<BetterAuthEmailAndPasswordOptions, (typeof reviewedPasswordOptionKeys)[number]>
> & {
  /**
   * Offer link-based password reset (`/request-password-reset`,
   * `/reset-password`). Off by default; requires the `email` hook, which then
   * receives `reset-password` messages.
   */
  readonly passwordReset?: boolean
}

type ReviewedEmailVerificationOptions = Partial<
  Pick<EmailVerificationOptions, (typeof reviewedEmailVerificationOptionKeys)[number]>
>

type ReviewedAnonymousOptions = Pick<
  AnonymousOptions,
  | 'onLinkAccount'
  | 'emailDomainName'
  | 'disableDeleteAnonymousUser'
  | 'generateName'
  | 'generateRandomEmail'
> & {
  /**
   * New guests per verified client address: a bucket of `max` that refills
   * one every `window / max` seconds (not a fixed window). Default
   * `{ window: 3600, max: 10 }`: 10, refilled one every 6 minutes. Better
   * Auth's own 3 sign-ins per 10 seconds still apply on top. `window` is 60 to
   * 86,400 seconds, `max` is 1 to 1,000.
   */
  readonly rateLimit?: GuestSignInLimit
}

const reviewedEmailOtpOptionKeys = [
  'allowedAttempts',
  'disableSignUp',
  'expiresIn',
  'generateOTP',
  'otpLength',
  'overrideDefaultEmailVerification',
  'rateLimit',
  'resendStrategy',
  'sendVerificationOnSignUp',
  'storeOTP',
] as const

/**
 * `changeEmail` is not offered: it marks the new address verified without the
 * `beforeUserCreate` gate and leaves other sessions alive. `storeOTP` defaults
 * to `'hashed'`, so a read of the component tables does not reveal a live code.
 */
type ReviewedEmailOTPOptions = Pick<
  EmailOTPOptions,
  (typeof reviewedEmailOtpOptionKeys)[number]
> & {
  readonly sendVerificationOTP?: never
  readonly changeEmail?: never
}

type ReviewedTwoFactorOptions = Omit<TwoFactorOptions, 'otpOptions'> & {
  readonly otpOptions?: Omit<NonNullable<TwoFactorOptions['otpOptions']>, 'sendOTP'> & {
    readonly sendOTP?: never
  }
}

type ReviewedOrganizationOptions<Options extends OrganizationOptions = OrganizationOptions> =
  Options & { readonly sendInvitationEmail?: never }

const SECONDS_PER_MINUTE = 60
const SECONDS_PER_HOUR = 60 * SECONDS_PER_MINUTE
const SECONDS_PER_DAY = 24 * SECONDS_PER_HOUR

/** Reviewed session lifetime bounds, in seconds. */
export const SESSION_POLICY_BOUNDS = Object.freeze({
  expiresIn: Object.freeze({ min: SECONDS_PER_HOUR, max: 30 * SECONDS_PER_DAY }),
  updateAge: Object.freeze({ min: 5 * SECONDS_PER_MINUTE }),
  cookieCacheMaxAge: Object.freeze({ min: 1, max: 5 * SECONDS_PER_MINUTE }),
})

const COOKIE_CACHE_STRATEGIES = ['compact', 'jwt', 'jwe'] as const
/** Better Auth's own default cookie cache lifetime, in seconds. */
const BETTER_AUTH_DEFAULT_COOKIE_CACHE_MAX_AGE = 5 * SECONDS_PER_MINUTE

const DEFAULT_SESSION_EXPIRES_IN = 7 * SECONDS_PER_DAY
const DEFAULT_SESSION_UPDATE_AGE = SECONDS_PER_DAY

/**
 * Bounded session policy. Lifetimes are seconds:
 * `1h <= expiresIn <= 30d` (default 7d), `5m <= updateAge <= expiresIn` (default 1d).
 *
 * `cookieCache` lets Better Auth endpoints trust a signed session cookie
 * instead of the database for at most `maxAge` seconds (`1..300`, default
 * 300), so a revoked session can still pass them that long. Stateless cache
 * refresh is not supported. Convex tokens always re-read the database.
 */
export interface BetterConvexSessionPolicy {
  readonly expiresIn?: number
  readonly updateAge?: number
  readonly cookieCache?: {
    readonly enabled?: boolean
    readonly maxAge?: number
    readonly strategy?: (typeof COOKIE_CACHE_STRATEGIES)[number]
  }
}

/**
 * Account policy. Everything except `trustedProviders` is owned by the factory:
 * different-email linking, implicit linking, and unlinking the last account stay
 * disabled. `trustedProviders` admits only configured social provider names.
 */
export interface BetterConvexAccountPolicy {
  readonly accountLinking?: {
    readonly trustedProviders?: readonly string[]
  }
}

/** A user as it appears in a transactional email message. */
export interface BetterConvexAuthEmailUser {
  readonly id: string
  readonly email: string
  readonly name: string
}

/**
 * Every transactional email the reviewed capabilities emit. `to` is always the
 * recipient address; the other fields depend on `type`.
 */
export type BetterConvexAuthEmail =
  | {
      readonly type: 'verify-email'
      readonly to: string
      readonly url: string
      readonly token: string
      readonly user: BetterConvexAuthEmailUser
    }
  | {
      readonly type: 'reset-password'
      readonly to: string
      readonly url: string
      readonly token: string
      readonly user: BetterConvexAuthEmailUser
    }
  | {
      readonly type: 'email-otp'
      readonly to: string
      readonly otp: string
      readonly purpose: 'sign-in' | 'email-verification' | 'forget-password' | 'change-email'
    }
  | {
      readonly type: 'two-factor-otp'
      readonly to: string
      readonly otp: string
      readonly user: BetterConvexAuthEmailUser
    }
  | {
      readonly type: 'organization-invitation'
      readonly to: string
      readonly invitationId: string
      readonly role: string
      readonly organization: {
        readonly id: string
        readonly name: string
        readonly slug: string
      }
      readonly inviter: BetterConvexAuthEmailUser
    }
  | {
      /** Sent instead of deleting at once, when the `email` option is set and `deleteUser` is enabled. */
      readonly type: 'delete-account'
      readonly to: string
      readonly url: string
      readonly token: string
      readonly user: BetterConvexAuthEmailUser
    }

export type BetterConvexAuthEmailType = BetterConvexAuthEmail['type']

/**
 * Deliver one auth email. `ctx` is always a mutation or action context: the
 * library fails with `AUTH_EMAIL_REQUIRES_WRITABLE_CONTEXT` before calling this
 * from a query. The library awaits the returned promise, but Better Auth runs
 * every email send as a background task: a rejection does NOT fail the auth
 * request (the caller still sees success, which also avoids account
 * enumeration). The library logs `AUTH_EMAIL_DELIVERY_FAILED` with the message
 * type and a sanitized cause, never the message or the raw error.
 */
export type BetterConvexAuthEmailSender<DataModel extends GenericDataModel = GenericDataModel> = (
  ctx: WritableAuthCtx<DataModel>,
  message: BetterConvexAuthEmail,
) => Promise<void>

type SessionClaimsDefinition = NonNullable<
  Parameters<typeof convexAuth>[0]['sessionJwt']['definePayload']
>

/**
 * Let signed-in people delete their own account. Off unless `enabled` is true.
 *
 * Without the `email` option, a person needs a fresh session (or their
 * password) to delete. With it, the library emails a `delete-account` link
 * and deletes when the person opens it. The app's data is erased by the user
 * projection (`erase` in `createUserProjectionTriggers`), which runs when the
 * auth user is deleted.
 */
export interface BetterConvexDeleteUserOptions<DataModel extends GenericDataModel> {
  readonly enabled: boolean
  /**
   * Runs before the account is deleted. Throw to refuse, for example when the
   * person is the last owner of a team. A `ConvexError` or `APIError` message
   * reaches the person; any other error is logged and shown as a generic refusal.
   */
  readonly beforeDelete?: (
    ctx: AuthCtx<DataModel>,
    user: BetterConvexAuthEmailUser,
  ) => void | Promise<void>
}

/** `triggers` run only through `authFunctions`, so handlers without it are a type error. */
type TriggerOptions<DataModel extends GenericDataModel> =
  | {
      /** Usually `internal.auth`: the module that exports `auth.triggerFunctions()`. */
      readonly authFunctions: AuthFunctions
      readonly triggers: AuthComponentTriggers<DataModel>
    }
  | {
      readonly authFunctions?: AuthFunctions
      readonly triggers?: Record<string, never>
    }

export type CreateBetterConvexAuthOptions<DataModel extends GenericDataModel> =
  BaseAuthOptions<DataModel> & TriggerOptions<DataModel>

interface BaseAuthOptions<DataModel extends GenericDataModel> {
  readonly appName?: string
  readonly deleteUser?: BetterConvexDeleteUserOptions<DataModel>
  /** Experimental: not covered by semver. Requires a local auth component with anonymous(). */
  readonly experimental?: {
    readonly anonymous?: true | ReviewedAnonymousOptions
  }
  readonly account?: BetterConvexAccountPolicy
  readonly beforeUserCreate?: (input: {
    readonly ctx: AuthCtx<DataModel>
    readonly user: BetterConvexPendingUser
  }) => BetterConvexUserCreateDecision | Promise<BetterConvexUserCreateDecision>
  /** The one delivery hook for every auth email. See {@link BetterConvexAuthEmail}. */
  readonly email?: BetterConvexAuthEmailSender<DataModel>
  /**
   * Email and password sign-in. Off unless you pass an object: leaving it out
   * (or `false`) keeps it off, so an app that signs in by email code or social
   * login has no password door. When on, `requireEmailVerification` defaults to
   * `true` (set `false` to allow sign-in before the address is proven) and
   * `revokeSessionsOnPasswordReset` defaults to `true`.
   */
  readonly emailAndPassword?: false | ReviewedEmailAndPasswordOptions
  readonly emailVerification?: ReviewedEmailVerificationOptions
  readonly emailOTP?: false | ReviewedEmailOTPOptions
  readonly organization?: false | ReviewedOrganizationOptions
  readonly twoFactor?: false | ReviewedTwoFactorOptions
  /**
   * OAuth for MCP hosts. `oauth.mcp` configures the OAuth provider with the
   * reviewed MCP profile; it replaces a hand-written `oauthProvider`.
   */
  readonly oauth?: { readonly mcp: BetterConvexMcpOptions }
  readonly oauthProvider?:
    | PinnedOAuthProviderProfile
    | ((
        ctx: AuthCtx<DataModel>,
      ) => PinnedOAuthProviderProfile | Promise<PinnedOAuthProviderProfile>)
  readonly session?: BetterConvexSessionPolicy
  /**
   * More public site origins that this deployment serves besides `SITE_URL`,
   * for one Convex deployment behind several Nuxt applications. Each Nuxt
   * application signs its `auth.origin` with `BCN_AUTH_PROXY_IP_SECRET`; a
   * request from a listed origin gets Better Auth with that origin as base URL
   * and trusted origin, so cookies, email links and redirects stay on the site.
   * A function is called per request with the HTTP action context, so the list
   * can live in the database. Not supported with `oauth` or `oauthProvider`,
   * whose issuer is always `SITE_URL`.
   */
  readonly siteOrigins?:
    | readonly string[]
    | ((ctx: AuthCtx<DataModel>) => readonly string[] | Promise<readonly string[]>)
  readonly socialProviders?: SocialProviders | (() => SocialProviders)
  /**
   * Sign-in through your company's OpenID Connect provider (Keycloak, or any compliant IdP).
   * Pass a function to read environment variables when Convex calls it, not when the module loads.
   * A user who signs in through it, or links it, then signs in only through it.
   */
  readonly oidc?: BetterConvexOidcOptions<DataModel> | (() => BetterConvexOidcOptions<DataModel>)
  /**
   * Add claims to the Convex session token. By default the token carries only
   * the library claims (`sub`, `sid`, `token_use` and the registered JWT
   * claims); profile fields such as `name`, `email`, `emailVerified` or
   * `image` are opt-in here. Prefer `auth.getUser(ctx)` in Convex functions:
   * claims are a snapshot from token issue time. Library claims cannot be
   * overridden, and the serialized claims are bounded.
   */
  readonly defineSessionClaims?: SessionClaimsDefinition
}

export interface BetterConvexAuth<
  DataModel extends GenericDataModel,
  AuthInstance extends BetterConvexAuthInstance = BetterConvexAuthInstance,
> {
  /** Construct the request-scoped Better Auth instance. */
  readonly createAuth: CreateAuth<DataModel, AuthInstance>
  /** Mount the hardened `/api/auth/*` routes on the Convex HTTP router. */
  readonly registerRoutes: (http: HttpRouter) => void
  /**
   * Wrap an application HTTP action that must act as the caller's Better Auth
   * session. It gets the same hardening as the `/api/auth/*` routes (signed
   * client IP, public-origin rewrite, Better Auth rate limiting) plus a
   * same-origin check for unsafe methods and the library's session admission.
   * Denials answer `401 UNAUTHENTICATED` or `403 FORBIDDEN`.
   */
  readonly sessionHttpAction: (
    handler: BetterConvexSessionHttpHandler<DataModel, AuthInstance>,
  ) => PublicHttpAction
  readonly triggerFunctions: () => ReturnType<
    ReturnType<typeof createAuthComponent<DataModel>>['triggerFunctions']
  >
  readonly jwksOperatorFunctions: () => ReturnType<
    ReturnType<typeof createAuthComponent<DataModel>>['jwksOperatorFunctions']
  >
  readonly oauthOperator: BetterConvexOAuthOperator<DataModel>
  /**
   * The live Better Auth user for the calling Convex session, or `null`.
   * Performs exactly one component query; revoked, expired, superseded
   * (security-generation), and non-session tokens resolve to `null`.
   */
  readonly getUser: (ctx: AuthCtx<DataModel>) => Promise<BetterConvexAuthUser | null>
  /**
   * Like {@link BetterConvexAuth.getUser}, but throws
   * `ConvexError({ code: 'UNAUTHENTICATED', message: 'Authentication required' })`.
   */
  readonly requireUser: (ctx: AuthCtx<DataModel>) => Promise<BetterConvexAuthUser>
  /**
   * A Better Auth instance plus headers that act as the caller's admitted
   * session, for server-side `auth.api` calls from a mutation or action.
   */
  readonly getAuth: (
    ctx: WritableAuthCtx<DataModel>,
  ) => Promise<{ readonly auth: AuthInstance; readonly headers: Headers }>
  /**
   * Delete another user from a Convex function: an admin removal, an erasure
   * request, a guest cleanup. This is Better Auth's own user deletion, the one
   * its `/delete-user` route runs: the user's sessions stop working at once,
   * and the sessions, linked accounts and auth user are deleted with the app's
   * `onDelete` triggers, so a user projection erases the app user. Sessions
   * after the first 64 are deleted later, without `onDelete` triggers. A user
   * that does not exist is not an error.
   *
   * It checks no permission. Call it from an internal function, after your
   * own check of who may delete whom; never pass a user ID from the browser
   * without that check. It works without `deleteUser.enabled` and does not run
   * `deleteUser.beforeDelete`, the fresh-session check or the `delete-account`
   * email. In a mutation it is one transaction; in an action each step is its
   * own transaction, and calling it again finishes a deletion that stopped.
   */
  readonly deleteUser: (ctx: WritableAuthCtx<DataModel>, userId: string) => Promise<void>
  /**
   * The access verifier for `handleMcpRequest`: keys from the component, the
   * strict token checks, and one live grant query per token. With `oauth.mcp`,
   * scopes and the resource default to the profile.
   */
  readonly createMcpAccessVerifier: (
    ctx: AuthCtx<DataModel>,
    options?: Partial<BetterAuthMcpAccessVerifierOptions>,
  ) => BetterConvexMcpAccessVerifier
  /**
   * The MCP door's OAuth settings for one request, from the `oauth.mcp` profile: the resource,
   * the issuer, the profile's scopes and this verifier. Pass `auth` to `createMcpServer` from
   * `@lupinum/better-convex-agents/mcp`, or spread the result into the `handleMcpRequest`
   * options. Throws `AUTH_OAUTH_MCP_PROFILE_REQUIRED` without `oauth.mcp`.
   */
  readonly mcpAuthorization: (ctx: AuthCtx<DataModel>) => BetterConvexMcpAuthorization
  /**
   * Re-validate an MCP principal in the calling function's transaction (one
   * component query) and check `scope`. Throws `ConvexError` with code
   * `MCP_ACCESS_DENIED` or `MCP_INSUFFICIENT_SCOPE`.
   */
  readonly requireMcpPrincipal: (
    ctx: AuthCtx<DataModel>,
    principal: BetterConvexMcpPrincipal,
    options?: {
      readonly scope?: string
      /** Skip only the access token's expiry, for work a person approved later; the grant must be live. */
      readonly allowExpiredToken?: boolean
    },
  ) => Promise<{
    readonly user: BetterConvexAuthUser
    readonly principal: BetterConvexMcpPrincipal
  }>
  /** List and revoke a user's OAuth grants. The app passes the authenticated user's id. */
  readonly oauthConnections: BetterConvexOAuthConnections<DataModel>
  /**
   * Action only. A current access token from the `oidc` provider for the calling user, for calls
   * to your own services. The token has more than 60 seconds left; the helper refreshes it
   * otherwise. Never return it to the browser, log it, or pass it to a scheduled function.
   *
   * Throws `ConvexError` with `data.code`:
   * - `UNAUTHENTICATED`: no live session.
   * - `OIDC_ACCOUNT_REQUIRED`: the user has no `oidc` account.
   * - `OIDC_SIGN_IN_REQUIRED`: the IdP grant ended or no refresh token is stored.
   * - `OIDC_UNAVAILABLE`: the IdP did not answer in time, or the stored tokens cannot be used.
   *
   * Throws `TypeError` (a programming error) with message:
   * - `AUTH_OIDC_ACCESS_TOKEN_REQUIRES_ACTION`: called from a query or mutation.
   * - `AUTH_OIDC_NOT_CONFIGURED`: the factory has no `oidc` option.
   */
  readonly getOidcAccessToken: (
    ctx: GenericActionCtx<DataModel>,
  ) => Promise<BetterConvexOidcAccessToken>
}

/** What `auth.mcpAuthorization(ctx)` returns: the `resource` and `authorization` options of the MCP door. */
export interface BetterConvexMcpAuthorization {
  readonly resource: URL
  readonly authorization: {
    readonly mode: 'oauth'
    readonly issuer: string
    readonly verifier: BetterConvexMcpAccessVerifier
    /** The protected resource's name in its metadata: `appName`. */
    readonly resourceName?: string
    readonly scopesSupported: readonly string[]
  }
}

/** The stable Better Auth capabilities used at the Convex transport boundary. */
export interface BetterConvexAuthInstance {
  readonly $context: Promise<unknown>
  readonly api: Auth['api']
  readonly handler: (request: Request) => Promise<Response>
}

/** Server APIs available when the reviewed organization capability is enabled. */
export interface BetterConvexOrganizationAuthInstance<
  Options extends OrganizationOptions = OrganizationOptions,
> extends BetterConvexAuthInstance {
  readonly api: BetterConvexAuthInstance['api'] &
    InferAPI<OrganizationEndpoints<Options>> &
    (Options extends { readonly teams: { readonly enabled: true } }
      ? InferAPI<TeamEndpoints<Options>>
      : object)
}

type ReviewedTeamOrganizationOptions = OrganizationOptions & {
  readonly roles: Record<string, NonNullable<NonNullable<OrganizationOptions['roles']>[string]>>
  readonly teams: { readonly enabled: true }
}

/** Stable server APIs for the reviewed organization profile with teams enabled. */
export type BetterConvexTeamOrganizationAuthInstance =
  BetterConvexOrganizationAuthInstance<ReviewedTeamOrganizationOptions>

const OWNED_TOP_LEVEL_OPTIONS = [
  'plugins',
  'database',
  'databaseHooks',
  'user',
  'advanced',
  'rateLimit',
  'baseURL',
  'basePath',
] as const

const REVIEWED_TOP_LEVEL_OPTIONS = new Set([
  'account',
  'appName',
  'authFunctions',
  'beforeUserCreate',
  'defineSessionClaims',
  'deleteUser',
  'email',
  'emailAndPassword',
  'emailOTP',
  'emailVerification',
  'experimental',
  'oauth',
  'oauthProvider',
  'oidc',
  'organization',
  'session',
  'siteOrigins',
  'socialProviders',
  'triggers',
  'twoFactor',
])

function configError(message: string): Error {
  return new Error(`[better-convex] createBetterConvexAuth ${message}`)
}

const OIDC_TRUSTED_PROVIDER_MESSAGE =
  'does not support "oidc" in "account.accountLinking.trustedProviders"; linking needs email_verified from the identity provider'

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function assertOnlyKeys(value: unknown, allowed: readonly string[], path: string): void {
  if (value === undefined || value === false) return
  if (!isPlainRecord(value)) throw configError(`expected "${path}" to be an object`)
  const admitted = new Set(allowed)
  for (const key of Object.keys(value)) {
    if (!admitted.has(key)) throw configError(`does not support "${path}.${key}"`)
  }
}

function rejectEmailCallback(value: unknown, key: string, path: string): void {
  if (isPlainRecord(value) && Object.hasOwn(value, key)) {
    throw configError(`owns "${path}.${key}"; deliver auth email through the "email" option`)
  }
}

function assertSessionSeconds(value: unknown, path: string, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > max) {
    throw configError(`requires "${path}" to be whole seconds between ${min} and ${max}`)
  }
  return value
}

function resolveCookieCache(cookieCache: BetterConvexSessionPolicy['cookieCache']) {
  if (cookieCache === undefined) return undefined
  if (!isPlainRecord(cookieCache)) {
    throw configError('expected "session.cookieCache" to be an object')
  }
  assertOnlyKeys(cookieCache, ['enabled', 'maxAge', 'strategy'], 'session.cookieCache')
  if (cookieCache.enabled !== undefined && typeof cookieCache.enabled !== 'boolean') {
    throw configError('expected "session.cookieCache.enabled" to be a boolean')
  }
  if (
    cookieCache.strategy !== undefined &&
    !(COOKIE_CACHE_STRATEGIES as readonly unknown[]).includes(cookieCache.strategy)
  ) {
    throw configError(
      `requires "session.cookieCache.strategy" to be one of ${COOKIE_CACHE_STRATEGIES.join(', ')}`,
    )
  }
  const maxAge =
    cookieCache.maxAge === undefined
      ? undefined
      : assertSessionSeconds(
          cookieCache.maxAge,
          'session.cookieCache.maxAge',
          SESSION_POLICY_BOUNDS.cookieCacheMaxAge.min,
          SESSION_POLICY_BOUNDS.cookieCacheMaxAge.max,
        )
  return Object.freeze({
    ...(cookieCache.enabled === undefined ? {} : { enabled: cookieCache.enabled }),
    ...(maxAge === undefined ? {} : { maxAge }),
    ...(cookieCache.strategy === undefined ? {} : { strategy: cookieCache.strategy }),
  })
}

function resolveSessionPolicy(session: BetterConvexSessionPolicy | undefined) {
  assertOnlyKeys(session, ['cookieCache', 'expiresIn', 'updateAge'], 'session')
  const expiresIn =
    session?.expiresIn === undefined
      ? DEFAULT_SESSION_EXPIRES_IN
      : assertSessionSeconds(
          session.expiresIn,
          'session.expiresIn',
          SESSION_POLICY_BOUNDS.expiresIn.min,
          SESSION_POLICY_BOUNDS.expiresIn.max,
        )
  const updateAge = assertSessionSeconds(
    session?.updateAge ?? Math.min(DEFAULT_SESSION_UPDATE_AGE, expiresIn),
    'session.updateAge',
    SESSION_POLICY_BOUNDS.updateAge.min,
    expiresIn,
  )
  return Object.freeze({
    ...(session?.cookieCache === undefined
      ? {}
      : { cookieCache: resolveCookieCache(session.cookieCache) }),
    expiresIn,
    updateAge,
  })
}

function assertTrustedProviderShape(account: BetterConvexAccountPolicy | undefined): void {
  assertOnlyKeys(account, ['accountLinking'], 'account')
  assertOnlyKeys(account?.accountLinking, ['trustedProviders'], 'account.accountLinking')
  const trusted = account?.accountLinking?.trustedProviders
  if (trusted === undefined) return
  if (
    !Array.isArray(trusted) ||
    trusted.some((name) => typeof name !== 'string' || name.length === 0) ||
    new Set(trusted).size !== trusted.length
  ) {
    throw configError(
      'requires "account.accountLinking.trustedProviders" to be unique provider names',
    )
  }
}

function resolveTrustedProviders(
  account: BetterConvexAccountPolicy | undefined,
  socialProviders: SocialProviders | undefined,
): string[] {
  const trusted = account?.accountLinking?.trustedProviders ?? []
  const configured = new Set(
    Object.entries(socialProviders ?? {})
      .filter(([, provider]) => provider !== undefined && provider !== null)
      .map(([name]) => name),
  )
  for (const name of trusted) {
    if (name === OIDC_PROVIDER_ID) throw configError(OIDC_TRUSTED_PROVIDER_MESSAGE)
    if (!configured.has(name)) {
      throw configError(
        `admits only configured social providers in "account.accountLinking.trustedProviders"; "${name}" is not configured`,
      )
    }
  }
  return [...trusted]
}

/**
 * Better Auth's `overrideUserInfoOnSignIn` rewrites a stored user from the
 * provider profile on every social sign-in. That would let a provider rebind
 * a user to an unverified email, and it re-sends `emailVerified: true` on each
 * sign-in, which ends the person's other sessions. It is not supported.
 */
function assertNoOverrideUserInfo(socialProviders: SocialProviders | undefined): void {
  for (const [name, provider] of Object.entries(socialProviders ?? {})) {
    if (isPlainRecord(provider) && provider.overrideUserInfoOnSignIn) {
      throw configError(
        `does not support "socialProviders.${name}.overrideUserInfoOnSignIn"; it would let the provider change the stored email of a signed-in user without proof`,
      )
    }
  }
}

/** The `oidc` provider id belongs to the `oidc` option. */
function assertNoSocialOidc(socialProviders: SocialProviders | undefined): void {
  if (socialProviders && Object.hasOwn(socialProviders, OIDC_PROVIDER_ID)) {
    throw configError('does not support "socialProviders.oidc"; use the "oidc" option')
  }
}

/**
 * With `oidc`: exactly one `oidc` provider, the one this factory built, and its grant check.
 * Without: none. Another plugin cannot add or replace it.
 */
function oidcProviderInvariantHolds(
  context: unknown,
  oidcConfig: ResolvedOidcConfig | undefined,
): boolean {
  const providers = isPlainRecord(context) ? context.socialProviders : undefined
  if (!Array.isArray(providers)) return false
  const named = providers.filter(
    (provider: unknown) => isPlainRecord(provider) && provider.id === OIDC_PROVIDER_ID,
  )
  if (oidcConfig === undefined) return named.length === 0
  // The Convex token mint and the MCP token endpoint skip the IdP check when it is missing.
  return (
    named.length === 1 &&
    isOwnedOidcProvider(named[0]) &&
    readOidcGrantCheck(context as object) !== undefined
  )
}

/** The Better Auth instance of each construction, with its OIDC runtime. */
const oidcRuntimes = new WeakMap<BetterConvexAuthInstance, OidcRuntime>()

/** Returns the validated static `oidc` option; a function form is validated at construction. */
function rejectUnsupportedOptions(options: object): ResolvedOidcConfig | undefined {
  for (const key of OWNED_TOP_LEVEL_OPTIONS) {
    if (Object.hasOwn(options, key)) {
      throw configError(`owns "${key}"; arbitrary Better Auth configuration is not supported`)
    }
  }
  for (const key of Object.keys(options)) {
    if (!REVIEWED_TOP_LEVEL_OPTIONS.has(key)) throw configError(`does not support "${key}"`)
  }
  const record = options as Record<string, unknown>
  if (record.experimental !== undefined) {
    assertOnlyKeys(record.experimental, ['anonymous'], 'experimental')
    if (!isPlainRecord(record.experimental))
      throw configError('expected "experimental" to be an object')
    const guest = record.experimental.anonymous
    // Anonymous links on sign-in before the two-factor hook withdraws its pending session.
    // It also has no link hook for the later /two-factor/ verification endpoints.
    if (guest !== undefined && record.twoFactor !== undefined && record.twoFactor !== false) {
      throw configError(
        'does not support "experimental.anonymous" together with "twoFactor"; anonymous linking cannot wait for two-factor verification',
      )
    }
    if (guest !== undefined && guest !== true) {
      if (!isPlainRecord(guest))
        throw configError('expected "experimental.anonymous" to be true or an object')
      assertOnlyKeys(
        guest,
        [
          'onLinkAccount',
          'emailDomainName',
          'disableDeleteAnonymousUser',
          'generateName',
          'generateRandomEmail',
          'rateLimit',
        ],
        'experimental.anonymous',
      )
      if (guest.rateLimit !== undefined) assertGuestSignInLimit(guest.rateLimit)
      for (const key of ['onLinkAccount', 'generateName', 'generateRandomEmail']) {
        if (guest[key] !== undefined && typeof guest[key] !== 'function')
          throw configError(`expected "experimental.anonymous.${key}" to be a function`)
      }
      if (
        guest.disableDeleteAnonymousUser !== undefined &&
        typeof guest.disableDeleteAnonymousUser !== 'boolean'
      )
        throw configError(
          'expected "experimental.anonymous.disableDeleteAnonymousUser" to be a boolean',
        )
      if (
        guest.emailDomainName !== undefined &&
        (typeof guest.emailDomainName !== 'string' ||
          !/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/iu.test(
            guest.emailDomainName,
          ))
      )
        throw configError('requires "experimental.anonymous.emailDomainName" to be an email domain')
    }
  }
  if (record.deleteUser !== undefined) {
    assertOnlyKeys(record.deleteUser, ['enabled', 'beforeDelete'], 'deleteUser')
    if (!isPlainRecord(record.deleteUser))
      throw configError('expected "deleteUser" to be an object')
    if (typeof record.deleteUser.enabled !== 'boolean') {
      throw configError('expected "deleteUser.enabled" to be a boolean')
    }
    if (
      record.deleteUser.beforeDelete !== undefined &&
      typeof record.deleteUser.beforeDelete !== 'function'
    ) {
      throw configError('expected "deleteUser.beforeDelete" to be a function')
    }
  }
  if (record.email !== undefined && typeof record.email !== 'function') {
    throw configError('expected "email" to be a function')
  }
  rejectEmailCallback(record.emailAndPassword, 'sendResetPassword', 'emailAndPassword')
  assertOnlyKeys(
    record.emailAndPassword,
    [...reviewedPasswordOptionKeys, 'passwordReset'],
    'emailAndPassword',
  )
  const passwordReset = isPlainRecord(record.emailAndPassword)
    ? record.emailAndPassword.passwordReset
    : undefined
  if (passwordReset !== undefined && typeof passwordReset !== 'boolean') {
    throw configError('expected "emailAndPassword.passwordReset" to be a boolean')
  }
  rejectEmailCallback(record.emailVerification, 'sendVerificationEmail', 'emailVerification')
  assertOnlyKeys(record.emailVerification, reviewedEmailVerificationOptionKeys, 'emailVerification')
  rejectEmailCallback(record.emailOTP, 'sendVerificationOTP', 'emailOTP')
  if (isPlainRecord(record.emailOTP) && Object.hasOwn(record.emailOTP, 'changeEmail')) {
    throw configError(
      'does not support "emailOTP.changeEmail"; it would verify a new address without your "beforeUserCreate" gate',
    )
  }
  assertOnlyKeys(
    record.emailOTP,
    [...reviewedEmailOtpOptionKeys, 'sendVerificationOTP'],
    'emailOTP',
  )
  rejectEmailCallback(record.organization, 'sendInvitationEmail', 'organization')
  rejectEmailCallback(
    isPlainRecord(record.twoFactor) ? record.twoFactor.otpOptions : undefined,
    'sendOTP',
    'twoFactor.otpOptions',
  )
  if (record.emailOTP !== undefined && record.emailOTP !== false) {
    if (!isPlainRecord(record.emailOTP)) throw configError('expected "emailOTP" to be an object')
  }
  if (record.oauth !== undefined) {
    assertOnlyKeys(record.oauth, ['mcp'], 'oauth')
    if (!isPlainRecord(record.oauth) || record.oauth.mcp === undefined) {
      throw configError('requires "oauth.mcp"')
    }
    if (record.oauthProvider !== undefined) {
      throw configError('accepts either "oauth.mcp" or "oauthProvider", not both')
    }
  }
  assertEmailHookPresent(record)
  if (record.twoFactor !== undefined && record.twoFactor !== false) {
    // Two-factor challenges only password sign-in. These doors mint a session with no challenge.
    const social = record.socialProviders
    const hasSocial =
      typeof social === 'function' || (isPlainRecord(social) && Object.keys(social).length > 0)
    if (
      (record.emailOTP !== undefined && record.emailOTP !== false) ||
      hasSocial ||
      record.oidc !== undefined
    ) {
      throw configError(
        'does not support "twoFactor" together with "emailOTP", "socialProviders" or "oidc"; those sign-ins skip the second factor, so remove one of them',
      )
    }
  }
  if (record.twoFactor !== undefined && record.twoFactor !== false) {
    const password = isPlainRecord(record.emailAndPassword) ? record.emailAndPassword : undefined
    const verification = isPlainRecord(record.emailVerification)
      ? record.emailVerification
      : undefined
    // The verification link signs the person in with no second factor.
    if (
      password?.requireEmailVerification === false &&
      verification?.autoSignInAfterVerification === true
    ) {
      throw configError(
        'does not support "twoFactor" together with "emailVerification.autoSignInAfterVerification" while "emailAndPassword.requireEmailVerification" is false; the verification link would sign in without the second factor',
      )
    }
  }
  assertTrustedProviderShape(record.account as BetterConvexAccountPolicy | undefined)
  // A lazy provider factory is re-validated for every auth construction.
  if (typeof record.socialProviders !== 'function') {
    assertNoSocialOidc(record.socialProviders as SocialProviders | undefined)
    assertNoOverrideUserInfo(record.socialProviders as SocialProviders | undefined)
    resolveTrustedProviders(
      record.account as BetterConvexAccountPolicy | undefined,
      record.socialProviders as SocialProviders,
    )
  }
  if (record.oidc === undefined || typeof record.oidc === 'function') return undefined
  return resolveOidcConfig(record.oidc)
}

/**
 * The dev outbox is for one local origin only. With `siteOrigins`, the app
 * serves other origins too, so a loopback `SITE_URL` no longer means local.
 */
function usesDevOutbox(record: { siteOrigins?: unknown }): boolean {
  return record.siteOrigins === undefined && isLoopbackSiteUrl(process.env.SITE_URL)
}

/**
 * A deployment that sends auth mail needs the `email` hook. Without it, the
 * code or link would never reach the person. On a loopback `SITE_URL` the dev
 * outbox logs the mail instead, so local work needs no provider. The check
 * runs only once `SITE_URL` is set; with it unset, sending fails at request
 * time with {@link missingEmailHook}.
 */
function assertEmailHookPresent(record: Record<string, unknown>): void {
  // An unset SITE_URL is allowed here: the first `convex dev` push happens before it is set.
  if (record.email !== undefined || !process.env.SITE_URL || usesDevOutbox(record)) return
  const password = isPlainRecord(record.emailAndPassword) ? record.emailAndPassword : undefined
  const sends =
    (record.emailOTP !== undefined && record.emailOTP !== false) ||
    (password !== undefined &&
      (password.requireEmailVerification !== false || password.passwordReset === true)) ||
    (record.organization !== undefined && record.organization !== false)
  if (sends) {
    throw configError(
      'sends email (email codes, password verification or reset, or organization invitations) but has no "email" option; add the "email" hook, or use a loopback SITE_URL for local development',
    )
  }
}

/**
 * Better Auth answers this 403 with its generic sign-up response, so the client
 * cannot tell a rejection from a success. A denial is a normal outcome; a hook
 * failure or an invalid identity is an application bug and is logged.
 */
function rejectUserCreation(failure?: {
  subCode: 'AUTH_USER_CREATE_HOOK_THREW' | 'AUTH_USER_CREATE_INVALID_IDENTITY'
  cause?: unknown
}): never {
  if (failure) {
    console.error('[better-convex] AUTH_USER_CREATE_REJECTED', {
      subCode: failure.subCode,
      ...(failure.cause === undefined ? {} : { cause: sanitizeAuthCause(failure.cause) }),
    })
  }
  throw new APIError('FORBIDDEN', { message: 'AUTH_USER_CREATE_REJECTED' })
}

function requiredIdentityValue(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.trim() === value
}

/** `oidc.onSignIn` bound to this auth construction's context. Sign-in runs in the auth HTTP action. */
function oidcSignInHook<DataModel extends GenericDataModel>(
  ctx: AuthCtx<DataModel>,
  config: ResolvedOidcConfig,
): ((userId: string, claims: object) => Promise<void>) | undefined {
  const callback = config.onSignIn
  if (!callback) return undefined
  return async (userId, claims) => {
    if ('db' in ctx || typeof ctx.runMutation !== 'function')
      throw new TypeError('AUTH_OIDC_SIGN_IN_REQUIRES_ACTION')
    await callback({
      ctx: ctx as unknown as GenericActionCtx<GenericDataModel>,
      userId,
      claims: claims as BetterConvexOidcClaims,
    })
  }
}

function assertGuestSignInLimit(value: unknown): void {
  if (!isPlainRecord(value)) {
    throw configError('expected "experimental.anonymous.rateLimit" to be { window, max }')
  }
  assertOnlyKeys(value, ['window', 'max'], 'experimental.anonymous.rateLimit')
  for (const key of ['window', 'max'] as const) {
    const { min, max } = GUEST_SIGN_IN_LIMIT_BOUNDS[key]
    const field = value[key]
    if (!Number.isSafeInteger(field) || (field as number) < min || (field as number) > max) {
      throw configError(
        `expected "experimental.anonymous.rateLimit.${key}" to be a whole number from ${min} to ${max}`,
      )
    }
  }
}

function createBeforeUserCreateHook<DataModel extends GenericDataModel>(
  ctx: AuthCtx<DataModel>,
  callback: NonNullable<CreateBetterConvexAuthOptions<DataModel>['beforeUserCreate']>,
) {
  return async (user: User & Record<string, unknown>) => {
    let decision: BetterConvexUserCreateDecision
    try {
      decision = await callback({
        ctx,
        user: Object.freeze({
          email: user.email,
          emailVerified: user.emailVerified,
          image: user.image,
          name: user.name,
          isAnonymous: user.isAnonymous === true,
        }),
      })
    } catch (error) {
      rejectUserCreation({ subCode: 'AUTH_USER_CREATE_HOOK_THREW', cause: error })
    }

    if (!decision || typeof decision !== 'object' || decision.allowed !== true) {
      rejectUserCreation()
    }

    const patch = decision.user
    if (patch === undefined) return
    if (
      !patch ||
      typeof patch !== 'object' ||
      (patch.id !== undefined && !requiredIdentityValue(patch.id)) ||
      (patch.email !== undefined && !requiredIdentityValue(patch.email)) ||
      // The address was proven (or typed) by the person; a hook may not swap in another one.
      (patch.email !== undefined && patch.email.toLowerCase() !== user.email.toLowerCase())
    ) {
      rejectUserCreation({ subCode: 'AUTH_USER_CREATE_INVALID_IDENTITY' })
    }

    return {
      data: {
        ...user,
        ...(patch.id === undefined ? {} : { id: patch.id }),
        ...(patch.email === undefined ? {} : { email: patch.email.toLowerCase() }),
      },
    }
  }
}

/** What a person may read when `beforeDelete` refuses: a message the app wrote, never an internal error. */
function refusalMessage(error: unknown): string | undefined {
  if (error instanceof APIError) return error.message || undefined
  const data = (error as { data?: unknown } | null)?.data
  if (typeof data === 'string') return data
  if (isPlainRecord(data) && typeof data.message === 'string') return data.message
  return undefined
}

function createBeforeDeleteHook<DataModel extends GenericDataModel>(
  ctx: AuthCtx<DataModel>,
  callback: NonNullable<BetterConvexDeleteUserOptions<DataModel>['beforeDelete']>,
) {
  return async (user: User & Record<string, unknown>): Promise<void> => {
    try {
      await callback(ctx, emailUser(user))
    } catch (error) {
      const message = refusalMessage(error)
      if (message === undefined) {
        console.error('[better-convex] AUTH_USER_DELETE_HOOK_THREW', {
          cause: sanitizeAuthCause(error),
        })
      }
      throw new APIError('FORBIDDEN', { message: message ?? 'AUTH_USER_DELETE_REFUSED' })
    }
  }
}

function emailUser(user: { id: string; email: string; name: string }): BetterConvexAuthEmailUser {
  return Object.freeze({ id: user.id, email: user.email, name: user.name })
}

function emailCredentials(message: BetterConvexAuthEmail): string[] {
  switch (message.type) {
    case 'verify-email':
    case 'reset-password':
      return [message.url, message.token]
    case 'email-otp':
    case 'two-factor-otp':
      return [message.otp]
    case 'organization-invitation':
      return [message.invitationId]
    case 'delete-account':
      return [message.url, message.token]
  }
}

/** Local development with an `email` hook: log the mail, then hand it to the hook. */
function withDevOutbox(appDeliver: (message: BetterConvexAuthEmail) => Promise<void>) {
  return async (message: BetterConvexAuthEmail): Promise<void> => {
    await devOutbox(message)
    await appDeliver(message)
  }
}

/** Delivery when there is no `email` hook and `SITE_URL` is not a loopback origin. */
async function missingEmailHook(message: BetterConvexAuthEmail): Promise<never> {
  throw new Error(
    `[better-convex] cannot send the "${message.type}" auth email: no "email" hook is set and SITE_URL is not a loopback origin. Add the "email" hook to createBetterConvexAuth, and set SITE_URL to the https origin of your site.`,
  )
}

function createEmailDelivery<DataModel extends GenericDataModel>(
  ctx: AuthCtx<DataModel>,
  sender: BetterConvexAuthEmailSender<DataModel>,
) {
  return async (message: BetterConvexAuthEmail): Promise<void> => {
    if (!isWritableAuthCtx(ctx)) throw new Error('AUTH_EMAIL_REQUIRES_WRITABLE_CONTEXT')
    // Awaited so the submission is part of the request, never fire-and-forget.
    // Better Auth logs a rejected email task verbatim. An application error
    // may echo its arguments (the reset URL, token, or code), so only a
    // sanitized cause is logged here and a static error, deliberately without
    // the raw cause, is handed to Better Auth.
    const failed = await Promise.resolve()
      .then(() => sender(ctx, Object.freeze(message)))
      .then(
        () => false,
        (error: unknown) => {
          logAuthEmailFailure(message.type, error, emailCredentials(message))
          return true
        },
      )
    if (failed) throw new Error(AUTH_EMAIL_DELIVERY_FAILED)
  }
}

function cookieCacheWithinBounds(cookieCache: BetterAuthSessionOptions['cookieCache']): boolean {
  if (cookieCache === undefined || cookieCache.enabled !== true) return true
  const maxAge = cookieCache.maxAge ?? BETTER_AUTH_DEFAULT_COOKIE_CACHE_MAX_AGE
  return (
    Number.isSafeInteger(maxAge) &&
    maxAge >= SESSION_POLICY_BOUNDS.cookieCacheMaxAge.min &&
    maxAge <= SESSION_POLICY_BOUNDS.cookieCacheMaxAge.max &&
    (cookieCache.refreshCache === undefined || cookieCache.refreshCache === false)
  )
}

/** Invariants that no option may relax, re-asserted on the final options. */
function assertOwnedInvariants(options: BetterAuthOptions, socialProviderNames: Set<string>): void {
  const disabled = new Set(options.disabledPaths ?? [])
  const linking = options.account?.accountLinking
  if (
    !['/token', '/get-access-token', '/refresh-token'].every((path) => disabled.has(path)) ||
    options.account?.encryptOAuthTokens !== true ||
    options.account.storeAccountCookie !== false ||
    linking?.allowDifferentEmails !== false ||
    linking.allowUnlinkingAll !== false ||
    linking.disableImplicitLinking !== true ||
    !Array.isArray(linking.trustedProviders) ||
    linking.trustedProviders.some((name) => !socialProviderNames.has(name)) ||
    (options.emailAndPassword?.enabled === true &&
      (options.emailAndPassword.autoSignIn !== false ||
        (options.emailAndPassword.minPasswordLength ?? 0) < 15)) ||
    typeof options.session?.expiresIn !== 'number' ||
    options.session.expiresIn < SESSION_POLICY_BOUNDS.expiresIn.min ||
    options.session.expiresIn > SESSION_POLICY_BOUNDS.expiresIn.max ||
    typeof options.session.updateAge !== 'number' ||
    options.session.updateAge < SESSION_POLICY_BOUNDS.updateAge.min ||
    options.session.updateAge > options.session.expiresIn ||
    !cookieCacheWithinBounds(options.session.cookieCache) ||
    // freshAge 0 would let a stale session delete the account.
    (options.user?.deleteUser?.enabled === true && options.session.freshAge === 0) ||
    options.verification?.disableCleanup !== true
  ) {
    throw new Error('AUTH_OWNED_INVARIANT_VIOLATED')
  }
}

/**
 * Normalize `siteOrigins` into a per-request set. A static list is checked
 * once here; a function's result is checked on every call.
 */
function resolveSiteOrigins<DataModel extends GenericDataModel>(
  options: CreateBetterConvexAuthOptions<DataModel>,
): ((ctx: AuthCtx<DataModel>) => Promise<ReadonlySet<string>>) | undefined {
  const { siteOrigins } = options
  if (siteOrigins === undefined) return undefined
  if (options.oauth !== undefined || options.oauthProvider !== undefined) {
    throw configError('does not support "siteOrigins" together with "oauth" or "oauthProvider"')
  }
  const normalize = (origins: unknown): ReadonlySet<string> => {
    if (!Array.isArray(origins)) throw configError('expected "siteOrigins" to be an array')
    return new Set(
      origins.map((origin) => {
        // Exact origins only: a pattern such as https://*.example.test is not a wildcard here.
        if (typeof origin === 'string' && origin.includes('*')) {
          throw configError('expected "siteOrigins" to list exact origins without "*"')
        }
        return normalizeAuthOrigin(origin as string, 'SITE_URL')
      }),
    )
  }
  if (typeof siteOrigins === 'function') {
    return async (ctx) => normalize(await siteOrigins(ctx))
  }
  const fixed = normalize(siteOrigins)
  return async () => fixed
}

/**
 * Create the reviewed Better Auth + Convex integration as one owned unit.
 * This is the only supported way to compose auth.
 *
 * Product authorization remains in application Convex functions. This factory
 * only establishes trustworthy identity, organization data, and OAuth access.
 */
export function createBetterConvexAuth<
  DataModel extends GenericDataModel,
  Api extends AuthAdapterComponentApi = AuthAdapterComponentApi,
>(
  component: Api,
  options: Omit<BaseAuthOptions<DataModel>, 'organization'> &
    TriggerOptions<DataModel> & {
      readonly organization: ReviewedOrganizationOptions<
        OrganizationOptions & { readonly teams: { readonly enabled: true } }
      >
    },
): BetterConvexAuth<DataModel, BetterConvexTeamOrganizationAuthInstance>
export function createBetterConvexAuth<
  DataModel extends GenericDataModel,
  Api extends AuthAdapterComponentApi = AuthAdapterComponentApi,
  Options extends OrganizationOptions = OrganizationOptions,
>(
  component: Api,
  options: Omit<BaseAuthOptions<DataModel>, 'organization'> &
    TriggerOptions<DataModel> & {
      readonly organization: ReviewedOrganizationOptions<Options>
    },
): BetterConvexAuth<DataModel, BetterConvexOrganizationAuthInstance<Options>>
export function createBetterConvexAuth<
  DataModel extends GenericDataModel,
  Api extends AuthAdapterComponentApi = AuthAdapterComponentApi,
>(component: Api, options?: CreateBetterConvexAuthOptions<DataModel>): BetterConvexAuth<DataModel>
export function createBetterConvexAuth<
  DataModel extends GenericDataModel,
  Api extends AuthAdapterComponentApi = AuthAdapterComponentApi,
>(
  component: Api,
  options: CreateBetterConvexAuthOptions<DataModel> = {},
): BetterConvexAuth<DataModel> {
  return createBetterConvexAuthOwned(component, options)
}

/**
 * Test-only package entry support.
 * @internal
 */
export function createBetterConvexAuthOwned<
  DataModel extends GenericDataModel,
  Api extends AuthAdapterComponentApi = AuthAdapterComponentApi,
>(
  component: Api,
  options: CreateBetterConvexAuthOptions<DataModel> = {},
  extraPlugins: readonly BetterAuthPlugin[] = [],
  assertExtraPluginsAllowed: () => void = () => {},
): BetterConvexAuth<DataModel> {
  const staticOidcConfig = rejectUnsupportedOptions(options)
  // Read once, when the app module loads: a loopback SITE_URL is local development.
  const localDevelopment = usesDevOutbox(options)
  const sessionPolicy = resolveSessionPolicy(options.session)
  const defineSessionClaims: SessionClaimsDefinition = async (input) => {
    const claims = await options.defineSessionClaims?.(input)
    return claims === undefined ? {} : claims
  }
  const authComponent = createAuthComponent<DataModel, Api>(component, {
    authFunctions: options.authFunctions,
    siteOrigins: resolveSiteOrigins(options),
    triggers: options.triggers,
  })

  const mcpProfile: ResolvedMcpProfile | undefined = options.oauth
    ? resolveMcpProfile(options.oauth.mcp)
    : undefined

  const resolveOAuthProfile = async (
    ctx: AuthCtx<DataModel>,
  ): Promise<PinnedOAuthProviderProfile | undefined> => {
    if (mcpProfile) return mcpProfile.provider
    try {
      return typeof options.oauthProvider === 'function'
        ? await options.oauthProvider(ctx)
        : options.oauthProvider
    } catch (error) {
      throw authConfigFailure('AUTH_CONFIG_OAUTH_PROFILE_FAILED', error)
    }
  }

  const createAuthWithProfile = async (
    ctx: AuthCtx<DataModel>,
    oauthProfile: PinnedOAuthProviderProfile | undefined,
    publicOrigin?: string,
  ): Promise<BetterConvexAuthInstance> => {
    let stage: AuthConfigSubCode = 'AUTH_CONFIG_OPTIONS_INVALID'
    try {
      assertExtraPluginsAllowed()
      stage = 'AUTH_CONFIG_SITE_URL_INVALID'
      const siteUrl = requireAuthOrigin('SITE_URL')
      // The request's verified site origin; `SITE_URL` outside HTTP routes.
      const baseURL = publicOrigin ?? siteUrl
      stage = 'AUTH_CONFIG_CONVEX_SITE_URL_INVALID'
      const convexSiteUrl = requireAuthOrigin('CONVEX_SITE_URL')
      stage = 'AUTH_CONFIG_SECRETS_INVALID'
      if (parseVersionedSecrets(process.env.BETTER_AUTH_SECRETS).length === 0) {
        throw new Error('BETTER_AUTH_SECRETS is required')
      }
      stage = 'AUTH_CONFIG_OPTIONS_INVALID'
      // Better Auth appends this variable to `trustedOrigins`, which would trust
      // origins next to the one verified origin per request.
      if (process.env.BETTER_AUTH_TRUSTED_ORIGINS) {
        throw new Error('BETTER_AUTH_TRUSTED_ORIGINS is not supported')
      }
      const authIssuer = `${siteUrl}/api/auth`
      const socialProviders =
        typeof options.socialProviders === 'function'
          ? options.socialProviders()
          : options.socialProviders
      assertNoSocialOidc(socialProviders)
      assertNoOverrideUserInfo(socialProviders)
      const trustedProviders = resolveTrustedProviders(options.account, socialProviders)
      stage = 'AUTH_CONFIG_OIDC_INVALID'
      const oidcConfig =
        typeof options.oidc === 'function' ? resolveOidcConfig(options.oidc()) : staticOidcConfig
      const oidc = oidcConfig
        ? createOidcPlugin({
            config: oidcConfig,
            consume: () => rateLimitStorage.consume,
            onSignIn: oidcSignInHook(ctx, oidcConfig),
          })
        : undefined
      stage = 'AUTH_CONFIG_OPTIONS_INVALID'
      // The app's hook; else a delivery that fails with a clear error. On a loopback SITE_URL the
      // dev outbox also logs each mail, before the hook runs, so local work shows the code even
      // when the hook only queues it or has no provider key.
      const appDeliver = options.email ? createEmailDelivery(ctx, options.email) : undefined
      const deliver = localDevelopment
        ? appDeliver
          ? withDevOutbox(appDeliver)
          : devOutbox
        : (appDeliver ?? missingEmailHook)
      const emailAndPassword = options.emailAndPassword
      const { passwordReset = false, ...passwordOptions } = emailAndPassword || {}
      const emailOtpOptions = options.emailOTP

      const beforeUserCreate = options.beforeUserCreate
        ? createBeforeUserCreateHook(ctx, options.beforeUserCreate)
        : undefined
      const guestOptions = options.experimental?.anonymous
      const { rateLimit: guestLimit = GUEST_SIGN_IN_LIMIT_DEFAULT, ...anonymousOptions } =
        guestOptions === undefined || guestOptions === true ? {} : guestOptions
      const featurePlugins = [
        guestOptions === undefined ? null : anonymous(anonymousOptions),
        guestOptions === undefined
          ? null
          : createGuestSignInLimitPlugin(guestLimit, () => rateLimitStorage.consume),
        options.organization === false || options.organization === undefined
          ? null
          : organization({
              ...options.organization,
              // An unverified account (for example a squatter) must not accept an invitation.
              // Only an explicit false opts out; a missing or undefined value keeps the rule.
              requireEmailVerificationOnInvitation:
                options.organization.requireEmailVerificationOnInvitation !== false,
              sendInvitationEmail: async (data) =>
                deliver({
                  type: 'organization-invitation',
                  to: data.email,
                  invitationId: data.id,
                  role: data.role,
                  organization: Object.freeze({
                    id: data.organization.id,
                    name: data.organization.name,
                    slug: data.organization.slug,
                  }),
                  inviter: emailUser(data.inviter.user),
                }),
            }),
        options.twoFactor === false || options.twoFactor === undefined
          ? null
          : twoFactor({
              ...options.twoFactor,
              // Offer email codes as a second factor only when mail can go out;
              // otherwise Better Auth would list a method that always fails.
              ...(deliver === missingEmailHook
                ? {}
                : {
                    otpOptions: {
                      ...options.twoFactor.otpOptions,
                      sendOTP: async ({ user, otp }) =>
                        deliver({
                          type: 'two-factor-otp',
                          to: user.email,
                          otp,
                          user: emailUser(user),
                        }),
                    },
                  }),
            }),
        emailOtpOptions === false || emailOtpOptions === undefined
          ? null
          : emailOTP({
              storeOTP: 'hashed',
              ...emailOtpOptions,
              sendVerificationOTP: async ({ email, otp, type }, endpoint) => {
                // Mail only a code that something can still use. A reset code
                // needs the reset routes, and a verified address needs no proof.
                if (type === 'forget-password' && !passwordReset) return
                // An IdP-managed user signs in only through the IdP: no reset code to mail.
                if (type === 'forget-password' && oidc) {
                  const found = await endpoint?.context.internalAdapter.findUserByEmail(email)
                  if (!found || (await oidc.runtime.isIdpManaged(found.user.id))) return
                }
                if (type === 'email-verification') {
                  const found = await endpoint?.context.internalAdapter.findUserByEmail(email)
                  if (found?.user.emailVerified === true) return
                }
                await deliver({ type: 'email-otp', to: email, otp, purpose: type })
              },
            }),
        emailOtpOptions === false || emailOtpOptions === undefined
          ? null
          : createEmailCodeAddressLimitPlugin(
              {
                window: emailOtpOptions.rateLimit?.window || 60,
                max: emailOtpOptions.rateLimit?.max || 3,
              },
              () => rateLimitStorage.consume,
            ),
      ].filter((plugin) => plugin !== null)
      const jwtPlugin = createAuthJwtPlugin(authIssuer)
      const convexPlugin = convexAuth({
        authConfig: { providers: [getConvexAuthProvider()] },
        authIssuer,
        oauthProvider: oauthProfile,
        sessionJwt: {
          audience: 'convex',
          expirationTime: '15m',
          issuer: convexSiteUrl,
          definePayload: defineSessionClaims,
        },
      })
      const plugins: BetterAuthPlugin[] = [
        ...featurePlugins,
        createIdentityGuardsPlugin(trustedProviders),
        ...(oidc ? [oidc.plugin] : []),
        ...extraPlugins,
        jwtPlugin,
        convexPlugin,
        ...(oauthProfile ? [createOAuthProvider(oauthProfile)] : []),
      ]
      const maximumConfiguredPluginRateLimitWindow = Math.max(
        0,
        ...plugins.flatMap((plugin) => plugin.rateLimit?.map((rule) => rule.window) ?? []),
      )
      const rateLimitStorage = createConvexAuthRateLimitStorage(
        ctx,
        component,
        maximumConfiguredPluginRateLimitWindow,
      )

      const authOptions = {
        appName: options.appName,
        account: {
          encryptOAuthTokens: true,
          storeAccountCookie: false,
          accountLinking: {
            allowDifferentEmails: false,
            allowUnlinkingAll: false,
            disableImplicitLinking: true,
            trustedProviders,
          },
        },
        advanced: { ipAddress: { ipAddressHeaders: ['x-bcn-verified-client-ip'] } },
        basePath: '/api/auth',
        baseURL,
        database: authComponent.adapter(ctx),
        databaseHooks: {
          user: {
            create: {
              before: async (
                user: User & Record<string, unknown>,
                context: GenericEndpointContext | null,
              ) => {
                assertVerifiedUnlessPasswordSignUp(user, context)
                return await beforeUserCreate?.(user)
              },
            },
            ...createRevokeEarlierSessionsHooks(),
          },
        },
        disabledPaths: [
          '/token',
          '/get-access-token',
          '/refresh-token',
          '/.well-known/openid-configuration',
          '/oauth2/register',
          '/oauth2/introspect',
          '/oauth2/userinfo',
          '/oauth2/end-session',
          '/oauth2/end-session/confirm',
          '/admin/oauth2/create-client',
          '/admin/oauth2/update-client',
          '/admin/oauth2/resources',
          '/oauth2/create-client',
          '/oauth2/get-client',
          '/oauth2/get-clients',
          '/oauth2/update-client',
          '/oauth2/client/rotate-keys',
          '/oauth2/client/rotate-secret',
          '/oauth2/delete-client',
          // Email-code password reset is part of "passwordReset", off unless named.
          ...(passwordReset
            ? []
            : [
                '/email-otp/request-password-reset',
                '/email-otp/reset-password',
                '/forget-password/email-otp',
              ]),
        ],
        emailAndPassword:
          emailAndPassword === false || emailAndPassword === undefined
            ? { enabled: false }
            : {
                // Off unless named. Verified addresses only, and a reset ends older sessions.
                ...passwordOptions,
                requireEmailVerification: passwordOptions.requireEmailVerification ?? true,
                revokeSessionsOnPasswordReset:
                  passwordOptions.revokeSessionsOnPasswordReset ?? true,
                ...(passwordReset
                  ? {
                      sendResetPassword: async ({ user, url, token }) => {
                        // An IdP-managed user signs in only through the IdP: no reset link to mail.
                        if (oidc && (await oidc.runtime.isIdpManaged(user.id))) return
                        await deliver({
                          type: 'reset-password',
                          to: user.email,
                          url,
                          token,
                          user: emailUser(user),
                        })
                      },
                    }
                  : {}),
                autoSignIn: false,
                enabled: true,
                minPasswordLength: 15,
              },
        emailVerification: {
          ...options.emailVerification,
          sendVerificationEmail: async ({ user, url, token }) =>
            deliver({
              type: 'verify-email',
              to: user.email,
              url,
              token,
              user: emailUser(user),
            }),
        },
        plugins,
        rateLimit: {
          customStorage: rateLimitStorage,
          customRules: { ...LIBRARY_RATE_LIMIT_RULES },
          enabled: true,
          modelName: 'rateLimit',
          storage: 'database',
        },
        session: { ...sessionPolicy },
        socialProviders,
        trustedOrigins: [baseURL],
        // Off by default: Better Auth answers /delete-user with 404 unless enabled.
        user: options.deleteUser?.enabled
          ? {
              deleteUser: {
                enabled: true,
                ...(options.deleteUser.beforeDelete
                  ? { beforeDelete: createBeforeDeleteHook(ctx, options.deleteUser.beforeDelete) }
                  : {}),
                ...(appDeliver
                  ? {
                      sendDeleteAccountVerification: async ({ user, url, token }) =>
                        deliver({
                          type: 'delete-account',
                          to: user.email,
                          url,
                          token,
                          user: emailUser(user),
                        }),
                    }
                  : {}),
              },
            }
          : undefined,
        // Better Auth would otherwise delete every expired row on each code check,
        // in one mutation. The component's expireVerification job does it instead.
        verification: { storeIdentifier: 'hashed', disableCleanup: true },
      } satisfies BetterAuthOptions
      const socialProviderNames = new Set(Object.keys(socialProviders ?? {}))
      assertOwnedInvariants(authOptions, socialProviderNames)

      stage = 'AUTH_CONFIG_CONSTRUCTION_FAILED'
      const auth = betterAuth(authOptions)
      const context = (await auth.$context) as { options?: BetterAuthOptions } | undefined
      // Plugin init may merge options; the final graph must keep every invariant.
      if (context?.options) assertOwnedInvariants(context.options, socialProviderNames)
      if (!oidcProviderInvariantHolds(context, oidcConfig))
        throw new Error('AUTH_OWNED_INVARIANT_VIOLATED')
      if (oidc) oidcRuntimes.set(auth, oidc.runtime)
      return auth
    } catch (error) {
      throw authConfigFailure(stage, error)
    }
  }

  const createAuth: CreateAuth<DataModel, BetterConvexAuthInstance> = async (ctx) =>
    await createAuthWithProfile(ctx, await resolveOAuthProfile(ctx))
  const createAuthForOrigin = async (ctx: AuthCtx<DataModel>, publicOrigin: string) =>
    await createAuthWithProfile(ctx, await resolveOAuthProfile(ctx), publicOrigin)

  const oauthOperator = createOAuthOperator<DataModel>({
    appName: options.appName,
    component,
    mcp: mcpProfile,
    createAuth: createAuthWithProfile,
    resolveProfile: resolveOAuthProfile,
  })

  const { getUser, requireUser } = authComponent

  const getOidcAccessToken = async (
    ctx: GenericActionCtx<DataModel>,
  ): Promise<BetterConvexOidcAccessToken> => {
    if (options.oidc === undefined) throw new TypeError('AUTH_OIDC_NOT_CONFIGURED')
    if ('db' in ctx || typeof ctx.runAction !== 'function')
      throw new TypeError('AUTH_OIDC_ACCESS_TOKEN_REQUIRES_ACTION')
    const oidcUser = await requireUser(ctx)
    const runtime = oidcRuntimes.get(await createAuth(ctx))
    if (!runtime) throw new TypeError('AUTH_OIDC_NOT_CONFIGURED')
    let outcome: OidcRefreshOutcome
    try {
      outcome = await runtime.upstream().accessToken(oidcUser.id)
    } catch (error) {
      // A store, seal or decryption failure is an outage for the caller, not a raw error.
      logOidcFailure('AUTH_OIDC_REFRESH_FAILED:helper', { cause: error })
      outcome = { kind: 'unavailable' }
    }
    switch (outcome.kind) {
      case 'fresh':
        return { accessToken: outcome.accessToken, expiresAt: outcome.expiresAt }
      case 'no-account':
        throw new ConvexError({
          code: 'OIDC_ACCOUNT_REQUIRED',
          message: 'Sign in through the identity provider or link it first',
        })
      case 'no-refresh-token':
      case 'ended':
        throw new ConvexError({
          code: 'OIDC_SIGN_IN_REQUIRED',
          message: 'Sign in through the identity provider again',
        })
      case 'busy':
      case 'unavailable':
        throw new ConvexError({
          code: 'OIDC_UNAVAILABLE',
          message: 'The identity provider is not available. Try again later',
        })
    }
  }

  const requireMcp = (): ResolvedMcpProfile => {
    if (!mcpProfile) throw new TypeError('AUTH_OAUTH_MCP_PROFILE_REQUIRED')
    return mcpProfile
  }

  const createMcpAccessVerifier = (
    ctx: AuthCtx<DataModel>,
    verifierOptions: Partial<BetterAuthMcpAccessVerifierOptions> = {},
  ) => {
    const allowedScopes = verifierOptions.allowedScopes ?? mcpProfile?.provider.scopes
    if (!allowedScopes) throw new TypeError('AUTH_OAUTH_MCP_PROFILE_REQUIRED')
    const resource =
      verifierOptions.resource ?? (mcpProfile ? resolveMcpResource(mcpProfile) : undefined)
    return createBetterAuthMcpAccessVerifier(ctx, component, {
      ...verifierOptions,
      allowedScopes,
      ...(resource === undefined ? {} : { resource }),
    })
  }

  return Object.freeze({
    createAuth,
    registerRoutes(http: HttpRouter) {
      authComponent.registerRoutes(http, createAuthForOrigin)
    },
    sessionHttpAction(
      handler: BetterConvexSessionHttpHandler<DataModel, BetterConvexAuthInstance>,
    ) {
      return authComponent.sessionHttpAction(createAuthForOrigin, handler)
    },
    triggerFunctions: authComponent.triggerFunctions,
    jwksOperatorFunctions() {
      return authComponent.jwksOperatorFunctions(createAuth)
    },
    oauthOperator,
    getUser,
    requireUser,
    getAuth: (ctx: WritableAuthCtx<DataModel>) => authComponent.getAuth(createAuth, ctx),
    deleteUser: async (ctx: WritableAuthCtx<DataModel>, userId: string) => {
      if (!isWritableAuthCtx(ctx)) throw new Error('AUTH_DELETE_USER_REQUIRES_WRITABLE_CONTEXT')
      if (typeof userId !== 'string' || userId.length === 0) {
        throw new TypeError('AUTH_DELETE_USER_ID_INVALID')
      }
      // The public instance types `$context` as unknown. Checked against Better Auth 1.7.31:
      // it resolves to its AuthContext, and `internalAdapter.deleteUser` is the deletion that
      // `/delete-user` runs, through this library's adapter and trigger handles.
      const context = (await (
        await createAuth(ctx)
      ).$context) as Pick<AuthContext, 'internalAdapter'>
      await context.internalAdapter.deleteUser(userId)
    },
    createMcpAccessVerifier,
    mcpAuthorization(ctx: AuthCtx<DataModel>): BetterConvexMcpAuthorization {
      const profile = requireMcp()
      return {
        resource: resolveMcpResource(profile),
        authorization: {
          mode: 'oauth',
          issuer: canonicalAuthIssuer(),
          verifier: createMcpAccessVerifier(ctx),
          ...(options.appName === undefined ? {} : { resourceName: options.appName }),
          // Hosts that read this list request `offline_access` and receive renewal.
          scopesSupported: Object.freeze([...(profile.provider.scopes ?? [])]),
        },
      }
    },
    requireMcpPrincipal: (
      ctx: AuthCtx<DataModel>,
      principal: BetterConvexMcpPrincipal,
      principalOptions: { readonly scope?: string; readonly allowExpiredToken?: boolean } = {},
    ) =>
      requireMcpPrincipal(ctx, component, principal, {
        ...(principalOptions.scope === undefined ? {} : { scope: principalOptions.scope }),
        ...(principalOptions.allowExpiredToken === true ? { allowExpiredToken: true } : {}),
        ...(mcpProfile ? { resource: () => resolveMcpResource(mcpProfile) } : {}),
      }),
    oauthConnections: createOAuthConnections<DataModel>(component),
    getOidcAccessToken,
  })
}
