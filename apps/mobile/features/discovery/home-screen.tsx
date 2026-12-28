import React, { useCallback, useState } from 'react'
import { Text, TouchableOpacity, View } from 'react-native'
import { usePublicResource } from '../../shared/lib/use-public-resource'
import { DiscoveryButton, DiscoveryState, discoveryStyles as styles } from './discovery-ui'
import { PublicActionDetailScreen } from './public-action-detail'
import { loadPublicFeed } from './public-discovery-service'
import type { FeedTab } from './public-discovery-contract'

export function HomeScreen({ active, selectedActionId, onSelectedActionChange, onOpenWeb, onJoin, onStart, onMap }: {
  active: boolean
  selectedActionId: string | null
  onSelectedActionChange: (id: string | null) => void
  onOpenWeb: (path: string) => void
  onJoin: () => void
  onStart: () => void
  onMap: () => void
}) {
  const [tab, setTab] = useState<FeedTab>('future')
  const load = useCallback((signal: AbortSignal) => loadPublicFeed(tab, signal), [tab])
  const { state, reload } = usePublicResource(tab, active && !selectedActionId, load)
  if (selectedActionId) return <PublicActionDetailScreen key={selectedActionId} id={selectedActionId} active={active} onBack={() => onSelectedActionChange(null)}
    onOpenWeb={onOpenWeb} onJoin={onJoin} />
  return <View style={styles.root} testID="mobile-home-screen">
    <Text accessibilityRole="header" style={styles.header}>Accueil</Text>
    <Text style={styles.helper}>Découvrez les actions publiées et agissez sur le terrain.</Text>
    <DiscoveryButton label="Démarrer une action" primary onPress={onStart} />
    <DiscoveryButton label="Explorer la carte" onPress={onMap} />
    <View style={styles.row} accessibilityRole="tablist">
      <DiscoveryButton label="À venir" selected={tab === 'future'} onPress={() => setTab('future')} />
      <DiscoveryButton label="Achevées" selected={tab === 'past'} onPress={() => setTab('past')} />
    </View>
    {state.status !== 'ready' ? <DiscoveryState loading={state.status === 'loading'}
      error={state.status === 'error' ? state.message : undefined} onRetry={() => { reload().then(() => undefined, () => undefined) }} /> : <>
      {state.data.partial ? <Text style={styles.warning} accessibilityRole="alert">Certaines données sont indisponibles ou non affichables.</Text> : null}
      <Text style={styles.helper}>Sélection publique non exhaustive : {state.data.actions.length} action(s).</Text>
      {state.data.actions.length === 0 ? <Text style={styles.helper}>Aucune action affichable dans cette sélection.</Text> : null}
      {state.data.actions.map(action => <TouchableOpacity style={styles.card} key={action.key} accessibilityRole="button"
        accessibilityLabel={'Voir ' + action.title} onPress={() => {
          if (action.source === 'actions') onSelectedActionChange(action.id)
          else onOpenWeb('/actions/map?actionId=' + encodeURIComponent(action.id))
        }}>
        <Text style={styles.eyebrow}>{action.kind === 'future' ? 'À VENIR' : 'ACHEVÉE'}</Text>
        <Text style={styles.title}>{action.title}</Text>
        {action.organizer ? <Text style={styles.text}>{action.organizer}</Text> : null}
        <Text style={styles.helper}>{action.date} · {action.location}</Text>
        {action.source !== 'actions' ? <Text style={styles.helper}>Détail sur la carte Web</Text> : null}
      </TouchableOpacity>)}
      <DiscoveryButton label="Actualiser" onPress={() => { reload().then(() => undefined, () => undefined) }} />
    </>}
    <DiscoveryButton label="Tous les parcours d’inscription" onPress={onJoin} />
  </View>
}
