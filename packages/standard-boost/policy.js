import { lstatSync, realpathSync } from 'node:fs'
import path from 'node:path'

// No inference from a verb inside a quotation, an attachment or tool output.
export function grant(message) {
  const first = message?.content?.[0]
  if (message?.role !== 'user' || message.source?.kind !== 'user' || message.source.principal != null ||
      first?.type !== 'text' || typeof first.text !== 'string') return 'observe'
  if (/^(?:完全执行[:：]|!run[ \t])[ \t]*\S/u.test(first.text)) return 'run'
  if (/^(?:执行[:：]|!do[ \t])[ \t]*\S/u.test(first.text)) return 'edit'
  return 'observe'
}

// Only the open turn of a live session can hold a grant. Never restore a
// previous run's write access from a fork, compaction or process restart.
export function fold(state, event) {
  if (event.type === 'turn/start') return 'waiting'
  if (event.type === 'turn/end') return undefined
  if (!state) return undefined
  if (event.type === 'plan/mode' && event.data.active) return 'observe'
  // A later steering message cannot grant access to an automatic continuation.
  if (event.type === 'step/end' && state === 'waiting') return 'observe'
  if (event.type !== 'user/message' || event.data.source?.kind !== 'user') return state
  // Extra human messages in the same turn revoke rather than broaden access.
  return state === 'waiting' ? grant(event.data) : 'observe'
}

const inspection = new Set([
  'read', 'read_image', 'glob', 'grep', 'skill', 'cordis_inspect', 'ask_user_question',
  'exit_plan_mode', 'todo_write', 'list_agents', 'list_subagent_models', 'get_goal',
  'schedule_list', 'schedule_view', 'job_list', 'annotate_get', 'annotate_list',
  'web_search',
])

export const pluginQueries = ['list_plugins', 'list_bundles', 'list_version_exemptions']

// Names for presentation only. Parameter and path checks still run at dispatch.
export function offered(mode, name) {
  return mode === 'run' || inspection.has(name) || name === 'plugin_manager' ||
    (mode === 'edit' && (name === 'edit' || name === 'write'))
}

// This is a conservative local-file check, not an OS sandbox. Reject aliases,
// links and hardlinks; never try to validate remote paths on the local host.
export function localFile(root, file) {
  if (!root || !path.isAbsolute(root) || typeof file !== 'string' || !file || file !== file.trim() ||
      path.isAbsolute(file) || /[:\u0000-\u001f]/.test(file)) return false
  const parts = file.split(/[\\/]/)
  // Windows sandbox providers may report the junction target even to lstat.
  // Canonicalize the trusted root first (TEMP itself can use an 8.3 alias).
  let current
  try { current = realpathSync.native(root) } catch { return false }
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i]
    if (part === '.' && i === 0 && parts.length > 1) continue
    if (!part || /[. ]$/.test(part) || /^\.git$/i.test(part) ||
        /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(part)) return false
    current = path.join(current, part)
    try {
      const stat = lstatSync(current, { throwIfNoEntry: false })
      if (!stat) continue
      if (path.relative(current, realpathSync.native(current)) !== '') return false
      if (stat.isSymbolicLink() || (i < parts.length - 1 ? !stat.isDirectory() : !stat.isFile() || stat.nlink !== 1)) return false
    } catch { return false }
  }
  return true
}

export function decide(mode, name, args, root) {
  if (mode === 'run') return
  if (args?.sandbox_permissions) return 'Standard Boost: no permission escalation in this mode.'
  if (inspection.has(name)) return
  if (name === 'plugin_manager' && pluginQueries.includes(args?.action)) return
  if (mode === 'edit' && (name === 'edit' || name === 'write')) {
    if (localFile(root, args?.file_path)) return
    return 'Standard Boost: use a local, workspace-relative file without traversal or links.'
  }
  return `Standard Boost (${mode}): ${name} is outside this turn’s tools. Stop here and report findings; do not retry via another tool.`
}
