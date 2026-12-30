import React from 'react'
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { MobileFormField } from '../../shared/ui/mobile-form-field'
import { MOBILE_FORMALITIES_SUPPORT_NEEDS, SECTIONS, useActionCreateController } from './use-action-create-controller'
import type { Draft, MobileFormalitySupportNeed } from './action-create-types'
import { ActionCountryField } from './action-create-territory'
import { ActionFormalitiesPanel } from './action-formalities-panel'
import { MOBILE_ORGANIZER_TYPE_OPTIONS, SPONTANEOUS_PENDING_ORGANIZER_LABEL, type MobileActionDay, type MobileOrganizerType } from './mobile-actions-service'

type ActionCreateProps = { onSessionExpired: () => void; onStartAction: (actionId: string, label: string) => void | Promise<void> }

export function ActionCreateScreen({ onSessionExpired, onStartAction }: ActionCreateProps) {
  const controller = useActionCreateController({ onSessionExpired, onStartAction })
  const { section, setSection, draft, update, updateOrganizerType, toggleFormalitiesSupportNeed, actionId, published, dayBriefing, briefingMessage, briefingError, sectionIndex, getCurrentPosition: getCurrentPositionAsync, draftReadError, draftWriteError, error, message, mutationsBlocked, busy, retryDraftRead, saveDraft: saveDraftAsync, publish: publishAsync, linkGps: linkGpsAsync, loadDayBriefing: loadDayBriefingAsync } = controller
  const getCurrentPosition = () => { void getCurrentPositionAsync().catch(() => undefined) }
  const saveDraft = () => { void saveDraftAsync().catch(() => undefined) }
  const publish = () => { void publishAsync().catch(() => undefined) }
  const linkGps = () => { void linkGpsAsync().catch(() => undefined) }
  const loadDayBriefing = () => { void loadDayBriefingAsync().catch(() => undefined) }

  return <View style={styles.root}>
    <Text style={styles.eyebrow}>ORGANISER</Text>
    <Text style={styles.title}>Créer une action</Text>
    <Text style={styles.body}>Le brouillon reste récupérable. Les validations, droits, formalités et résultats restent décidés par le serveur.</Text>
    <View style={styles.steps} accessibilityRole="tablist">
      {SECTIONS.map((item, index) => <TouchableOpacity key={item.id} onPress={() => setSection(item.id)} accessibilityRole="tab" accessibilityState={{ selected: section === item.id }} style={[styles.step, section === item.id && styles.stepSelected]}><Text style={[styles.stepNumber, section === item.id && styles.stepNumberSelected]}>{index + 1}</Text><Text style={[styles.stepLabel, section === item.id && styles.stepLabelSelected]}>{item.label}</Text></TouchableOpacity>)}
    </View>
    {draftReadError ? <View style={styles.error}><Text style={styles.errorText}>Le brouillon local n’a pas pu être relu. Il reste protégé tant que la récupération n’a pas réussi.</Text><TouchableOpacity style={styles.outlineButton} onPress={retryDraftRead} accessibilityRole="button"><Text style={styles.secondaryLabel}>Réessayer la récupération locale</Text></TouchableOpacity></View> : null}
    {draftWriteError ? <Text style={styles.error} accessibilityRole="alert">Le brouillon local n’a pas pu être sauvegardé. Vos saisies restent visibles ; réessayez.</Text> : null}
    {error ? <Text style={styles.error} accessibilityRole="alert">{error}</Text> : null}
    {message ? <Text style={styles.success}>{message}</Text> : null}
    {section === 'essentiel' ? <Essentiel draft={draft} update={update} updateOrganizerType={updateOrganizerType} onPosition={getCurrentPosition} /> : null}
    {section === 'terrain' ? <Terrain draft={draft} update={update} onPosition={getCurrentPosition} /> : null}
    {section === 'equipe' ? <Equipe draft={draft} update={update} toggleFormalitiesSupportNeed={toggleFormalitiesSupportNeed} /> : null}
    {section === 'verification' ? <Verification draft={draft} actionId={actionId} published={published} dayBriefing={dayBriefing} briefingMessage={briefingMessage} briefingError={briefingError} busy={busy} onLinkGps={() => void linkGps()} onLoadDay={() => void loadDayBriefing()} /> : null}
    <View style={styles.actions}>
      <TouchableOpacity style={styles.secondaryButton} disabled={mutationsBlocked} onPress={() => void saveDraft()} accessibilityRole="button" accessibilityState={{ disabled: mutationsBlocked }}><Text style={styles.secondaryLabel}>{busy ? '...' : 'Enregistrer le brouillon'}</Text></TouchableOpacity>
      {sectionIndex > 0 ? <TouchableOpacity style={styles.secondaryButton} disabled={busy} onPress={() => setSection(SECTIONS[sectionIndex - 1].id)} accessibilityRole="button"><Text style={styles.secondaryLabel}>Précédent</Text></TouchableOpacity> : null}
      {section !== 'verification' ? <TouchableOpacity style={styles.primaryButton} disabled={busy} onPress={() => setSection(SECTIONS[sectionIndex + 1].id)} accessibilityRole="button"><Text style={styles.primaryLabel}>Continuer</Text></TouchableOpacity> : <TouchableOpacity style={[styles.primaryButton, (published || mutationsBlocked) && styles.disabled]} disabled={mutationsBlocked || published} onPress={() => void publish()} accessibilityRole="button" accessibilityState={{ disabled: mutationsBlocked || published }}><Text style={styles.primaryLabel}>{published ? 'Publiée' : busy ? '...' : 'Publier'}</Text></TouchableOpacity>}
    </View>
    {busy ? <ActivityIndicator color="#34d399" /> : null}
  </View>
}

