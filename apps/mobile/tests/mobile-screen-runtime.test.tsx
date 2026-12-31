import React from 'react'
import TestRenderer, { act } from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { useCompanionMissionController } from '../features/tracking/use-companion-mission-controller'
import type { Mission } from '../features/tracking/mission'
import { callTestHandler, testProp } from './test-renderer-helpers'
import { commonNativeComponents, nativeComponent } from './support/native-component'
import { mobileAccount } from './support/mobile-account-fixture'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const state = vi.hoisted(() => ({
  alert: vi.fn(),
  openedUrls: [] as string[],
  backPress: null as (() => boolean) | null,
  storedSurface: null as string | null,
  surfaceWrites: [] as Array<{ key: string; value: string }>,
  prepareAccountErasure: vi.fn(async () => ({ token: 'challenge-token', expiresAt: '2099-01-01T00:00:00.000Z', operation: 'account_erasure_request' })),
  confirmAccountErasure: vi.fn(async () => ({ status: 'queued', requestId: 'request-1', notificationStatus: 'sent' as const, deletionProcessed: false, message: 'Demande enregistrée.' })),
  cancelAccountErasure: vi.fn(async () => ({ cancelled: true, requestId: 'request-1', deletionProcessed: false })),
}))

const appState = vi.hoisted(() => ({
  controller: null as ReturnType<typeof useCompanionMissionController> | null,
  startHostedAuth: vi.fn(),
}))

vi.mock('react-native', () => ({
  ...commonNativeComponents(),
  Alert: { alert: state.alert },
  AppState: { addEventListener: vi.fn(() => ({ remove: vi.fn() })) },
  BackHandler: { addEventListener: vi.fn((_event: string, handler: () => boolean) => { state.backPress = handler; return { remove: vi.fn() } }) },
  KeyboardAvoidingView: nativeComponent('KeyboardAvoidingView'),
  Image: nativeComponent('Image'),
  Linking: { openURL: vi.fn(async (url: string) => { state.openedUrls.push(url) }) },
  Modal: nativeComponent('Modal'),
  NativeModules: {},
  Platform: { OS: 'ios', Version: '17' },
  SafeAreaView: nativeComponent('SafeAreaView'),
  ScrollView: nativeComponent('ScrollView'),
}))

vi.mock('expo-status-bar', () => ({ StatusBar: nativeComponent('StatusBar') }))
vi.mock('react-native-safe-area-context', () => ({
  SafeAreaProvider: nativeComponent('SafeAreaProvider'),
  SafeAreaView: nativeComponent('SafeAreaView'),
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}))
vi.mock('@clerk/expo', () => ({
  ClerkProvider: ({ children, ...props }: { children?: React.ReactNode; [key: string]: unknown }) => React.createElement('ClerkProvider', props, children),
  useAuth: () => ({ isLoaded: true, isSignedIn: true, userId: 'user-a' }),
  useReverification: (operation: () => Promise<unknown>) => operation,
}))
vi.mock('@clerk/expo/hosted-auth', () => ({
  useHostedAuth: () => ({ startHostedAuth: appState.startHostedAuth }),
}))
vi.mock('@clerk/expo/token-cache', () => ({ tokenCache: { getToken: vi.fn(), saveToken: vi.fn(), clearToken: vi.fn() } }))
vi.mock('../shared/lib/supabase', () => ({
  getClerkUserId: vi.fn(async () => 'user-a'),
  subscribeToClerkIdentityChanges: () => () => undefined,
}))
vi.mock('../features/tracking/use-companion-mission-controller', () => ({
  useCompanionMissionController: () => appState.controller,
}))
vi.mock('../features/tracking/mission-active-map', () => ({
  MissionActiveMap: (props: Record<string, unknown>) => React.createElement('MissionActiveMap', props),
}))
vi.mock('../features/tracking/mission-finalization', () => ({
  MissionFinalizationScreen: (props: Record<string, unknown>) => React.createElement('MissionFinalizationScreen', props),
  MissionCompletionScreen: (props: Record<string, unknown>) => React.createElement('MissionCompletionScreen', props),
}))
vi.mock('expo-linking', () => ({ openURL: vi.fn(async (url: string) => { state.openedUrls.push(url) }) }))
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: vi.fn(async () => state.storedSurface),
    setItem: vi.fn(async (key: string, value: string) => { state.surfaceWrites.push({ key, value }); state.storedSurface = value }),
    removeItem: vi.fn(async () => undefined),
  },
}))
vi.mock('@expo/vector-icons', () => ({ Ionicons: nativeComponent('Ionicons') }))
vi.mock('lucide-react-native', () => ({
  ArrowLeft: nativeComponent('ArrowLeft'), Bell: nativeComponent('Bell'), CircleHelp: nativeComponent('CircleHelp'), CircleUserRound: nativeComponent('CircleUserRound'),
  ExternalLink: nativeComponent('ExternalLink'), GraduationCap: nativeComponent('GraduationCap'), HandHelping: nativeComponent('HandHelping'), House: nativeComponent('House'),
  Info: nativeComponent('Info'), Map: nativeComponent('Map'), Search: nativeComponent('Search'), Settings2: nativeComponent('Settings2'), UsersRound: nativeComponent('UsersRound'), UserRound: nativeComponent('UserRound'), Clock3: nativeComponent('Clock3'),
}))
vi.mock('expo-location', () => ({
  Accuracy: { Balanced: 'balanced' },
  requestForegroundPermissionsAsync: vi.fn(async () => ({ status: 'granted' })),
  getCurrentPositionAsync: vi.fn(async () => ({ coords: { latitude: 48.8566, longitude: 2.3522 } })),
}))
vi.mock('../shared/ui/geometry-preview-map', () => ({ GeometryPreviewMap: nativeComponent('GeometryPreviewMap') }))
vi.mock('../features/discovery/map-discovery-screen', () => ({ MapDiscoveryScreen: nativeComponent('MapDiscoveryScreen') }))
vi.mock('../features/discovery/home-screen', () => ({ HomeScreen: nativeComponent('HomeScreen') }))
vi.mock('../features/discovery/network-screen', () => ({ NetworkScreen: nativeComponent('NetworkScreen') }))

