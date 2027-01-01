import assert from 'node:assert/strict'
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire, registerHooks } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const cli = process.env.DSH_INSTALL_DIR
assert(cli, 'Set DSH_INSTALL_DIR to the @deepseek-ai/dsh installation directory')
const req = createRequire(resolve(cli, 'package.json'))
const host = req('./package.json')
assert.equal(host.name, '@deepseek-ai/dsh', 'DSH_INSTALL_DIR must point to the CLI package')
export const dshVersion = host.version
const original = process.cwd()
export async function withSdk(ids, run, { grill, catalogLimit, staticGrill } = {}) {
  assert.ok(ids.every(id => ['standard-boost', 'astra-lite'].includes(id)))
  const packageDir = id => join(import.meta.dirname, '..', 'packages', id)
  const bundle = name => dirname(req.resolve(`@deepseek-ai/dsh-${name}/package.json`))
  const label = 'preset smoke test'
  const home = mkdtempSync(join(tmpdir(), 'dsh-presets-test-'))
  // Resolve only this test composition's packages, without creating OS links
  // or copying the host SDK (which would also duplicate Cordis identities).
  const local = new Map(ids.map(id => [`dsh-${id}`, packageDir(id)]))
  if (grill) local.set('dsh-grill-deck', grill)
  const configBase = pathToFileURL(home).href + '/'
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      if (!context.parentURL?.startsWith(configBase)) return next(specifier, context)
      const dir = local.get(specifier)
      if (dir) return next(pathToFileURL(join(dir, 'index.js')).href, context)
      if (specifier.startsWith('@deepseek-ai/')) {
        return { url: pathToFileURL(req.resolve(specifier)).href, shortCircuit: true }
      }
      return next(specifier, context)
    },
  })
  let ctx
  try {
    process.chdir(home)
    for (const key of Object.keys(process.env)) {
      if (/^(DSH_|DEEPSEEK_|OPENAI_|ANTHROPIC_)/i.test(key)) delete process.env[key]
    }
    Object.assign(process.env, { DSH_HOME: home, DSH_AGENTS_HOME: home, HOME: home, USERPROFILE: home, DSH_INSTALL_DIR: cli })
    globalThis.fetch = () => { throw new Error('Unexpected HTTP request in offline test') }
    const load = name => import(pathToFileURL(req.resolve(`@deepseek-ai/dsh-${name}`)).href)
    const { boot, loadOverlayPatches } = await load('app-boot')
    const { scopeOf } = await load('scope')
    const { agentEvents } = await load('agent')
    const { createUserMessage } = await load('llm')
    const { ToolStep } = await load('tools/pipeline')
    const { renderContextSections } = await load('system-prompt')
    const root = join(home, 'cordis.yml')
    writeFileSync(root, '[]\n')
    const patches = [
      ...['base', 'sdk-app', 'sdk-preset'].map(name => join(bundle(name), 'cordis.patch.yml')),
      join(bundle('sdk-preset'), 'presets', 'standard.patch.yml'),
      ...ids.map(id => join(packageDir(id), 'cordis.patch.yml')),
    ].flatMap(file => loadOverlayPatches(label, file))
    if (grill) {
      assert.equal(createRequire(join(grill, 'package.json'))('./package.json').name, 'dsh-grill-deck')
      patches.push(...loadOverlayPatches(label, join(grill, 'cordis.patch.yml')))
    }
    // Compatibility preflight reads manifests directly from disk. Pin the
    // same versions as the resolver, not packages in a parent of TEMP.
    const installed = dirname(bundle('agent-preset'))
    function pin(rows) {
      for (const row of rows) {
        const name = row.name
        if (name?.startsWith('@deepseek-ai/') || local.has(name)) {
          const pkg = name.split('/').slice(0, name.startsWith('@') ? 2 : 1).join('/')
          const dir = join(home, 'node_modules', pkg)
          mkdirSync(dir, { recursive: true })
          const source = local.get(pkg) ?? join(installed, pkg.split('/')[1])
          copyFileSync(join(source, 'package.json'), join(dir, 'package.json'))
        }
        if (row.insert) pin(row.insert)
        if (row.group) pin(row.config)
        if (row.config?.plugins) pin(row.config.plugins)
      }
    }
    pin(patches)
    const astra = patches.flatMap(p => p.insert ?? []).find(p => p.id === 'preset-astra-lite')?.config.plugins
    if (catalogLimit !== undefined) {
      assert([100, 120, 160].includes(catalogLimit))
      astra.find(p => p.id === 'tool-skill').config.catalogDescriptionMaxLength = catalogLimit
    }
    if (staticGrill) {
      astra.find(p => p.id === 'planning').config.find(p => p.id === 'astra-lite').config.deferGrill = false
    }
    for (const id of ['sdk-app-startup', 'sdk-jsonrpc-server', 'hmr', 'otel', 'session-telemetry-otel', 'llm-pi-ai', 'plugin-recommendations', 'creation-recommendations', 'plugin-manager']) {
      patches.push({ id, disabled: true })
    }
    patches.push({ id: 'schedule', inject: [] })
    // Only test availability of the management tool; never contact a real profile.
    ctx = await boot(label, root, patches, rootCtx => {
      rootCtx.provide('profileContext', { dir: home, name: 'offline', installAnchor: join(cli, 'package.json') })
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
    const options = id => ({
      agentOptions: { provider: 'deepseek', model: 'deepseek-flash' },
      setup: async agentCtx => { await ctx.agentPresets.mount(agentCtx, id) },
    })
    await run({ ctx, home, scopeOf, agentEvents, createUserMessage, ToolStep, renderContextSections, options })
  } finally {
    await ctx?.fiber.dispose()
    hooks.deregister()
    process.chdir(original)
    rmSync(home, { recursive: true, force: true })
  }
}
