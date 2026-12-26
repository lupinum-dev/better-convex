/**
 * The public surface of `@lupinum/better-convex-functions`. Everything else in
 * `src/` is the library's own; test helpers are in `./test`.
 */
export {
  auditTrail,
  defineFunctions,
  type Auth,
  type JobDone,
  type Plan,
  type TenantOf,
} from './functions'
export * from './policy-entry'
export {
  tenant,
  owner,
  publicRead,
  anyOf,
  allOf,
  custom,
  unchecked,
  type Rule,
  type RuleCtx,
  type TenantRef,
} from './rules'
export { libraryTables, docValidator } from './schema'
export { trusted } from './guard'
export { eraseUser } from './erasure'
export { claimUpload, type ClaimedUpload, type UploadType } from './uploads'
export {
  fail,
  type ErrorCode,
  type FailureHelp,
  type Actor,
  type Visitor,
  type SystemActor,
} from './actor'
export type { CallLog, LogValue } from './observe'
export { oneLine } from './values'