function Card({ title, children }: { title: string; children: React.ReactNode }) { return <View style={styles.card}><Text style={styles.cardTitle}>{title}</Text>{children}</View> }
function Essentiel({
  draft,
  update,
  updateOrganizerType,
  onPosition,
}: {
  draft: Draft;
  update: (key: keyof Draft, value: string) => void;
  updateOrganizerType: (value: MobileOrganizerType) => void;
  onPosition: () => void;
}) {
  return (
    <Card title="Identité et rendez-vous">
      <MobileFormField
        label="Titre de l’action"
        value={draft.title}
        onChangeText={(value) => update("title", value)}
        placeholder="Nettoyage du parc..."
      />
      <ActionCountryField
        countryCode={draft.countryCode}
        onChange={(value) => update("countryCode", value)}
      />
      <MobileFormField
        label="Objectif"
        value={draft.description}
        onChangeText={(value) => update("description", value)}
        placeholder="Ce que les bénévoles vont faire"
        multiline
      />
      <Text style={styles.label}>Type d’organisateur</Text>
      <View style={styles.row}>
        {MOBILE_ORGANIZER_TYPE_OPTIONS.map((option) => (
          <TouchableOpacity
            key={option.value}
            style={[
              styles.outlineButton,
              draft.organizerType === option.value && styles.topologySelected,
            ]}
            onPress={() => updateOrganizerType(option.value)}
            accessibilityRole="radio"
            accessibilityState={{
              checked: draft.organizerType === option.value,
            }}
          >
            <Text style={styles.secondaryLabel}>{option.label}</Text>
          </TouchableOpacity>
        ))}
      </View>
      {draft.organizerType === "spontaneous" ? (
        <>
          <Text style={styles.helper}>
            Sans compte identifié, choisissez explicitement l’organisateur en
            attente. Un nom libre ne crée ni ne remplace un compte.
          </Text>
          <TouchableOpacity
            style={[
              styles.outlineButton,
              draft.organizerName === SPONTANEOUS_PENDING_ORGANIZER_LABEL &&
                styles.topologySelected,
            ]}
            onPress={() =>
              update("organizerName", SPONTANEOUS_PENDING_ORGANIZER_LABEL)
            }
            accessibilityRole="radio"
            accessibilityState={{
              checked:
                draft.organizerName === SPONTANEOUS_PENDING_ORGANIZER_LABEL,
            }}
          >
            <Text style={styles.secondaryLabel}>
              {SPONTANEOUS_PENDING_ORGANIZER_LABEL}
            </Text>
          </TouchableOpacity>
        </>
      ) : null}
      <MobileFormField
        label={
          draft.organizerType === "spontaneous"
            ? "Organisateur (compte identifié ou attente)"
            : "Nom de la structure"
        }
        value={draft.organizerName}
        onChangeText={(value) => update("organizerName", value)}
        placeholder={
          draft.organizerType === "spontaneous"
            ? "Choisissez un compte ou l’attente"
            : "Nom selon le type choisi"
        }
      />
      <MobileFormField
        label="Date (AAAA-MM-JJ)"
        value={draft.date}
        onChangeText={(value) => update("date", value)}
        placeholder="2026-10-25"
      />
      <View style={styles.row}>
        <MobileFormField
          label="Début (HH:MM)"
          value={draft.start}
          onChangeText={(value) => update("start", value)}
          placeholder="10:00"
        />
        <MobileFormField
          label="Fin (HH:MM)"
          value={draft.end}
          onChangeText={(value) => update("end", value)}
          placeholder="12:00"
        />
      </View>
      <MobileFormField
        label="Lieu"
        value={draft.location}
        onChangeText={(value) => update("location", value)}
        placeholder="Parc ou commune"
      />
      <MobileFormField
        label="Point de rendez-vous"
        value={draft.meetingPoint}
        onChangeText={(value) => update("meetingPoint", value)}
        placeholder="Entrée principale"
      />
      <TouchableOpacity
        style={styles.outlineButton}
        onPress={onPosition}
        accessibilityRole="button"
      >
        <Ionicons name="navigate-outline" size={18} color="#a7f3d0" />
        <Text style={styles.secondaryLabel}>Utiliser ma position actuelle</Text>
      </TouchableOpacity>
    </Card>
  );
}
function Terrain({ draft, update, onPosition }: { draft: Draft; update: (key: keyof Draft, value: string) => void; onPosition: () => void }) { return <Card title="Carte et terrain"><Text style={styles.helper}>La localisation manuelle reste possible. La géométrie et l’itinéraire sont validés et calculés par les contrats Actions.</Text><View style={styles.row}><MobileFormField label="Latitude" value={draft.latitude} onChangeText={(value) => update('latitude', value)} keyboardType="numeric" placeholder="48.8566" /><MobileFormField label="Longitude" value={draft.longitude} onChangeText={(value) => update('longitude', value)} keyboardType="numeric" placeholder="2.3522" /></View><TouchableOpacity style={styles.outlineButton} onPress={onPosition} accessibilityRole="button"><Ionicons name="locate-outline" size={18} color="#a7f3d0" /><Text style={styles.secondaryLabel}>Actualiser la position</Text></TouchableOpacity><Text style={styles.label}>Topologie du parcours</Text><View style={styles.row}><TouchableOpacity style={[styles.outlineButton, draft.routeTopology === 'loop' && styles.topologySelected]} onPress={() => update('routeTopology', 'loop')} accessibilityRole="radio" accessibilityState={{ checked: draft.routeTopology === 'loop' }}><Text style={styles.secondaryLabel}>Boucle</Text></TouchableOpacity><TouchableOpacity style={[styles.outlineButton, draft.routeTopology === 'point_to_point' && styles.topologySelected]} onPress={() => update('routeTopology', 'point_to_point')} accessibilityRole="radio" accessibilityState={{ checked: draft.routeTopology === 'point_to_point' }}><Text style={styles.secondaryLabel}>Point à point</Text></TouchableOpacity></View><MobileFormField label="Départ" value={draft.departure} onChangeText={(value) => update('departure', value)} placeholder="Point de départ" />{draft.routeTopology === 'point_to_point' ? <MobileFormField label="Arrivée" value={draft.arrival} onChangeText={(value) => update('arrival', value)} placeholder="Point d'arrivée" /> : null}<MobileFormField label="Consignes de sécurité" value={draft.safety} onChangeText={(value) => update('safety', value)} multiline placeholder="Risques connus et consignes" /></Card> }
function Equipe({ draft, update, toggleFormalitiesSupportNeed }: { draft: Draft; update: (key: keyof Draft, value: string) => void; toggleFormalitiesSupportNeed: (need: MobileFormalitySupportNeed) => void }) { return <Card title="Équipe, matériel et accessibilité"><MobileFormField label="Bénévoles attendus" value={draft.participants} onChangeText={(value) => update('participants', value)} keyboardType="numeric" /><MobileFormField label="Durée (minutes)" value={draft.duration} onChangeText={(value) => update('duration', value)} keyboardType="numeric" /><MobileFormField label={draft.organizerType === 'spontaneous' ? 'Comptes organisateurs (identifiants séparés par des virgules)' : 'Coorganisateurs (identifiants séparés par des virgules)'} value={draft.coorganizers} onChangeText={(value) => update('coorganizers', value)} placeholder="compte-1, compte-2" /><MobileFormField label="Invitations (identifiants séparés par des virgules)" value={draft.invitees} onChangeText={(value) => update('invitees', value)} placeholder="compte-3" /><MobileFormField label="Matériel fourni" value={draft.materials} onChangeText={(value) => update('materials', value)} multiline placeholder="Gants, sacs..." /><MobileFormField label="Matériel recommandé" value={draft.recommendedMaterials} onChangeText={(value) => update('recommendedMaterials', value)} multiline /><MobileFormField label="Accessibilité" value={draft.accessibility} onChangeText={(value) => update('accessibility', value)} multiline placeholder="Informations utiles" /><MobileFormField label="Logistique et checklist (une ligne par item)" value={draft.checklist} onChangeText={(value) => update('checklist', value)} multiline /><MobileFormField label="Notes logistiques" value={draft.logistics} onChangeText={(value) => update('logistics', value)} multiline /><Text style={styles.label}>Demandes d’accompagnement (facultatif)</Text><Text style={styles.helper}>Choisissez les demandes à préciser avec les interlocuteurs. Aucun soutien n’est présumé.</Text>{MOBILE_FORMALITIES_SUPPORT_NEEDS.map(item => <TouchableOpacity key={item.id} style={styles.outlineButton} onPress={() => toggleFormalitiesSupportNeed(item.id)} accessibilityRole="checkbox" accessibilityState={{ checked: draft.formalitiesSupportNeeds.includes(item.id) }}><Text style={styles.secondaryLabel}>{draft.formalitiesSupportNeeds.includes(item.id) ? '✓ ' : ''}{item.label}</Text></TouchableOpacity>)}<MobileFormField label="Message aux participants" value={draft.notes} onChangeText={(value) => update('notes', value)} multiline /></Card> }
function BriefingLine({ label, value }: { label: string; value?: string | null }) { return value ? <Text style={styles.briefingLine}>{label} : {value}</Text> : null }
function Verification({ draft, actionId, published, dayBriefing, briefingMessage, briefingError, busy, onLinkGps, onLoadDay }: { draft: Draft; actionId: string | null; published: boolean; dayBriefing: MobileActionDay | null; briefingMessage: string | null; briefingError: string | null; busy: boolean; onLinkGps: () => void; onLoadDay: () => void }) { const selectedNeeds = MOBILE_FORMALITIES_SUPPORT_NEEDS.filter(item => draft.formalitiesSupportNeeds.includes(item.id)); return <Card title="Vérifier et publier"><Text style={styles.reviewLine}>Action : {draft.title || 'À compléter'}</Text><Text style={styles.reviewLine}>Date : {draft.date || 'À compléter'} · {draft.location || 'Lieu à compléter'}</Text><Text style={styles.reviewLine}>Équipe : {draft.participants || '0'} bénévole(s) · {draft.duration || '0'} min</Text><Text style={styles.helper}>La publication peut être refusée par les formalités ou les permissions réelles. Aucun succès n’est affiché avant confirmation serveur.</Text><ActionFormalitiesPanel actionId={actionId} selectedNeeds={selectedNeeds} />{actionId ? <><Text style={styles.serverRef}>Référence serveur : {actionId}</Text><TouchableOpacity style={styles.outlineButton} onPress={onLinkGps} accessibilityRole="button"><Ionicons name="footsteps-outline" size={18} color="#a7f3d0" /><Text style={styles.secondaryLabel}>Relier une activité GPS</Text></TouchableOpacity><TouchableOpacity style={styles.outlineButton} disabled={busy} onPress={onLoadDay} accessibilityRole="button" accessibilityState={{ disabled: busy }}><Ionicons name="calendar-outline" size={18} color="#a7f3d0" /><Text style={styles.secondaryLabel}>{dayBriefing ? 'Actualiser Préparer / Jour J' : 'Charger Préparer / Jour J'}</Text></TouchableOpacity>{briefingError ? <Text style={styles.error} accessibilityRole="alert">{briefingError}</Text> : null}{briefingMessage ? <Text style={styles.success}>{briefingMessage}</Text> : null}{dayBriefing ? <View style={styles.briefing} accessibilityLabel="Informations Préparer / Jour J"><Text style={styles.briefingTitle}>Préparer / Jour J</Text><BriefingLine label="Action" value={dayBriefing.action.title} /><BriefingLine label="Lieu" value={dayBriefing.action.locationLabel} /><BriefingLine label="Rendez-vous" value={dayBriefing.action.meetingPoint} /><BriefingLine label="Horaire" value={dayBriefing.action.meetingTime} /><BriefingLine label="Organisateur" value={dayBriefing.action.organizerLabel} /><BriefingLine label="Sécurité" value={dayBriefing.action.safetyInstructions} /><BriefingLine label="Matériel fourni" value={dayBriefing.action.materialsProvided} /><BriefingLine label="Accessibilité" value={dayBriefing.action.accessibility} /></View> : null}</> : null}{published ? <Text style={styles.success}>Action publiée. Le serveur reste la source des statuts et indicateurs.</Text> : null}</Card> }

