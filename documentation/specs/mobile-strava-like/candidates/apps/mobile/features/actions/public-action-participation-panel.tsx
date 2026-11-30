import React, { useCallback, useEffect, useRef, useState } from 'react'
import { Alert, Text, View } from 'react-native'
import { getClerkUserId } from '../../shared/lib/supabase'
import { DiscoveryButton, DiscoveryState, discoveryStyles as styles } from '../discovery/discovery-ui'
import { cancelFutureAction, claimPastAction, loadMobileActionDetail, requestFutureAction } from './mobile-actions-service'
import { decodeActionParticipation, verifyParticipationMutation, type ParticipationIntent, type ParticipationState } from './action-participation-contract'

const labels: Record<ParticipationIntent, string> = { join: 'Demander à participer', claim: 'Demander le rattachement', cancel: 'Annuler mon inscription' }
const statuses: Record<string, string> = { pending: 'En attente', confirmed: 'Confirmée', cancelled: 'Annulée ou refusée' }
export function PublicActionParticipationPanel({ actionId, kind }: { actionId: string; kind: 'invitation' | 'result' }) {
  const [open, setOpen] = useState(false)
  return open ? <ParticipationEditor key={JSON.stringify([actionId, kind])} actionId={actionId} kind={kind} close={() => setOpen(false)} />
    : <DiscoveryButton label="Voir ma participation" primary onPress={() => setOpen(true)} />
}
function ParticipationEditor({ actionId, kind, close }: { actionId: string; kind: 'invitation' | 'result'; close: () => void }) {
  const [state, setState] = useState<ParticipationState | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(true)
  const [receipt, setReceipt] = useState<string | null>(null)
  const owner = useRef<string | null>(null)
  const lock = useRef(false)
  const generation = useRef(0)
  async function assertOwner() {
    const id = await getClerkUserId()
    if (!id || (owner.current && owner.current !== id)) throw new Error('Session modifiée. Rouvrez cette fiche.')
    owner.current = id
  }
  const read = useCallback(async () => {
    if (lock.current) return
    lock.current = true
    const op = ++generation.current
    setBusy(true); setError(null); setReceipt(null)
    try {
      const id = await getClerkUserId()
      if (!id || (owner.current && owner.current !== id)) throw new Error('Session indisponible.')
      owner.current = id
      const data = decodeActionParticipation(await loadMobileActionDetail(actionId), actionId, kind)
      if (await getClerkUserId() !== id) throw new Error('Session modifiée.')
      if (op === generation.current) setState(data)
    } catch (reason) {
      if (op === generation.current) { setState(null); setError(reason instanceof Error ? reason.message : 'Participation indisponible.') }
    } finally { if (op === generation.current) { lock.current = false; setBusy(false) } }
  }, [actionId, kind])
  useEffect(() => { void read(); return () => { generation.current++; lock.current = false } }, [read])
  async function mutate(intent: ParticipationIntent) {
    if (lock.current || !state?.intents.includes(intent)) return
    const op = ++generation.current
    lock.current = true; setBusy(true); setError(null); setReceipt(null)
    try {
      await assertOwner()
      const before = decodeActionParticipation(await loadMobileActionDetail(actionId), actionId, kind)
      await assertOwner()
      if (op !== generation.current) return
      if (!before.intents.includes(intent)) { setState(before); throw new Error('Les droits ou le statut ont changé.') }
      const result = intent === 'join' ? await requestFutureAction(actionId) : intent === 'claim' ? await claimPastAction(actionId) : await cancelFutureAction(actionId)
      await assertOwner()
      const status = verifyParticipationMutation(result, intent)
      const next = decodeActionParticipation(await loadMobileActionDetail(actionId), actionId, kind)
      await assertOwner()
      if (op === generation.current) {
        setState(next)
        setReceipt('Écriture confirmée : ' + (statuses[status] ?? status) + '.')
      }
    } catch (reason) {
      if (op === generation.current) { setState(null); setError((reason instanceof Error ? reason.message : 'Opération non confirmée.') + ' Actualisez avant de réessayer.') }
    } finally { if (op === generation.current) { lock.current = false; setBusy(false) } }
  }
  return <View style={styles.card}>
    <Text style={styles.title}>Ma participation</Text>
    {!state ? <DiscoveryState loading={busy} error={error ?? undefined} onRetry={() => void read()} /> : <>
      <Text style={styles.text}>{state.status ? statuses[state.status] ?? state.status : 'Aucune participation reçue pour cette action.'}</Text>
      <Text style={styles.helper}>Une inscription ne prouve pas la présence. Un rattachement doit être examiné selon le contrat serveur.</Text>
      {!busy ? state.intents.map(intent => <DiscoveryButton key={intent} label={labels[intent]} primary={intent !== 'cancel'} onPress={() => Alert.alert(labels[intent] + ' ?', 'Confirmer cette demande pour cette action ?', [{ text: 'Retour', style: 'cancel' }, { text: 'Confirmer', onPress: () => void mutate(intent) }])} />) : null}
      {busy ? <Text style={styles.helper}>Synchronisation…</Text> : null}
      {receipt ? <Text accessibilityLiveRegion="polite" style={styles.text}>{receipt}</Text> : null}
      {!busy ? <DiscoveryButton label="Actualiser ma participation" onPress={() => void read()} /> : null}
    </>}
    {!busy ? <DiscoveryButton label="Fermer" onPress={close} /> : null}
  </View>
}
