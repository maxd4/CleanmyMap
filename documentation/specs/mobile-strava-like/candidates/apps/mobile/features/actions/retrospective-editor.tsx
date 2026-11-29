import React, { useState } from 'react'
import { Alert, Text, TextInput, View } from 'react-native'
import { DiscoveryButton, DiscoveryState, discoveryStyles as styles } from '../discovery/discovery-ui'
import { RETROSPECTIVE_FIELDS, hasRetrospectiveContent } from './retrospective-contract'
import { useRetrospectiveEditor } from './use-retrospective-editor'

export function RetrospectiveEditorPanel({ ownerId, actionId }: { ownerId: string; actionId: string }) {
  const [open, setOpen] = useState(false)
  return <View style={styles.root}>
    {!open ? <DiscoveryButton label="Gérer le retour d’expérience" onPress={() => setOpen(true)} />
      : <Editor key={JSON.stringify([ownerId, actionId])} ownerId={ownerId} actionId={actionId} onClose={() => setOpen(false)} />}
  </View>
}
function Editor({ ownerId, actionId, onClose }: { ownerId: string; actionId: string; onClose: () => void }) {
  const { state, dirty, busy, error, change, reload, save, publish } = useRetrospectiveEditor(ownerId, actionId)
  function leave(action: () => void) {
    if (busy) return
    if (!dirty) { action(); return }
    Alert.alert('Modifications non enregistrées', 'Quitter sans les enregistrer ?', [
      { text: 'Annuler', style: 'cancel' }, { text: 'Abandonner', style: 'destructive', onPress: action },
    ])
  }
  return <View style={styles.card}>
    <Text accessibilityRole="header" style={styles.title}>Retour d’expérience</Text>
    <Text style={styles.helper}>Ce texte est distinct des mesures de collecte et de leur validation.</Text>
    {state.status !== 'ready' ? <DiscoveryState loading={state.status === 'loading'}
      error={state.status === 'error' ? state.message : undefined} onRetry={() => void reload()} /> : <>
      <Text style={styles.eyebrow}>{state.saved?.publishedAt ? 'PUBLIÉ' : state.saved ? 'BROUILLON ENREGISTRÉ' : 'NOUVEAU BROUILLON'}</Text>
      {state.saved?.publishedAt ? <Text style={styles.warning}>Les modifications enregistrées remplacent le texte déjà publié.</Text> : null}
      {RETROSPECTIVE_FIELDS.map(field => <View key={field.key} style={styles.root}>
        <Text style={styles.text}>{field.label}</Text>
        <TextInput accessibilityLabel={field.label} multiline editable={!busy} maxLength={field.limit}
          value={state.fields[field.key]} onChangeText={value => change(field.key, value)} style={[styles.input, { minHeight: 80, textAlignVertical: 'top' }]} />
        <Text style={styles.helper}>{state.fields[field.key].length}/{field.limit}</Text>
      </View>)}
      {busy ? <Text accessibilityLiveRegion="polite" style={styles.helper}>Synchronisation…</Text> : null}
      {error ? <Text accessibilityRole="alert" style={styles.warning}>{error}</Text> : null}
      {!busy && dirty ? <DiscoveryButton primary label={state.saved?.publishedAt ? 'Enregistrer les modifications publiques' : 'Enregistrer le brouillon'} onPress={() => {
        if (state.saved?.publishedAt) Alert.alert('Modifier le texte publié ?', 'Le serveur rendra les modifications visibles selon les droits de l’action.', [
          { text: 'Annuler', style: 'cancel' }, { text: 'Enregistrer', onPress: () => void save() },
        ])
        else void save()
      }} /> : null}
      {!busy && !dirty && state.saved && !state.saved.publishedAt && hasRetrospectiveContent(state.saved.fields)
        ? <DiscoveryButton primary label="Publier le retour d’expérience" onPress={() => Alert.alert('Publier ?', 'Les participants pourront être notifiés. Vérifiez que le texte ne contient aucune donnée privée.', [
          { text: 'Annuler', style: 'cancel' }, { text: 'Publier', onPress: () => void publish() },
        ])} /> : null}
      {!busy ? <DiscoveryButton label="Recharger depuis le serveur" onPress={() => leave(() => void reload())} /> : null}
    </>}
    {!busy ? <DiscoveryButton label="Fermer le retour d’expérience" onPress={() => leave(onClose)} /> : null}
  </View>
}
