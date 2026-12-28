import React, { useState } from 'react'
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native'
import MapView, { Marker } from 'react-native-maps'
import { DISCOVERY_LABELS, INITIAL_DISCOVERY_REGION, type DiscoveryKind } from './map-discovery-contract'
import { useMapDiscovery } from './use-map-discovery'

const FILTERS = ['all', 'future', 'completed', 'spot', 'clean_place'] as const
type Filter = typeof FILTERS[number]
const COLORS: Record<DiscoveryKind, string> = { future: '#38bdf8', completed: '#34d399', spot: '#fb923c', clean_place: '#a3e635' }
const PAGE_SIZE = 15

export function MapDiscoveryScreen() {
  const { state, search, setRegion } = useMapDiscovery()
  const [filter, setFilter] = useState<Filter>('all')
  const [selectedKey, setSelectedKey] = useState<string | null>(null)
  const [limit, setLimit] = useState(PAGE_SIZE)
  const points = state.status === 'ready' ? state.snapshot.points.filter(point => filter === 'all' || point.kind === filter) : []
  const selected = points.find(point => point.key === selectedKey)
function reload() { setSelectedKey(null); setLimit(PAGE_SIZE); search().then(() => undefined, () => undefined) }
  return <View style={styles.root} testID="mobile-discovery-map">
    <Text style={styles.heading}>Explorer le terrain</Text>
    <Text style={styles.helper}>Déplacez la carte puis recherchez dans la zone visible.</Text>
    <MapView style={styles.map} initialRegion={INITIAL_DISCOVERY_REGION} onRegionChangeComplete={setRegion}
      accessibilityLabel="Carte des actions et observations publiques">
      {points.map(point => <Marker key={point.key} coordinate={{ latitude: point.latitude, longitude: point.longitude }}
        title={point.label} description={DISCOVERY_LABELS[point.kind]} pinColor={COLORS[point.kind]} onPress={() => setSelectedKey(point.key)} />)}
    </MapView>
    <TouchableOpacity style={styles.primary} onPress={reload} accessibilityRole="button">
      <Text style={styles.primaryText}>Rechercher dans cette zone</Text>
    </TouchableOpacity>
    <View style={styles.filters} accessibilityRole="tablist">
      {FILTERS.map(value => <TouchableOpacity key={value} style={[styles.chip, filter === value && styles.active]}
        accessibilityRole="tab" accessibilityState={{ selected: filter === value }}
        onPress={() => { setFilter(value); setSelectedKey(null); setLimit(PAGE_SIZE) }}>
        <Text style={styles.text}>{value === 'all' ? 'Tout' : DISCOVERY_LABELS[value]}</Text>
      </TouchableOpacity>)}
    </View>
    {state.status === 'loading' ? <View style={styles.state}><ActivityIndicator color="#38bdf8" /><Text style={styles.helper}>Chargement de la zone…</Text></View> : null}
    {state.status === 'error' ? <Text style={styles.error} accessibilityRole="alert">{state.message}</Text> : null}
    {state.status === 'ready' ? <>
      {state.snapshot.partial || state.snapshot.truncated ? <Text style={styles.warning} accessibilityRole="alert">
        {state.snapshot.partial ? 'Certaines données sont indisponibles ou non affichables. ' : ''}
        {state.snapshot.truncated ? 'Résultats limités : rapprochez la carte.' : ''}
      </Text> : null}
      <Text style={styles.helper}>{points.length} résultat(s) affichable(s) dans la dernière zone chargée.</Text>
      <Text style={styles.helper}>Les marqueurs sont des points de référence, pas des surfaces nettoyées ni un état actuel de propreté.</Text>
      {selected ? <View style={styles.card}><Text style={styles.heading}>{selected.label}</Text>
        <Text style={styles.text}>{DISCOVERY_LABELS[selected.kind]}</Text>
        {selected.date ? <Text style={styles.helper}>{selected.date}</Text> : null}
        <TouchableOpacity style={styles.chip} accessibilityRole="button" onPress={() => setSelectedKey(null)}><Text style={styles.text}>Fermer le détail</Text></TouchableOpacity>
      </View> : null}
      {points.length === 0 ? <Text style={styles.helper}>Aucun résultat affichable pour ce filtre.</Text> : null}
      {points.slice(0, limit).map(point => <TouchableOpacity key={point.key} style={styles.card} accessibilityRole="button"
        accessibilityLabel={DISCOVERY_LABELS[point.kind] + ' : ' + point.label}
        accessibilityState={{ selected: selectedKey === point.key }} onPress={() => setSelectedKey(point.key)}>
        <Text style={styles.text}>{point.label}</Text><Text style={styles.helper}>{DISCOVERY_LABELS[point.kind]}{point.date ? ' · ' + point.date : ''}</Text>
      </TouchableOpacity>)}
      {points.length > limit ? <TouchableOpacity style={styles.chip} accessibilityRole="button" onPress={() => setLimit(value => value + PAGE_SIZE)}>
        <Text style={styles.text}>Afficher plus de résultats</Text>
      </TouchableOpacity> : null}
    </> : null}
  </View>
}

const styles = StyleSheet.create({
  root: { gap: 12, marginBottom: 16 }, heading: { color: '#f8fafc', fontSize: 20, fontWeight: '800' },
  helper: { color: '#cbd5e1', fontSize: 13, lineHeight: 19 }, map: { width: '100%', height: 340, borderRadius: 16 },
  primary: { backgroundColor: '#34d399', borderRadius: 12, minHeight: 48, alignItems: 'center', justifyContent: 'center', padding: 12 },
  primaryText: { color: '#022c22', fontSize: 14, fontWeight: '800', textAlign: 'center' },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 }, chip: { borderColor: '#475569', borderWidth: 1, borderRadius: 12, minHeight: 44, justifyContent: 'center', padding: 10 },
  active: { borderColor: '#38bdf8', backgroundColor: '#0c4a6e' }, text: { color: '#f8fafc', fontSize: 14, lineHeight: 20 },
  state: { flexDirection: 'row', gap: 8, alignItems: 'center' }, error: { color: '#fecaca', fontSize: 14, lineHeight: 20 },
  warning: { color: '#fde68a', fontSize: 13, lineHeight: 19 }, card: { backgroundColor: '#0f172a', borderColor: '#334155', borderWidth: 1, borderRadius: 14, padding: 12, gap: 5 },
})
