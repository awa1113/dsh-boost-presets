import assert from 'node:assert/strict'
import { test } from 'node:test'
import { deferGrill } from '../packages/astra-lite/grill.js'

function host() {
  const agents = new Map(), on = {}
  deferGrill({
    on: (name, fn) => { on[name] = fn }, agents, logger: { warn() {} },
    tools: { get: (name, agent) => agent.missing !== name },
    sessionProjections: { getProjections: session => ({ values: { grillMode: { mode: session.mode } } }) },
    workingDirectory: { host: () => undefined, get: () => '.' },
    skills: { snapshot: async ({ scope }) => ({ complete: scope.complete, skills: [
      { name: 'grilling', source: scope.source, invocation: { modelInvocable: scope.invocable } },
    ] }) },
  })
  async function create(options = {}) {
    const session = { id: agents.size, mode: options.mode ?? 'none', requestHeader: () => options.header }
    const agent = { session, complete: true, invocable: true, source: 'runtime', ...options, releases: 0, hidden: false,
      ctx: { tools: { restrict: filter => {
        assert.deepEqual(filter, { deny: ['grill_round'] })
        agent.hidden = true
        return () => { agent.hidden = false; agent.releases++ }
      } } },
    }
    agents.set(session.id, agent)
    await on['agent/created']({ agent })
    return agent
  }
  return { create, on }
}

test('Grill is deferred only with a usable discovery path, never for armed or restored Agents', async () => {
  const { create } = host()
  for (const opts of [{ missing: 'skill' }, { missing: 'grill_round' }, { complete: false }, { invocable: false },
    { source: 'project-dsh' }, { mode: 'grill-me' }, { header: { tools: [{ name: 'grill_round' }] } }]) {
    assert.equal((await create(opts)).hidden, false)
  }
  assert.equal((await create({ header: { tools: [null] } })).hidden, true)
})

test('Only successful grilling loads lift this Agent’s mask once; failed and unrelated loads do not', async () => {
  const { create, on } = host()
  const a = await create(), b = await create()
  const load = (name, isError) => on['tools/result']({ agent: a, name: 'skill', arguments: { name } }, { isError })
  load('grilling', true)
  load('office', false)
  assert(a.hidden)
  load('grilling', false)
  load('grilling', false)
  assert(!a.hidden && b.hidden)
  assert.equal(a.releases, 1)
  on['agent-preset/selected'](b.session.id, 'standard')
  assert(!b.hidden)
})

test('User skill gestures, a mode switch and catalog removal restore static discovery', async () => {
  const { create, on } = host()
  for (const name of ['grilling', 'grill-me', 'grill-with-docs']) {
    const agent = await create()
    const source = { kind: 'skill-invocation', name }
    on['session/event'](agent.session, { type: 'user/message', data: { source } })
    assert.equal(agent.hidden, false)
  }
  const a = await create(), b = await create()
  a.session.mode = 'grill-with-docs'
  on['session/event'](a.session, { type: 'command/done' })
  assert(!a.hidden && b.hidden)
  on['session/event'](b.session, { type: 'user/message', data: { source: { kind: 'skill-catalog', entries: [] } } })
  assert(!b.hidden)
})
