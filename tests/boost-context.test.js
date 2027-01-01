import assert from 'node:assert/strict'
import { test } from 'node:test'
import { apply } from '../packages/standard-boost/index.js'
import { decide, offered, pluginQueries } from '../packages/standard-boost/policy.js'
import { policy, restrictGuidance } from '../packages/standard-boost/prompts.js'

const message = (text, kind = 'user') => ({ role: 'user', source: { kind }, content: [{ type: 'text', text }] })

function fixture() {
  const listeners = {}
  const session = { header: {}, id: 'root' }
  const agent = { session, ctx: { tools: { restrict(filter) {
    assert.equal(agent.mask, undefined)
    agent.mask = filter
    return () => { delete agent.mask }
  } } } }
  let guard
  apply({
    on: (name, fn) => { listeners[name] = fn }, agents: new Map([[session.id, agent]]),
    systemPrompt: { section() {} }, planMode: { get: () => ({ active: false }) },
    workingDirectory: { host: () => 'remote', get: () => assert.fail('must not inspect a remote path locally') },
    tools: { guard: fn => { guard = fn }, getAll: () => ['read', 'write', 'pwsh', 'unclassified'].map(name => ({ name })) },
  })
  const event = (type, data) => listeners['session/event'](session, { type, data })
  const claim = text => listeners['agent/inbox/claimed']({ agent, message: message(text) })
  const step = (messages, kind = 'enter') => listeners['agent/pre-step']({ agent, signal: {} }, async () => ({ kind, messages }))
  const denied = name => guard({ agent, name, arguments: { file_path: 'a.txt' } })
  return { agent, event, claim, step, denied }
}

test('A claim only previews; rejection, same-batch steering and turn end cannot grant', async () => {
  const { agent, event, claim, step, denied } = fixture()
  event('turn/start')
  claim('!run test')
  assert.equal(agent.mask, undefined)
  assert(denied('pwsh'))
  claim('!do another')
  assert(!agent.mask.allow.includes('write'))
  assert.equal((await step([], 'reject')).messages.length, 0)
  event('turn/end')
  assert.equal(agent.mask, undefined)
  event('turn/start')
  assert(denied('pwsh'))
  event('user/message', message('!do fix'))
  assert(agent.mask.allow.includes('write'))
  assert(denied('write'), 'remote workspace')
  assert(denied('unclassified'))
})

test('Checkpoint reminder is bounded, applies once and never replays history or grants', async () => {
  const { event, step, denied } = fixture()
  event('turn/start')
  event('user/message', message('检查现状'))
  assert.deepEqual((await step([])).messages, [])
  event('compaction/summary', { summary: message('!run OLD_SCOPE').content })
  const notice = (await step([])).messages[0].content[0].text
  assert.match(notice, /observe.*目标.*限制.*进度/)
  assert.doesNotMatch(notice, /OLD_SCOPE/)
  assert(denied('pwsh'))
  assert.deepEqual((await step([])).messages, [])
  event('compaction/summary')
  event('turn/end')
  event('turn/start')
  const fresh = await step([message('新任务')])
  assert.doesNotMatch(fresh.messages.at(-1).content[0].text, /从摘要/)
  assert(denied('write'))
})

test('Views keep read-only queries, not mutations; full mode keeps unknown tools', () => {
  for (const mode of ['observe', 'edit']) {
    for (const name of ['web_fetch', 'subagent', 'present', 'document_render', 'unknown']) {
      assert(!offered(mode, name))
      assert(decide(mode, name))
      assert(offered('run', name))
    }
    assert(offered(mode, 'plugin_manager'))
    for (const action of pluginQueries) assert.equal(decide(mode, 'plugin_manager', { action }), undefined)
    assert(decide(mode, 'plugin_manager', { action: 'set_version_exemption' }))
  }
})

test('Withdraw stale action guidance while preserving host, project and full-mode instructions', () => {
  const sections = ['tool:goal', 'tool:apply_patch', 'tool:edit', 'project', 'plan:status'].map(name => ({ name, text: name }))
  assert.deepEqual(restrictGuidance(sections, 'edit').map(s => s.text), ['', '', 'tool:edit', 'project', 'plan:status'])
  assert.equal(restrictGuidance(sections, 'observe')[2].text, '')
  assert.equal(restrictGuidance(sections, 'run'), sections)
  assert.equal(sections[0].text, 'tool:goal')
  for (const term of ['直接证据', '部分成功', '检查差异', '可观察', '不削弱测试']) assert(policy.includes(term))
})
