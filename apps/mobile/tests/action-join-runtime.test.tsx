import React from 'react'
import TestRenderer, { act } from 'react-test-renderer'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { callTestHandler, testProp } from './test-renderer-helpers'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const state = vi.hoisted(() => ({
  loadMobileActions: vi.fn(),
  loadMobileActionDetail: vi.fn(),
  requestFutureAction: vi.fn(),
  cancelFutureAction: vi.fn(),
  claimPastAction: vi.fn(),
  respondToInvitation: vi.fn(),
  loadActionReview: vi.fn(),
  reviewActionRequest: vi.fn(),
  loadMobileActionFieldRoles: vi.fn(),
  proposeMobileActionFieldRoleTransfer: vi.fn(),
  respondMobileActionFieldRoleTransfer: vi.fn(),
  updateMobileActionFieldRoles: vi.fn(),
  loadRetrospective: vi.fn(),
  saveRetrospective: vi.fn(),
  publishRetrospective: vi.fn(),
  loadHarvest: vi.fn(),
  saveHarvest: vi.fn(),
  alert: vi.fn(),
}))

function nativeComponent(name: string) {
  return function NativeComponent({ children, ...props }: { children?: React.ReactNode; [key: string]: unknown }) {
    return React.createElement(name, props, children)
  }
}

vi.mock('react-native', () => ({
  ActivityIndicator: nativeComponent('ActivityIndicator'),
  Alert: { alert: state.alert },
  Platform: { OS: 'ios', Version: '18.0' },
  StyleSheet: { create: (styles: unknown) => styles },
  Text: nativeComponent('Text'),
  TextInput: nativeComponent('TextInput'),
  TouchableOpacity: nativeComponent('TouchableOpacity'),
  View: nativeComponent('View'),
}))
vi.mock('@expo/vector-icons', () => ({ Ionicons: nativeComponent('Ionicons') }))
vi.mock('../features/actions/mobile-actions-service', () => ({
  cancelFutureAction: state.cancelFutureAction,
  claimPastAction: state.claimPastAction,
  loadActionReview: state.loadActionReview,
  loadMobileActionDetail: state.loadMobileActionDetail,
  loadMobileActionFieldRoles: state.loadMobileActionFieldRoles,
  loadMobileActions: state.loadMobileActions,
  proposeMobileActionFieldRoleTransfer: state.proposeMobileActionFieldRoleTransfer,
  requestFutureAction: state.requestFutureAction,
  respondToInvitation: state.respondToInvitation,
  respondMobileActionFieldRoleTransfer: state.respondMobileActionFieldRoleTransfer,
  reviewActionRequest: state.reviewActionRequest,
  updateMobileActionFieldRoles: state.updateMobileActionFieldRoles,
}))
vi.mock('../features/actions/mobile-retrospective-service', () => ({
  loadMobileRetrospective: state.loadRetrospective,
  saveMobileRetrospective: state.saveRetrospective,
  publishMobileRetrospective: state.publishRetrospective,
}))
vi.mock('../features/actions/mobile-harvest-service', () => ({
  MOBILE_HARVEST_MATERIALS: [],
  MOBILE_WASTE_MEASUREMENT_METHODS: [['balance_suspendue', 'Balance suspendue']],
  loadMobileHarvest: state.loadHarvest,
  saveMobileHarvest: state.saveHarvest,
}))
vi.mock('../features/chat/mobile-chat-screen', () => ({ MobileChatScreen: nativeComponent('MobileChatScreen') }))

import { ActionJoinScreen } from '../features/actions/action-join'

const futureAction = {
  id: 'future-1', created_at: '2026-10-01T10:00:00.000Z', action_date: '2026-10-25', location_label: 'Parc Nord', actionTitle: 'Nettoyage du parc', volunteers_count: 3, duration_minutes: 90, status: 'published', actionPhase: 'pre_action', joined: false, awaitingApproval: false,
}
const joinedFutureAction = { ...futureAction, joined: true, awaitingApproval: false }
const pastAction = { ...futureAction, id: 'past-1', action_date: '2026-09-20', actionTitle: 'Plage propre', actionPhase: 'post_action_complete' }

function textContent(node: TestRenderer.ReactTestInstance): string {
  return node.children.map((child) => typeof child === 'string' ? child : textContent(child)).join('')
}

function findButton(renderer: TestRenderer.ReactTestRenderer, label: string) {
  return renderer.root.findAll((node) => String(node.type) === 'TouchableOpacity').find((node) => textContent(node).includes(label))
}

