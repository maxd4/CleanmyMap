import { expect, it } from 'vitest'
import { MOBILE_DESTINATION_REGISTRY, MOBILE_DESTINATIONS, MOBILE_SHELL_SURFACE_STORAGE_KEY, MOBILE_WEB_BRIDGE_PATHS } from '../navigation/mobile-shell-contract'
import { PLANNED_CAPABILITIES } from '../navigation/planned-capabilities-contract'

function assertWebBridgeContract() {
  expect(MOBILE_WEB_BRIDGE_PATHS).toEqual({
    map: '/actions/map',
    organizeAction: '/actions/new',
    reportWaste: '/signalement',
    profile: '/profil',
    settings: '/reglages',
    search: '/explorer',
    feedback: '/sections/feedback',
    network: '/sections/annuaire',
    community: '/sections/messagerie',
  })
  expect(MOBILE_SHELL_SURFACE_STORAGE_KEY).toContain('mobile.shell.surface')
}

it('keeps five implemented native destinations explicit and ordered', () => {
    expect(MOBILE_DESTINATIONS.map(({ id }) => id)).toEqual(['home', 'map', 'act', 'network', 'account'])
    expect(MOBILE_DESTINATIONS.map(({ label }) => label)).toEqual(['Accueil', 'Carte', 'Agir', 'Réseau', 'Compte'])
    expect(MOBILE_DESTINATION_REGISTRY.planned.map(({ id }) => id)).toEqual(['learn'])
    expect(MOBILE_DESTINATIONS.length).toBeLessThanOrEqual(5)
})

it('bridges lightweight actions to existing web surfaces', assertWebBridgeContract)

it('keeps deferred mobile capabilities explicit and unique', () => {
  expect(PLANNED_CAPABILITIES.map(({ id }) => id)).toEqual([
    'post-action-summary',
    'action-management',
    'notifications',
    'discussions',
    'route-planning',
    'impacts-reports',
  ])
  expect(new Set(PLANNED_CAPABILITIES.map(({ id }) => id)).size).toBe(PLANNED_CAPABILITIES.length)
  for (const capability of PLANNED_CAPABILITIES) {
    expect(capability.title).not.toBe('')
    expect(capability.subtitle).not.toBe('')
    expect(capability.description).not.toBe('')
  }
})