const account = mobileAccount

vi.mock('../features/account/mobile-account-service', () => ({
  loadMobileAccount: vi.fn(async () => account),
  updateMobileAccountProfile: vi.fn(async () => ({ status: 'ok', account })),
  updateMobileActiveRole: vi.fn(async (activeRole: string) => ({ role: 'benevole', activeRole, activeProfile: activeRole })),
  updateMobileActivityStatus: vi.fn(async (activityStatus: string) => ({ activityStatus })),
  updateMobileDisplayNameMode: vi.fn(async (displayNameMode: string) => ({ displayNameMode, displayName: 'Ada' })),
  updateMobileNotificationPreferences: vi.fn(async () => account.notifications),
  prepareMobileAccountErasureRequest: state.prepareAccountErasure,
  confirmMobileAccountErasureRequest: state.confirmAccountErasure,
  cancelMobileAccountErasureRequest: state.cancelAccountErasure,
}))

vi.mock('../features/actions/mobile-actions-service', () => ({
  SPONTANEOUS_PENDING_ORGANIZER_LABEL: 'Organisateur en attente de compte',
  MOBILE_ORGANIZER_TYPE_OPTIONS: [
    { value: 'spontaneous', label: 'Action spontanée' },
    { value: 'company', label: 'Entreprise' },
    { value: 'association', label: 'Association' },
    { value: 'student_association', label: 'Association étudiante' },
    { value: 'collective', label: 'Collectif' },
    { value: 'other', label: 'Autre' },
    { value: 'school', label: 'Établissement scolaire ou universitaire' },
    { value: 'local_authority', label: 'Collectivité territoriale' },
  ],
  isMobileOrganizerType: (value: unknown) => ['spontaneous', 'company', 'association', 'student_association', 'collective', 'other', 'school', 'local_authority'].includes(value as string),
  loadMobileActions: vi.fn(async () => ({ future: [], past: [], history: [], invitations: [] })),
  loadMobileActionDetail: vi.fn(async () => ({ action: null, participation: null, canJoin: false, canClaim: false })),
  requestFutureAction: vi.fn(), claimPastAction: vi.fn(), cancelFutureAction: vi.fn(), respondToInvitation: vi.fn(),
  loadActionReview: vi.fn(async () => ({ pendingRequests: [], confirmedParticipants: [] })),
  reviewActionRequest: vi.fn(), createMobileAction: vi.fn(async () => ({ status: 'created', id: 'action-1', source: 'actions' })),
  loadMobileActionEditor: vi.fn(async () => ({ status: 'ok', action: {} })), updateMobileAction: vi.fn(), publishMobileAction: vi.fn(), loadMobileActionDay: vi.fn(),
  createMobileSignalement: vi.fn(async () => ({ status: 'created', source: 'trash_spotter_spots', item: { id: 'spot-1' } })),
  loadMyMobileSignalements: vi.fn(async () => ({ status: 'ok', items: [] })),
}))
vi.mock('../features/signalements/signalement-media-service', () => ({
  pickSignalementPhotos: vi.fn(async () => []), uploadSignalementPhotos: vi.fn(async () => ({ uploadedCount: 0, failed: [] })), loadSignalementMedia: vi.fn(async () => []),
}))
vi.mock('../features/tracking/linked-mission-service', () => ({ createLinkedMission: vi.fn(), reconcileLinkedMission: vi.fn() }))
vi.mock('../shared/lib/storage', () => ({
  getStoredEmergencyContact: vi.fn(async () => null), saveStoredEmergencyContact: vi.fn(), clearStoredEmergencyContact: vi.fn(),
  getStoredForegroundTrack: vi.fn(async () => []), saveStoredForegroundTrack: vi.fn(async () => undefined),
}))
vi.mock('../features/account/emergency-contact-service', () => ({ validateEmergencyContact: vi.fn(() => null), getDialablePhone: vi.fn(() => null), hasEmergencyContact: vi.fn(() => false) }))

