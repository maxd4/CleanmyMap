import React, { useEffect, useState } from 'react'
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native'
import { GeometryPreviewMap } from '../../shared/ui/geometry-preview-map'
import { loadCompletedMissionTrack } from './completed-mission-track'

export function CompletedMissionTrackPanel({ ownerId, missionId }: { ownerId: string; missionId: string }) {
  const [open, setOpen] = useState(false)
  return <View style={styles.root}>
    <TouchableOpacity accessibilityRole="button" accessibilityState={{ expanded: open }} style={styles.button} onPress={() => setOpen(value => !value)}>
      <Text style={styles.buttonLabel}>{open ? 'Masquer le tracé GPS' : 'Voir mon tracé GPS'}</Text>
    </TouchableOpacity>
    {open ? <Track key={JSON.stringify([ownerId, missionId])} ownerId={ownerId} missionId={missionId} /> : null}
  </View>
}

function Track({ ownerId, missionId }: { ownerId: string; missionId: string }) {
  const [data, setData] = useState<Awaited<ReturnType<typeof loadCompletedMissionTrack>> | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let active = true
    setError(null)
    setData(null)
    void loadCompletedMissionTrack(ownerId, missionId).then(result => {
      if (active) setData(result)
    }).catch(reason => {
      if (active) setError(reason instanceof Error ? reason.message : 'Tracé indisponible.')
    })
    return () => { active = false }
  }, [ownerId, missionId, attempt])

  if (error) return <View style={styles.root}>
    <Text accessibilityRole="alert" style={styles.error}>{error}</Text>
    <TouchableOpacity accessibilityRole="button" style={styles.button} onPress={() => setAttempt(value => value + 1)}><Text style={styles.buttonLabel}>Réessayer</Text></TouchableOpacity>
  </View>
  if (!data) return <ActivityIndicator color="#34d399" accessibilityLabel="Chargement du tracé" />
  return <View style={styles.root}>
    {data.geometry ? <GeometryPreviewMap geometry={data.geometry} label="Tracé GPS privé enregistré" /> : <Text style={styles.helper}>Aucun point renvoyé.</Text>}
    <Text style={styles.helper}>{data.pointCount} point(s) reçus du serveur. L’aperçu peut être partiel. Il ne mesure ni la distance finale ni les déchets collectés.</Text>
  </View>
}

const styles = StyleSheet.create({
  root: { alignSelf: 'stretch', gap: 10, marginTop: 8 },
  button: { alignItems: 'center', justifyContent: 'center', minHeight: 44, borderRadius: 10, borderWidth: 1, borderColor: '#34d399', padding: 10 },
  buttonLabel: { color: '#a7f3d0', fontWeight: '700' },
  helper: { color: '#cbd5e1', fontSize: 12, lineHeight: 18 },
  error: { color: '#fca5a5', fontSize: 13 },
})
