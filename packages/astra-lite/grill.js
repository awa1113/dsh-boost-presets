// One inherited tool only. Its provider owns registration, schema and dispatch.
const tool = 'grill_round'
const skills = new Set(['grilling', 'grill-me', 'grill-with-docs'])

export function deferGrill(ctx) {
  const masks = new WeakMap()
  function restore(agent) {
    const release = masks.get(agent)
    if (!release) return
    masks.delete(agent)
    release()
  }

  function armed(session) {
    const projection = ctx.sessionProjections.getProjections(session, ['grillMode'])
    // Don't guess about another plugin with a similarly named tool.
    return projection.values.grillMode?.mode !== 'none'
  }

  ctx.on('agent/created', async ({ agent, signal }) => {
    const { session } = agent
    if (!ctx.tools.get(tool, agent) || !ctx.tools.get('skill', agent)) return
    const header = session.requestHeader()?.tools
    if (Array.isArray(header) && header.some(t => t?.name === tool)) return
    try {
      // Require a discoverable runtime skill. Leave static availability alone
      // on ambiguous discovery, remote workspaces or an armed interview.
      if (armed(session) || ctx.workingDirectory.host(session)) return
      const { skills: catalog, complete } = await ctx.skills.snapshot({ scope: agent, cwd: ctx.workingDirectory.get(session), signal })
      if (!complete || !catalog.some(s => s.name === 'grilling' && s.source === 'runtime' && s.invocation.modelInvocable)) return
      if (signal?.aborted || masks.has(agent)) return
      const release = agent.ctx.tools.restrict({ deny: [tool] })
      masks.set(agent, release)
    } catch (error) {
      restore(agent)
      ctx.logger.warn(`Astra Lite: retaining static Grill availability: ${error.message}`)
    }
  })

  // Unlike scoped agent events this notification also reaches the outgoing
  // preset. Switching into Astra on an existing Agent keeps static discovery.
  ctx.on('agent-preset/selected', (id, preset) => {
    if (preset !== 'astra-lite') restore(ctx.agents.get(id))
  })
  ctx.on('tools/result', (exec, result) => {
    if (exec.agent && exec.name === 'skill' && !result.isError && exec.arguments?.name === 'grilling') restore(exec.agent)
  })
  ctx.on('session/event', (session, event) => {
    if (event.type !== 'user/message' && event.type !== 'command/done') return
    const agent = ctx.agents.get(session.id)
    if (agent?.session !== session || !masks.has(agent)) return
    if (event.type === 'command/done') {
      if (armed(session)) restore(agent)
      return
    }
    const { source } = event.data
    if (source.kind === 'skill-invocation' && skills.has(source.name)) restore(agent)
    if (source.kind === 'skill-catalog' && !source.entries?.some(s => s.name === 'grilling')) restore(agent)
  })
}