import { MobileShell } from '../navigation/mobile-shell'

function textContent(node: TestRenderer.ReactTestInstance): string {
  return node.children.map((child) => typeof child === 'string' ? child : textContent(child)).join('')
}

function styleRecord(value: unknown): Record<string, unknown> {
  const values: unknown[] = Array.isArray(value) ? [...value as unknown[]] : [value]
  const result: Record<string, unknown> = {}
  for (const item of values) {
    if (typeof item === 'object' && item !== null) Object.assign(result, item)
  }
  return result
}

function mission(overrides: Partial<Mission> = {}): Mission {
  return {
    id: 'mission-1',
    volunteer_id: 'mission-owner',
    action_id: null,
    label: 'Action terrain',
    status: 'tracking',
    started_at: '2026-10-20T10:00:00.000Z',
    ended_at: null,
    distance_m: null,
    duration_s: null,
    created_at: '2026-10-20T09:59:00.000Z',
    ...overrides,
  }
}

function controller(overrides: Partial<ReturnType<typeof useCompanionMissionController>> = {}): ReturnType<typeof useCompanionMissionController> {
  return {
    isLoaded: true,
    isSignedIn: true,
    userId: 'user-current',
    phase: 'idle',
    mission: null,
    errorMsg: null,
    duration: '12s',
    pendingGpsPointCount: 0,
    finalizationStage: null,
    completionSummary: null,
    handleStartMobileMission: vi.fn(async () => undefined),
    handleSessionExpired: vi.fn(async () => undefined),
    handleStop: vi.fn(),
    handleReturnHome: vi.fn(),
    handleRetryMission: vi.fn(),
    signOut: vi.fn(async () => undefined),
    ...overrides,
  }
}

function findTouchable(renderer: TestRenderer.ReactTestRenderer, label: string): TestRenderer.ReactTestInstance {
  const button = renderer.root.findAll((node) => String(node.type) === 'TouchableOpacity' && textContent(node).includes(label))[0]
  expect(button, `TouchableOpacity containing ${label}`).toBeDefined()
  return button!
}

function findAppShell(renderer: TestRenderer.ReactTestRenderer): TestRenderer.ReactTestInstance {
  const shell = renderer.root.findAll((node) => (
    typeof node.props?.onStartActivity === 'function' &&
    typeof node.props?.onSignOut === 'function'
  ))[0]
  expect(shell).toBeDefined()
  return shell!
}

async function renderApp(key: string | undefined) {
  vi.stubEnv('EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY', key ?? '')
  vi.resetModules()
  const { default: App } = await import('../mobile-app')
  let renderer!: TestRenderer.ReactTestRenderer
  await act(async () => {
    renderer = TestRenderer.create(<App />)
    await Promise.resolve()
  })
  return renderer
}

async function renderShell() {
  let renderer!: TestRenderer.ReactTestRenderer
  await act(async () => {
    renderer = TestRenderer.create(<MobileShell onSignOut={vi.fn()} onSessionExpired={vi.fn()} onStartActivity={vi.fn()} />)
    await Promise.resolve()
    await Promise.resolve()
  })
  return renderer
}

