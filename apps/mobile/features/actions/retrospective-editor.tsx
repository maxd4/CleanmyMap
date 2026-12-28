import React, { useEffect, useRef, useState } from 'react'
import { Alert, Text, TextInput, TouchableOpacity, View } from 'react-native'
import {
  loadMobileRetrospective,
  publishMobileRetrospective,
  saveMobileRetrospective,
  type MobileRetrospectiveDraft,
} from './mobile-retrospective-service'

const FIELDS = [
  ['thanksMessage', 'Remerciements', 500],
  ['workedWell', 'Ce qui a bien fonctionné', 1000],
  ['blockers', 'Difficultés rencontrées', 1000],
  ['improveNextTime', 'À améliorer la prochaine fois', 1000],
] as const

const EMPTY: MobileRetrospectiveDraft = { thanksMessage: '', workedWell: '', blockers: '', improveNextTime: '' }

export function RetrospectiveEditor({ actionId }: { actionId: string }) {
  const [draft, setDraft] = useState<MobileRetrospectiveDraft>(EMPTY)
  const [publishedAt, setPublishedAt] = useState<string | null>(null)
  const [editingPublished, setEditingPublished] = useState(false)
  const [revision, setRevision] = useState<string | null>(null)
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const requestId = useRef(0)

  useEffect(() => {
    const current = ++requestId.current
    loadMobileRetrospective(actionId).then(({ retrospective }) => {
      if (requestId.current !== current) return
      setDraft(retrospective ? {
        thanksMessage: retrospective.thanksMessage ?? '', workedWell: retrospective.workedWell ?? '',
        blockers: retrospective.blockers ?? '', improveNextTime: retrospective.improveNextTime ?? '',
      } : EMPTY)
      setPublishedAt(retrospective?.publishedAt ?? null)
      setEditingPublished(false)
      setRevision(retrospective?.updatedAt ?? null)
      setError(null)
    }).catch((reason: unknown) => {
      if (requestId.current === current) setError(reason instanceof Error ? reason.message : 'Le retour d’expérience est indisponible.')
    }).finally(() => { if (requestId.current === current) setBusy(false) })
    return () => { requestId.current += 1 }
  }, [actionId])

  async function save() {
    const current = ++requestId.current
    setBusy(true); setError(null); setMessage(null)
    try {
      const { retrospective } = await saveMobileRetrospective(actionId, draft, revision)
      if (requestId.current !== current) return
      setPublishedAt(retrospective.publishedAt)
      setRevision(retrospective.updatedAt)
      setMessage(publishedAt ? 'Modifications du retour publiées.' : 'Brouillon enregistré. Il reste privé tant que vous ne le publiez pas.')
      setEditingPublished(false)
    } catch (reason) {
      setRequestError(current, reason, 'Le brouillon n’a pas été enregistré.')
    } finally { if (requestId.current === current) setBusy(false) }
  }

  function confirmPublish() {
    confirmAction(
      'Publier le retour d’expérience ?',
      'Les participants confirmés pourront le consulter et recevront une notification.',
      'Publier',
      () => runRequest(publish, 'La publication n’a pas abouti.'),
    )
  }

  function confirmPublishedEdit() {
    confirmAction(
      'Enregistrer les modifications publiées ?',
      'Les changements remplaceront immédiatement le retour visible par les participants.',
      'Enregistrer',
      () => runRequest(save, 'Le retour n’a pas été enregistré.'),
    )
  }

  function runRequest(action: () => Promise<void>, fallback: string) {
    action().catch((reason: unknown) => setError(reason instanceof Error ? reason.message : fallback))
  }

  function setRequestError(current: number, reason: unknown, fallback: string) {
    if (requestId.current === current) setError(reason instanceof Error ? reason.message : fallback)
  }

  async function publish() {
    const current = ++requestId.current
    setBusy(true); setError(null); setMessage(null)
    try {
      const { retrospective } = await publishMobileRetrospective(actionId)
      if (requestId.current !== current) return
      setPublishedAt(retrospective.publishedAt)
      setRevision(retrospective.updatedAt)
      setMessage('Retour d’expérience publié.')
    } catch (reason) {
      setRequestError(current, reason, 'La publication n’a pas abouti.')
    } finally { if (requestId.current === current) setBusy(false) }
  }

  return (
    <View style={{ gap: 8, paddingVertical: 8 }}>
      <Text accessibilityRole="header">Retour d’expérience</Text>
      {FIELDS.map(([key, label, limit]) => (
        <View key={key} style={{ gap: 4 }}>
          <Text>{label}</Text>
          <TextInput
            accessibilityLabel={label}
            multiline
            maxLength={limit}
            editable={!busy && (!publishedAt || editingPublished)}
            value={draft[key] ?? ''}
            onChangeText={(value) => setDraft((current) => ({ ...current, [key]: value }))}
            style={{ minHeight: 64, borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 8, padding: 8 }}
          />
        </View>
      ))}
      {!publishedAt || editingPublished ? (
      <TouchableOpacity
          accessibilityRole="button"
          accessibilityState={{ disabled: busy }}
          disabled={busy}
          onPress={() => { if (publishedAt) confirmPublishedEdit(); else runRequest(save, 'Le retour n’a pas été enregistré.') }}
        >
          <Text>{busy ? 'Enregistrement…' : publishedAt ? 'Enregistrer les modifications publiées' : 'Enregistrer le brouillon privé'}</Text>
        </TouchableOpacity>
      ) : null}
      {!publishedAt ? (
        <TouchableOpacity accessibilityRole="button" accessibilityState={{ disabled: busy }} disabled={busy} onPress={confirmPublish}>
          <Text>Publier le retour</Text>
        </TouchableOpacity>
      ) : (
        <>
          <Text>Publié le {publishedAt}</Text>
          {!editingPublished ? (
            <TouchableOpacity accessibilityRole="button" accessibilityState={{ disabled: busy }} disabled={busy} onPress={() => setEditingPublished(true)}>
              <Text>Modifier le retour publié</Text>
            </TouchableOpacity>
          ) : null}
        </>
      )}
      {message ? <Text accessibilityLiveRegion="polite">{message}</Text> : null}
      {error ? <Text accessibilityRole="alert">{error}</Text> : null}
    </View>
  )
}

function confirmAction(title: string, message: string, buttonLabel: string, action: () => void) {
  Alert.alert(title, message, [
    { text: 'Annuler', style: 'cancel' },
    { text: buttonLabel, onPress: action },
  ])
}
