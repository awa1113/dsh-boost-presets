import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'

for (const id of ['astra-lite', 'standard-boost']) {
  test(`${id}: all runtime modules and bundle assets are shipped`, () => {
    const dir = new URL(`../packages/${id}/`, import.meta.url)
    const manifest = JSON.parse(readFileSync(new URL('package.json', dir), 'utf8'))
    const required = [manifest.dsh.bundle.patch.slice(2), 'README.md', 'icon.svg', 'locale/*.json',
      ...readdirSync(dir).filter(name => name.endsWith('.js'))]
    for (const file of required) assert(manifest.files.includes(file), `missing ${file}`)
    for (const lang of ['zh', 'en']) {
      assert(JSON.parse(readFileSync(new URL(`locale/${lang}.json`, dir), 'utf8')).meta.description)
    }
  })
}
