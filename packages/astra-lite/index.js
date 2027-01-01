import { deferGrill } from './grill.js'

export const inject = ['systemPrompt', 'planMode', 'tools', 'agents', 'skills', 'sessionProjections', 'workingDirectory']

const entry = 'DSH plugins expose tools and skills. Load the relevant skill before using a plugin that requires it (computer-use before cua_run_code). Follow the user’s scope and host permissions.'
const planTools = new Set([
  'read', 'read_image', 'glob', 'grep', 'cordis_inspect', 'skill', 'ask_user_question', 'exit_plan_mode',
])

// This row is mounted in the preset's own planMode realm, never on the Host.
export function apply(ctx, { plan, deferGrill: enabled }) {
  if (typeof plan !== 'string' || !plan.trim()) throw new Error('Astra Lite needs plan-mode instructions')
  if (enabled === true) deferGrill(ctx)

  // A complete prompt replaces all other sections, including plan:policy and
  // plan:status. Render the same policy here, using DSH's actual selection.
  ctx.systemPrompt.section({
    name: 'astra-lite:entry',
    order: ctx.systemPrompt.getSectionOrder('DEPLOYMENT_PERSONA_PREFIX'),
    complete: true,
    text({ agent }) {
      if (!agent) return entry
      const { active, pending } = ctx.planMode.get(agent)
      return (pending ?? active) ? `${entry}\n\n${plan}` : entry
    },
  })

  ctx.tools.guard(({ agent, name }) => {
    if (planTools.has(name)) return
    if (!agent) return 'Astra Lite needs a session to verify plan mode.'
    // A queued exit is not yet committed. In particular, a sibling tool in
    // the exit_plan_mode batch cannot start implementing the plan early.
    const { active, pending } = ctx.planMode.get(agent)
    if (active || pending) return 'Plan mode: inspect only. Submit a plan using exit_plan_mode.'
  })
}
