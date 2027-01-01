import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { dshVersion, withSdk } from './sdk.mjs'

const args = process.argv.slice(2)
const limit = args.find(s => s.startsWith('--limit='))
const grill = args.find(s => s.startsWith('--grill='))
const config = {
  staticGrill: args.includes('--static-grill'),
  catalogLimit: limit ? Number(limit.slice(8)) : undefined,
  grill: grill ? resolve(grill.slice(8)) : undefined,
}
const desktop = args.find(s => s.startsWith('--desktop='))
const desktopNames = desktop ? JSON.parse(readFileSync(resolve(desktop.slice(10)), 'utf8')) : undefined
if (desktop) assert(Array.isArray(desktopNames) && desktopNames.every(n => typeof n === 'string'))
const bytes = s => Buffer.byteLength(s, 'utf8')
const text = m => m.content.map(b => b.text ?? '').join('')
const ids = limit || grill ? ['astra-lite'] : ['standard-boost', 'astra-lite']
const signal = AbortSignal.timeout(60_000)
const names = tools => tools.map(t => t.name).sort()
const compare = (from, to) => ({ added: to.filter(n => !from.includes(n)), removed: from.filter(n => !to.includes(n)) })

await withSdk(ids, async ({ ctx, home, agentEvents, ToolStep, renderContextSections, createUserMessage, options }) => {
  writeFileSync(join(home, 'AGENTS.md'), 'Keep changes local.\n')
  const ranked = new Map()
  console.log(JSON.stringify({ dshVersion, node: process.version, platform: process.platform, model: 'deepseek/deepseek-flash',
    catalogLimit: config.catalogLimit ?? 160, grill: !!grill, staticGrill: config.staticGrill, modelCalls: 0 }))
  let baseline
  for (const [id, scenario, input] of [
    ['standard', 'reference', '检查 test.txt'],
    ['standard-boost', 'observe', '检查 test.txt'],
    ['standard-boost', 'edit', '执行：修改 test.txt'],
    ['standard-boost', 'run', '!run test'],
    ['standard-boost', 'plan', '!run test'],
    ['astra-lite', 'cold', '检查 test.txt'],
  ]) {
    if (id !== 'standard' && !ids.includes(id)) continue
    const handle = await ctx.agents.create(options(id))
    const { agent } = handle
    const { session } = agent
    const events = agentEvents(ctx, agent)
    const assemble = agent => ctx.systemPrompt.assemble({ agent, scope: agent, session: agent.session, signal,
      modelSelection: agent.model.current(), toolStep: ToolStep.capture(ctx.tools, agent) })
    function report(stage, assembly, messages, previous = []) {
      const { tools, sections } = assembly
      const visible = names(tools)
      assert.equal(new Set(visible).size, tools.length)
      const schemas = tools.map(({ name, description, parameters, deferLoading }) => {
        const json = JSON.stringify({ name, description, parameters, deferLoading })
        ranked.set(name, bytes(json))
        return json
      })
      const body = sections.map(s => s.text).filter(Boolean)
      const sizeOf = kind => messages?.filter(m => m.source.kind === kind).reduce((n, m) => n + bytes(text(m)), 0) ?? null
      const catalog = messages?.find(m => m.source.kind === 'skill-catalog')?.source.entries
      console.log(JSON.stringify({ id, stage, sections: body.length, chars: body.join('').length, promptBytes: bytes(body.join('')),
        tools: tools.length, schemaBytes: schemas.reduce((sum, s) => sum + bytes(s), 0),
        schemaChars: schemas.reduce((sum, s) => sum + s.length, 0), ...compare(previous, visible),
        ...(args.includes('--tools') ? { perToolBytes: Object.fromEntries(visible.map(n => [n, ranked.get(n)])) } : {}),
        skills: catalog?.map(e => e.name) ?? null, truncated: catalog?.filter(e => e.description.endsWith('...')).map(e => e.name) ?? null,
        catalogBytes: sizeOf('skill-catalog'), instructionBytes: sizeOf('agent-instructions'), noticeBytes: sizeOf('standard-boost'),
        contextBytes: bytes(renderContextSections(assembly).map(s => s.text).join('')),
        ...(args.includes('--sections') ? { sectionNames: sections.filter(s => s.text).map(s => s.name) } : {}),
      }))
      return visible
    }
    try {
      if (scenario === 'plan') ctx.agentPresets.serviceFor(agent, 'planMode').set(agent, true)
      session.append('turn/start', { turn: 1 })
      const message = createUserMessage({ content: [{ type: 'text', text: input }], source: { kind: 'user' } })
      events.emit('agent/inbox/claimed', { message, turn: 1 })
      const first = await assemble(agent)
      const messages = [message]
      const decision = await events.waterfall('agent/pre-step', {
        messages, turn: 1, step: 1, signal, modelSelection: agent.model.current(),
      }, async () => ({ kind: 'enter', messages }))
      assert.equal(decision.kind, 'enter')
      for (const m of decision.messages) session.append('user/message', m, { surfaceOp: 'append' })
      const cold = report(scenario, first, decision.messages, baseline)
      if (id === 'standard') baseline = cold
      if (id !== 'astra-lite') continue
      if (desktopNames) {
        const direct = [...new Set(desktopNames)].sort()
        console.log(JSON.stringify({ desktopCount: direct.length, sdkToDesktop: compare(cold, direct) }))
      }
      const skill = grill ? 'grilling' : 'office'
      const expected = grill ? 'grill_round' : 'document_render'
      assert(decision.messages.some(m => m.source.kind === 'skill-catalog' && m.source.entries.some(e => e.name === skill)))
      assert.equal(cold.includes(expected), !!grill && config.staticGrill)
      const failed = await ctx.tools.execute({ agent, signal, calls: [
        { type: 'tool-call', id: 'missing', name: 'skill', arguments: JSON.stringify({ name: 'missing-offline-skill' }) },
      ] })
      assert(failed.results[0].result.isError)
      assert.deepEqual(names((await assemble(agent)).tools), cold)
      const peer = await ctx.agents.create(options(id))
      try {
        let before = cold
        for (const stage of ['activated', 'repeat']) {
          const calls = [{ type: 'tool-call', id: stage, name: 'skill', arguments: JSON.stringify({ name: skill }) }]
          const { results } = await ctx.tools.execute({ agent, calls, signal })
          assert(!results[0].result.isError, `skill load failed: ${skill}`)
          const assembly = await assemble(agent)
          const after = report(stage, assembly, undefined, before)
          if (stage === 'repeat') assert.deepEqual(after, before)
          else assert.deepEqual(compare(before, after), { removed: [], added: grill
            ? (config.staticGrill ? [] : ['grill_round']) : ['document_convert', 'document_recalculate', 'document_render'] })
          before = after
          assert.deepEqual(names((await assemble(peer.agent)).tools), cold)
          if (stage === 'repeat') session.append('request/header', {
            header: { config: agent.model.current(), tools: assembly.tools }, reason: 'initial',
          })
        }
        if (grill) {
          assert.equal(ctx.tools.get(expected, agent), ctx.tools.get(expected))
          await ctx.agentPresets.select(peer.agent, 'standard')
          assert(ctx.tools.get(expected, peer.agent))
          await checkGrill(ctx, agent)
        }
      } finally { await peer.dispose() }
    } finally {
      session.append('turn/end', { turn: 1, reason: { kind: 'completed' } })
      await handle.dispose()
    }
    if (ctx.get('sessionPersistence')) {
      const resumed = await ctx.agents.resume({ ...options(id), resumeSessionId: session.id })
      try {
        const restored = report('resume', await assemble(resumed.agent), undefined, names(resumed.agent.session.requestHeader().tools))
        assert(restored.includes(grill ? 'grill_round' : 'document_render'))
      } finally { await resumed.dispose() }
    } else console.log('resume: N/A (no sessionPersistence)')
  }
  console.log(JSON.stringify({ rankedBytes: Object.fromEntries([...ranked].sort((a, b) => b[1] - a[1])) }))
}, config)

// Use the real provider and normal pipeline; only the human's answer is simulated.
async function checkGrill(ctx, agent) {
  let asks = 0
  const answers = [{ id: 'demo', selected: ['A'] }]
  agent.ctx.on('user-questions/request', async () => { asks++; return { answers } }, { prepend: true })
  const questions = [{ id: 'demo', question: 'Which?', options: [{ label: 'A' }, { label: 'B' }] }]
  const call = async id => (await ctx.tools.execute({ agent, signal, calls: [
    { type: 'tool-call', name: 'grill_round', id, arguments: JSON.stringify({ questions }) },
  ] })).results[0].result
  assert.deepEqual((await call('allowed')).value.answers, answers)
  const plan = ctx.agentPresets.serviceFor(agent, 'planMode')
  assert.equal(plan.set(agent, true), 'queued')
  assert.match((await call('blocked')).error.message, /Plan mode/)
  assert.equal(asks, 1)
  plan.set(agent, false)
}
