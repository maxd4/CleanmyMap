import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { resolveMaestroVariant } from './maestro-runtime-config.cjs'
import { runMaestroPreflight } from './maestro-preflight.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const preflightOnly = args.includes('--preflight')
const platform = args.find((item) => item.startsWith('--platform='))?.slice('--platform='.length)
const device = args.find((item) => item.startsWith('--device='))?.slice('--device='.length)
const suite = args.find((item) => item.startsWith('--suite='))?.slice('--suite='.length)

function loadLocalEnv() {
  try {
    const contents = readFileSync(path.join(root, '.env'), 'utf8')
    for (const line of contents.split(/\r?\n/)) {
      const match = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/)
      if (!match || process.env[match[1]] !== undefined) continue
      let value = match[2]
      if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1)
      process.env[match[1]] = value
    }
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error
  }
}

if (!['android', 'ios'].includes(platform)) {
  console.error('MAESTRO_PREFLIGHT: BLOCKED — fournir --platform=android ou --platform=ios.')
  process.exitCode = 2
} else if (!preflightOnly && !['authenticated', 'signed-out'].includes(suite)) {
  console.error('MAESTRO_PREFLIGHT: BLOCKED — fournir --suite=authenticated ou --suite=signed-out.')
  process.exitCode = 2
} else {
  loadLocalEnv()
  try {
    const config = { name: 'CleanMyMap', android: { package: 'fr.cleanmymap.app' }, ios: { bundleIdentifier: 'fr.cleanmymap.app' } }
    const variant = resolveMaestroVariant(config, process.env)
    if (!preflightOnly && !variant) throw new Error('Définir CMM_MAESTRO_TARGET=non-production et les variables de test locales avant de construire/lancer Maestro.')
    if (variant && (variant.androidPackage !== 'fr.cleanmymap.app.maestro' || variant.iosBundleIdentifier !== 'fr.cleanmymap.app.maestro')) {
      throw new Error('Les identifiants natifs du build Maestro ne correspondent pas au contrat attendu.')
    }
  } catch (error) {
    console.error(`MAESTRO_PREFLIGHT: BLOCKED — ${error.message}`)
    process.exitCode = 2
  }

  if (!process.exitCode) {
    const result = runMaestroPreflight({ platform, device })
    console.log(`MAESTRO_PREFLIGHT: ${result.status}${result.device ? ` — ${result.platform} ${result.device}, ${result.appId}` : ` — ${result.reason}`}`)
    if (result.status !== 'READY') process.exitCode = 2
    else if (!preflightOnly) {
      const flow = `.maestro/suites/${suite === 'signed-out' ? 'signed-out' : `${platform}-authenticated`}.yaml`
      const command = spawnSync('maestro', ['--platform', platform, ...(device ? ['--device', device] : []), 'test', flow], {
        cwd: root, stdio: 'inherit', windowsHide: true,
      })
      if (command.error) {
        console.error(`MAESTRO_RUN: BLOCKED — ${command.error.message}`)
        process.exitCode = 2
      } else process.exitCode = command.status ?? 1
    }
  }
}
