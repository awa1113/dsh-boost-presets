import { randomUUID } from 'node:crypto'
import { decide, fold, offered } from './policy.js'
import { policy, reminder, restrictGuidance } from './prompts.js'

export const inject = ['tools', 'systemPrompt', 'workingDirectory', 'planMode', 'agents']

export function apply(ctx) {
  const turns = new WeakMap()     // committed session events only
  const previews = new WeakMap()  // claimed input, never consulted by the guard
  const views = new WeakMap()
  const checkpoints = new WeakSet()
  const planChanges = new WeakSet()

  function mode(agent, state) {
    if (!agent?.session?.header || agent.session.header.delegationDepth || agent.options?.subagentDepth) return 'observe'
    const plan = ctx.planMode.get(agent)
    if (plan.active || plan.pending) return 'observe'
    return state === 'run' || state === 'edit' ? state : 'observe'
  }

  function show(agent, state) {
    const access = mode(agent, state)
    const previous = views.get(agent)
    if (previous?.access === access || !agent.ctx?.tools?.restrict) return
    previous?.release()
    views.delete(agent)
    if (access === 'run') return
    // Only mask inherited definitions. Plan may offer its exit tool later in
    // the same turn. Local registrations and arguments still need the guard.
    const names = ctx.tools.getAll(agent).map(t => t.name)
    const allow = names.filter(name => offered(access, name))
    try {
      const release = agent.ctx.tools.restrict({ allow: [...new Set([...allow, 'exit_plan_mode'])] })
      views.set(agent, { access, release })
    } catch (error) {
      // An Agent-owned inspection tool cannot appear in an inheritance allow
      // mask. Hide the known blocked names instead; do not alter the registry.
      ctx.logger.warn(`Standard Boost: using a deny mask: ${error.message}`)
      const deny = names.filter(name => name !== 'run_code' && !offered(access, name))
      const release = agent.ctx.tools.restrict({ deny })
      views.set(agent, { access, release })
    }
  }

  ctx.on('session/event', (session, event) => {
    if (event.type === 'compaction/summary') {
      if (turns.has(session)) checkpoints.add(session)
      return
    }
    if (!['turn/start', 'turn/end', 'user/message', 'plan/mode', 'step/end'].includes(event.type)) return
    const agent = ctx.agents.get(session.id)
    if (agent?.session !== session) {
      // A detached session must never retain a grant across teardown.
      turns.delete(session)
      previews.delete(session)
      checkpoints.delete(session)
      return
    }
    let state = fold(turns.get(session), event)
    // Do not let leaving an already-active plan reveal a dormant grant.
    if ((event.type === 'user/message' || event.type === 'step/end') && (state === 'run' || state === 'edit')) {
      state = mode(agent, state)
    }
    if (state) turns.set(session, state)
    else turns.delete(session)
    if (event.type === 'plan/mode' && state) planChanges.add(session)
    if (event.type === 'turn/end' || event.type === 'turn/start') {
      checkpoints.delete(session)
      planChanges.delete(session)
    }
    if (event.type === 'user/message' && event.data.source?.kind !== 'user') return
    previews.delete(session)
    if (event.type === 'turn/end') {
      views.get(agent)?.release()
      views.delete(agent)
    } else if (state) show(agent, state)
  })

  // AgentLoop: claim → ToolStep.capture → assemble → pre-step → admission.
  // Fold every claim in the batch, including steering during an open turn.
  ctx.on('agent/inbox/claimed', ({ agent, message }) => {
    const session = agent.session
    const state = fold(previews.get(session) ?? turns.get(session), { type: 'user/message', data: message })
    previews.set(session, state)
    show(agent, state)
  })

  ctx.systemPrompt.section({ name: 'standard-boost:policy', order: 160, text: policy })
  ctx.on('system-prompt/assemble', async (_, { agent }, next) => {
    const result = await next()
    if (!agent || !turns.has(agent.session)) return result
    const access = mode(agent, previews.get(agent.session) ?? turns.get(agent.session))
    return { ...result, sections: restrictGuidance(result.sections, access) }
  })

  ctx.on('agent/pre-step', async ({ agent, signal }, next) => {
    const decision = await next()
    if (decision.kind === 'reject' || signal.aborted) return decision
    const { session } = agent
    const checkpoint = checkpoints.has(session)
    const hasUser = decision.messages.some(m => m.source?.kind === 'user')
    // The exit tool's own approval result suggests immediate execution. Reassert
    // observe on that transition even when there is no new owner message.
    if (!hasUser && !checkpoint && !planChanges.has(session) && !decision.messages.some(m => m.source?.kind === 'plan-mode')) return decision
    planChanges.delete(session)
    let state = turns.get(session)
    for (const data of decision.messages) state = fold(state, { type: 'user/message', data })
    const plan = ctx.planMode.get(agent)
    const text = reminder(mode(agent, state), plan.active || plan.pending) + (checkpoint && !hasUser
      ? '。从摘要核对当前目标、有效限制、已验证进度和下一步；以最新用户要求为准，旧授权无效。' : '')
    checkpoints.delete(session)
    const notice = {
      id: randomUUID(), role: 'user', content: [{ type: 'text', text: `<system-reminder>${text}</system-reminder>` }],
      source: { kind: 'standard-boost', form: 'snapshot', sections: [{ name: 'access', text }] },
    }
    return { ...decision, messages: [...decision.messages, notice] }
  }, { prepend: true })

  ctx.tools.guard(({ agent, name, arguments: args }) => {
    const session = agent?.session
    const access = mode(agent, turns.get(session))
    let root
    if (access === 'edit' && (name === 'write' || name === 'edit') && !ctx.workingDirectory.host(session)) {
      root = ctx.workingDirectory.get(session)
    }
    return decide(access, name, args, root)
  })
}
