import React, { useState } from 'react'
import { ActivityIndicator, Text, TextInput, TouchableOpacity, View } from 'react-native'
import { usePublicResource } from '../../shared/lib/use-public-resource'
import { DiscoveryButton, DiscoveryState, discoveryStyles as styles } from './discovery-ui'
import { loadPublicPartners } from './public-discovery-service'
import { usePublicEvents } from './use-public-events'
import { MobileChatScreen } from '../chat/mobile-chat-screen'

const LIST_LIMIT = 20

export function NetworkScreen({ active, onOpenWeb }: { active: boolean; onOpenWeb: (path: string) => void }) {
  const [tab, setTab] = useState<'partners' | 'events'>('partners')
  const [chatOpen, setChatOpen] = useState(false)
  if (chatOpen) return <View style={styles.root}><DiscoveryButton label="Retour au réseau" onPress={() => setChatOpen(false)} /><MobileChatScreen onClose={() => setChatOpen(false)} /></View>
  return <View style={styles.root} testID="mobile-network-screen">
    <Text accessibilityRole="header" style={styles.header}>Réseau</Text>
    <View style={styles.row} accessibilityRole="tablist">
      <DiscoveryButton label="Partenaires" selected={tab === 'partners'} onPress={() => setTab('partners')} />
      <DiscoveryButton label="Événements" selected={tab === 'events'} onPress={() => setTab('events')} />
    </View>
    {tab === 'partners' ? <PartnerDirectory active={active} /> : <EventDirectory active={active} />}
    <DiscoveryButton label="Annuaire complet sur le Web" onPress={() => onOpenWeb('/sections/annuaire')} />
    <DiscoveryButton label="Messagerie native" onPress={() => setChatOpen(true)} />
    <DiscoveryButton label="Autres discussions sur le Web" onPress={() => onOpenWeb('/sections/messagerie')} />
  </View>
}

function PartnerDirectory({ active }: { active: boolean }) {
  const { state, reload } = usePublicResource('partners', active, loadPublicPartners)
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(LIST_LIMIT)
  const [selected, setSelected] = useState<string | null>(null)
  if (state.status !== 'ready') return <DiscoveryState loading={state.status === 'loading'}
    error={state.status === 'error' ? state.message : undefined} onRetry={() => { reload().then(() => undefined, () => undefined) }} />
  const needle = query.trim().toLocaleLowerCase('fr-FR')
  const partners = state.data.filter(item => !needle || [item.name, item.location, item.description].some(value => value?.toLocaleLowerCase('fr-FR').includes(needle)))
  return <View style={styles.root}>
    <Text style={styles.helper}>Partenaires publiés via le parcours d’inscription. L’annuaire complet reste accessible sur le Web.</Text>
    <TextInput style={styles.input} accessibilityLabel="Rechercher un partenaire publié" placeholder="Nom ou territoire" placeholderTextColor="#94a3b8"
      value={query} onChangeText={value => { setQuery(value); setLimit(LIST_LIMIT); setSelected(null) }} />
    {partners.length === 0 ? <Text style={styles.helper}>Aucun partenaire publié ne correspond.</Text> : null}
    {partners.slice(0, limit).map(item => <TouchableOpacity key={item.id} style={styles.card} accessibilityRole="button"
      accessibilityState={{ expanded: selected === item.id }} onPress={() => setSelected(value => value === item.id ? null : item.id)}>
      <Text style={styles.title}>{item.name}</Text>
      {item.location ? <Text style={styles.helper}>{item.location}</Text> : null}
      {selected === item.id ? <Text style={styles.text}>{item.description ?? 'Description publique indisponible.'}</Text> : null}
    </TouchableOpacity>)}
    {partners.length > limit ? <DiscoveryButton label="Afficher plus de partenaires" onPress={() => setLimit(value => value + LIST_LIMIT)} /> : null}
    <DiscoveryButton label="Actualiser les partenaires" onPress={() => { reload().then(() => undefined, () => undefined) }} />
  </View>
}
function EventDirectory({ active }: { active: boolean }) {
  const [phase, setPhase] = useState<'upcoming' | 'past'>('upcoming')
  const { state, refresh, loadMore } = usePublicEvents(phase, active)
  const [selected, setSelected] = useState<string | null>(null)
  return <View style={styles.root}>
    <View style={styles.row} accessibilityRole="tablist">
      <DiscoveryButton label="Prochains événements" selected={phase === 'upcoming'} onPress={() => { setSelected(null); setPhase('upcoming') }} />
      <DiscoveryButton label="Événements passés" selected={phase === 'past'} onPress={() => { setSelected(null); setPhase('past') }} />
    </View>
    <Text style={styles.helper}>Événements communautaires publics. Une consultation n’est pas une inscription.</Text>
    {state.loading ? <ActivityIndicator color="#34d399" /> : null}
    {state.error ? <Text style={styles.warning} accessibilityRole="alert">{state.error}</Text> : null}
    {state.loaded && state.items.length === 0 && !state.loading ? <Text style={styles.helper}>Aucun événement disponible.</Text> : null}
    {state.items.map(event => <TouchableOpacity key={event.id} style={styles.card} accessibilityRole="button"
      accessibilityState={{ expanded: selected === event.id }} onPress={() => setSelected(value => value === event.id ? null : event.id)}>
      <Text style={styles.title}>{event.title}</Text><Text style={styles.helper}>{event.date} · {event.location}</Text>
      {selected === event.id ? <Text style={styles.text}>{event.description ?? 'Description indisponible.'}</Text> : null}
    </TouchableOpacity>)}
    {!state.loading && state.nextCursor ? <DiscoveryButton label="Charger la page suivante" onPress={() => { loadMore().then(() => undefined, () => undefined) }} /> : null}
    {!state.loading ? <DiscoveryButton label="Actualiser les événements" onPress={() => { setSelected(null); refresh().then(() => undefined, () => undefined) }} /> : null}
  </View>
}
