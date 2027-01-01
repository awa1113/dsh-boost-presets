import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, linkSync, writeFileSync, symlinkSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { test } from 'node:test'
import { apply } from '../packages/standard-boost/index.js'
import { decide, fold, grant, localFile } from '../packages/standard-boost/policy.js'

const message = text => ({ role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text }] })
const publish = text => ({ type: 'user/message', data: message(text) })

test('Authority is explicit, syntactic, and limited to a direct user message', () => {
  for (const text of ['执行：修正', '执行: 修正', '!do fix']) assert.equal(grant(message(text)), 'edit')
  for (const text of ['完全执行：测试', '完全执行: 测试', '!run test']) assert.equal(grant(message(text)), 'run')
  for (const text of ['看看问题', '先执行：排查', '修复', '继续', '!run', '!runner', '执行：  ', '> !run task', ' !do fix', '执行：\n不要修改']) {
    assert.equal(grant(message(text)), 'observe', text)
  }
  const intent = message('!run test')
  for (const source of [{ kind: 'tool' }, { kind: 'schedule' }, { kind: 'user', principal: { id: 'guest' } }]) {
    assert.equal(grant({ ...intent, source }), 'observe')
  }
  assert.equal(grant({ ...intent, content: [{ type: 'image' }, ...intent.content] }), 'observe')
})

test('A grant expires on turn end, another human message or entering plan mode', () => {
  const start = fold(undefined, { type: 'turn/start' })
  const active = fold(start, publish('!run test'))
  assert.equal(active, 'run')
  assert.equal(fold(active, { type: 'tool/result' }), 'run')
  assert.equal(fold(active, publish('先停下')), 'observe')
  assert.equal(fold(active, { type: 'plan/mode', data: { active: true } }), 'observe')
  assert.equal(fold(active, { type: 'turn/end' }), undefined)
  assert.equal(fold(undefined, publish('!run unexpected')), undefined)
  const automatic = fold(start, { type: 'step/end' })
  assert.equal(fold(automatic, publish('!run steering')), 'observe')
})

test('Unclassified tools, escalation and broad mutation are denied unless full mode is chosen', () => {
  for (const mode of ['observe', 'edit']) {
    for (const name of ['pwsh', 'bash', 'apply_patch', 'subagent', 'cua_run_code', 'schedule_create', 'unknown']) {
      assert.ok(decide(mode, name))
      assert.equal(decide('run', name), undefined)
    }
    assert.equal(decide(mode, 'read'), undefined)
    assert.ok(decide(mode, 'read', { sandbox_permissions: 'danger-full-access' }))
    assert.equal(decide(mode, 'plugin_manager', { action: 'list_bundles' }), undefined)
    assert.ok(decide(mode, 'plugin_manager', { action: 'remove_bundle' }))
  }
})

test('Edit mode checks the path and refuses link aliases', t => {
  const root = mkdtempSync(join(tmpdir(), 'boost-test-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  mkdirSync(join(root, 'src'))
  writeFileSync(join(root, 'a'), 'example')
  linkSync(join(root, 'a'), join(root, 'b'))
  symlinkSync(join(root, 'src'), join(root, 'alias'), 'junction')
  for (const file of ['../x', '..\\x', 'dir/../x', 'C:tmp', '/tmp', 'a', 'b', 'alias/file', ' .git', '.git/config', 'aux.txt', 'x:y']) {
    assert.equal(localFile(root, file), false, file)
  }
  for (const file of ['src/test.js', './src/test.js', '新文件.txt']) {
    assert.equal(decide('edit', 'edit', { file_path: file }, root), undefined)
    assert.ok(decide('observe', 'edit', { file_path: file }, root))
  }
})

test('Sessions stay independent; pending plans and delegated agents cannot raise access', () => {
  const agents = new Map()
  let event, guard
  apply({
    on: (name, fn) => { if (name === 'session/event') event = fn },
    agents, planMode: { get: a => a.plan }, systemPrompt: { section() {} }, tools: { guard: fn => { guard = fn } },
  })
  function start(id, delegationDepth = 0, subagentDepth = 0) {
    const session = { id, header: { delegationDepth } }
    const agent = { session, options: { subagentDepth }, plan: { active: false } }
    agents.set(id, agent)
    event(session, { type: 'turn/start' })
    event(session, publish('!run test'))
    return agent
  }
  const shell = agent => guard({ agent, name: 'pwsh' })
  const a = start('a'), b = start('b')
  assert.equal(shell(a), undefined)
  assert.ok(shell(start('child', 1)))
  assert.ok(shell(start('spawn', 0, 1)))
  a.plan.pending = true
  assert.ok(shell(a))
  assert.equal(shell(b), undefined)
  event(b.session, { type: 'turn/end' })
  assert.ok(shell(b))
})
