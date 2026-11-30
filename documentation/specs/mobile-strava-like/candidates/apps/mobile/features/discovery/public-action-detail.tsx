import React, { useCallback } from 'react'
import { Alert, Share, Text, View } from 'react-native'
import { getMobileWebBaseUrl } from '../../shared/lib/mobile-environment'
import { usePublicResource } from '../../shared/lib/use-public-resource'
import { DiscoveryButton, DiscoveryState, discoveryStyles as styles } from './discovery-ui'
import { publicActionWebPath } from './public-discovery-contract'
import { loadPublicActionReference } from './public-discovery-service'
import { GeometryPreviewMap } from '../../shared/ui/geometry-preview-map'
import { PublicActionParticipationPanel } from '../actions/public-action-participation-panel'
import { MobileChatScreen } from '../chat/mobile-chat-screen'

export function PublicActionDetailScreen({ id, active, onBack, onOpenWeb, onJoin }: {
  id: string; active: boolean; onBack: () => void; onOpenWeb: (path: string) => void; onJoin: () => void
}) {
  const load = useCallback((signal: AbortSignal) => loadPublicActionReference(id, signal), [id])
  const { state, reload } = usePublicResource(id, active, load)
  return <View style={styles.root}>
    <DiscoveryButton label="Retour aux actions" onPress={onBack} />
    {state.status !== 'ready' ? <DiscoveryState loading={state.status === 'loading'}
      error={state.status === 'error' ? state.message : undefined} onRetry={() => void reload()} /> : <>
      <Text style={styles.eyebrow}>{state.data.kind === 'invitation' ? 'ACTION À VENIR' : 'ACTION ACHEVÉE'}</Text>
      <Text accessibilityRole="header" style={styles.header}>{state.data.title}</Text>
      <View style={styles.card}>
        <Text style={styles.title}>{state.data.organizer}</Text>
        <Text style={styles.text}>{state.data.date} · {state.data.location}</Text>
        {state.data.startTime ? <Text style={styles.text}>Horaire : {state.data.startTime}{state.data.endTime ? ' à ' + state.data.endTime : ''}</Text> : null}
        {state.data.objective ? <Text style={styles.helper}>Objectif : {state.data.objective}</Text> : null}
      </View>
      {state.data.geometry ? <GeometryPreviewMap geometry={state.data.geometry} label={state.data.kind === 'invitation' ? 'Géométrie publique prévue' : 'Géométrie publique de l’action'} /> : null}
      {state.data.geometryUnavailable ? <Text accessibilityRole="alert" style={styles.warning}>Géométrie indisponible sur mobile. Consultez la carte Web.</Text> : null}
      <Text style={styles.helper}>Cette géométrie publique ne certifie ni un parcours GPS individuel ni une surface nettoyée.</Text>
      {state.data.retrospective.length > 0 ? <View style={styles.card}>
        <Text style={styles.title}>Retour d’expérience publié</Text>
        {state.data.retrospective.map(entry => <View key={entry.label}><Text style={styles.eyebrow}>{entry.label}</Text><Text style={styles.text}>{entry.text}</Text></View>)}
      </View> : null}
      {active ? <PublicActionParticipationPanel key={id} actionId={id} kind={state.data.kind} /> : null}
      {state.data.kind === 'invitation' ? <DiscoveryButton label="Voir toutes les inscriptions dans Agir" onPress={onJoin} /> : null}
      <DiscoveryButton label={state.data.kind === 'invitation' ? 'Ouvrir cette inscription sur le Web' : 'Ouvrir le résultat sur le Web'}
        onPress={() => onOpenWeb(publicActionWebPath(state.data))} />
      <DiscoveryButton label="Partager le lien public" onPress={() => {
        const path = publicActionWebPath(state.data)
        void Share.share({ message: getMobileWebBaseUrl() + path }).catch(() => Alert.alert('Partage indisponible', 'Réessayez.'))
      }} />
      {active ? <MobileChatScreen key={id} actionId={id} /> : null}
      <Text style={styles.helper}>La visibilité et les droits restent vérifiés par le serveur lors de l’ouverture du lien.</Text>
    </>}
  </View>
}
