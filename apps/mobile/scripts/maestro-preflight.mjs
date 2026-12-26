import { spawnSync } from 'node:child_process'

const APP_ID = 'fr.cleanmymap.app.maestro'

function run(command, args) {
  return spawnSync(command, args, { encoding: 'utf8', windowsHide: true, timeout: 10_000 })
}

function commandAvailable(command) {
  const result = run(process.platform === 'win32' ? 'where.exe' : 'which', [command])
  return result.status === 0
}

function block(reason) {
  return { status: 'BLOCKED', reason }
}

export function evaluateMaestroPreflight({ platform, device, hasMaestro, hasAdb, hasXcrun, devicesResult, appResult } = {}) {
  if (!['android', 'ios'].includes(platform)) return block('Choisir --platform=android ou --platform=ios.')
  if (!hasMaestro) return block('Maestro CLI est absent (commande maestro introuvable).')

  if (platform === 'android') return evaluateAndroidPreflight({ platform, device, hasAdb, devicesResult, appResult })
  return evaluateIosPreflight({ platform, device, hasXcrun, devicesResult, appResult })
}

function evaluateAndroidPreflight({ platform, device, hasAdb, devicesResult, appResult }) {
  if (!hasAdb) return block('Android ADB est absent (commande adb introuvable).')
  if (devicesResult?.status !== 0) return block('ADB ne peut pas inventorier les appareils.')
  const online = String(devicesResult.stdout ?? '').split(/\r?\n/)
    .slice(1).map((line) => line.trim().split(/\s+/))
    .filter((parts) => parts.length > 1 && parts[1] === 'device').map((parts) => parts[0])
  if (!online.length) return block('Aucun appareil Android ADB en ligne. Démarrer/connecter une cible avant le préflight.')
  if (device && !online.includes(device)) return block(`La cible Android ${device} n’est pas en ligne dans ADB.`)
  if (!device && online.length > 1) return block(`Plusieurs cibles Android sont en ligne (${online.join(', ')}); fournir --device.`)
  const selected = device || online[0]
  if (appResult?.status !== 0 || !String(appResult.stdout ?? '').includes('package:')) {
    return block(`Le build E2E ${APP_ID} n’est pas installé sur ${selected}; installer un build non production avant Maestro.`)
  }
  return { status: 'READY', platform, device: selected, appId: APP_ID }
}

function evaluateIosPreflight({ platform, device, hasXcrun, devicesResult, appResult }) {
  if (process.platform !== 'darwin' && !hasXcrun) return block('iOS nécessite macOS et Xcode (xcrun simctl introuvable).')
  if (!hasXcrun) return block('xcrun simctl est absent; installer/configurer Xcode sur macOS.')
  if (devicesResult?.status !== 0) return block('simctl ne peut pas inventorier les simulateurs démarrés.')
  let parsed
  try { parsed = JSON.parse(String(devicesResult.stdout ?? '{}')) }
  catch { return block('simctl a renvoyé un inventaire de simulateurs invalide.') }
  const booted = Object.values(parsed.devices ?? {}).flat().filter((item) => item.state === 'Booted').map((item) => item.udid)
  if (!booted.length) return block('Aucun simulateur iOS démarré. Démarrer une cible avant le préflight.')
  if (device && !booted.includes(device)) return block(`Le simulateur iOS ${device} n’est pas démarré.`)
  if (!device && booted.length > 1) return block(`Plusieurs simulateurs iOS sont démarrés (${booted.join(', ')}); fournir --device.`)
  const selected = device || booted[0]
  if (appResult?.status !== 0 || !String(appResult.stdout ?? '').trim()) {
    return block(`Le build E2E ${APP_ID} n’est pas installé sur ${selected}; installer un build non production avant Maestro.`)
  }
  return { status: 'READY', platform, device: selected, appId: APP_ID }
}

export function runMaestroPreflight({ platform, device } = {}) {
  const hasMaestro = commandAvailable('maestro')
  const hasAdb = platform === 'android' && commandAvailable('adb')
  const hasXcrun = platform === 'ios' && commandAvailable('xcrun')
  let devicesResult
  let appResult

  if (hasAdb) {
    devicesResult = run('adb', ['devices'])
    const online = String(devicesResult.stdout ?? '').split(/\r?\n/).slice(1).map((line) => line.trim().split(/\s+/)).filter((parts) => parts.length > 1 && parts[1] === 'device').map((parts) => parts[0])
    const selected = device || (online.length === 1 ? online[0] : undefined)
    if (selected) appResult = run('adb', ['-s', selected, 'shell', 'pm', 'path', APP_ID])
  } else if (hasXcrun) {
    devicesResult = run('xcrun', ['simctl', 'list', 'devices', 'booted', '--json'])
    try {
      const parsed = JSON.parse(String(devicesResult.stdout ?? '{}'))
      const online = Object.values(parsed.devices ?? {}).flat().filter((item) => item.state === 'Booted').map((item) => item.udid)
      const selected = device || (online.length === 1 ? online[0] : undefined)
      if (selected) appResult = run('xcrun', ['simctl', 'get_app_container', selected, APP_ID, 'app'])
    } catch { /* The classifier reports the malformed simctl inventory. */ }
  }

  return evaluateMaestroPreflight({ platform, device, hasMaestro, hasAdb, hasXcrun, devicesResult, appResult })
}
