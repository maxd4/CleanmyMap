import { useReverification } from '@clerk/expo'
import { useRef, useState } from 'react'
import { Modal, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native'
import {
  cancelMobileAccountErasureRequest,
  confirmMobileAccountErasureRequest,
  prepareMobileAccountErasureRequest,
} from './mobile-account-service'

const CONFIRMATION = 'SUPPRIMER MON COMPTE'
const OPERATION = 'account_erasure_request'
type Locale = 'fr' | 'en'
type Challenge = { token: string; expiresAt: string }
type RequestResult = {
  status: 'queued'
  requestId: string
  notificationStatus: 'sent' | 'failed' | 'not_retried'
  deletionProcessed: false
  message: string
}

const COPY = {
  fr: {
    open: 'Supprimer mon compte',
    infoTitle: 'Avant d’envoyer votre demande',
    summary: 'Cette demande sera examinée par l’équipe. Elle n’efface pas immédiatement votre compte.',
    personal: 'Données personnelles et rapports générés : ils entrent dans le périmètre à traiter et leur suppression devra être vérifiée.',
    collective: 'Contributions et faits collectifs admissibles : ils peuvent être conservés sous une forme anonymisée ou minimale, avec leurs décisions et mesures utiles.',
    legal: 'Une conservation minimale peut s’appliquer aux obligations légales ou litiges ; elle doit être justifiée et limitée.',
    copy: 'Vous pouvez demander une copie de vos données via le contact RGPD.',
    continue: 'Continuer',
    cancel: 'Annuler',
    confirmTitle: 'Confirmer l’envoi de la demande',
    confirmDescription: 'Saisissez exactement SUPPRIMER MON COMPTE. Clerk peut demander une vérification récente de votre identité.',
    confirmLabel: 'Phrase de confirmation',
    confirmButton: 'Envoyer la demande',
    submitting: 'Enregistrement…',
    requestPrefix: 'Identifiant de suivi',
    notificationSent: 'Notification transmise à l’équipe.',
    notificationFailed: 'Notification en échec ; un traitement manuel est nécessaire.',
    notificationNotRetried: 'Demande déjà enregistrée ; aucune nouvelle notification n’a été envoyée.',
    notDeleted: 'Suppression effectuée : non. La demande doit encore être traitée et vérifiée.',
    cancelRequest: 'Annuler la demande enregistrée',
    canceled: 'La demande a été annulée avant son traitement. Aucune suppression n’a été effectuée.',
    cancelUnavailable: 'La demande ne peut plus être annulée ici. Contactez l’équipe pour connaître son état.',
    unavailable: 'La demande n’a pas pu être préparée ou enregistrée. Réessayez plus tard.',
  },
  en: {
    open: 'Delete my account',
    infoTitle: 'Before submitting your request',
    summary: 'The team will review this request. It does not erase your account immediately.',
    personal: 'Personal data and generated reports are in scope for review; their deletion must be verified.',
    collective: 'Eligible contributions and collective facts may be retained in anonymized or minimal form, with useful decisions and measurements.',
    legal: 'A minimal retention may apply to legal obligations or disputes; it must be justified and limited.',
    copy: 'You can request a copy of your data through the privacy contact channel.',
    continue: 'Continue',
    cancel: 'Cancel',
    confirmTitle: 'Confirm submission of the request',
    confirmDescription: 'Enter exactly DELETE MY ACCOUNT. Clerk may ask you to verify your identity recently.',
    confirmLabel: 'Confirmation phrase',
    confirmButton: 'Submit request',
    submitting: 'Submitting…',
    requestPrefix: 'Tracking ID',
    notificationSent: 'Notification sent to the team.',
    notificationFailed: 'Notification failed; manual handling is required.',
    notificationNotRetried: 'Request was already recorded; no new notification was sent.',
    notDeleted: 'Deletion performed: no. The request still needs processing and verification.',
    cancelRequest: 'Cancel the recorded request',
    canceled: 'The request was cancelled before processing. No deletion was performed.',
    cancelUnavailable: 'This request can no longer be cancelled here. Contact the team to check its status.',
    unavailable: 'The request could not be prepared or recorded. Try again later.',
  },
} as const

function deviceLocale(): Locale {
  return Intl.DateTimeFormat().resolvedOptions().locale.toLowerCase().startsWith('en') ? 'en' : 'fr'
}

function phrase(locale: Locale) {
  return locale === 'fr' ? CONFIRMATION : 'DELETE MY ACCOUNT'
}

function submissionStatus(copy: typeof COPY[Locale], result: RequestResult) {
  const notification = result.notificationStatus === 'sent'
    ? copy.notificationSent
    : result.notificationStatus === 'failed' ? copy.notificationFailed : copy.notificationNotRetried
  return `${copy.requestPrefix}: ${result.requestId}. ${notification} ${copy.notDeleted}`
}

export function AccountErasureFlow({ onSessionExpired, locale: suppliedLocale }: { onSessionExpired: () => void; locale?: Locale }) {
  const locale = suppliedLocale ?? deviceLocale()
  const copy = COPY[locale]
  const [stage, setStage] = useState<'closed' | 'information' | 'confirmation'>('closed')
  const [challenge, setChallenge] = useState<Challenge | null>(null)
  const [confirmation, setConfirmation] = useState('')
  const [requestResult, setRequestResult] = useState<RequestResult | null>(null)
  const [status, setStatus] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const inFlight = useRef(false)

  const confirmWithReverification = useReverification(async () => {
    if (!challenge) throw new Error('Account erasure confirmation expired.')
    return await confirmMobileAccountErasureRequest(phrase(locale), challenge.token)
  })

  async function prepare() {
    setBusy(true)
    setStatus(null)
    try {
      const prepared = await prepareMobileAccountErasureRequest()
      if (prepared.operation !== OPERATION || Date.parse(prepared.expiresAt) <= Date.now()) throw new Error('Account erasure confirmation expired.')
      setChallenge({ token: prepared.token, expiresAt: prepared.expiresAt })
      setConfirmation('')
      setStage('confirmation')
    } catch (error) {
      if ((error as { status?: number }).status === 401) onSessionExpired()
      else setStatus(copy.unavailable)
    } finally {
      setBusy(false)
    }
  }

  async function cancelFlow() {
    const activeChallenge = challenge
    setStage('closed')
    setConfirmation('')
    setChallenge(null)
    if (!activeChallenge) return
    try {
      const result = await cancelMobileAccountErasureRequest(activeChallenge.token)
      if (result.cancelled && result.requestId) {
        setRequestResult(null)
        setStatus(copy.canceled)
      }
    } catch {
      // An unconsumed challenge expires server-side; closing the modal does not submit a request.
    }
  }

  async function submit() {
    if (busy || inFlight.current || confirmation !== phrase(locale)) return
    inFlight.current = true
    setBusy(true)
    setStatus(null)
    try {
      const result = await confirmWithReverification()
      if (!result) return
      setRequestResult(result)
      setStage('closed')
      setStatus(submissionStatus(copy, result))
    } catch (error) {
      if ((error as { status?: number }).status === 401) onSessionExpired()
      else setStatus(copy.unavailable)
    } finally {
      inFlight.current = false
      setBusy(false)
    }
  }

  async function cancelRecordedRequest() {
    if (!challenge || !requestResult || busy || inFlight.current) return
    inFlight.current = true
    setBusy(true)
    try {
      const result = await cancelMobileAccountErasureRequest(challenge.token)
      if (result.cancelled) {
        setRequestResult(null)
        setChallenge(null)
        setStatus(copy.canceled)
      }
    } catch {
      setStatus(copy.cancelUnavailable)
    } finally {
      inFlight.current = false
      setBusy(false)
    }
  }

  return <>
    <View style={styles.panel}>
      <Text style={styles.title}>{copy.open}</Text>
      <Text style={styles.body}>{copy.summary}</Text>
      <TouchableOpacity accessibilityRole="button" accessibilityState={{ disabled: busy || Boolean(requestResult) }} disabled={busy || Boolean(requestResult)} onPress={() => setStage('information')} style={styles.primary}>
        <Text style={styles.primaryText}>{copy.open}</Text>
      </TouchableOpacity>
      {status ? <Text accessibilityLiveRegion="polite" accessibilityRole="text" style={styles.status}>{status}</Text> : null}
      {requestResult ? <TouchableOpacity accessibilityRole="button" accessibilityState={{ disabled: busy }} disabled={busy} onPress={() => void cancelRecordedRequest()} style={styles.secondary}><Text style={styles.secondaryText}>{copy.cancelRequest}</Text></TouchableOpacity> : null}
    </View>

    <Modal visible={stage === 'information'} transparent animationType="fade" onRequestClose={() => setStage('closed')}>
      <View style={styles.backdrop} accessibilityViewIsModal>
        <ScrollView contentContainerStyle={styles.modalScroll}>
          <View style={styles.modal}>
            <Text accessibilityRole="header" style={styles.modalTitle}>{copy.infoTitle}</Text>
            <Text style={styles.body}>{copy.summary}</Text>
            <Text style={styles.bullet}>• {copy.personal}</Text>
            <Text style={styles.bullet}>• {copy.collective}</Text>
            <Text style={styles.bullet}>• {copy.legal}</Text>
            <Text style={styles.bullet}>• {copy.copy}</Text>
            <View style={styles.actions}>
              <TouchableOpacity accessibilityRole="button" onPress={() => setStage('closed')} style={styles.secondary}><Text style={styles.secondaryText}>{copy.cancel}</Text></TouchableOpacity>
              <TouchableOpacity accessibilityRole="button" accessibilityState={{ disabled: busy }} disabled={busy} onPress={() => void prepare()} style={styles.primary}><Text style={styles.primaryText}>{busy ? copy.submitting : copy.continue}</Text></TouchableOpacity>
            </View>
          </View>
        </ScrollView>
      </View>
    </Modal>

    <Modal visible={stage === 'confirmation'} transparent animationType="fade" onRequestClose={() => void cancelFlow()}>
      <View style={styles.backdrop} accessibilityViewIsModal>
        <ScrollView contentContainerStyle={styles.modalScroll} keyboardShouldPersistTaps="handled">
          <View style={styles.modal}>
            <Text accessibilityRole="header" style={styles.modalTitle}>{copy.confirmTitle}</Text>
            <Text style={styles.body}>{copy.confirmDescription}</Text>
            <Text style={styles.label}>{copy.confirmLabel}</Text>
            <TextInput accessibilityLabel={copy.confirmLabel} value={confirmation} onChangeText={setConfirmation} autoCapitalize="characters" autoCorrect={false} placeholder={phrase(locale)} placeholderTextColor="#64748b" style={styles.input} />
            <View style={styles.actions}>
              <TouchableOpacity accessibilityRole="button" accessibilityState={{ disabled: busy }} disabled={busy} onPress={() => void cancelFlow()} style={styles.secondary}><Text style={styles.secondaryText}>{copy.cancel}</Text></TouchableOpacity>
              <TouchableOpacity accessibilityRole="button" accessibilityState={{ disabled: busy || confirmation !== phrase(locale) }} disabled={busy || confirmation !== phrase(locale)} onPress={() => void submit()} style={styles.danger}><Text style={styles.dangerText}>{busy ? copy.submitting : copy.confirmButton}</Text></TouchableOpacity>
            </View>
          </View>
        </ScrollView>
      </View>
    </Modal>
  </>
}

const styles = StyleSheet.create({
  panel: { borderColor: '#7f1d1d', borderRadius: 12, borderWidth: 1, marginTop: 16, padding: 12 },
  title: { color: '#f8fafc', fontSize: 15, fontWeight: '900' },
  body: { color: '#cbd5e1', fontSize: 14, lineHeight: 21, marginTop: 10 },
  primary: { alignItems: 'center', backgroundColor: '#34d399', borderRadius: 12, justifyContent: 'center', marginTop: 14, minHeight: 48, padding: 13 },
  primaryText: { color: '#022c22', fontSize: 13, fontWeight: '900' },
  secondary: { alignItems: 'center', borderColor: '#475569', borderRadius: 10, borderWidth: 1, justifyContent: 'center', marginTop: 10, minHeight: 44, padding: 12 },
  secondaryText: { color: '#a7f3d0', fontSize: 13, fontWeight: '800', textAlign: 'center' },
  status: { color: '#e2e8f0', fontSize: 13, lineHeight: 19, marginTop: 10 },
  backdrop: { alignItems: 'center', backgroundColor: 'rgba(2,6,23,0.82)', flex: 1, justifyContent: 'center', padding: 16 },
  modalScroll: { justifyContent: 'center', minHeight: '100%', width: '100%' },
  modal: { backgroundColor: '#0f172a', borderColor: '#334155', borderRadius: 18, borderWidth: 1, maxWidth: 560, padding: 18, width: '100%' },
  modalTitle: { color: '#f8fafc', fontSize: 20, fontWeight: '900' },
  bullet: { color: '#e2e8f0', fontSize: 14, lineHeight: 21, marginTop: 12 },
  label: { color: '#d1fae5', fontSize: 13, fontWeight: '800', marginTop: 18 },
  input: { backgroundColor: '#020617', borderColor: '#64748b', borderRadius: 10, borderWidth: 1, color: '#f8fafc', minHeight: 48, marginTop: 8, paddingHorizontal: 12, paddingVertical: 10 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'flex-end', marginTop: 14 },
  danger: { alignItems: 'center', backgroundColor: '#991b1b', borderRadius: 10, justifyContent: 'center', marginTop: 10, minHeight: 44, padding: 13 },
  dangerText: { color: '#fee2e2', fontSize: 13, fontWeight: '900' },
})
