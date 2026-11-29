import React, { useMemo, useState } from 'react'
import { StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native'
import type { MobileAccountPayload } from './mobile-account-service'
import { HarvestReportPanel } from '../actions/harvest-report-panel'
import { RetrospectiveEditorPanel } from '../actions/retrospective-editor'
import { CompletedMissionTrackPanel } from '../tracking/completed-mission-track-panel'
import { ACTIVITY_LABELS, buildActivityHistory, filterActivityHistory, type ActivityKind } from './activity-history'

const TABS = [
  { id: 'all', label: 'Tout' },
  { id: 'participation', label: 'Historique des actions' },
  { id: 'mission', label: 'Missions GPS' },
  { id: 'organization', label: 'Actions organisées' },
] as const
const PAGE_SIZE = 20

export function ActivityHistoryScreen({ account }: { account: MobileAccountPayload }) {
  const [kind, setKind] = useState<ActivityKind | 'all'>('all')
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(PAGE_SIZE)
  const entries = useMemo(() => buildActivityHistory(account), [account])
  const filtered = useMemo(() => filterActivityHistory(entries, kind, query), [entries, kind, query])
  return <View style={styles.root} testID="mobile-activity-history">
    <Text style={styles.heading}>Historique personnel</Text>
    <Text style={styles.helper}>Activités reçues du serveur. Cette liste peut être limitée.</Text>
    <TextInput style={styles.input} value={query} accessibilityLabel="Rechercher dans les activités reçues"
      placeholder="Nom, date, statut" placeholderTextColor="#94a3b8"
      onChangeText={value => { setQuery(value); setLimit(PAGE_SIZE) }} />
    <View style={styles.tabs} accessibilityRole="tablist">
      {TABS.map(tab => <TouchableOpacity key={tab.id} style={[styles.chip, kind === tab.id && styles.selected]}
        accessibilityRole="tab" accessibilityState={{ selected: kind === tab.id }}
        onPress={() => { setKind(tab.id); setLimit(PAGE_SIZE) }}><Text style={styles.text}>{tab.label}</Text></TouchableOpacity>)}
    </View>
    <Text style={styles.helper}>{filtered.length} élément(s) parmi les activités reçues.</Text>
    {filtered.length === 0 ? <Text style={styles.helper}>Aucune activité reçue ne correspond à cette recherche.</Text> : null}
    {filtered.slice(0, limit).map(entry => <View key={entry.key} style={styles.row}>
      <Text style={styles.label}>{ACTIVITY_LABELS[entry.kind]}</Text>
      <Text style={styles.title}>{entry.title}</Text>
      <Text style={styles.helper}>{entry.date ?? 'Date indisponible'}</Text>
      <Text style={styles.text}>Statut : {entry.status}</Text>
      {entry.phase ? <Text style={styles.helper}>Étape : {entry.phase}</Text> : null}
      {entry.kind === 'organization' && !['rejected', 'cancelled'].includes(entry.status) ? <HarvestReportPanel ownerId={account.identity.userId} actionId={entry.id} /> : null}
      {entry.kind === 'organization' && entry.phase === 'post_action_complete' && !['rejected', 'cancelled'].includes(entry.status) ? <RetrospectiveEditorPanel ownerId={account.identity.userId} actionId={entry.id} /> : null}
      {entry.kind === 'mission' ? <>
        <Text style={styles.text}>Distance finale : {entry.distanceM === null ? 'Non disponible' : entry.distanceM + ' m'}</Text>
        <Text style={styles.text}>Durée finale : {entry.durationS === null ? 'Non disponible' : entry.durationS + ' s'}</Text>
        {entry.status === 'completed' ? <CompletedMissionTrackPanel ownerId={account.identity.userId} missionId={entry.id} /> : null}
      </> : null}
    </View>)}
    {filtered.length > limit ? <TouchableOpacity style={styles.chip} accessibilityRole="button" onPress={() => setLimit(value => value + PAGE_SIZE)}>
      <Text style={styles.text}>Afficher plus d’activités</Text></TouchableOpacity> : null}
    <Text style={styles.helper}>Une mission GPS, une inscription et une action organisée sont des événements distincts. Aucun total d’impact n’est déduit de cette liste.</Text>
  </View>
}

const styles = StyleSheet.create({
  root: { gap: 10, backgroundColor: '#0f172a', borderRadius: 16, borderColor: '#334155', borderWidth: 1, padding: 14, marginBottom: 14 },
  heading: { color: '#f8fafc', fontSize: 18, fontWeight: '800' }, helper: { color: '#cbd5e1', fontSize: 13, lineHeight: 19 },
  input: { minHeight: 44, backgroundColor: '#020617', borderColor: '#475569', borderWidth: 1, borderRadius: 10, color: '#f8fafc', padding: 10 },
  tabs: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 }, chip: { minHeight: 44, justifyContent: 'center', borderRadius: 10, borderWidth: 1, borderColor: '#475569', padding: 10 },
  selected: { backgroundColor: '#064e3b', borderColor: '#34d399' }, text: { color: '#e2e8f0', fontSize: 13, lineHeight: 19 },
  row: { borderTopColor: '#334155', borderTopWidth: 1, paddingVertical: 12, gap: 4 },
  label: { color: '#a7f3d0', fontWeight: '700', fontSize: 12 }, title: { color: '#f8fafc', fontSize: 15, fontWeight: '800' },
})