function flattenStyle(node: TestRenderer.ReactTestInstance): Record<string, unknown> {
  const styles = Array.isArray(node.props.style) ? node.props.style : [node.props.style]
  return styles.filter(Boolean).reduce<Record<string, unknown>>((result, style) => ({ ...result, ...style }), {})
}

async function settle() {
  await Promise.resolve()
  await Promise.resolve()
}

async function renderScreen(onSessionExpired = vi.fn(), onStartAction = vi.fn()) {
  let renderer!: TestRenderer.ReactTestRenderer
  await act(async () => {
    renderer = TestRenderer.create(<ActionJoinScreen onSessionExpired={onSessionExpired} onStartAction={onStartAction} />)
    await settle()
  })
  return { renderer, onSessionExpired }
}

describe('mobile action join runtime', () => {
  beforeEach(() => {
    state.loadMobileActions.mockReset()
    state.loadMobileActionDetail.mockReset()
    state.requestFutureAction.mockReset().mockResolvedValue({ participationStatus: 'pending', joinedAt: '2026-10-20T10:00:00.000Z', participantsCount: 4 })
    state.cancelFutureAction.mockReset().mockResolvedValue({ participationStatus: 'cancelled' })
    state.claimPastAction.mockReset().mockResolvedValue({ participationStatus: 'pending', joinedAt: '2026-10-20T10:00:00.000Z' })
    state.respondToInvitation.mockReset().mockResolvedValue({ status: 'accepted' })
    state.loadActionReview.mockReset().mockResolvedValue({ pendingRequests: [], confirmedParticipants: [] })
    state.reviewActionRequest.mockReset().mockResolvedValue({ participationStatus: 'confirmed' })
    state.loadMobileActionFieldRoles.mockReset().mockResolvedValue({ status: 'ok', actionId: 'future-1', canManage: false, roleOptions: [], assignments: [], confirmedParticipants: [], organizers: [], pendingTransfer: null, transferProposals: [] })
    state.proposeMobileActionFieldRoleTransfer.mockReset().mockResolvedValue({ status: 'pending' })
    state.respondMobileActionFieldRoleTransfer.mockReset().mockResolvedValue({ status: 'accepted' })
    state.updateMobileActionFieldRoles.mockReset().mockResolvedValue({ status: 'ok', actionId: 'future-1', canManage: false, roleOptions: [], assignments: [], confirmedParticipants: [], organizers: [], pendingTransfer: null, transferProposals: [] })
    state.loadRetrospective.mockReset().mockResolvedValue({ retrospective: null })
    state.saveRetrospective.mockReset().mockResolvedValue({ retrospective: { thanksMessage: null, workedWell: 'Équipe ponctuelle', blockers: null, improveNextTime: null, publishedAt: null, updatedAt: 'revision-2' } })
    state.publishRetrospective.mockReset().mockResolvedValue({ retrospective: { thanksMessage: null, workedWell: 'Équipe ponctuelle', blockers: null, improveNextTime: null, publishedAt: '2026-10-25T10:00:00Z', updatedAt: 'revision-2' } })
    state.loadHarvest.mockReset()
    state.saveHarvest.mockReset()
    state.alert.mockReset()
    state.loadMobileActions.mockResolvedValue({ future: [futureAction], past: [pastAction], history: [], invitations: [] })
    state.loadMobileActionDetail.mockImplementation(async (id: string) => id === 'past-1'
      ? { action: pastAction, participation: null, canJoin: false, canClaim: true }
      : { action: futureAction, participation: null, canJoin: true, canClaim: false })
  })

  it('loads, searches, switches future/past, opens details and keeps empty states explicit', async () => {
    state.loadMobileActionDetail.mockResolvedValue({ action: futureAction, participation: null, canJoin: true, canClaim: false })
    const { renderer } = await renderScreen()
    expect(state.loadMobileActions).toHaveBeenCalledWith({ view: 'all', query: '' })
    expect(renderer.root.findAll((node) => textContent(node).includes('Nettoyage du parc'))).not.toHaveLength(0)

    const search = renderer.root.findByProps({ accessibilityLabel: 'Rechercher une action' })
    await act(async () => { callTestHandler(search, 'onChangeText', 'parc'); await settle() })
    expect(state.loadMobileActions).toHaveBeenLastCalledWith({ view: 'all', query: 'parc' })

    const pastTab = renderer.root.findAll((node) => String(node.type) === 'TouchableOpacity' && textContent(node) === 'Passées')[0]
    await act(async () => { callTestHandler(pastTab, 'onPress'); await settle() })
    expect(renderer.root.findAll((node) => textContent(node).includes('Plage propre'))).not.toHaveLength(0)

    const details = renderer.root.findByProps({ accessibilityLabel: 'Voir le détail de Plage propre' })
    await act(async () => { await callTestHandler(details, 'onPress'); await settle() })
    expect(state.loadMobileActionDetail).toHaveBeenCalledWith('past-1')
    expect(renderer.root.findAll((node) => textContent(node).includes('Détail'))).not.toHaveLength(0)

    const closeDetails = renderer.root.findByProps({ accessibilityLabel: 'Fermer le détail' })
    expect(closeDetails.props.accessibilityRole).toBe('button')
    expect(flattenStyle(closeDetails).minWidth).toBeGreaterThanOrEqual(44)
    expect(flattenStyle(closeDetails).minHeight).toBeGreaterThanOrEqual(44)
    await act(async () => { await callTestHandler(closeDetails, 'onPress') })
    expect(renderer.root.findAll((node) => textContent(node).includes('Responsabilités terrain'))).toHaveLength(0)
  })

  it('keeps both detail and request close controls tactile and accessible', async () => {
    state.loadMobileActionDetail.mockResolvedValue({ action: futureAction, participation: null, canJoin: true, canClaim: false })
    const { renderer } = await renderScreen()

    await act(async () => { await callTestHandler(renderer.root.findByProps({ accessibilityLabel: 'Voir le détail de Nettoyage du parc' }), 'onPress'); await settle() })
    const closeDetails = renderer.root.findByProps({ accessibilityLabel: 'Fermer le détail' })
    expect(flattenStyle(closeDetails)).toMatchObject({ minWidth: 44, minHeight: 44, flexShrink: 0 })
    await act(async () => { await callTestHandler(closeDetails, 'onPress') })

    await act(async () => { await callTestHandler(findButton(renderer, 'Demandes organisateur'), 'onPress'); await settle() })
    const closeRequests = renderer.root.findByProps({ accessibilityLabel: 'Fermer les demandes' })
    expect(closeRequests.props.accessibilityRole).toBe('button')
    expect(flattenStyle(closeRequests)).toMatchObject({ minWidth: 44, minHeight: 44, flexShrink: 0 })
    await act(async () => { await callTestHandler(closeRequests, 'onPress') })
    expect(renderer.root.findAll((node) => textContent(node).includes('Demandes à traiter'))).toHaveLength(0)
  })

  it('runs join and cancel with a pending mutation that cannot be submitted twice', async () => {
    let refreshCount = 0
    state.loadMobileActions.mockImplementation(async () => ({ future: [refreshCount++ === 0 ? futureAction : joinedFutureAction], past: [], history: [], invitations: [] }))
    state.loadMobileActionDetail.mockImplementation(async () => ({ action: refreshCount <= 1 ? futureAction : joinedFutureAction, participation: null, canJoin: refreshCount <= 1, canClaim: false }))
    let resolveJoin!: (value: unknown) => void
    state.requestFutureAction.mockReturnValue(new Promise((resolve) => { resolveJoin = resolve }))
    const { renderer } = await renderScreen()
    const join = findButton(renderer, 'Demander')
    await act(async () => { void callTestHandler(join, 'onPress'); await settle() })
    expect(state.requestFutureAction).toHaveBeenCalledTimes(1)
    expect(testProp<boolean>(findButton(renderer, '...'), 'disabled')).toBe(true)
    resolveJoin({ participationStatus: 'pending', joinedAt: '2026-10-20T10:00:00.000Z', participantsCount: 4 })
    await act(async () => { await settle() })
    expect(state.alert).toHaveBeenCalledWith('Action mise à jour', 'Votre demande d’inscription a été envoyée.')

    const cancel = findButton(renderer, 'Annuler')
    await act(async () => { await callTestHandler(cancel, 'onPress'); await settle() })
    expect(state.cancelFutureAction).toHaveBeenCalledWith('future-1')
    expect(state.alert).toHaveBeenCalledWith('Action mise à jour', 'Votre inscription a été annulée.')
  })

  it('rechecks the exact action ability and refuses a stale participation mutation', async () => {
    state.loadMobileActionDetail.mockResolvedValue({ action: futureAction, participation: null, canJoin: false, canClaim: false })
    const { renderer } = await renderScreen()
    await act(async () => { await callTestHandler(findButton(renderer, 'Demander'), 'onPress'); await settle() })
    expect(state.requestFutureAction).not.toHaveBeenCalled()
    expect(renderer.root.findAll((node) => String(node.type) === 'Text' && textContent(node).includes('Les droits ou le statut ont changé'))).not.toHaveLength(0)
  })

  it('starts the GPS controller only for a confirmed selected action', async () => {
    state.loadMobileActions.mockResolvedValue({ future: [joinedFutureAction], past: [], history: [], invitations: [] })
    const onStartAction = vi.fn()
    const { renderer } = await renderScreen(vi.fn(), onStartAction)

    await act(async () => { await callTestHandler(findButton(renderer, 'Démarrer le suivi GPS'), 'onPress'); await settle() })

    expect(onStartAction).toHaveBeenCalledWith('future-1', 'Nettoyage du parc')
  })

  it('supports past-action claim, invitations and organizer review callbacks', async () => {
    state.loadMobileActions.mockResolvedValue({ future: [futureAction], past: [pastAction], history: [], invitations: [{ registration_id: 'invite-1', action_id: 'future-1', action_title: 'Invitation Nord' }], })
    state.loadActionReview.mockResolvedValue({ pendingRequests: [{ id: 'request-1', actionId: 'future-1', displayName: 'Sam', handle: null, joinedAt: '2026-10-20T09:00:00.000Z', participationStatus: 'pending', participationSource: 'actions' }], confirmedParticipants: [] })
    const { renderer } = await renderScreen()

    const invitation = findButton(renderer, 'Accepter')
    await act(async () => { await callTestHandler(invitation, 'onPress'); await settle() })
    expect(state.respondToInvitation).toHaveBeenCalledWith('invite-1', 'accept')

    const review = findButton(renderer, 'Demandes organisateur')
    await act(async () => { await callTestHandler(review, 'onPress'); await settle() })
    expect(state.loadActionReview).toHaveBeenCalledWith('future-1')
    expect(renderer.root.findAll((node) => textContent(node).includes('Sam'))).not.toHaveLength(0)
    const approve = renderer.root.findAll((node) => String(node.type) === 'TouchableOpacity').filter((node) => textContent(node).includes('Accepter')).at(-1)
    await act(async () => { await callTestHandler(approve, 'onPress'); await settle() })
    expect(state.reviewActionRequest).toHaveBeenCalledWith('future-1', 'request-1', 'accept')

    const pastTab = renderer.root.findAll((node) => String(node.type) === 'TouchableOpacity' && textContent(node) === 'Passées')[0]
    await act(async () => { callTestHandler(pastTab, 'onPress') })
    const claim = findButton(renderer, 'Demander le rattachement')
    await act(async () => { await callTestHandler(claim, 'onPress'); await settle() })
    expect(state.claimPastAction).toHaveBeenCalledWith('past-1')
  })

  it('keeps the retrospective private until its explicit publish action', async () => {
    state.loadMobileActionDetail.mockResolvedValue({ action: pastAction, participation: null, canJoin: false, canClaim: true })
    state.loadMobileActionFieldRoles.mockResolvedValue({ status: 'ok', actionId: 'past-1', canManage: true, roleOptions: [], assignments: [], confirmedParticipants: [], organizers: [], pendingTransfer: null, transferProposals: [] })
    const { renderer } = await renderScreen()
    await act(async () => { await callTestHandler(findButton(renderer, 'Passées'), 'onPress') })
    await act(async () => { await callTestHandler(renderer.root.findByProps({ accessibilityLabel: 'Voir le détail de Plage propre' }), 'onPress'); await settle() })
    const workedWell = renderer.root.findByProps({ accessibilityLabel: 'Ce qui a bien fonctionné' })
    await act(async () => { callTestHandler(workedWell, 'onChangeText', 'Équipe ponctuelle') })
    await act(async () => { await callTestHandler(findButton(renderer, 'Enregistrer le brouillon privé'), 'onPress'); await settle() })
    expect(state.saveRetrospective).toHaveBeenCalledWith('past-1', expect.objectContaining({ workedWell: 'Équipe ponctuelle' }), null)
    expect(state.publishRetrospective).not.toHaveBeenCalled()
    await act(async () => { callTestHandler(findButton(renderer, 'Publier le retour'), 'onPress') })
    expect(state.alert).toHaveBeenCalledWith('Publier le retour d’expérience ?', expect.any(String), expect.any(Array))
    const buttons = state.alert.mock.calls.at(-1)?.[2] as Array<{ onPress?: () => void }>
    await act(async () => { buttons[1]?.onPress?.(); await settle() })
    expect(state.publishRetrospective).toHaveBeenCalledWith('past-1')
  })

  it('uses the revision returned by publish when editing the published retrospective', async () => {
    state.loadMobileActionDetail.mockResolvedValue({ action: pastAction, participation: null, canJoin: false, canClaim: true })
    state.loadMobileActionFieldRoles.mockResolvedValue({ status: 'ok', actionId: 'past-1', canManage: true, roleOptions: [], assignments: [], confirmedParticipants: [], organizers: [], pendingTransfer: null, transferProposals: [] })
    state.loadRetrospective.mockResolvedValue({ retrospective: { thanksMessage: null, workedWell: 'Version initiale', blockers: null, improveNextTime: null, publishedAt: null, updatedAt: 'revision-draft' } })
    state.publishRetrospective.mockResolvedValue({ retrospective: { thanksMessage: null, workedWell: 'Version initiale', blockers: null, improveNextTime: null, publishedAt: '2026-10-25T10:00:00Z', updatedAt: 'revision-published' } })
    state.saveRetrospective.mockResolvedValue({ retrospective: { thanksMessage: null, workedWell: 'Version modifiée', blockers: null, improveNextTime: null, publishedAt: '2026-10-25T10:00:00Z', updatedAt: 'revision-edited' } })
    const { renderer } = await renderScreen()
    await act(async () => { await callTestHandler(findButton(renderer, 'Passées'), 'onPress') })
    await act(async () => { await callTestHandler(renderer.root.findByProps({ accessibilityLabel: 'Voir le détail de Plage propre' }), 'onPress'); await settle() })
    await act(async () => { callTestHandler(findButton(renderer, 'Publier le retour'), 'onPress') })
    const publishButtons = state.alert.mock.calls.at(-1)?.[2] as Array<{ onPress?: () => void }>
    await act(async () => { publishButtons[1]?.onPress?.(); await settle() })

    await act(async () => { await callTestHandler(findButton(renderer, 'Modifier le retour publié'), 'onPress') })
    await act(async () => { callTestHandler(renderer.root.findByProps({ accessibilityLabel: 'Ce qui a bien fonctionné' }), 'onChangeText', 'Version modifiée') })
    await act(async () => { callTestHandler(findButton(renderer, 'Enregistrer les modifications publiées'), 'onPress') })
    const editButtons = state.alert.mock.calls.at(-1)?.[2] as Array<{ onPress?: () => void }>
    await act(async () => { editButtons[1]?.onPress?.(); await settle() })

    expect(state.publishRetrospective).toHaveBeenCalledWith('past-1')
    expect(state.saveRetrospective).toHaveBeenCalledWith('past-1', expect.objectContaining({ workedWell: 'Version modifiée' }), 'revision-published')
  })

  it('shows the quantitative report only to an organizer and keeps it actionable there', async () => {
    state.loadMobileActionDetail.mockResolvedValue({ action: futureAction, participation: null, canJoin: true, canClaim: false })
    const { renderer } = await renderScreen()
    await act(async () => { await callTestHandler(renderer.root.findByProps({ accessibilityLabel: 'Voir le détail de Nettoyage du parc' }), 'onPress'); await settle() })
    expect(findButton(renderer, 'Ouvrir le bilan quantitatif')).toBeUndefined()
    expect(state.loadHarvest).not.toHaveBeenCalled()

    state.loadMobileActionFieldRoles.mockResolvedValue({ status: 'ok', actionId: 'future-1', canManage: true, roleOptions: [], assignments: [], confirmedParticipants: [], organizers: [], pendingTransfer: null, transferProposals: [] })
    await act(async () => { await callTestHandler(renderer.root.findByProps({ accessibilityLabel: 'Fermer le détail' }), 'onPress') })
    await act(async () => { await callTestHandler(renderer.root.findByProps({ accessibilityLabel: 'Voir le détail de Nettoyage du parc' }), 'onPress'); await settle() })
    state.loadHarvest.mockResolvedValue({ id: 'future-1', revision: 'r1', actionPhase: 'pre_action', finalizationEligible: true,
      wasteKg: null, wasteMeasurementMethod: null, wasteBreakdown: null, volunteersCount: null, durationMinutes: null, collectorsCount: null })
    await act(async () => { await callTestHandler(findButton(renderer, 'Ouvrir le bilan quantitatif'), 'onPress'); await settle() })
    expect(state.loadHarvest).toHaveBeenCalledWith('future-1')
  })

  it('requires explicit zeros and persists the server-owned quantitative declaration draft', async () => {
    state.loadMobileActionDetail.mockResolvedValue({ action: futureAction, participation: null, canJoin: true, canClaim: false })
    state.loadMobileActionFieldRoles.mockResolvedValue({ status: 'ok', actionId: 'future-1', canManage: true, roleOptions: [], assignments: [], confirmedParticipants: [], organizers: [], pendingTransfer: null, transferProposals: [] })
    const projection = { id: 'future-1', revision: 'revision-1', actionPhase: 'pre_action', finalizationEligible: true,
      wasteKg: null, wasteMeasurementMethod: null, wasteBreakdown: null, volunteersCount: null, durationMinutes: null, collectorsCount: null }
    state.loadHarvest.mockResolvedValue(projection)
    state.saveHarvest.mockResolvedValue({ ...projection, revision: 'revision-2', actionPhase: 'post_action_draft', wasteKg: 0, wasteMeasurementMethod: 'balance_suspendue' })
    const { renderer } = await renderScreen()
    await act(async () => { await callTestHandler(renderer.root.findByProps({ accessibilityLabel: 'Voir le détail de Nettoyage du parc' }), 'onPress'); await settle() })
    await act(async () => { await callTestHandler(findButton(renderer, 'Ouvrir le bilan quantitatif'), 'onPress'); await settle() })
    await act(async () => { await callTestHandler(findButton(renderer, 'Enregistrer le brouillon'), 'onPress'); await settle() })
    expect(state.saveHarvest).not.toHaveBeenCalled()
    expect(renderer.root.findAll((node) => String(node.type) === 'Text' && textContent(node).includes('renseignez une valeur'))).not.toHaveLength(0)
    const fill = async (label: string, value: string) => {
      await act(async () => { callTestHandler(renderer.root.findByProps({ accessibilityLabel: label }), 'onChangeText', value) })
    }
    await fill('Masse totale collectée (kg)', '0')
    await fill('Recyclables (kg)', '0')
    await fill('Verre (kg)', '0')
    await fill('Déchets ménagers (kg)', '0')
    await act(async () => { await callTestHandler(findButton(renderer, 'Balance suspendue'), 'onPress') })
    await act(async () => { await callTestHandler(findButton(renderer, 'Enregistrer le brouillon'), 'onPress'); await settle() })
    expect(state.saveHarvest).toHaveBeenCalledWith('future-1', projection, expect.objectContaining({
      actionPhase: 'post_action_draft', wasteKg: 0, wasteMeasurementMethod: 'balance_suspendue',
      wasteBreakdown: expect.objectContaining({ collectionDeclaration: expect.objectContaining({ version: 1, mode: 'simple', simpleKg: { recyclablesKg: 0, glassKg: 0, householdWasteKg: 0 } }) }),
    }))
  })

  it('surfaces service errors and expires the session on unauthorized loads', async () => {
    state.loadMobileActions.mockRejectedValueOnce(new Error('réseau indisponible'))
    const first = await renderScreen()
    expect(first.renderer.root.findAll((node) => textContent(node).includes('réseau indisponible'))).not.toHaveLength(0)

    const onSessionExpired = vi.fn()
    state.loadMobileActions.mockRejectedValueOnce({ status: 401 })
    const second = await renderScreen(onSessionExpired)
    expect(onSessionExpired).toHaveBeenCalledOnce()
    expect(second.renderer.root.findAll((node) => textContent(node).includes('Aucune action'))).not.toHaveLength(0)
  })

  it('discards unsaved role changes when switching participants', async () => {
    const roles = {
      status: 'ok', actionId: 'future-1', canManage: true, currentUserId: 'user-a',
      roleOptions: [{ code: 'safety', label: 'Sécurité', description: 'Accueil et sécurité du groupe.' }],
      assignments: [{ user_id: 'user-a', role_code: 'safety', assignment_status: 'active' }],
      confirmedParticipants: [{ userId: 'user-a', displayName: 'Ada' }, { userId: 'user-b', displayName: 'Bob' }],
      organizers: [], transferProposals: [],
    }
    state.loadMobileActionFieldRoles.mockResolvedValue(roles)
    const { renderer } = await renderScreen()
    await act(async () => { await callTestHandler(renderer.root.findByProps({ accessibilityLabel: 'Voir le détail de Nettoyage du parc' }), 'onPress'); await settle() })
    const role = () => renderer.root.findAll(node => String(node.type) === 'TouchableOpacity' && node.props.accessibilityRole === 'checkbox')[0]
    const participant = (name: string) => renderer.root.findAll(node => String(node.type) === 'TouchableOpacity' && node.props.accessibilityRole === 'radio' && textContent(node).includes(name))[0]
    expect(role().props.accessibilityState.checked).toBe(true)
    await act(async () => { callTestHandler(role(), 'onPress') })
    expect(role().props.accessibilityState.checked).toBe(false)
    await act(async () => { callTestHandler(participant('Bob'), 'onPress') })
    expect(role().props.accessibilityState.checked).toBe(false)
    await act(async () => { callTestHandler(participant('Ada'), 'onPress') })
    expect(role().props.accessibilityState.checked).toBe(true)
    await act(async () => { callTestHandler(findButton(renderer, 'Enregistrer mes responsabilités'), 'onPress'); await settle() })
    expect(state.updateMobileActionFieldRoles).toHaveBeenCalledWith('future-1', 'user-a', ['safety'])
  })

  it('renders field responsibilities, saves assignments and handles explicit transfer decisions', async () => {
    const roles = {
      status: 'ok', actionId: 'future-1', canManage: true, canProposeTransfer: true, canRejectTransfer: true, currentUserId: 'user-a',
      roleOptions: [{ code: 'safety', label: 'Sécurité', description: 'Accueil et sécurité du groupe.' }],
      assignments: [{ user_id: 'user-a', role_code: 'safety', assignment_status: 'active' }],
      confirmedParticipants: [{ userId: 'user-a', displayName: 'Ada' }, { userId: 'user-b', displayName: 'Bob' }],
      organizers: [{ userId: 'user-a', displayName: 'Ada', isPrimary: true }, { userId: 'user-b', displayName: 'Bob', isPrimary: false }],
      pendingTransfer: null,
      transferProposals: [{ id: 'transfer-1', successor_user_id: 'user-a', status: 'pending' }],
    }
    state.loadMobileActionDetail.mockResolvedValue({ action: futureAction, participation: null, canJoin: true, canClaim: false })
    state.loadMobileActionFieldRoles.mockResolvedValue(roles)
    state.updateMobileActionFieldRoles.mockResolvedValue(roles)
    const { renderer } = await renderScreen()

    await act(async () => { await callTestHandler(renderer.root.findByProps({ accessibilityLabel: 'Voir le détail de Nettoyage du parc' }), 'onPress'); await settle() })
    expect(renderer.root.findAll((node) => textContent(node).includes('Responsabilités terrain'))).not.toHaveLength(0)
    expect(renderer.root.findAll((node) => textContent(node).includes('Bob'))).not.toHaveLength(0)

    const role = renderer.root.findAll((node) => String(node.type) === 'TouchableOpacity').find((node) => textContent(node).includes('Sécurité'))
    await act(async () => { await callTestHandler(role, 'onPress'); await settle() })
    const save = findButton(renderer, 'Enregistrer mes responsabilités')
    await act(async () => { await callTestHandler(save, 'onPress'); await settle() })
    expect(state.updateMobileActionFieldRoles).toHaveBeenCalledWith('future-1', 'user-a', [])

    const bob = renderer.root.findAll((node) => String(node.type) === 'TouchableOpacity' && textContent(node).includes('Bob')).at(-1)
    await act(async () => { await callTestHandler(bob, 'onPress'); await settle() })
    await act(async () => { await callTestHandler(findButton(renderer, 'Proposer le transfert'), 'onPress'); await settle() })
    expect(state.proposeMobileActionFieldRoleTransfer).toHaveBeenCalledWith('future-1', 'user-b')
    await act(async () => { await callTestHandler(findButton(renderer, 'Accepter'), 'onPress'); await settle() })
    expect(state.respondMobileActionFieldRoleTransfer).toHaveBeenCalledWith('future-1', 'transfer-1', 'accept')
    await act(async () => { await callTestHandler(findButton(renderer, 'Refuser'), 'onPress'); await settle() })
    expect(state.respondMobileActionFieldRoleTransfer).toHaveBeenCalledWith('future-1', 'transfer-1', 'reject')
  })

  it('keeps detail and organizer errors visible and expires the session on mutation or review rejection', async () => {
    const onSessionExpired = vi.fn()
    state.loadMobileActionDetail.mockRejectedValueOnce(new Error('détail indisponible'))
    state.loadActionReview.mockRejectedValueOnce({ status: 403 })
    state.requestFutureAction.mockRejectedValueOnce(new Error('demande refusée'))
    state.loadMobileActions.mockResolvedValue({ future: [futureAction], past: [], history: [], invitations: [] })
    const { renderer } = await renderScreen(onSessionExpired)

    await act(async () => { await callTestHandler(renderer.root.findByProps({ accessibilityLabel: 'Voir le détail de Nettoyage du parc' }), 'onPress'); await settle() })
    expect(renderer.root.findAll((node) => textContent(node).includes('détail indisponible'))).not.toHaveLength(0)
    await act(async () => { await callTestHandler(findButton(renderer, 'Demandes organisateur'), 'onPress'); await settle() })
    expect(renderer.root.findAll((node) => textContent(node).includes('réservée aux organisateurs'))).not.toHaveLength(0)
    await act(async () => { await callTestHandler(findButton(renderer, 'Demander'), 'onPress'); await settle() })
    expect(renderer.root.findAll((node) => textContent(node).includes('demande refusée'))).not.toHaveLength(0)

    state.requestFutureAction.mockRejectedValueOnce('mutation inconnue')
    await act(async () => { await callTestHandler(findButton(renderer, 'Demander'), 'onPress'); await settle() })
    expect(renderer.root.findAll((node) => textContent(node).includes('La demande n’a pas abouti.'))).not.toHaveLength(0)
    state.requestFutureAction.mockRejectedValueOnce({ status: 401 })
    await act(async () => { await callTestHandler(findButton(renderer, 'Demander'), 'onPress'); await settle() })
    expect(onSessionExpired).toHaveBeenCalled()

    state.loadMobileActionDetail.mockRejectedValueOnce('detail inconnu')
    await act(async () => { await callTestHandler(renderer.root.findByProps({ accessibilityLabel: 'Voir le détail de Nettoyage du parc' }), 'onPress'); await settle() })
    expect(renderer.root.findAll((node) => textContent(node).includes('Le détail est indisponible.'))).not.toHaveLength(0)
    state.loadActionReview.mockRejectedValueOnce('review inconnue')
    await act(async () => { await callTestHandler(findButton(renderer, 'Demandes organisateur'), 'onPress'); await settle() })
    expect(renderer.root.findAll((node) => textContent(node).includes('La file de demandes est indisponible.'))).not.toHaveLength(0)

    state.loadMobileActionDetail.mockRejectedValueOnce({ status: 401 })
    await act(async () => { await callTestHandler(renderer.root.findByProps({ accessibilityLabel: 'Voir le détail de Nettoyage du parc' }), 'onPress'); await settle() })
    expect(onSessionExpired).toHaveBeenCalled()
  })

  it('covers non-Error role failures and the empty participant guard', async () => {
    const roles = {
      status: 'ok', actionId: 'future-1', canManage: false, canProposeTransfer: false, canRejectTransfer: false, currentUserId: 'user-a',
      roleOptions: [{ code: 'welcome', label: 'Accueil', description: 'Accueillir les bénévoles.' }], assignments: [], confirmedParticipants: [], organizers: [], pendingTransfer: null, transferProposals: [],
    }
    state.loadMobileActionDetail.mockResolvedValue({ action: futureAction, participation: null, canJoin: true, canClaim: false })
    state.loadMobileActionFieldRoles.mockResolvedValue(roles)
    state.updateMobileActionFieldRoles.mockRejectedValueOnce('save failed')
    const { renderer } = await renderScreen()
    await act(async () => { await callTestHandler(renderer.root.findByProps({ accessibilityLabel: 'Voir le détail de Nettoyage du parc' }), 'onPress'); await settle() })
    const role = renderer.root.findAll((node) => String(node.type) === 'TouchableOpacity' && textContent(node).includes('Accueil'))[0]
    await act(async () => { await callTestHandler(role, 'onPress'); await settle() })
    expect(renderer.root.findAll((node) => String(node.type) === 'TouchableOpacity' && testProp<boolean>(node, 'disabled') === true && textContent(node).includes('...'))).not.toHaveLength(0)
    const errorRoles = { ...roles, confirmedParticipants: [{ userId: 'user-a', displayName: 'Ada' }], canManage: true, canProposeTransfer: false }
    state.loadMobileActionDetail.mockResolvedValue({ action: futureAction, participation: null, canJoin: true, canClaim: false })
    state.loadMobileActionFieldRoles.mockResolvedValue(errorRoles)
    state.updateMobileActionFieldRoles.mockRejectedValueOnce('save failed')
    const second = await renderScreen()
    await act(async () => { await callTestHandler(second.renderer.root.findByProps({ accessibilityLabel: 'Voir le détail de Nettoyage du parc' }), 'onPress'); await settle() })
    const selectable = second.renderer.root.findAll((node) => String(node.type) === 'TouchableOpacity' && textContent(node).includes('Accueil'))[0]
    await act(async () => { await callTestHandler(selectable, 'onPress'); await settle() })
    await act(async () => { await callTestHandler(findButton(second.renderer, 'Enregistrer mes responsabilités'), 'onPress'); await settle() })
    expect(second.renderer.root.findAll((node) => textContent(node).includes('Les responsabilités n’ont pas été enregistrées.'))).not.toHaveLength(0)
  })
})
