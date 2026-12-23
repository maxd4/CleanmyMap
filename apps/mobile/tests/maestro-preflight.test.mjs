import assert from 'node:assert/strict'
import test from 'node:test'
import { evaluateMaestroPreflight } from '../scripts/maestro-preflight.mjs'

const androidDevices = { status: 0, stdout: 'List of devices attached\nemulator-5554 device\n' }
const androidApp = { status: 0, stdout: 'package:/data/app/fr.cleanmymap.app.maestro/base.apk\n' }
const iosDevices = { status: 0, stdout: JSON.stringify({ devices: { 'iOS 26.2': [{ udid: 'sim-1', state: 'Booted' }] } }) }
const iosApp = { status: 0, stdout: '/Applications/Simulator.app/Containers/Bundle/Application/app' }

test('Android requires Maestro, ADB, one online target and the isolated app installed', () => {
  assert.equal(evaluateMaestroPreflight({ platform: 'android', hasMaestro: false }).status, 'BLOCKED')
  assert.equal(evaluateMaestroPreflight({ platform: 'android', hasMaestro: true, hasAdb: false }).status, 'BLOCKED')
  assert.equal(evaluateMaestroPreflight({ platform: 'android', hasMaestro: true, hasAdb: true, devicesResult: { status: 0, stdout: 'List of devices attached\n' } }).status, 'BLOCKED')
  const ready = evaluateMaestroPreflight({ platform: 'android', hasMaestro: true, hasAdb: true, devicesResult: androidDevices, appResult: androidApp })
  assert.deepEqual(ready, { status: 'READY', platform: 'android', device: 'emulator-5554', appId: 'fr.cleanmymap.app.maestro' })
  assert.equal(evaluateMaestroPreflight({ platform: 'android', hasMaestro: true, hasAdb: true, devicesResult: androidDevices, appResult: { status: 1, stdout: '' } }).status, 'BLOCKED')
})

test('ambiguous Android and iOS targets require an explicit device', () => {
  const manyAndroid = { status: 0, stdout: 'List of devices attached\na device\nb device\n' }
  assert.equal(evaluateMaestroPreflight({ platform: 'android', hasMaestro: true, hasAdb: true, devicesResult: manyAndroid }).status, 'BLOCKED')
  const manyIos = { status: 0, stdout: JSON.stringify({ devices: { iOS: [{ udid: 'sim-1', state: 'Booted' }, { udid: 'sim-2', state: 'Booted' }] } }) }
  assert.equal(evaluateMaestroPreflight({ platform: 'ios', hasMaestro: true, hasXcrun: true, devicesResult: manyIos }).status, 'BLOCKED')
})

test('iOS requires Xcode simctl, a booted simulator and the isolated app installed', () => {
  assert.equal(evaluateMaestroPreflight({ platform: 'ios', hasMaestro: true, hasXcrun: false }).status, 'BLOCKED')
  const ready = evaluateMaestroPreflight({ platform: 'ios', hasMaestro: true, hasXcrun: true, devicesResult: iosDevices, appResult: iosApp })
  assert.deepEqual(ready, { status: 'READY', platform: 'ios', device: 'sim-1', appId: 'fr.cleanmymap.app.maestro' })
  assert.equal(evaluateMaestroPreflight({ platform: 'ios', hasMaestro: true, hasXcrun: true, devicesResult: iosDevices, appResult: { status: 1, stdout: '' } }).status, 'BLOCKED')
})
