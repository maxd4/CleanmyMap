import { MobileCollectionPartChoice } from "./collection-part-choice"
import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { ActivityIndicator, Alert, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import {
  cancelFutureAction,
  claimPastAction,
  loadActionReview,
  loadMobileActionDetail,
  loadMobileActionFieldRoles,
  proposeMobileActionFieldRoleTransfer,
  respondMobileActionFieldRoleTransfer,
  loadMobileActions,
  requestFutureAction,
  respondToInvitation,
  reviewActionRequest,
  updateMobileActionFieldRoles,
  type MobileActionItem,
  type MobileActionReviewItem,
  type MobileInvitation,
  type MobileFieldRoleState,
} from './mobile-actions-service'
import { decodeActionParticipation, verifyParticipationMutation, type ParticipationIntent } from './action-participation-contract'
import { RetrospectiveEditor } from './retrospective-editor'
import { HarvestReportPanel } from './harvest-report-panel'
import { MobileChatScreen } from '../chat/mobile-chat-screen'

type ActionJoinScreenProps = {
  onSessionExpired: () => void
  onStartAction: (actionId: string, label: string) => void | Promise<void>
}

type Tab = 'future' | 'past'

export function ActionJoinScreen({ onSessionExpired, onStartAction }: ActionJoinScreenProps) {
  const [tab, setTab] = useState<Tab>('future')
  const [query, setQuery] = useState('')
  const [future, setFuture] = useState<MobileActionItem[]>([])
  const [past, setPast] = useState<MobileActionItem[]>([])
  const [invitations, setInvitations] = useState<MobileInvitation[]>([])
  const [loading, setLoading] = useState(false)
  const [loadedQuery, setLoadedQuery] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [selected, setSelected] = useState<MobileActionItem | null>(null)
  const [review, setReview] = useState<{ actionId: string; requests: MobileActionReviewItem[] } | null>(null)
  const [reviewReason, setReviewReason] = useState('')
  const [error, setError] = useState<string | null>(null)

  const load = useCallback((isActive: () => boolean = () => true) => loadMobileActions({ view: 'all', query })
    .then(payload => {
      if (!isActive()) return
      setError(null)
      setFuture(payload.future)
      setPast(payload.past)
      setInvitations(payload.invitations)
    })
    .catch((loadError: unknown) => {
      if (!isActive()) return
      if ((loadError as { status?: number }).status === 401) onSessionExpired()
      else setError(loadError instanceof Error ? loadError.message : 'Les actions sont temporairement indisponibles.')
    })
    .finally(() => { if (isActive()) { setLoadedQuery(query); setLoading(false) } }), [onSessionExpired, query])

  const refresh = useCallback(async () => {
    setLoading(true)
    setError(null)
    await load()
  }, [load])

  useEffect(() => {
    let active = true
    void load(() => active)
    return () => { active = false }
  }, [load])

  const items = useMemo(() => (tab === 'future' ? future : past), [future, past, tab])

  function runMutation(actionId: string, operation: () => Promise<unknown>, successMessage: string): void {
    setBusyId(actionId)
    setError(null)
    void operation()
      .then(async () => {
        Alert.alert('Action mise à jour', successMessage)
        await refresh()
      })
      .catch((mutationError: unknown) => {
        if ((mutationError as { status?: number }).status === 401) onSessionExpired()
        else setError(mutationError instanceof Error ? mutationError.message : 'La demande n’a pas abouti.')
      })
      .finally(() => setBusyId(null))
  }

  function runParticipationMutation(actionId: string, kind: 'invitation' | 'result', intent: ParticipationIntent, operation: () => Promise<unknown>, successMessage: string): void {
    runMutation(actionId, async () => {
      const projection = await loadMobileActionDetail(actionId)
      const current = decodeActionParticipation(projection, actionId, kind)
      if (!current.intents.includes(intent)) throw new Error('Les droits ou le statut ont changé. Actualisez les actions.')
      const receipt = await operation()
      verifyParticipationMutation(receipt, intent)
      return receipt
    }, successMessage)
  }

  function openDetails(item: MobileActionItem): void {
    void loadMobileActionDetail(item.id)
      .then((details) => setSelected(details.action))
      .catch((detailError: unknown) => {
      if ((detailError as { status?: number }).status === 401) onSessionExpired()
      else setError(detailError instanceof Error ? detailError.message : 'Le détail est indisponible.')
      })
  }

  function openReview(actionId: string): void {
    loadActionReview(actionId)
      .then((result) => { setReview({ actionId, requests: result.pendingRequests }); setReviewReason('') })
      .catch((reviewError: unknown) => {
      if ((reviewError as { status?: number }).status === 401) onSessionExpired()
      else if ((reviewError as { status?: number }).status === 403) setError('La gestion des demandes est réservée aux organisateurs autorisés.')
      else setError(reviewError instanceof Error ? reviewError.message : 'La file de demandes est indisponible.')
      })
  }

  return (
    <View>
      <Text style={styles.eyebrow}>PARTICIPATION</Text>
      <Text style={styles.title}>Rejoindre une action</Text>
      <Text style={styles.bodyText}>Trouvez une action future, suivez votre inscription ou demandez à rattacher votre participation à une action passée.</Text>

      <View style={styles.tabs} accessibilityRole="tablist">
        {(['future', 'past'] as const).map((value) => (
          <TouchableOpacity key={value} style={[styles.tab, tab === value && styles.tabSelected]} accessibilityRole="tab" accessibilityState={{ selected: tab === value }} onPress={() => setTab(value)}>
            <Text style={[styles.tabLabel, tab === value && styles.tabLabelSelected]}>{value === 'future' ? 'À venir' : 'Passées'}</Text>
          </TouchableOpacity>
        ))}
      </View>

      <TextInput
        accessibilityLabel="Rechercher une action"
        value={query}
        onChangeText={setQuery}
        placeholder="Ville, lieu ou titre"
        placeholderTextColor="#94a3b8"
        style={styles.search}
        returnKeyType="search"
      />

      {invitations.length > 0 ? <InvitationPanel invitations={invitations} onDecision={(id, decision) => void runMutation(`invitation-${id}`, () => respondToInvitation(id, decision), decision === 'accept' ? 'Invitation acceptée.' : 'Invitation refusée.')} /> : null}
      {error ? <Text style={styles.error}>{error}</Text> : null}
      {(loading || loadedQuery !== query) ? <ActivityIndicator color="#34d399" style={styles.loader} /> : null}
      {!loading && loadedQuery === query && items.length === 0 ? <Text style={styles.empty}>Aucune action ne correspond à votre recherche.</Text> : null}

      {items.map((item) => (
        <ActionCard
          key={item.id}
          item={item}
          busy={busyId === item.id}
          onDetails={() => void openDetails(item)}
          onJoin={() => void runParticipationMutation(item.id, 'invitation', 'join', () => requestFutureAction(item.id), 'Votre demande d’inscription a été envoyée.')}
          onCancel={() => void runParticipationMutation(item.id, 'invitation', 'cancel', () => cancelFutureAction(item.id), 'Votre inscription a été annulée.')}
          onClaim={() => void runParticipationMutation(item.id, 'result', 'claim', () => claimPastAction(item.id), 'Votre demande de rattachement a été envoyée pour validation.')}
          onReview={() => void openReview(item.id)}
          onStart={() => {
            setBusyId(item.id)
            void Promise.resolve(onStartAction(item.id, item.actionTitle ?? item.location_label))
              .catch(() => undefined)
              .finally(() => setBusyId(null))
          }}
        />
      ))}

      {selected ? <DetailPanel item={selected} onClose={() => setSelected(null)} /> : null}
      {review ? <ReviewPanel review={review} reason={reviewReason} onReasonChange={setReviewReason} busy={busyId === review.actionId} onClose={() => setReview(null)} onDecision={(request, decision) => { runMutation(review.actionId, () => decision === 'reject' ? reviewActionRequest(review.actionId, request.id, decision, reviewReason.trim()) : reviewActionRequest(review.actionId, request.id, decision), decision === 'accept' ? `Demande de ${request.displayName} acceptée.` : `Demande de ${request.displayName} refusée.`) }} /> : null}
    </View>
  )
}

function ActionCard({ item, busy, onDetails, onJoin, onCancel, onClaim, onReview, onStart }: { item: MobileActionItem; busy: boolean; onDetails: () => void; onJoin: () => void; onCancel: () => void; onClaim: () => void; onReview: () => void; onStart: () => void }) {
  const isPast = item.actionPhase === 'post_action_complete' || item.contract?.metadata?.actionPhase === 'post_action_complete'
  return (
    <View style={styles.card}>
      <TouchableOpacity onPress={onDetails} accessibilityRole="button" accessibilityLabel={`Voir le détail de ${item.actionTitle ?? item.location_label}`}>
        <View style={styles.cardHeader}><Ionicons name={isPast ? 'time-outline' : 'people-outline'} size={20} color="#34d399" /><Text style={styles.cardTitle}>{item.actionTitle ?? item.location_label}</Text></View>
        <Text style={styles.cardMeta}>{item.action_date} · {item.location_label}</Text>
        <Text style={styles.cardMeta}>{item.volunteers_count} bénévole(s) · {item.duration_minutes} min</Text>
      </TouchableOpacity>
      {item.awaitingApproval ? <Text style={styles.status}>Demande en attente</Text> : null}
      {item.joined ? <Text style={styles.status}>Inscription confirmée</Text> : null}
      <ActionCardActions item={item} isPast={isPast} busy={busy} onJoin={onJoin} onCancel={onCancel} onClaim={onClaim} onReview={onReview} onStart={onStart} />
    </View>
  )
}

function ActionCardActions({ item, isPast, busy, onJoin, onCancel, onClaim, onReview, onStart }: { item: MobileActionItem; isPast: boolean; busy: boolean; onJoin: () => void; onCancel: () => void; onClaim: () => void; onReview: () => void; onStart: () => void }) {
  return <View style={styles.cardActions}>
    {!isPast && item.joined ? <SmallButton label="Démarrer le suivi GPS" disabled={busy} onPress={onStart} /> : null}
    {!isPast && !item.joined && !item.awaitingApproval ? <SmallButton label="Demander" disabled={busy} onPress={onJoin} /> : null}
    {!isPast && (item.joined || item.awaitingApproval) ? <SmallButton label="Annuler" disabled={busy} onPress={onCancel} secondary /> : null}
    {isPast && !item.joined && !item.awaitingApproval ? <SmallButton label="Demander le rattachement" disabled={busy} onPress={onClaim} /> : null}
    {!isPast ? <SmallButton label="Demandes organisateur" disabled={busy} onPress={onReview} secondary /> : null}
  </View>
}

function SmallButton({ label, disabled, onPress, secondary = false }: { label: string; disabled: boolean; onPress: () => void; secondary?: boolean }) {
  return <TouchableOpacity accessibilityLabel={label} accessibilityRole="button" accessibilityState={{ disabled }} style={[styles.smallButton, secondary && styles.smallButtonSecondary]} disabled={disabled} onPress={onPress}><Text style={[styles.smallButtonLabel, secondary && styles.smallButtonLabelSecondary]}>{disabled ? '...' : label}</Text></TouchableOpacity>
}

function InvitationPanel({ invitations, onDecision }: { invitations: MobileInvitation[]; onDecision: (id: string, decision: 'accept' | 'reject') => void }) {
  return <View style={styles.invitation}><Text style={styles.sectionTitle}>Invitations</Text>{invitations.map((invitation) => <View key={invitation.registration_id} style={styles.invitationRow}><Text style={styles.cardMeta}>{invitation.action_title ?? invitation.location_label ?? invitation.action_id}</Text><View style={styles.cardActions}><SmallButton label="Accepter" disabled={false} onPress={() => onDecision(invitation.registration_id, 'accept')} /><SmallButton label="Refuser" disabled={false} onPress={() => onDecision(invitation.registration_id, 'reject')} secondary /></View></View>)}</View>
}

function OrganizerHarvestPanel({ actionId, canManage }: { actionId: string; canManage: boolean }) {
  if (!canManage) return null
  return <HarvestReportPanel key={`harvest-${actionId}`} actionId={actionId} />
}

function DetailPanel({ item, onClose }: { item: MobileActionItem; onClose: () => void }) {
  const [roles, setRoles] = useState<MobileFieldRoleState | null>(null)
  const [roleUserId, setRoleUserId] = useState<string | null>(null)
  const [roleDraft, setRoleDraft] = useState<{ source: MobileFieldRoleState; userId: string; values: string[] } | null>(null)
  const [roleBusy, setRoleBusy] = useState(false)
  const [roleError, setRoleError] = useState<string | null>(null)
  const [successorUserId, setSuccessorUserId] = useState('')

  useEffect(() => {
    let active = true
    void loadMobileActionFieldRoles(item.id).then((result) => {
      if (!active) return
      setRoles(result)
      const firstUserId = result.confirmedParticipants[0]?.userId ?? null
      setRoleUserId(firstUserId)
    }).catch((reason) => { if (active) setRoleError(reason instanceof Error ? reason.message : 'Les responsabilités sont indisponibles.') })
    return () => { active = false }
  }, [item.id])

  const selectedRoles = getSelectedFieldRoles(roleDraft, roles, roleUserId)

  function toggleRole(code: string) {
    if (!roles || !roleUserId) return
    const values = selectedRoles.includes(code) ? selectedRoles.filter(value => value !== code) : [...selectedRoles, code]
    setRoleDraft({ source: roles, userId: roleUserId, values })
  }

  function saveRoles(): void {
    if (!roles || !roleUserId) return
    setRoleBusy(true)
    setRoleError(null)
    void updateMobileActionFieldRoles(item.id, roleUserId, selectedRoles)
      .then(setRoles)
      .catch((reason: unknown) => {
        setRoleError(reason instanceof Error ? reason.message : 'Les responsabilités n’ont pas été enregistrées.')
      })
      .finally(() => setRoleBusy(false))
  }

  function proposeTransfer(): void {
    if (!successorUserId) return
    setRoleBusy(true)
    setRoleError(null)
    void proposeMobileActionFieldRoleTransfer(item.id, successorUserId)
      .then(() => loadMobileActionFieldRoles(item.id))
      .then((nextRoles) => {
        setRoles(nextRoles)
        setSuccessorUserId('')
      })
      .catch((reason: unknown) => {
        setRoleError(reason instanceof Error ? reason.message : 'La demande de transfert n’a pas été créée.')
      })
      .finally(() => setRoleBusy(false))
  }

  function respondTransfer(proposal: NonNullable<MobileFieldRoleState['transferProposals']>[number], decision: 'accept' | 'reject'): void {
    setRoleBusy(true)
    setRoleError(null)
    void respondMobileActionFieldRoleTransfer(item.id, proposal.id, decision)
      .then(() => loadMobileActionFieldRoles(item.id))
      .then(setRoles)
      .catch((reason: unknown) => {
        setRoleError(reason instanceof Error ? reason.message : 'La décision de transfert n’a pas été enregistrée.')
      })
      .finally(() => setRoleBusy(false))
  }

  return (
    <View style={styles.detail}>
      <View style={styles.cardHeader}>
        <Text style={styles.sectionTitle}>Détail</Text>
        <TouchableOpacity onPress={onClose} accessibilityRole="button" accessibilityLabel="Fermer le détail" style={styles.closeButton}>
          <Ionicons name="close" size={22} color="#94a3b8" />
        </TouchableOpacity>
      </View>
      <Text style={styles.bodyText}>{item.actionTitle ?? item.location_label}</Text>
      <Text style={styles.cardMeta}>Rendez-vous : {item.location_label}</Text>
      <Text style={styles.cardMeta}>Date : {item.action_date}</Text>
      <ActionDiscussionPanel actionId={item.id} />
      <OrganizerHarvestPanel actionId={item.id} canManage={roles?.canManage === true} />
      {item.participationStatus === "confirmed" && (item.actionPhase ?? item.contract?.metadata?.actionPhase) === "post_action_complete"
        ? <MobileCollectionPartChoice key={item.id} actionId={item.id} />
        : null}
      {roles?.canManage && (item.actionPhase ?? item.contract?.metadata?.actionPhase) === 'post_action_complete'
        ? <RetrospectiveEditor key={`retrospective-${item.id}`} actionId={item.id} />
        : null}
      {roles ? (
        <View style={styles.rolesPanel}>
          <Text style={styles.sectionTitle}>Responsabilités terrain</Text>
          <Text style={styles.cardMeta}>Ces cartes concernent uniquement cette action et ne donnent aucun droit d’organisation.</Text>
          {roles.canManage && roles.confirmedParticipants.length > 1 ? (
            <View style={styles.rolePeople}>
              {roles.confirmedParticipants.map((participant) => (
                <TouchableOpacity key={participant.userId} onPress={() => { setRoleDraft(null); setRoleUserId(participant.userId) }} accessibilityRole="radio" accessibilityState={{ checked: roleUserId === participant.userId }} style={[styles.rolePerson, roleUserId === participant.userId && styles.rolePersonSelected]}>
                  <Text style={styles.rolePersonLabel}>{participant.displayName}</Text>
                </TouchableOpacity>
              ))}
            </View>
          ) : null}
          {roles.roleOptions.map((role) => {
            const selected = selectedRoles.includes(role.code)
            return (
              <TouchableOpacity key={role.code} onPress={() => toggleRole(role.code)} style={[styles.roleCard, selected && styles.roleCardSelected]} accessibilityRole="checkbox" accessibilityState={{ checked: selected }}>
                <Ionicons name={selected ? 'checkmark-circle' : 'ellipse-outline'} size={20} color={selected ? '#34d399' : '#64748b'} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.roleLabel}>{role.label}</Text>
                  <Text style={styles.cardMeta}>{role.description}</Text>
                </View>
              </TouchableOpacity>
            )
          })}
          <SmallButton label={roleBusy ? '...' : 'Enregistrer mes responsabilités'} disabled={roleBusy || !roleUserId} onPress={saveRoles} />
          {roles.canProposeTransfer && roles.organizers.some((organizer) => !organizer.isPrimary) ? (
            <View style={styles.transferPanel}>
              <Text style={styles.cardMeta}>Transfert explicite du primaire</Text>
              <View style={styles.cardActions}>
                {roles.organizers.filter((organizer) => !organizer.isPrimary).map((organizer) => (
                  <SmallButton key={organizer.userId} label={successorUserId === organizer.userId ? `Successeur : ${organizer.displayName}` : organizer.displayName} disabled={roleBusy} onPress={() => setSuccessorUserId(organizer.userId)} secondary={successorUserId !== organizer.userId} />
                ))}
              </View>
              <SmallButton label="Proposer le transfert" disabled={roleBusy || !successorUserId} onPress={proposeTransfer} />
            </View>
          ) : null}
          {roles.transferProposals.map((proposal) => (
            <View key={proposal.id} style={styles.transferPanel}>
              <Text style={styles.cardMeta}>Transfert vers {proposal.successor_user_id} — {proposal.status}</Text>
              <View style={styles.cardActions}>
                {proposal.status === 'pending' && proposal.successor_user_id === roles.currentUserId
                  ? <SmallButton label="Accepter" disabled={roleBusy} onPress={() => respondTransfer(proposal, 'accept')} />
                  : null}
                {proposal.status === 'pending' && (roles.canRejectTransfer || proposal.successor_user_id === roles.currentUserId)
                  ? <SmallButton label="Refuser" disabled={roleBusy} onPress={() => respondTransfer(proposal, 'reject')} secondary />
                  : null}
              </View>
            </View>
          ))}
          {roleError ? <Text style={styles.error}>{roleError}</Text> : null}
        </View>
      ) : roleError ? <Text style={styles.error}>{roleError}</Text> : <ActivityIndicator color="#34d399" style={styles.loader} />}
    </View>
  )
}

