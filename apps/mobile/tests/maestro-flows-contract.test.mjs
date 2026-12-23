import assert from 'node:assert/strict'
import test from 'node:test'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const yaml = require('js-yaml')
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../.maestro')
const files = []
function collect(folder) {
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    const absolute = path.join(folder, entry.name)
    if (entry.isDirectory()) collect(absolute)
    else if (entry.name.endsWith('.yaml')) files.push(absolute)
  }
}
collect(root)

function documents(file) {
  return yaml.loadAll(readFileSync(file, 'utf8'))
}
function strings(value, result = []) {
  if (typeof value === 'string') result.push(value)
  else if (Array.isArray(value)) value.forEach((item) => strings(item, result))
  else if (value && typeof value === 'object') Object.values(value).forEach((item) => strings(item, result))
  return result
}

test('every flow targets only the suffixed non-production native app and preserves session state', () => {
  assert.equal(files.length, 8)
  for (const file of files) {
    const [header, ...commands] = documents(file)
    assert.equal(header.appId, 'fr.cleanmymap.app.maestro', path.relative(root, file))
    const content = strings(commands).join('\n')
    assert.doesNotMatch(content, /cleanmymap\.fr|pk_live_|clearState|clearKeychain|deleteKeychain|clearAppData/i)
  }
})

test('platform suites resolve their referenced flows and cover only read-only or guarded scenarios', () => {
  for (const platform of ['android', 'ios']) {
    const suitePath = path.join(root, 'suites', `${platform}-authenticated.yaml`)
    const [suite, ...steps] = documents(suitePath)
    assert.equal(suite.appId, 'fr.cleanmymap.app.maestro')
    const refs = strings(steps).filter((value) => value.startsWith('../flows/'))
    assert.equal(refs.length, 3)
    for (const ref of refs) assert.equal(existsSync(path.resolve(path.dirname(suitePath), ref)), true, ref)
    assert.ok(refs.some((ref) => ref.includes(`/${platform}/gps-permission-denied.yaml`)))
    assert.ok(refs.includes('../flows/signalement-validation-recovery.yaml'))
  }
  const signedOutPath = path.join(root, 'suites', 'signed-out.yaml')
  const [signedOut, ...steps] = documents(signedOutPath)
  assert.equal(signedOut.appId, 'fr.cleanmymap.app.maestro')
  assert.ok(strings(steps).includes('../flows/signed-out-gate.yaml'))
})

test('the negative scenarios assert no-match lookup, client-side form validation and denied-GPS recovery', () => {
  const all = files.map((file) => readFileSync(file, 'utf8')).join('\n')
  assert.match(all, /Aucune action ne correspond à votre recherche/)
  assert.match(all, /Indiquez un lieu et une position valide/)
  assert.match(all, /Permission GPS premier plan refusée/)
  assert.match(all, /mobile-tab-map/)
})
