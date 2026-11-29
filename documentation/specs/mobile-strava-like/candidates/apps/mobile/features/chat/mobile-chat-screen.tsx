import React, { useEffect, useState } from 'react'
import { ActivityIndicator, Text, TouchableOpacity, View } from 'react-native'
import { getClerkUserId } from '../../shared/lib/supabase'
import { DiscoveryButton, discoveryStyles as styles } from '../discovery/discovery-ui'
import { COMMUNITY_TOPICS, type ChatConversation, type ChatScope } from './chat-contract'
import { loadMobileChatInbox } from './mobile-chat-service'
import { ChatThreadScreen } from './chat-thread-screen'

export function MobileChatScreen({ actionId }: { actionId?: string }) {
  const [owner, setOwner] = useState<string | null>(null)
  const [loaded, setLoaded] = useState(false)
  useEffect(() => {
    let active = true
    void getClerkUserId().then(id => { if (active) { setOwner(id); setLoaded(true) } }).catch(() => { if (active) setLoaded(true) })
    return () => { active = false }
  }, [])
  if (!loaded) return <ActivityIndicator color="#34d399" />
  if (!owner) return <Text accessibilityRole="alert" style={styles.warning}>Session indisponible. Reconnectez-vous.</Text>
  return <ChatDirectory key={owner} owner={owner} actionId={actionId} />
}
function ChatDirectory({ owner, actionId }: { owner: string; actionId?: string }) {
  const [selected, setSelected] = useState<{ scope: ChatScope; title: string } | null>(null)
  const [conversations, setConversations] = useState<ChatConversation[]>([])
  const [busy, setBusy] = useState(!actionId)
  const [error, setError] = useState<string | null>(null)
  const [refresh, setRefresh] = useState(0)
  const [limit, setLimit] = useState(20)
  useEffect(() => {
    if (selected || actionId) return
    let active = true
    setBusy(true)
    setError(null)
    void loadMobileChatInbox(owner).then(rows => { if (active) setConversations(rows) })
      .catch(reason => { if (active) { setConversations([]); setError(reason instanceof Error ? reason.message : 'Messages privés indisponibles.') } })
      .finally(() => { if (active) setBusy(false) })
    return () => { active = false }
  }, [owner, selected, refresh, actionId])
  if (selected) return <ChatThreadScreen key={JSON.stringify(selected.scope)} owner={owner} scope={selected.scope} title={selected.title} onClose={() => setSelected(null)} />
  if (actionId) return <DiscoveryButton label="Ouvrir la discussion de cette action" onPress={() => setSelected({ scope: { channel: 'action', actionId }, title: 'Discussion de l’action' })} />
  return <View style={styles.root}>
    <Text style={styles.title}>Communauté</Text>
    {COMMUNITY_TOPICS.map(topic => <DiscoveryButton key={topic.id} label={topic.label} onPress={() => setSelected({ scope: { channel: 'community', topic: topic.id }, title: topic.label })} />)}
    <Text style={styles.title}>Messages privés</Text>
    {busy ? <ActivityIndicator color="#34d399" /> : null}
    {error ? <Text accessibilityRole="alert" style={styles.warning}>{error}</Text> : null}
    {!busy && !error && conversations.length === 0 ? <Text style={styles.helper}>Aucune conversation privée existante.</Text> : null}
    {conversations.slice(0, limit).map(item => <TouchableOpacity key={item.peerId} accessibilityRole="button" style={styles.card}
      onPress={() => setSelected({ scope: { channel: 'dm', peerId: item.peerId }, title: item.name })}>
      <Text style={styles.title}>{item.name}</Text>
      <Text style={styles.helper} numberOfLines={2}>{item.content}</Text>
      <Text style={styles.helper}>{item.unread} non lu(s)</Text>
    </TouchableOpacity>)}
    {conversations.length > limit ? <DiscoveryButton label="Plus de conversations" onPress={() => setLimit(value => value + 20)} /> : null}
    {!busy ? <DiscoveryButton label="Actualiser les messages privés" onPress={() => setRefresh(value => value + 1)} /> : null}
  </View>
}
