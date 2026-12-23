const MAESTRO_TARGET = 'non-production'
const PRODUCTION_HOSTS = new Set(['cleanmymap.fr', 'www.cleanmymap.fr'])

function parseHttpUrl(value, name) {
  try {
    const url = new URL(String(value ?? '').trim())
    if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('unsupported protocol')
    return url
  } catch {
    throw new Error(`MAESTRO_TARGET_INVALID: ${name} must be an absolute HTTP(S) URL.`)
  }
}

function isProductionHost(hostname) {
  const host = hostname.toLowerCase()
  return PRODUCTION_HOSTS.has(host) || host.endsWith('.cleanmymap.fr')
}

function resolveMaestroVariant(config, env = process.env) {
  const target = String(env.CMM_MAESTRO_TARGET ?? '').trim()
  if (!target) return null
  if (target !== MAESTRO_TARGET) {
    throw new Error(`MAESTRO_TARGET_INVALID: CMM_MAESTRO_TARGET must be ${MAESTRO_TARGET}.`)
  }

  const clerkKey = String(env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY ?? '').trim()
  if (!clerkKey.startsWith('pk_test_')) {
    throw new Error('MAESTRO_TARGET_INVALID: Maestro builds require a Clerk test publishable key.')
  }

  const apiUrl = parseHttpUrl(env.EXPO_PUBLIC_WEB_APP_URL, 'EXPO_PUBLIC_WEB_APP_URL')
  if (isProductionHost(apiUrl.hostname)) {
    throw new Error('MAESTRO_TARGET_INVALID: Maestro builds cannot target the production CleanMyMap API.')
  }
  if (apiUrl.protocol === 'http:' && !['localhost', '127.0.0.1', '10.0.2.2', '[::1]'].includes(apiUrl.hostname.toLowerCase())) {
    throw new Error('MAESTRO_TARGET_INVALID: non-local Maestro API endpoints must use HTTPS.')
  }

  parseHttpUrl(env.EXPO_PUBLIC_SUPABASE_URL, 'EXPO_PUBLIC_SUPABASE_URL')
  if (!String(env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '').trim()) {
    throw new Error('MAESTRO_TARGET_INVALID: EXPO_PUBLIC_SUPABASE_ANON_KEY is required for the non-production build.')
  }

  const androidPackage = String(config?.android?.package ?? '').trim()
  const iosBundleIdentifier = String(config?.ios?.bundleIdentifier ?? '').trim()
  if (!androidPackage || !iosBundleIdentifier || androidPackage.endsWith('.maestro') || iosBundleIdentifier.endsWith('.maestro')) {
    throw new Error('MAESTRO_TARGET_INVALID: the product native identifiers are missing or already variant-qualified.')
  }

  return {
    target: MAESTRO_TARGET,
    name: `${String(config.name ?? 'CleanMyMap').trim()} E2E`,
    androidPackage: `${androidPackage}.maestro`,
    iosBundleIdentifier: `${iosBundleIdentifier}.maestro`,
  }
}

module.exports = { MAESTRO_TARGET, isProductionHost, resolveMaestroVariant }