function ActionDiscussionPanel({ actionId }: { actionId: string }) {
  const [open, setOpen] = useState(false)
  return open
    ? <MobileChatScreen actionId={actionId} onClose={() => setOpen(false)} />
    : <SmallButton label="Ouvrir la discussion de cette action" disabled={false} onPress={() => setOpen(true)} secondary />
}

function getSelectedFieldRoles(
  roleDraft: { source: MobileFieldRoleState; userId: string; values: string[] } | null,
  roles: MobileFieldRoleState | null,
  roleUserId: string | null,
): string[] {
  if (roleDraft && roleDraft.source === roles && roleDraft.userId === roleUserId) return roleDraft.values
  return roles?.assignments
    .filter(assignment => assignment.user_id === roleUserId && assignment.assignment_status === 'active')
    .map(assignment => assignment.role_code) ?? []
}

function ReviewPanel({ review, reason, onReasonChange, busy, onClose, onDecision }: { review: { actionId: string; requests: MobileActionReviewItem[] }; reason: string; onReasonChange: (value: string) => void; busy: boolean; onClose: () => void; onDecision: (request: MobileActionReviewItem, decision: 'accept' | 'reject') => void }) {
  return <View style={styles.detail}><View style={styles.cardHeader}><Text style={styles.sectionTitle}>Demandes à traiter</Text><TouchableOpacity onPress={onClose} accessibilityRole="button" accessibilityLabel="Fermer les demandes" style={styles.closeButton}><Ionicons name="close" size={22} color="#94a3b8" /></TouchableOpacity></View>{review.requests.length === 0 ? <Text style={styles.cardMeta}>Aucune demande en attente.</Text> : <><TextInput accessibilityLabel="Motif du refus" placeholder="Motif (5 caractères minimum)" placeholderTextColor="#94a3b8" style={styles.search} value={reason} onChangeText={onReasonChange} maxLength={500} editable={!busy} />{review.requests.map((request) => <View key={request.id} style={styles.invitationRow}><Text style={styles.cardMeta}>{request.displayName}</Text><View style={styles.cardActions}><SmallButton label="Accepter" disabled={busy} onPress={() => onDecision(request, 'accept')} /><SmallButton label="Refuser" disabled={busy || reason.trim().length < 5} onPress={() => onDecision(request, 'reject')} secondary /></View></View>)}</>}</View>
}

