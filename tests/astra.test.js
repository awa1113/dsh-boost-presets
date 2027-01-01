import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { parse } from 'yaml'
import { apply, inject } from '../packages/astra-lite/index.js'

const root = new URL('../packages/astra-lite/', import.meta.url)
const manifest = JSON.parse(readFileSync(new URL('package.json', root), 'utf8'))
const patch = parse(readFileSync(new URL(manifest.dsh.bundle.patch, root), 'utf8'), {
  customTags: [{ tag: 'tag:yaml.org,2002:js', resolve: text => text }],
})
const [preset] = patch[0].insert
const plugins = new Map(preset.config.plugins.map(row => [row.id, row]))
const planning = plugins.get('planning')
const plan = planning.config.find(row => row.name === '@deepseek-ai/dsh-plan-mode').config.section
const config = planning.config.find(row => row.name === manifest.name).config

function mount() {
  let section, guard
  const ctx = {
    on() {},
    planMode: { get: agent => agent.state },
    systemPrompt: {
      section: value => { section = value },
      getSectionOrder: name => { assert.equal(name, 'DEPLOYMENT_PERSONA_PREFIX'); return 0 },
    },
    tools: { guard: fn => { guard = fn } },
  }
  apply(ctx, config)
  return { section, guard }
}

test('Astra Lite inserts just one independent preset and keeps the policy in its isolated plan group', () => {
  assert.deepEqual(patch, [{ insert: [preset] }])
  assert.equal(preset.id, 'preset-astra-lite')
  assert.equal(preset.config.id, 'astra-lite')
  assert.equal(preset.name, '@deepseek-ai/dsh-agent-preset')
  assert.equal(planning.isolate.planMode, true)
  assert.deepEqual(inject, ['systemPrompt', 'planMode', 'tools', 'agents', 'skills', 'sessionProjections', 'workingDirectory'])
  assert.equal(config.deferGrill, true)
  assert.equal(plugins.get('tool-skill').config.catalogDescriptionMaxLength, 160)
  assert.equal(plugins.get('agent-instructions').config.maxBytes, 65536)
  assert.equal(plan, config.plan)
  assert.throws(() => apply({}, {}), /plan-mode/)
})

test('Astra Lite only supplies plugin guidance outside plan mode; sessions do not share mode state', () => {
  const { section } = mount()
  const normal = { state: { active: false } }
  const planning = { state: { active: true } }
  assert.equal(section.complete, true)
  const base = section.text({})
  assert.match(base, /skill/)
  assert.match(base, /computer-use before cua_run_code/)
  assert.ok(base.length < 300)
  assert.equal(section.text({ agent: normal }), base)
  assert.equal(section.text({ agent: planning }), `${base}\n\n${plan}`)
  assert.equal(section.text({ agent: normal }), base)
  normal.state.pending = true
  planning.state.pending = false
  assert.match(section.text({ agent: normal }), /exit_plan_mode/)
  assert.equal(section.text({ agent: planning }), base)
})

test('Astra plan guard denies mutating and unclassified plugin calls even on transitions', () => {
  const { guard } = mount()
  for (const state of [{ active: true }, { active: true, pending: false }, { active: false, pending: true }]) {
    const agent = { state }
    for (const name of ['read', 'read_image', 'glob', 'grep', 'skill', 'cordis_inspect', 'ask_user_question', 'exit_plan_mode']) {
      assert.equal(guard({ agent, name }), undefined, name)
    }
    for (const name of ['write', 'edit', 'bash', 'pwsh', 'plugin_manager', 'cua_run_code', 'unknown_plugin']) {
      assert.match(guard({ agent, name }), /Plan mode/, name)
      assert.equal(guard({ agent: { state: { active: false } }, name }), undefined, name)
    }
  }
  assert.match(guard({ name: 'write' }), /session/)
})

test('Astra plugin workflows retain files, skill discovery and foreground script execution', () => {
  for (const id of ['skill-filesystem', 'tool-skill', 'tool-document', 'present', 'tool-ask-user', 'tool-cordis',
    'tool-plugin-manager', 'agent-instructions', 'tool-fs', 'tool-fs-search', 'compaction']) assert.ok(plugins.has(id), id)
  for (const id of ['progress-updates', 'tool-todo', 'tool-goal', 'tool-jobs', 'tool-subagent', 'tool-schedule']) {
    assert.equal(plugins.has(id), false, id)
  }
  assert.equal(plugins.get('tool-fs').config.applyPatch, false)
  assert.equal(plugins.get('tool-pwsh').disabled, "process.platform !== 'win32'")
  assert.equal(plugins.get('tool-bash').disabled, "process.platform === 'win32'")
  for (const id of ['tool-pwsh', 'tool-bash']) assert.equal(plugins.get(id).config.enableRunInBackground, false)
})