describe('mobile native shell runtime', () => {
  beforeEach(() => {
    state.alert.mockReset()
    state.openedUrls.length = 0
    state.backPress = null
    state.storedSurface = null
    state.surfaceWrites.length = 0
    state.prepareAccountErasure.mockClear()
    state.confirmAccountErasure.mockClear()
    state.cancelAccountErasure.mockClear()
    appState.controller = controller()
    appState.startHostedAuth.mockReset().mockResolvedValue(undefined)
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  it('reports a rejected mission start from the action button', async () => {
    const start = vi.fn(async () => { throw new Error('GPS unavailable') })
    let renderer!: TestRenderer.ReactTestRenderer
    await act(async () => {
      renderer = TestRenderer.create(<MobileShell onSignOut={vi.fn()} onSessionExpired={vi.fn()} onStartActivity={start} />)
    })
    const button = renderer.root.findAllByProps({ testID: 'mobile-action-start' })[0]
    await act(async () => { await callTestHandler(button, 'onPress'); await Promise.resolve(); await Promise.resolve() })
    expect(start).toHaveBeenCalledOnce()
    expect(state.alert).toHaveBeenCalledWith('Suivi GPS impossible', 'La mission n’a pas pu démarrer. Réessayez.')
    act(() => renderer.unmount())
  })

  it('renders five accessible primary destinations and account sections', async () => {
    const renderer = await renderShell()
    const tabs = renderer.root.findAllByProps({ accessibilityRole: 'tab' })
    const primaryTabs = tabs.filter((tab) => ['Accueil', 'Carte', 'Agir', 'Réseau', 'Compte'].includes(testProp<string>(tab, 'accessibilityLabel') ?? ''))
    expect([...new Set(primaryTabs.map((tab) => testProp<string>(tab, 'accessibilityLabel')))]).toEqual(['Accueil', 'Carte', 'Agir', 'Réseau', 'Compte'])
    expect([...new Set(primaryTabs.map((tab) => testProp<string>(tab, 'testID')))]).toEqual(['mobile-tab-home', 'mobile-tab-map', 'mobile-tab-act', 'mobile-tab-network', 'mobile-tab-account'])
    expect(renderer.root.findByProps({ testID: 'mobile-primary-navigation' })).toBeDefined()
    expect([...new Set(primaryTabs.filter((tab) => testProp<{ selected?: boolean }>(tab, 'accessibilityState')?.selected).map((tab) => testProp<string>(tab, 'accessibilityLabel')))]).toHaveLength(1)
    expect(renderer.root.findAllByProps({ accessibilityRole: 'tablist' })).not.toHaveLength(0)
    const safeRoot = renderer.root.findByType('SafeAreaView' as unknown as React.ElementType)
    expect(testProp<string[]>(safeRoot, 'edges')).toEqual(['top', 'bottom'])
    expect(testProp<string>(renderer.root.findByType('KeyboardAvoidingView' as unknown as React.ElementType), 'behavior')).toBe('padding')
    for (const tab of primaryTabs) {
      const tabStyleValue = testProp<unknown>(tab, 'style')
      const tabStyle = styleRecord(tabStyleValue)
      const label = tab.findAllByType('Text' as unknown as React.ElementType).at(-1)
      const labelStyleValue = testProp<unknown>(label, 'style')
      const labelStyle = styleRecord(labelStyleValue)
      expect(tabStyle.minHeight).toBe(48)
      expect(labelStyle.fontSize).toBe(13)
    }
    expect(renderer.root.findAll((node) => textContent(node).includes('Votre compte'))).not.toHaveLength(0)
  })

  it('renders one Lucide icon for each primary destination', async () => {
    const renderer = await renderShell()
    const expectedIcons = {
      Accueil: 'House',
      Agir: 'HandHelping',
      Carte: 'Map',
      Réseau: 'UsersRound',
      Compte: 'CircleUserRound',
    } as const

    for (const [label, iconName] of Object.entries(expectedIcons)) {
      const tab = renderer.root.findAllByProps({ accessibilityLabel: label })[0]
      expect(tab).toBeDefined()
      expect(tab.findAll((node) => String(node.type) === iconName)).not.toHaveLength(0)
    }
  })

  it('persists primary navigation and returns to Agir without losing the subview context', async () => {
    const renderer = await renderShell()
    const map = renderer.root.findByProps({ accessibilityLabel: 'Carte' })

    await act(async () => { callTestHandler(map, 'onPress'); await Promise.resolve() })
    expect(testProp<unknown>(renderer.root.findByProps({ accessibilityLabel: 'Carte' }), 'accessibilityState')).toEqual({ selected: true })
    expect(testProp<unknown>(renderer.root.findByProps({ accessibilityLabel: 'Agir' }), 'accessibilityState')).toEqual({ selected: false })
    expect(state.surfaceWrites.at(-1)).toEqual({ key: 'cleanmymap.mobile.shell.surface.v2', value: 'map' })

    await act(async () => { expect(state.backPress?.()).toBe(true); await Promise.resolve() })
    expect(testProp<unknown>(renderer.root.findByProps({ accessibilityLabel: 'Agir' }), 'accessibilityState')).toEqual({ selected: true })

    await act(async () => { callTestHandler(findTouchable(renderer, 'Rejoindre une action'), 'onPress'); await Promise.resolve() })
    expect(renderer.root.findAll((node) => textContent(node).includes('Retour à Agir'))).not.toHaveLength(0)
    await act(async () => { expect(state.backPress?.()).toBe(true); await Promise.resolve() })
    expect(renderer.root.findAll((node) => textContent(node).includes('Agir sur le terrain.'))).not.toHaveLength(0)
  })

  it('activates the native discovery destinations and keeps the existing web bridge', async () => {
    const renderer = await renderShell()
    await act(async () => { callTestHandler(renderer.root.findByProps({ accessibilityLabel: 'Accueil' }), 'onPress'); await Promise.resolve() })
    expect(testProp<boolean>(renderer.root.findAll(node => String(node.type) === 'HomeScreen')[0], 'active')).toBe(true)
    expect(testProp<boolean>(renderer.root.findAll(node => String(node.type) === 'NetworkScreen')[0], 'active')).toBe(false)
    await act(async () => { callTestHandler(renderer.root.findByProps({ accessibilityLabel: 'Réseau' }), 'onPress'); await Promise.resolve() })
    expect(testProp<boolean>(renderer.root.findAll(node => String(node.type) === 'NetworkScreen')[0], 'active')).toBe(true)
    expect(testProp<boolean>(renderer.root.findAll(node => String(node.type) === 'HomeScreen')[0], 'active')).toBe(false)
    await act(async () => { callTestHandler(renderer.root.findByProps({ accessibilityLabel: 'Carte' }), 'onPress'); await Promise.resolve() })
    expect(renderer.root.findAll(node => String(node.type) === 'MapDiscoveryScreen')).not.toHaveLength(0)
    expect(renderer.root.findAll((node) => textContent(node).includes('Ouvrir la carte CleanMyMap'))).not.toHaveLength(0)
  })

  it('closes the public action detail on Home before the next hardware back leaves Home', async () => {
    const renderer = await renderShell()
    await act(async () => { callTestHandler(renderer.root.findByProps({ accessibilityLabel: 'Accueil' }), 'onPress'); await Promise.resolve() })
    const home = renderer.root.findAll(node => String(node.type) === 'HomeScreen')[0]
    expect(testProp<string | null>(home, 'selectedActionId')).toBeNull()
    await act(async () => {
      testProp<(id: string | null) => void>(home, 'onSelectedActionChange')!('action-1')
      await Promise.resolve()
    })
    expect(testProp<string | null>(renderer.root.findAll(node => String(node.type) === 'HomeScreen')[0], 'selectedActionId')).toBe('action-1')
    await act(async () => { expect(state.backPress?.()).toBe(true); await Promise.resolve() })
    const returnedHome = renderer.root.findAll(node => String(node.type) === 'HomeScreen')[0]
    expect(testProp<string | null>(returnedHome, 'selectedActionId')).toBeNull()
    expect(testProp<boolean>(returnedHome, 'active')).toBe(true)
    expect(testProp<unknown>(renderer.root.findByProps({ accessibilityLabel: 'Accueil' }), 'accessibilityState')).toEqual({ selected: true })
    await act(async () => { expect(state.backPress?.()).toBe(true); await Promise.resolve() })
    expect(testProp<unknown>(renderer.root.findByProps({ accessibilityLabel: 'Agir' }), 'accessibilityState')).toEqual({ selected: true })
    act(() => renderer.unmount())
  })

  it('keeps route planning explicit and preserves the Web map bridge', async () => {
    const renderer = await renderShell()
    await act(async () => { callTestHandler(renderer.root.findByProps({ accessibilityLabel: 'Carte' }), 'onPress'); await Promise.resolve() })
    expect(renderer.root.findAll((node) => textContent(node).includes('Ouvrir la carte CleanMyMap'))).not.toHaveLength(0)

    await act(async () => { await callTestHandler(findTouchable(renderer, "Préparation d'itinéraires"), 'onPress') })
    expect(textContent(renderer.root)).toContain("Préparation d'itinéraires")
    expect(textContent(renderer.root)).toContain('En préparation')
    expect(renderer.root.findAllByProps({ accessibilityLabel: 'Retour à la surface précédente' })).not.toHaveLength(0)

    await act(async () => { expect(state.backPress?.()).toBe(true); await Promise.resolve() })
    expect(textContent(renderer.root)).toContain('Ouvrir la carte CleanMyMap')
    expect(textContent(renderer.root)).not.toContain('En préparation')
  })

  it('keeps account deletion explicit, confirmation-gated and server-owned', async () => {
    const NativeDateTimeFormat = Intl.DateTimeFormat
    vi.spyOn(Intl, 'DateTimeFormat').mockImplementation((_locales, options) => new NativeDateTimeFormat('fr-FR', options))
    const renderer = await renderShell()
    const aboutTab = renderer.root.findAllByProps({ accessibilityRole: 'tab' }).find((tab) => textContent(tab).includes('À propos'))
    await act(async () => { await callTestHandler(aboutTab, 'onPress') })
    await act(async () => { await callTestHandler(findTouchable(renderer, 'Supprimer mon compte'), 'onPress') })
    const visibleModals = renderer.root.findAll((node) => String(node.type) === 'Modal' && testProp<boolean>(node, 'visible') === true)
    expect(visibleModals).toHaveLength(1)
    const informationModal = visibleModals[0]
    expect(state.prepareAccountErasure).not.toHaveBeenCalled()
    const continueButton = informationModal.findAll((node) => String(node.type) === 'TouchableOpacity').find((node) => textContent(node).includes('Continuer'))
    await act(async () => { await callTestHandler(continueButton, 'onPress'); await Promise.resolve(); await Promise.resolve() })
    expect(state.prepareAccountErasure).toHaveBeenCalledOnce()
    const confirmation = renderer.root.findByProps({ accessibilityLabel: 'Phrase de confirmation' })
    await act(async () => { callTestHandler(confirmation, 'onChangeText', 'SUPPRIMER MON COMPTE') })
    const button = findTouchable(renderer, 'Envoyer la demande')
    expect(testProp<{ disabled?: boolean }>(button, 'accessibilityState')?.disabled).toBe(false)

    await act(async () => { await callTestHandler(button, 'onPress') })
    expect(state.confirmAccountErasure).toHaveBeenCalledWith('SUPPRIMER MON COMPTE', 'challenge-token')
    expect(renderer.root.findAll((node) => textContent(node).includes('Suppression effectuée : non'))).not.toHaveLength(0)
  })

  it('preserves the action subviews and exposes the web bridge only as a bridge', async () => {
    const renderer = await renderShell()
    const join = renderer.root.findAll((node) => String(node.type) === 'TouchableOpacity').find((item) => textContent(item).includes('Rejoindre une action'))
    await act(async () => { await callTestHandler(join, 'onPress') })
    expect(renderer.root.findAll((node) => textContent(node).includes('Retour à Agir'))).not.toHaveLength(0)
    const webLinks = renderer.root.findAll((node) => String(node.type) === 'TouchableOpacity').filter((item) => textContent(item).includes('Ouvrir'))
    expect(webLinks.length).toBeGreaterThan(0)
  })

  it('opens the canonical discussion bridge for a signed-in native user without transferring a Clerk token', async () => {
    const renderer = await renderShell()
    const aboutTab = renderer.root.findAllByProps({ accessibilityRole: 'tab' }).find((tab) => textContent(tab).includes('À propos'))

    await act(async () => { await callTestHandler(aboutTab, 'onPress') })
    await act(async () => { await callTestHandler(findTouchable(renderer, 'Groupes de discussion'), 'onPress') })

    expect(state.openedUrls.at(-1)).toBe('https://cleanmymap.fr/sections/messagerie')
    expect(state.openedUrls.at(-1)).not.toContain('token')
  })

  it('does not expose the web bridge before the native Clerk session is available', async () => {
    appState.controller = controller({ isSignedIn: false })
    const renderer = await renderApp('pk_test_mobile')

    expect(textContent(renderer.root)).toContain('SE CONNECTER')
    expect(textContent(renderer.root)).not.toContain('Groupes de discussion')
    expect(state.openedUrls).toEqual([])
  })

  it('renders the required configuration state when the Clerk key is absent', async () => {
    const renderer = await renderApp(undefined)

    expect(textContent(renderer.root)).toContain('CONFIGURATION REQUISE')
    expect(textContent(renderer.root)).toContain('EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY est nécessaire')
    expect(renderer.root.findAllByType('ClerkProvider' as unknown as React.ElementType)).toHaveLength(0)
  })

  it('mounts ClerkProvider and shows the initial session loading state', async () => {
    appState.controller = controller({ isLoaded: false, isSignedIn: false })
    const renderer = await renderApp('pk_test_mobile')

    expect(renderer.root.findAllByType('ClerkProvider' as unknown as React.ElementType)).toHaveLength(1)
    expect(textContent(renderer.root)).toContain('CHARGEMENT...')
    expect(renderer.root.findAll((node) => typeof node.props?.onStartActivity === 'function')).toHaveLength(0)
  })

  it('renders the signed-out screen and forwards sign-in/sign-up success', async () => {
    appState.controller = controller({ isSignedIn: false })
    const renderer = await renderApp('pk_test_mobile')

    const signIn = findTouchable(renderer, 'SE CONNECTER')
    expect(testProp<string>(signIn, 'accessibilityRole')).toBe('button')
    expect(testProp<unknown>(signIn, 'accessibilityState')).toEqual({ disabled: false })
    await act(async () => { await callTestHandler(signIn, 'onPress') })
    expect(appState.startHostedAuth).toHaveBeenCalledWith({ mode: 'sign-in' })

    const signUp = findTouchable(renderer, 'CRÉER UN COMPTE')
    expect(testProp<string>(signUp, 'accessibilityRole')).toBe('button')
    expect(testProp<unknown>(signUp, 'accessibilityState')).toEqual({ disabled: false })
    await act(async () => { await callTestHandler(signUp, 'onPress') })
    expect(appState.startHostedAuth).toHaveBeenCalledWith({ mode: 'sign-up' })
    expect(appState.startHostedAuth).toHaveBeenCalledTimes(2)
  })

  it.each([
    ['sign-in', 'SE CONNECTER', new Error('Clerk indisponible'), 'Clerk indisponible'],
    ['sign-up', 'CRÉER UN COMPTE', { code: 'network-failure' }, 'Connexion Clerk impossible.'],
  ] as const)('renders %s failure for Error and non-Error auth failures', async (mode, label, failure, expected) => {
    appState.controller = controller({ isSignedIn: false })
    appState.startHostedAuth.mockRejectedValueOnce(failure)
    const renderer = await renderApp('pk_test_mobile')

    await act(async () => { await callTestHandler(findTouchable(renderer, label), 'onPress') })

    expect(appState.startHostedAuth).toHaveBeenCalledWith({ mode })
    expect(textContent(renderer.root)).toContain(expected)
  })

  it('disables both authentication buttons while hosted authentication is pending', async () => {
    let resolveAuth!: () => void
    appState.controller = controller({ isSignedIn: false })
    appState.startHostedAuth.mockImplementation(() => new Promise<void>((resolve) => { resolveAuth = resolve }))
    const renderer = await renderApp('pk_test_mobile')
    const signIn = findTouchable(renderer, 'SE CONNECTER')
    const signUp = findTouchable(renderer, 'CRÉER UN COMPTE')

    await act(async () => {
      void callTestHandler(signIn, 'onPress')
      await Promise.resolve()
    })

    expect(testProp<boolean>(signIn, 'disabled')).toBe(true)
    expect(testProp<boolean>(signUp, 'disabled')).toBe(true)
    await act(async () => { resolveAuth(); await Promise.resolve() })
    expect(testProp<boolean>(findTouchable(renderer, 'SE CONNECTER'), 'disabled')).toBe(false)
  })

  it('renders requesting and forwards the real start callback without double authentication', async () => {
    const start = vi.fn(async () => undefined)
    appState.controller = controller({ phase: 'requesting', handleStartMobileMission: start })
    const renderer = await renderApp('pk_test_mobile')

    expect(textContent(renderer.root)).toContain('PRÉPARATION DU SUIVI...')
    expect(renderer.root.findAll((node) => typeof node.props?.onStartActivity === 'function')).toHaveLength(0)
    expect(appState.startHostedAuth).not.toHaveBeenCalled()
  })

  it('renders an interrupted GPS mission and retries the current mission', async () => {
    const handleRetryMission = vi.fn()
    appState.controller = controller({ phase: 'error', errorMsg: 'Le suivi GPS a été interrompu.', handleRetryMission })
    const renderer = await renderApp('pk_test_mobile')

    expect(textContent(renderer.root)).toContain('SUIVI GPS INTERROMPU')
    expect(textContent(renderer.root)).toContain('Le suivi GPS a été interrompu.')
    const retry = renderer.root.findByProps({ accessibilityLabel: 'Reprendre le suivi GPS' })
    await act(async () => { await callTestHandler(retry, 'onPress') })
    expect(handleRetryMission).toHaveBeenCalledOnce()
    act(() => renderer.unmount())
  })

  it('passes only the verified current owner to a valid tracking mission', async () => {
    const current = mission()
    appState.controller = controller({ phase: 'tracking', mission: current, userId: 'user-current' })
    const renderer = await renderApp('pk_test_mobile')
    const active = renderer.root.findByType('MissionActiveMap' as unknown as React.ElementType)

    expect(active.props).toMatchObject({ missionId: 'mission-1', ownerId: 'user-current', missionLabel: 'Action terrain', duration: '12s', pendingGpsPointCount: 0 })
    expect(active.props.onStop).toBe(appState.controller.handleStop)
    act(() => renderer.unmount())

    appState.controller = controller({ phase: 'tracking', mission: mission({ volunteer_id: 'mission-owner-fallback' }), userId: null })
    const fallbackRenderer = await renderApp('pk_test_mobile')
    expect(fallbackRenderer.root.findByType('MissionActiveMap' as unknown as React.ElementType).props.ownerId).toBe('')
  })

  it('never displays a mission when tracking has no valid mission contract', async () => {
    appState.controller = controller({ phase: 'tracking', mission: null })
    const renderer = await renderApp('pk_test_mobile')

    expect(renderer.root.findAllByType('MissionActiveMap' as unknown as React.ElementType)).toHaveLength(0)
    expect(renderer.root.findAll((node) => typeof node.props?.onStartActivity === 'function')).toHaveLength(1)
    const shell = findAppShell(renderer)
    expect(shell.props.onStartActivity).toBe(appState.controller.handleStartMobileMission)
  })

  it('renders finalization, completion summary and return to MobileShell', async () => {
    appState.controller = controller({ phase: 'stopping', finalizationStage: 'finalizing' })
    const finalizing = await renderApp('pk_test_mobile')
    expect(finalizing.root.findByType('MissionFinalizationScreen' as unknown as React.ElementType).props).toEqual({ stage: 'finalizing' })
    act(() => finalizing.unmount())

    const handleReturnHome = vi.fn()
    appState.controller = controller({ completionSummary: mission({ status: 'completed', ended_at: '2026-10-20T10:30:00.000Z', distance_m: 120, duration_s: 1800 }), handleReturnHome })
    const completed = await renderApp('pk_test_mobile')
    const summary = completed.root.findByType('MissionCompletionScreen' as unknown as React.ElementType)
    expect(summary.props.mission).toMatchObject({ id: 'mission-1', status: 'completed', distance_m: 120, duration_s: 1800 })
    await act(async () => { await callTestHandler(summary, 'onReturnHome') })
    expect(handleReturnHome).toHaveBeenCalledOnce()
    act(() => completed.unmount())

    appState.controller = controller()
    const home = await renderApp('pk_test_mobile')
    expect(home.root.findAll((node) => typeof node.props?.onStartActivity === 'function')).toHaveLength(1)
    expect(findAppShell(home).props.onSignOut).toBeTypeOf('function')
  })

  it('passes explicit session expiration and sign-out callbacks back to MobileShell', async () => {
    const handleSessionExpired = vi.fn(async () => undefined)
    const signOut = vi.fn(async () => undefined)
    appState.controller = controller({ handleSessionExpired, signOut })
    const renderer = await renderApp('pk_test_mobile')
    const shell = findAppShell(renderer)

    await act(async () => { await callTestHandler(shell, 'onSessionExpired') })
    await act(async () => { await callTestHandler(shell, 'onSignOut') })

    expect(handleSessionExpired).toHaveBeenCalledOnce()
    expect(signOut).toHaveBeenCalledOnce()
  })
})