const styles = StyleSheet.create({
  eyebrow: { color: '#34d399', fontSize: 10, fontWeight: '900', letterSpacing: 2, marginBottom: 8 },
  title: { color: '#f8fafc', fontSize: 30, fontWeight: '900', marginBottom: 12 },
  bodyText: { color: '#cbd5e1', fontSize: 15, lineHeight: 22, marginBottom: 16 },
  tabs: { flexDirection: 'row', flexWrap: 'wrap', backgroundColor: '#0f172a', borderRadius: 14, padding: 4, marginBottom: 12 },
  tab: { flex: 1, alignItems: 'center', borderRadius: 10, minHeight: 44, paddingVertical: 11 },
  tabSelected: { backgroundColor: '#064e3b' },
  tabLabel: { color: '#94a3b8', flexShrink: 1, fontSize: 13, fontWeight: '800', textAlign: 'center' },
  tabLabelSelected: { color: '#a7f3d0' },
  search: { backgroundColor: '#0f172a', borderColor: '#334155', borderRadius: 14, borderWidth: 1, color: '#f8fafc', padding: 14, marginBottom: 14 },
  loader: { marginVertical: 20 },
  empty: { color: '#94a3b8', lineHeight: 20, marginBottom: 16 },
  error: { color: '#fca5a5', backgroundColor: '#451a1a', borderRadius: 12, padding: 12, marginBottom: 14 },
  card: { backgroundColor: '#0f172a', borderColor: '#1e293b', borderRadius: 16, borderWidth: 1, padding: 14, marginBottom: 12 },
  cardHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 8 },
  cardTitle: { color: '#f8fafc', flex: 1, flexShrink: 1, fontSize: 16, fontWeight: '800' },
  cardMeta: { color: '#94a3b8', fontSize: 12, lineHeight: 18 },
  closeButton: { alignItems: 'center', flexShrink: 0, justifyContent: 'center', minHeight: 44, minWidth: 44 },
  status: { color: '#a7f3d0', fontSize: 12, fontWeight: '800', marginTop: 10 },
  cardActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
  smallButton: { backgroundColor: '#34d399', borderRadius: 10, minHeight: 44, paddingHorizontal: 12, paddingVertical: 9 },
  smallButtonSecondary: { backgroundColor: 'transparent', borderColor: '#475569', borderWidth: 1 },
  smallButtonLabel: { color: '#022c22', flexShrink: 1, fontSize: 13, fontWeight: '900', textAlign: 'center' },
  smallButtonLabelSecondary: { color: '#a7f3d0' },
  invitation: { backgroundColor: '#11352f', borderColor: '#256e5b', borderRadius: 16, borderWidth: 1, padding: 14, marginBottom: 14 },
  invitationRow: { borderTopColor: '#1e293b', borderTopWidth: 1, paddingTop: 10, marginTop: 10 },
  sectionTitle: { color: '#e2e8f0', fontSize: 15, fontWeight: '900' },
  detail: { backgroundColor: '#172033', borderColor: '#334155', borderRadius: 16, borderWidth: 1, padding: 14, marginTop: 8, marginBottom: 16 },
  rolesPanel: { borderTopColor: '#334155', borderTopWidth: 1, marginTop: 14, paddingTop: 14, gap: 8 },
  transferPanel: { borderTopColor: '#334155', borderTopWidth: 1, marginTop: 8, paddingTop: 8, gap: 8 },
  rolePeople: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginVertical: 4 },
  rolePerson: { borderColor: '#475569', borderRadius: 10, borderWidth: 1, minHeight: 44, justifyContent: 'center', paddingHorizontal: 10, paddingVertical: 8 },
  rolePersonSelected: { backgroundColor: '#064e3b', borderColor: '#34d399' },
  rolePersonLabel: { color: '#e2e8f0', fontSize: 13, fontWeight: '800' },
  roleCard: { alignItems: 'center', backgroundColor: '#0f172a', borderColor: '#334155', borderRadius: 12, borderWidth: 1, flexDirection: 'row', gap: 10, minHeight: 44, padding: 10 },
  roleCardSelected: { backgroundColor: '#11352f', borderColor: '#34d399' },
  roleLabel: { color: '#f8fafc', fontSize: 13, fontWeight: '800' },
})
