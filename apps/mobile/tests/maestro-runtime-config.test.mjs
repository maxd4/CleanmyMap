import assert from 'node:assert/strict'
import test from 'node:test'
import { createRequire } from 'node:module'
import { resolveMaestroVariant } from '../scripts/maestro-runtime-config.cjs'

const config = { name: 'CleanMyMap', android: { package: 'fr.cleanmymap.app' }, ios: { bundleIdentifier: 'fr.cleanmymap.app' } }
const require = createRequire(import.meta.url)
const safeEnv = {
  CMM_MAESTRO_TARGET: 'non-production',
  EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY: 'pk_test_example',
  EXPO_PUBLIC_WEB_APP_URL: 'https://staging.example.test',
  EXPO_PUBLIC_SUPABASE_URL: 'https://example-test.supabase.co',
  EXPO_PUBLIC_SUPABASE_ANON_KEY: 'public-test-key',
}

test('native ids are unchanged unless the explicit Maestro variant is selected', () => {
  assert.equal(resolveMaestroVariant(config, {}), null)
})

test('the explicit non-production variant gets distinct app identities', () => {
  assert.deepEqual(resolveMaestroVariant(config, safeEnv), {
    target: 'non-production',
    name: 'CleanMyMap E2E',
    androidPackage: 'fr.cleanmymap.app.maestro',
    iosBundleIdentifier: 'fr.cleanmymap.app.maestro',
  })
})

test('Expo config applies the isolated identity only to an explicit safe build', () => {
  const expoConfig = require('../app.config.js')
  const ordinary = expoConfig({ config }, {})
  assert.equal(ordinary.android.package, 'fr.cleanmymap.app')
  assert.equal(ordinary.ios.bundleIdentifier, 'fr.cleanmymap.app')
  const previous = Object.fromEntries(Object.keys(safeEnv).map((key) => [key, process.env[key]]))
  Object.assign(process.env, safeEnv)
  let isolated
  try { isolated = expoConfig({ config }) }
  finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  }
  assert.equal(isolated.android.package, 'fr.cleanmymap.app.maestro')
  assert.equal(isolated.ios.bundleIdentifier, 'fr.cleanmymap.app.maestro')
  assert.equal(isolated.extra.maestro.target, 'non-production')
})

test('production APIs and live Clerk keys are rejected before build', () => {
  assert.throws(() => resolveMaestroVariant(config, { ...safeEnv, EXPO_PUBLIC_WEB_APP_URL: 'https://cleanmymap.fr' }), /cannot target the production/)
  assert.throws(() => resolveMaestroVariant(config, { ...safeEnv, EXPO_PUBLIC_WEB_APP_URL: 'https://api.cleanmymap.fr' }), /cannot target the production/)
  assert.throws(() => resolveMaestroVariant(config, { ...safeEnv, EXPO_PUBLIC_WEB_APP_URL: 'http://staging.example.test' }), /must use HTTPS/)
  assert.throws(() => resolveMaestroVariant(config, { ...safeEnv, EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY: 'pk_live_example' }), /Clerk test publishable key/)
})

test('incomplete or ambiguous non-production configuration is rejected', () => {
  assert.throws(() => resolveMaestroVariant(config, { ...safeEnv, EXPO_PUBLIC_SUPABASE_URL: '' }), /absolute HTTP\(S\) URL/)
  assert.throws(() => resolveMaestroVariant(config, { ...safeEnv, EXPO_PUBLIC_SUPABASE_ANON_KEY: '' }), /ANON_KEY is required/)
  assert.throws(() => resolveMaestroVariant(config, { ...safeEnv, CMM_MAESTRO_TARGET: 'production' }), /must be non-production/)
})
