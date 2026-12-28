import React from 'react'
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native'

export function DiscoveryButton({ label, onPress, primary = false, selected }: {
  label: string
  onPress: () => void
  primary?: boolean
  selected?: boolean
}) {
  return <TouchableOpacity style={[styles.button, primary && styles.primary, selected && styles.selected]}
    onPress={onPress} accessibilityRole={selected === undefined ? 'button' : 'tab'}
    accessibilityState={selected === undefined ? undefined : { selected }}>
    <Text style={[styles.buttonText, primary && styles.primaryText]}>{label}</Text>
  </TouchableOpacity>
}
export function DiscoveryState({ loading, error, onRetry }: { loading: boolean; error?: string; onRetry: () => void }) {
  return loading ? <View style={styles.state}><ActivityIndicator color="#34d399" /><Text style={styles.helper}>Chargement…</Text></View>
    : <View style={styles.card}><Text accessibilityRole="alert" style={styles.error}>{error ?? 'Service indisponible.'}</Text>
      <DiscoveryButton label="Réessayer" onPress={onRetry} /></View>
}
export const discoveryStyles = StyleSheet.create({
  root: { gap: 12, paddingBottom: 12 }, header: { color: '#f8fafc', fontSize: 26, fontWeight: '900' },
  title: { color: '#f8fafc', fontSize: 17, fontWeight: '800', lineHeight: 23 },
  eyebrow: { color: '#a7f3d0', fontSize: 12, fontWeight: '800' },
  text: { color: '#e2e8f0', fontSize: 15, lineHeight: 22 }, helper: { color: '#cbd5e1', fontSize: 13, lineHeight: 19 },
  card: { backgroundColor: '#0f172a', borderColor: '#334155', borderWidth: 1, borderRadius: 16, padding: 14, gap: 8 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  input: { minHeight: 44, borderColor: '#475569', borderWidth: 1, borderRadius: 12, padding: 12, color: '#f8fafc' },
  warning: { color: '#fde68a', fontSize: 13, lineHeight: 19 },
})
const styles = StyleSheet.create({
  ...discoveryStyles,
  button: { minHeight: 44, justifyContent: 'center', alignItems: 'center', borderWidth: 1, borderColor: '#475569', borderRadius: 12, padding: 11 },
  selected: { backgroundColor: '#064e3b', borderColor: '#34d399' },
  primary: { backgroundColor: '#34d399', borderColor: '#34d399' },
  buttonText: { color: '#f8fafc', fontSize: 14, fontWeight: '700', textAlign: 'center' },
  primaryText: { color: '#022c22' }, state: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  error: { color: '#fecaca', fontSize: 14, lineHeight: 20 },
})