const styles = StyleSheet.create({
  root: { paddingBottom: 16 }, eyebrow: { color: '#34d399', fontSize: 10, fontWeight: '900', letterSpacing: 2, marginBottom: 8 }, title: { color: '#f8fafc', fontSize: 30, fontWeight: '900', marginBottom: 12 }, body: { color: '#cbd5e1', fontSize: 14, lineHeight: 21, marginBottom: 16 }, steps: { gap: 6, marginBottom: 14 }, step: { alignItems: 'center', backgroundColor: '#0f172a', borderColor: '#1e293b', borderRadius: 12, borderWidth: 1, flexDirection: 'row', minHeight: 44, padding: 10 }, stepSelected: { backgroundColor: '#064e3b', borderColor: '#34d399' }, stepNumber: { color: '#94a3b8', fontWeight: '900', marginRight: 10 }, stepNumberSelected: { color: '#34d399' }, stepLabel: { color: '#cbd5e1', flexShrink: 1, fontSize: 13, fontWeight: '800' }, stepLabelSelected: { color: '#ecfdf5' }, card: { backgroundColor: '#0f172a', borderColor: '#1e293b', borderRadius: 18, borderWidth: 1, padding: 16, marginBottom: 14 }, cardTitle: { color: '#e2e8f0', fontSize: 17, fontWeight: '900', marginBottom: 14 }, field: { flex: 1, marginBottom: 12, minWidth: '46%' }, label: { color: '#a7f3d0', fontSize: 13, lineHeight: 18, fontWeight: '800', marginBottom: 6 }, input: { backgroundColor: '#020617', borderColor: '#334155', borderRadius: 10, borderWidth: 1, color: '#f8fafc', minHeight: 44, paddingHorizontal: 12, paddingVertical: 10 }, multiline: { minHeight: 76, textAlignVertical: 'top' }, row: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 }, helper: { color: '#94a3b8', fontSize: 12, lineHeight: 18, marginBottom: 12 }, outlineButton: { alignItems: 'center', borderColor: '#475569', borderRadius: 10, borderWidth: 1, flexDirection: 'row', gap: 8, justifyContent: 'center', marginBottom: 12, minHeight: 44, padding: 12 }, topologySelected: { backgroundColor: '#064e3b', borderColor: '#34d399' }, secondaryLabel: { color: '#a7f3d0', flexShrink: 1, fontSize: 13, fontWeight: '800', textAlign: 'center' }, reviewLine: { color: '#e2e8f0', fontSize: 14, lineHeight: 23 }, serverRef: { color: '#94a3b8', fontFamily: 'monospace', fontSize: 12, marginTop: 12 }, briefing: { backgroundColor: '#022c22', borderColor: '#34d399', borderRadius: 12, borderWidth: 1, marginBottom: 12, padding: 12 }, briefingTitle: { color: '#d1fae5', fontSize: 14, fontWeight: '900', marginBottom: 6 }, briefingLine: { color: '#cbd5e1', fontSize: 12, lineHeight: 19 }, success: { backgroundColor: '#064e3b', borderRadius: 10, color: '#d1fae5', fontSize: 12, lineHeight: 18, marginBottom: 12, padding: 12 }, error: { backgroundColor: '#451a1a', borderRadius: 10, color: '#fecaca', fontSize: 12, lineHeight: 18, marginBottom: 12, padding: 12 }, actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 }, primaryButton: { alignItems: 'center', backgroundColor: '#34d399', borderRadius: 12, justifyContent: 'center', minHeight: 48, paddingHorizontal: 14, paddingVertical: 13 }, primaryLabel: { color: '#022c22', flexShrink: 1, fontSize: 13, fontWeight: '900', textAlign: 'center' }, secondaryButton: { alignItems: 'center', borderColor: '#475569', borderRadius: 12, borderWidth: 1, justifyContent: 'center', minHeight: 44, paddingHorizontal: 12, paddingVertical: 12 }, disabled: { opacity: 0.5 }, review: { color: '#cbd5e1' }, errorText: { color: '#fecaca', fontSize: 12, lineHeight: 18, marginBottom: 12 },
})
