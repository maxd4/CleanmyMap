import React from 'react'
import { ActivityIndicator, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native'
import { StatusBar } from 'expo-status-bar'
import { SafeAreaView } from 'react-native-safe-area-context'
import { formatServerDistance, formatServerDuration } from './mission-summary'
import type { Mission, MissionFinalizationStage } from './mission'
import { HarvestReportPanel } from '../actions/harvest-report-panel'
import { CompletedMissionTrackPanel } from './completed-mission-track-panel'

export function MissionFinalizationScreen({ stage }: { stage: MissionFinalizationStage }) {
  const isSynchronizing = stage === 'synchronizing'

  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.container}>
      <StatusBar style="light" />
      <ActivityIndicator size="large" color="#10b981" />
      <Text style={styles.eyebrow}>MISSION EN COURS</Text>
      <Text style={styles.title}>{isSynchronizing ? 'ENVOI DES POINTS...' : 'ENREGISTREMENT...'}</Text>
      <View style={styles.steps}>
        <FinalizationStep label="Points GPS" complete={!isSynchronizing} active={isSynchronizing} />
        <FinalizationStep label="Mission" complete={false} active={!isSynchronizing} />
      </View>
    </SafeAreaView>
  )
}

function FinalizationStep({ label, complete, active }: { label: string; complete: boolean; active: boolean }) {
  return (
    <View style={styles.step}>
      <View style={[styles.stepDot, complete && styles.stepDotComplete, active && styles.stepDotActive]} />
      <Text style={[styles.stepText, (complete || active) && styles.stepTextActive]}>{label}</Text>
      <Text style={styles.stepStatus}>{complete ? 'OK' : active ? 'EN COURS' : 'À VENIR'}</Text>
    </View>
  )
}

export function MissionCompletionScreen({
  mission,
  ownerId,
  onReturnHome,
}: {
  mission: Mission
  ownerId?: string | null
  onReturnHome: () => void
}) {
  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.container}>
      <StatusBar style="light" />
      <ScrollView style={styles.completionScroll} contentContainerStyle={styles.completionContent}>
      <Text style={styles.eyebrow}>MISSION TERMINÉE</Text>
      <Text style={styles.title}>{mission.label}</Text>

      <View style={styles.summary}>
        <SummaryRow label="DURÉE" value={formatServerDuration(mission.duration_s)} />
        <SummaryRow label="DISTANCE" value={formatServerDistance(mission.distance_m)} />
      </View>

      <Text style={styles.subtitle}>Mission GPS enregistrée. Le bilan de collecte et la participation sont des étapes distinctes.</Text>
      {ownerId && mission.status === 'completed' ? <CompletedMissionTrackPanel ownerId={ownerId} missionId={mission.id} /> : null}
      {ownerId && mission.action_id && mission.status === 'completed' ? <HarvestReportPanel ownerId={ownerId} actionId={mission.action_id} /> : null}
      <TouchableOpacity accessibilityLabel="Revenir à l’accueil" accessibilityRole="button" style={styles.homeButton} onPress={onReturnHome}>
        <Text style={styles.homeButtonText}>REVENIR À L’ACCUEIL</Text>
      </TouchableOpacity>
      </ScrollView>
    </SafeAreaView>
  )
}

function SummaryRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.summaryRow}>
      <Text style={styles.summaryLabel}>{label}</Text>
      <Text style={styles.summaryValue}>{value}</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#020617',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  completionScroll: { alignSelf: 'stretch', flex: 1 },
  completionContent: { alignItems: 'center', paddingBottom: 16 },
  eyebrow: {
    color: '#64748b',
    fontSize: 10,
    fontWeight: '900',
    letterSpacing: 2,
    marginTop: 28,
    marginBottom: 10,
    textAlign: 'center',
  },
  title: {
    color: '#f8fafc',
    fontSize: 24,
    fontWeight: '900',
    textAlign: 'center',
  },
  subtitle: {
    color: '#94a3b8',
    fontSize: 14,
    lineHeight: 21,
    marginTop: 12,
    maxWidth: 320,
    textAlign: 'center',
  },
  steps: {
    alignSelf: 'stretch',
    backgroundColor: '#1e293b',
    borderColor: '#334155',
    borderRadius: 16,
    borderWidth: 1,
    marginTop: 32,
    padding: 16,
  },
  step: {
    alignItems: 'center',
    flexDirection: 'row',
    minHeight: 38,
  },
  stepDot: {
    backgroundColor: '#475569',
    borderRadius: 5,
    height: 10,
    marginRight: 12,
    width: 10,
  },
  stepDotActive: { backgroundColor: '#fbbf24' },
  stepDotComplete: { backgroundColor: '#10b981' },
  stepText: { color: '#cbd5e1', flex: 1, flexShrink: 1, fontSize: 14, fontWeight: '700' },
  stepTextActive: { color: '#f8fafc' },
  stepStatus: { color: '#cbd5e1', fontSize: 12, lineHeight: 16, fontWeight: '900', letterSpacing: 0.8 },
  summary: {
    alignSelf: 'stretch',
    backgroundColor: '#1e293b',
    borderColor: '#334155',
    borderRadius: 16,
    borderWidth: 1,
    marginTop: 32,
    paddingHorizontal: 16,
  },
  summaryRow: {
    alignItems: 'center',
    borderBottomColor: '#334155',
    borderBottomWidth: 1,
    flexDirection: 'row',
    justifyContent: 'space-between',
    minHeight: 58,
  },
  summaryLabel: { color: '#cbd5e1', fontSize: 12, lineHeight: 16, fontWeight: '900', letterSpacing: 0.8 },
  summaryValue: { color: '#f8fafc', flexShrink: 1, fontSize: 15, fontWeight: '800', marginLeft: 16, textAlign: 'right' },
  homeButton: {
    alignSelf: 'stretch',
    backgroundColor: '#10b981',
    borderRadius: 16,
    minHeight: 48,
    marginTop: 28,
    paddingVertical: 20,
  },
  homeButtonText: { color: '#022c22', fontSize: 14, fontWeight: '900', letterSpacing: 2, textAlign: 'center' },
})
