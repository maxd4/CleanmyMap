import React, { useState } from 'react'
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native'
import { useNotificationInbox } from './use-notification-inbox'

export function NotificationInboxScreen({ ownerId }: { ownerId: string }) {
  const [open, setOpen] = useState(false)
  return <View style={styles.root}>
    <TouchableOpacity accessibilityRole="button" accessibilityState={{ expanded: open }} style={styles.button} onPress={() => setOpen(value => !value)}>
      <Text style={styles.buttonText}>{open ? 'Fermer les notifications' : 'Ouvrir mes notifications'}</Text>
    </TouchableOpacity>
    {open ? <Inbox key={ownerId} ownerId={ownerId} /> : null}
  </View>
}

function Inbox({ ownerId }: { ownerId: string }) {
  const { notifications, busy, error, hasMore, refresh, loadMore, markRead } = useNotificationInbox(ownerId)
  return <View style={styles.root}>
    <Text style={styles.title}>Notifications reçues</Text>
    <Text style={styles.helper}>Marquer une notification comme lue ne valide aucune demande métier.</Text>
    {busy ? <ActivityIndicator accessibilityLabel="Chargement des notifications" color="#34d399" /> : null}
    {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
    {!busy && !error && notifications.length === 0 ? <Text style={styles.helper}>Aucune notification reçue.</Text> : null}
    <TouchableOpacity accessibilityRole="button" accessibilityState={{ disabled: busy }} disabled={busy} style={styles.button} onPress={() => void refresh()}>
      <Text style={styles.buttonText}>Actualiser</Text>
    </TouchableOpacity>
    {notifications.map(row => <View key={row.id} style={styles.card}>
      <Text style={styles.title}>{row.title}</Text>
      <Text style={styles.content}>{row.content}</Text>
      <Text style={styles.helper}>{new Date(row.created_at).toLocaleString('fr-FR')} · {row.read_at ? 'Lue' : 'Non lue'}</Text>
      {!row.read_at ? <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Marquer comme lue : ${row.title}`} accessibilityState={{ disabled: busy }} disabled={busy} style={styles.button} onPress={() => void markRead(row.id)}>
        <Text style={styles.buttonText}>Marquer comme lue</Text>
      </TouchableOpacity> : null}
    </View>)}
    {hasMore ? <TouchableOpacity accessibilityRole="button" accessibilityState={{ disabled: busy }} disabled={busy} style={styles.button} onPress={() => void loadMore()}>
      <Text style={styles.buttonText}>Charger les suivantes</Text>
    </TouchableOpacity> : null}
  </View>
}

const styles = StyleSheet.create({
  root: { gap: 10, marginBottom: 12 },
  card: { borderWidth: 1, borderColor: '#334155', borderRadius: 12, padding: 12, gap: 6, backgroundColor: '#0f172a' },
  title: { color: '#f8fafc', fontWeight: '800', fontSize: 15 },
  content: { color: '#e2e8f0', fontSize: 14, lineHeight: 20 },
  helper: { color: '#94a3b8', fontSize: 12, lineHeight: 18 },
  error: { color: '#fca5a5', fontSize: 13 },
  button: { borderWidth: 1, borderColor: '#34d399', borderRadius: 10, minHeight: 44, justifyContent: 'center', padding: 10 },
  buttonText: { color: '#a7f3d0', fontWeight: '700', textAlign: 'center' },
})
