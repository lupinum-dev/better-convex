import { defineTools } from '@lupinum/better-convex-agents'
import { anyApi } from 'convex/server'

import { fns } from './fns'
import * as ops from './ops'

// No codegen in the fixture: `anyApi.tools` names this module's functions as `tools:<name>`.
export const tools = defineTools(fns, { ops }, { functions: anyApi.tools as never })

export const {
  rename_project,
  archive_project,
  archive_exporting,
  export_project,
  archive_loud,
  tidy_project,
  archive_projects,
  edit_note,
  sneaky_archive,
  archive_later,
  querying_archive,
  edit_notes,
  bundle_notes,
  clear_note,
  buy_listing,
  archive_matching,
  archive_listed,
  archive_greedy,
  start_check,
  cancel_job,
  delete_file,
  rename_checked,
  touch_project,
  leak_project,
  leak_approved,
  paged_plan,
  archive_edited,
  check_approval,
  housekeeping,
  rename_later,
  retitle_project,
  send_note,
} = tools.functions

export const { pending, get, approve, decline } = tools.approvals
export const { activity } = tools
