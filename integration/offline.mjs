import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync, symlinkSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const cli = process.env.DSH_INSTALL_DIR
assert(cli, 'Set DSH_INSTALL_DIR to the @deepseek-ai/dsh installation directory')
const req = createRequire(resolve(cli, 'package.json'))
const original = process.cwd()
const ids = process.argv.length > 2 ? process.argv.slice(2) : ['standard-boost', 'astra-lite']
assert.ok(ids.every(id => ['standard-boost', 'astra-lite'].includes(id)))
const packageDir = id => join(import.meta.dirname, '..', 'packages', id)
const bundle = name => dirname(req.resolve(`@deepseek-ai/dsh-${name}/package.json`))
const label = 'preset smoke test'
const home = mkdtempSync(join(tmpdir(), 'dsh-presets-test-'))
let ctx
try {
  process.chdir(home)
  for (const key of Object.keys(process.env)) {
    if (/^(DSH_|DEEPSEEK_|OPENAI_|ANTHROPIC_)/i.test(key)) delete process.env[key]
  }
  Object.assign(process.env, { DSH_HOME: home, DSH_AGENTS_HOME: home, HOME: home, USERPROFILE: home, DSH_INSTALL_DIR: cli })
  globalThis.fetch = () => { throw new Error('Unexpected HTTP request in offline test') }
  mkdirSync(join(home, 'node_modules'))
  symlinkSync(dirname(bundle('agent-preset')), join(home, 'node_modules', '@deepseek-ai'), 'junction')
  for (const id of ids) symlinkSync(packageDir(id), join(home, 'node_modules', 'dsh-' + id), 'junction')
  const load = name => import(pathToFileURL(req.resolve(`@deepseek-ai/dsh-${name}`)).href)
  const { boot, loadOverlayPatches } = await load('app-boot')
  const { scopeOf } = await load('scope')
  const { agentEvents } = await load('agent')
  const { createUserMessage } = await load('llm')
  const root = join(home, 'cordis.yml')
  writeFileSync(root, '[]\n')
  const patches = [
    ...['base', 'sdk-app', 'sdk-preset'].map(name => join(bundle(name), 'cordis.patch.yml')),
    join(bundle('sdk-preset'), 'presets', 'standard.patch.yml'),
    ...ids.map(id => join(packageDir(id), 'cordis.patch.yml')),
  ].flatMap(file => loadOverlayPatches(label, file))
  for (const id of ['sdk-app-startup', 'sdk-jsonrpc-server', 'hmr', 'otel', 'session-telemetry-otel', 'llm-pi-ai', 'plugin-recommendations', 'creation-recommendations', 'plugin-manager']) {
    patches.push({ id, disabled: true })
  }
  patches.push({ id: 'schedule', inject: [] })
  // Only test availability of the management tool; never contact a real profile.
  ctx = await boot(label, root, patches, rootCtx => {
    rootCtx.provide('profileContext', { dir: home, name: 'offline' })
    rootCtx.provide('pluginManager', {})
  })
  assert.equal((await ctx.agentPresets.resolve()).id, 'standard')
  // The picker hides broken rows even if the bundle and its declaration loaded.
  const { presets } = await ctx.agentPresets.remoteExportList()
  const inventory = await ctx.agentPresets.compositionInventory()
  for (const id of ids) {
    const row = presets.find(p => p.id === id)
    assert(row, `${id}: not in the new-session roster`)
    assert.equal(row.broken, undefined, `${id}: ${row.broken}`)
    const policy = inventory.find(p => p.id === id)?.rows.find(r => r.moduleName === `dsh-${id}`)
    assert.equal(policy?.enabled, true, `${id}: policy not enabled`)
    assert.equal(policy.fiberState, 2, `${id}: policy is not ACTIVE (Cordis FiberState)`)
  }
  const shell = process.platform === 'win32' ? 'pwsh' : 'bash'
  const file = join(home, 'test.txt')
  const write = { file_path: 'test.txt', content: 'forbidden' }
  const signal = AbortSignal.timeout(30_000)
  for (const id of ['standard', ...ids]) {
    const preset = await ctx.agentPresets.resolve(id)
    assert.equal(preset.broken, undefined)
    const handle = await ctx.agents.create({
      agentOptions: { provider: 'deepseek', model: 'deepseek-flash' },
      setup: async agentCtx => { await ctx.agentPresets.mount(agentCtx, id) },
    })
    try {
      const { agent } = handle
      const scope = scopeOf(agent.ctx)
      const assemble = () => ctx.systemPrompt.assemble({ agent, session: agent.session, scope })
      const { sections, tools } = await assemble()
      const { skills } = await ctx.skills.snapshot({ scope, cwd: home })
      console.log(`${id}: ${sections.filter(s => s.text).length} nonempty sections, ${tools.length} tools, ${skills.length} skills`)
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
        plan.set(agent, false)
        assert.equal(guard('write', write), undefined)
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
          const decision = await agentEvents(ctx, agent).waterfall('agent/pre-step', {
            messages, turn, step: 1, signal, modelSelection: agent.model.current(),
          }, async () => ({ kind: 'enter', messages }))
          assert.equal(decision.kind, 'enter')
          const status = decision.messages.find(m => m.source.kind === 'standard-boost')
          assert(status?.content[0].text.includes(mode), `Expected mode ${mode} for ${text}`)
          for (const data of decision.messages) publish(data)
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
        plan.set(agent, true)
        assert(guard(shell, command))
        assert(guard('write', write))
        plan.set(agent, false)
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
} finally {
  await ctx?.fiber.dispose()
  process.chdir(original)
  rmSync(home, { recursive: true, force: true })
}
