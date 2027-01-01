import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { withSdk } from './sdk.mjs'

const ids = process.argv.length > 2 ? process.argv.slice(2) : ['standard-boost', 'astra-lite']
await withSdk(ids, async ({ ctx, home, scopeOf, agentEvents, createUserMessage, ToolStep, options }) => {
  const shell = process.platform === 'win32' ? 'pwsh' : 'bash'
  const file = join(home, 'test.txt')
  const write = { file_path: 'test.txt', content: 'forbidden' }
  const signal = AbortSignal.timeout(30_000)
  for (const id of ['standard', ...ids]) {
    const preset = await ctx.agentPresets.resolve(id)
    assert.equal(preset.broken, undefined)
    const handle = await ctx.agents.create(options(id))
    try {
      const { agent } = handle
      const scope = scopeOf(agent.ctx)
      const assemble = () => ctx.systemPrompt.assemble({ agent, session: agent.session, scope, signal,
        modelSelection: agent.model.current(), toolStep: ToolStep.capture(ctx.tools, agent) })
      const events = agentEvents(ctx, agent)
      const admit = (messages, turn, step) => events.waterfall('agent/pre-step', {
        messages, turn, step, signal, modelSelection: agent.model.current(),
      }, async () => ({ kind: 'enter', messages }))
      const { sections, tools } = await assemble()
      const { skills } = await ctx.skills.snapshot({ scope, cwd: home })
      console.log(`${id} (idle registry): ${sections.filter(s => s.text).length} nonempty sections, ${tools.length} tools, ${skills.length} skills`)
      const has = name => tools.some(t => t.name === name)
      const guard = (name, args = {}) => ctx.tools.checkGuards({ name, agent, arguments: args, signal })
      const plan = ctx.agentPresets.serviceFor(agent, 'planMode')
      const dispatch = async (name, args) => {
        const calls = [{ type: 'tool-call', id: 'offline', name, arguments: JSON.stringify(args) }]
        const { results } = await ctx.tools.execute({ agent, calls, signal })
        return results[0].result
      }
      for (const name of ['read', 'skill', 'cordis_inspect', 'plugin_manager', 'ask_user_question', 'present']) {
        assert(has(name), `${id}: missing ${name}`)
      }
      for (const name of ['dsh-doc', 'office']) assert(skills.some(s => s.name === name), `${id}: missing skill ${name}`)
      if (id === 'astra-lite') {
        assert.deepEqual(sections.map(s => s.name), ['astra-lite:entry'])
        for (const name of ['edit', 'write', 'read_image', shell]) assert(has(name))
        for (const name of ['apply_patch', 'todo_write', 'create_goal', 'web_fetch', 'subagent']) assert(!has(name))
        assert.equal(guard('write', write), undefined)
        plan.set(agent, true)
        assert.match((await assemble()).sections[0].text, /Plan mode/)
        assert(guard('write', write))
        const denied = await dispatch('write', write)
        assert(denied.isError && !existsSync(file))
        assert.match(denied.error.message, /Plan mode/)
        assert(!has('document_render'))
        assert.equal((await dispatch('skill', { name: 'office' })).isError, false)
        assert((await assemble()).tools.some(t => t.name === 'document_render'))
        assert(guard('document_render'))
        agent.session.append('turn/start', { turn: 1 })
        assert.equal(plan.set(agent, false), 'queued')
        assert.doesNotMatch((await assemble()).sections[0].text, /Plan mode/)
        assert(guard('write', write))
        assert.equal((await admit([], 1, 1)).kind, 'enter')
        assert.equal(guard('write', write), undefined)
        assert.equal(guard('document_render'), undefined)
        assert(!Object.hasOwn(tools.find(t => t.name === shell).parameters.properties, 'run_in_background'))
        assert.equal(guard(shell), undefined)
        if (process.env.OFFLINE_TEST_SHELL === '1') {
          const result = await dispatch(shell, { command: 'echo astra-ok', description: 'Print a fixed offline test value' })
          assert.equal(result.isError, false, result.error?.message)
          assert.match(result.content.map(b => b.text).join(''), /astra-ok/)
        }
        const path = 'astra.txt'
        assert.equal((await dispatch('write', { file_path: path, content: 'smoke' })).isError, false)
        assert.equal((await dispatch('read', { file_path: path })).isError, false)
        assert.equal((await dispatch('present', { files: [{ path }] })).isError, false)
        agent.session.append('turn/end', { turn: 1, reason: { kind: 'completed' } })
      } else if (id === 'standard') {
        assert.equal(guard('write', write), undefined)
        assert(has('todo_write') && has('apply_patch'))
        assert(!sections.some(s => /standard-boost|astra-lite/.test(s.name)))
      } else {
        // Publish the same session events the agent loop uses, without starting a model call.
        let turn = 0
        const message = (text, kind = 'user') => createUserMessage({ content: [{ type: 'text', text }], source: { kind } })
        const publish = data => agent.session.append('user/message', data, { surfaceOp: 'append' })
        const begin = async (text, mode) => {
          agent.session.append('turn/start', { turn: ++turn })
          const messages = [message(text)]
          events.emit('agent/inbox/claimed', { message: messages[0], turn })
          const view = await assemble()
          const visible = new Set(view.tools.map(t => t.name))
          for (const name of ['read', 'skill', 'plugin_manager']) assert(visible.has(name))
          for (const name of ['write', 'edit']) assert.equal(visible.has(name), mode !== 'observe')
          for (const name of [shell, 'apply_patch', 'subagent', 'present', 'create_goal']) {
            assert.equal(visible.has(name), mode === 'run', name)
          }
          const body = view.sections.map(s => s.text).join('\n')
          assert.match(body, /根因/)
          if (mode !== 'run') assert.doesNotMatch(body, /apply_patch|create_goal|job_kill|Use present to publish/)
          else assert.match(body, /Prefer apply_patch/)
          // Even a run preview cannot authorize a single call before admission.
          assert(guard(shell))
          assert(guard('write', write))
          const decision = await admit(messages, turn, 1)
          assert.equal(decision.kind, 'enter')
          const status = decision.messages.find(m => m.source.kind === 'standard-boost')
          assert(status?.content[0].text.includes(mode), `Expected mode ${mode} for ${text}`)
          if (mode !== 'run') assert.match(status.content[0].text, /list_plugins\/list_bundles\/list_version_exemptions/)
          for (const { message, intent } of view.systemUpdates(false)) {
            agent.session.append('system/message', { turn, step: 1, message }, intent)
          }
          for (const data of decision.messages) publish(data)
          assert.deepEqual((await assemble()).tools, view.tools)
        }
        const end = () => agent.session.append('turn/end', { turn, reason: { kind: 'completed' } })
        const command = { command: 'echo smoke', description: 'Smoke test' }
        assert(guard('write', write))
        await begin('看看启动为什么失败', 'observe')
        assert.equal(guard('read', { file_path: file }), undefined)
        assert(guard(shell, command))
        assert(guard('write', write))
        const denied = await dispatch('write', write)
        assert(denied.isError && !existsSync(file))
        assert.match(denied.error.message, /Standard Boost/)
        assert.equal((await dispatch('skill', { name: 'office' })).isError, false)
        assert(!(await assemble()).tools.some(t => t.name === 'document_render'))
        assert(guard('document_render'))
        assert(guard('plugin_manager', { action: 'install_bundle' }))
        assert.equal(guard('plugin_manager', { action: 'list_plugins' }), undefined)
        publish(message('!run echo smoke', 'test-plugin'))
        assert(guard(shell, command))
        end()
        await begin('执行：创建 test.txt', 'edit')
        assert.equal(guard('write', write), undefined)
        assert(guard('write', { ...write, file_path: file }))
        assert(guard(shell, command))
        end()
        assert(guard('write', write))
        await begin('!run echo smoke', 'run')
        assert.equal(guard(shell, command), undefined)
        assert((await assemble()).tools.some(t => t.name === 'document_render'))
        const peer = await ctx.agents.create(options(id))
        try {
          peer.agent.session.append('turn/start', { turn: 1 })
          assert(!ctx.tools.get(shell, peer.agent))
          assert(ctx.tools.get(shell, agent))
          peer.agent.session.append('turn/end', { turn: 1, reason: { kind: 'completed' } })
        } finally { await peer.dispose() }
        const steering = message('暂停')
        events.emit('agent/inbox/claimed', { message: steering, turn })
        assert(!(await assemble()).tools.some(t => t.name === shell))
        publish(steering)
        assert(guard(shell, command))
        end()
        await begin('!run echo again', 'run')
        plan.set(agent, true)
        assert(guard(shell, command))
        assert(guard('write', write))
        // An in-turn transition is pending until the next accepted pre-step.
        agent.session.append('step/end', { turn, step: 1 })
        const pending = await assemble()
        assert(pending.tools.some(t => t.name === 'exit_plan_mode'))
        assert(!pending.tools.some(t => t.name === shell))
        assert((await admit([], turn, 2)).messages.some(m => m.source.kind === 'standard-boost'))
        assert.equal(plan.set(agent, false), 'queued')
        assert(guard(shell, command))
        const exited = await admit([], turn, 3)
        assert(exited.messages.some(m => m.source.kind === 'standard-boost' && m.content[0].text.includes('observe')))
        assert(guard(shell, command))
        end()
        plan.set(agent, true)
        await begin('!run should stay locked', 'observe')
        plan.set(agent, false)
        assert(guard(shell, command))
        assert(guard('write', write))
        end()
        await begin('继续', 'observe')
        assert(guard('write', write))
        assert(guard(shell, command))
        end()
      }
    } finally {
      await handle.dispose()
    }
  }
  console.log('Offline DSH preset checks passed.')
})
