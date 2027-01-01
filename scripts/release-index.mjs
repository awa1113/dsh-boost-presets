// Run AFTER committing both packages, then commit the generated files separately.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const root = resolve(import.meta.dirname, '..')
const repository = 'https://github.com/awa1113/dsh-boost-presets'
const source = `git+${repository}.git`
const packages = ['standard-boost', 'astra-lite']

// Use the same validator and Git spec builder as the installed DSH version.
export async function generate(git, previous = { format: 1, title: 'DSH Boost Presets', plugins: [] }) {
  if (!process.env.DSH_INSTALL_DIR) throw Error('Set DSH_INSTALL_DIR to the installed @deepseek-ai/dsh package directory.')
  const req = createRequire(resolve(process.env.DSH_INSTALL_DIR, 'package.json'))
  const { parseMarketIndex, marketInstallTarget } = await import(pathToFileURL(req.resolve('@deepseek-ai/dsh-plugin-market-index')).href)
  parseMarketIndex(previous, source)
  const commit = git('rev-parse', 'HEAD').trim()
  const publishTimestamp = Number(git('show', '-s', '--format=%ct', commit))
  const index = { ...previous, plugins: [...previous.plugins] }
  for (const id of packages) {
    const directory = `packages/${id}`
    const read = file => git('show', `${commit}:${directory}/${file}`)
    const { name, version, engines, dsh } = JSON.parse(read('package.json'))
    if (name !== `dsh-${id}` || !dsh?.bundle?.patch) throw Error(`Invalid bundle: ${directory}`)
    const pos = index.plugins.findIndex(plugin => plugin.name === name)
    const versions = index.plugins[pos]?.versions ?? []
    const existing = versions.find(v => v.version === version)
    if (existing) {
      const tree = ref => git('rev-parse', `${ref}:${directory}`).trim()
      if (tree(existing.source.commit) !== tree(commit)) throw Error(`Bump ${name}: ${version} already points to different content.`)
      continue
    }
    const en = JSON.parse(read('locale/en.json')).meta
    const zh = JSON.parse(read('locale/zh.json')).meta
    const entry = {
      name,
      title: { en: en.title, zh: zh.title },
      description: { en: en.description, zh: zh.description },
      icon: `data:image/svg+xml;base64,${Buffer.from(read('icon.svg')).toString('base64')}`,
      repository: { url: repository, directory },
      versions: [{ version, publishTimestamp, source: { type: 'git', url: repository, commit, path: directory }, engines }, ...versions],
    }
    if (pos === -1) index.plugins.push(entry)
    else index.plugins[pos] = entry
  }
  const parsed = parseMarketIndex(index, source)
  const lines = ['# DSH 插件安装 / Install', '', '在 DSH「插件 → 添加插件」中分别粘贴所需插件的完整地址。安装后新建会话选择预设。', '',
    'Paste one complete URL at a time in **Plugins → Add plugin**. Open a new session to select the preset.', '']
  for (const plugin of parsed.plugins) {
    const latest = plugin.versions[0]
    if (latest.version !== index.plugins.find(p => p.name === plugin.name).versions[0].version) throw Error(`Expected a newer version for ${plugin.name}.`)
    lines.push(`## ${plugin.name} · ${latest.version}`, '', '```text', marketInstallTarget(plugin.name, latest).spec, '```', '')
  }
  lines.push('## 更新与移除 / Updates and removal', '',
    '启用「自定义插件索引」后，在「发现」的索引源设置中添加下方地址。刷新索引后，出现新版本时可更新。在已安装插件列表中可分别禁用或移除。', '',
    'With **Custom plugin indexes** enabled, add this index in **Discover** and refresh for new versions. Disable or remove either bundle independently in Plugins.', '',
    '```text', source, '```', '')
  return { index, install: lines.join('\n') }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' })
  if (git('status', '--porcelain', '--', 'packages').trim()) throw Error('Commit all package changes before indexing.')
  const output = join(root, 'index.json')
  const { index, install } = await generate(git, existsSync(output) ? JSON.parse(readFileSync(output, 'utf8')) : undefined)
  writeFileSync(output, JSON.stringify(index, null, 2) + '\n')
  writeFileSync(join(root, 'INSTALL.md'), install)
  console.log(install)
}
