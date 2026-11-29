import React, { useCallback, useEffect, useRef, useState } from 'react'
import { Alert, Text, TextInput, View } from 'react-native'
import { DiscoveryButton, DiscoveryState, discoveryStyles as styles } from '../discovery/discovery-ui'
import { buildHarvestPatch, initialHarvestFields, MASS_METHODS, type HarvestFields, type HarvestProjection } from './harvest-contract'
import { loadHarvest, saveHarvest } from './mobile-harvest-service'

export function HarvestReportPanel({ ownerId, actionId }: { ownerId: string; actionId: string }) {
  const [open, setOpen] = useState(false)
  return <View style={styles.root}>
    {open ? <HarvestEditor key={JSON.stringify([ownerId, actionId])} ownerId={ownerId} actionId={actionId} close={() => setOpen(false)} />
      : <DiscoveryButton label="Ouvrir le bilan de collecte" onPress={() => setOpen(true)} />}
  </View>
}
function HarvestEditor({ ownerId, actionId, close }: { ownerId: string; actionId: string; close: () => void }) {
  const [projection, setProjection] = useState<HarvestProjection | null>(null)
  const [fields, setFields] = useState<HarvestFields | null>(null)
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [uncertain, setUncertain] = useState(false)
  const generation = useRef(0)
  const lock = useRef(false)
  const reload = useCallback(async () => {
    if (lock.current) return
    lock.current = true
    const op = ++generation.current
    setBusy(true); setError(null); setMessage(null)
    try {
      const result = await loadHarvest(ownerId, actionId)
      if (op === generation.current) { setProjection(result); setFields(initialHarvestFields(result)); setUncertain(false) }
    } catch (reason) {
      if (op === generation.current) { setProjection(null); setFields(null); setError(reason instanceof Error ? reason.message : 'Bilan indisponible.') }
    } finally { if (op === generation.current) { lock.current = false; setBusy(false) } }
  }, [ownerId, actionId])
  useEffect(() => { void reload(); return () => { generation.current++; lock.current = false } }, [reload])
  const dirty = Boolean(projection && fields && JSON.stringify(fields) !== JSON.stringify(initialHarvestFields(projection)))
  function leave(next: () => void) {
    if (lock.current) return
    if (!dirty) { next(); return }
    Alert.alert('Saisie non enregistrée', 'Les champs locaux seront perdus.', [{ text: 'Annuler', style: 'cancel' }, { text: 'Continuer', onPress: next }])
  }
  async function save(finalize: boolean) {
    if (lock.current || uncertain || !projection || !fields) return
    let patch
    try { patch = buildHarvestPatch(fields, projection, finalize) }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Saisie invalide.'); return }
    const op = ++generation.current
    lock.current = true
    setBusy(true); setError(null); setMessage(null)
    try {
      const result = await saveHarvest(ownerId, projection, patch)
      if (op === generation.current) {
        setProjection(result)
        // Participant/duration/collector declarations are not persisted by draft save.
        setFields(finalize ? initialHarvestFields(result) : { ...fields, mass: result.wasteKg == null ? '' : String(result.wasteKg), method: result.method })
        setMessage(finalize ? 'Bilan finalisé sur le serveur. La validation de l’impact reste distincte.' : 'Masse et méthode enregistrées. Les autres champs restent locaux.')
      }
    } catch (reason) {
      if (op === generation.current) { setUncertain(true); setError((reason instanceof Error ? reason.message : 'Enregistrement non confirmé.') + ' Rechargez avant toute nouvelle écriture.') }
    } finally { if (op === generation.current) { lock.current = false; setBusy(false) } }
  }
  function change<K extends keyof HarvestFields>(key: K, value: HarvestFields[K]) {
    if (!lock.current && !uncertain) setFields(old => old ? { ...old, [key]: value } : old)
  }
  const editable = Boolean(projection?.eligible && projection.phase !== 'post_action_complete' && !['cancelled', 'rejected'].includes(projection.status))
  const labels = [['participants', 'Participants réellement présents (1 à 500)'], ['duration', 'Durée réelle de l’action (minutes)'], ['collectors', 'Ramasseurs (facultatif)'], ['children', 'Enfants (facultatif)'], ['retired', 'Retraités (facultatif)']] as const
  return <View style={styles.card}>
    <Text accessibilityRole="header" style={styles.title}>Bilan de collecte</Text>
    {!projection || !fields ? <DiscoveryState loading={busy} error={error ?? undefined} onRetry={() => void reload()} /> : <>
      <Text style={styles.eyebrow}>{projection.phase === 'post_action_complete' ? 'FINALISÉ' : projection.phase === 'post_action_draft' ? 'BROUILLON' : 'PRÉ-ACTION'}</Text>
      <Text style={styles.helper}>Statut serveur : {projection.status} · Examen : {projection.reviewState}</Text>
      {projection.phase === 'post_action_complete' ? <>
        <Text style={styles.text}>Masse : {projection.wasteKg === null ? 'Inconnue' : projection.wasteKg + ' kg'}</Text>
        <Text style={styles.text}>Participants : {projection.participants}</Text>
        <Text style={styles.text}>Ramasseurs : {projection.collectors ?? 'Inconnu'}</Text>
        <Text style={styles.text}>Durée : {projection.duration} min</Text>
      </> : !editable ? <Text style={styles.helper}>Le serveur n’autorise pas encore la finalisation de cette action.</Text> : <>
        <Text style={styles.helper}>Saisissez les observations de terrain. Un champ de masse vide signifie inconnu, jamais zéro. Les mesures détaillées existantes (mégots, caractérisation, photos) ne sont pas modifiées ici.</Text>
        <Text style={styles.text}>Masse totale collectée hors mégots (kg)</Text>
        <TextInput accessibilityLabel="Masse totale collectée" keyboardType="decimal-pad" editable={!busy && !uncertain} value={fields.mass}
          onChangeText={value => change('mass', value)} style={styles.input} placeholder="Inconnue" placeholderTextColor="#94a3b8" />
        {MASS_METHODS.map(([id, label]) => <DiscoveryButton key={id} label={label + (fields.method === id ? ' (sélectionnée)' : '')} onPress={() => change('method', id)} />)}
        {labels.map(([key, label]) => <View key={key} style={styles.root}>
          <Text style={styles.text}>{label}</Text>
          <TextInput accessibilityLabel={label} keyboardType="number-pad" editable={!busy && !uncertain} value={fields[key]}
            onChangeText={value => change(key, value)} style={styles.input} placeholder={key === 'participants' || key === 'duration' ? 'À confirmer' : 'Inconnu'} placeholderTextColor="#94a3b8" />
        </View>)}
        <Text style={styles.helper}>Le total et la durée doivent être confirmés indépendamment du GPS et des inscriptions. Les champs facultatifs vides restent inconnus ; les catégories renseignées ici remplaceront les anciennes.</Text>
        {!busy && !uncertain ? <>
          <DiscoveryButton label="Enregistrer la masse en brouillon" onPress={() => Alert.alert('Enregistrer ?', 'Seules la masse et sa méthode sont enregistrées. Les autres saisies restent locales.', [{ text: 'Annuler', style: 'cancel' }, { text: 'Enregistrer', onPress: () => void save(false) }])} />
          <DiscoveryButton primary label="Finaliser les mesures" onPress={() => Alert.alert('Finaliser ce bilan ?', 'Les mesures seront déclarées au serveur. La finalisation ne vaut pas validation scientifique. Vérifiez également les données détaillées sur le Web.', [{ text: 'Annuler', style: 'cancel' }, { text: 'Finaliser', onPress: () => void save(true) }])} />
        </> : null}
      </>}
      {busy ? <Text style={styles.helper}>Synchronisation…</Text> : null}
      {message ? <Text accessibilityLiveRegion="polite" style={styles.text}>{message}</Text> : null}
      {error ? <Text accessibilityRole="alert" style={styles.warning}>{error}</Text> : null}
      {!busy ? <DiscoveryButton label="Recharger le bilan" onPress={() => leave(() => void reload())} /> : null}
    </>}
    {!busy ? <DiscoveryButton label="Fermer le bilan" onPress={() => leave(close)} /> : null}
  </View>
}
