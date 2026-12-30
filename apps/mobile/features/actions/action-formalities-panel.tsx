import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { useAuth } from '@clerk/expo'
import { ActivityIndicator, Linking, Pressable, StyleSheet, Text, View } from 'react-native'
import {
  loadMobileActionFormalities,
  loadMobileActionFormalitiesContacts,
  updateMobileActionFormality,
  updateMobileActionFormalitiesFacts,
  type MobileActionFormalities,
  type MobileActionFormalitiesFacts,
  type MobileActionFormalitiesContacts,
  type MobileFormalitiesContact,
} from './mobile-actions-service'

type SelectedNeed = { id: string; label: string }
type Transition = MobileActionFormalities['availableTransitions'][string][number]

const STATUS_LABELS: Record<string, string> = {
  not_started: 'À préparer',
  prepared: 'Préparée',
  sent: 'Envoi déclaré',
  receipt_received: 'Récépissé déclaré reçu',
  authorization_obtained: 'Autorisation déclarée obtenue',
  refused: 'Refus déclaré reçu',
}
const TRANSITION_LABELS: Record<Transition, string> = {
  mark_prepared: 'Marquer préparée',
  declare_sent: 'Déclarer l’envoi',
  record_receipt: 'Déclarer le récépissé reçu',
  record_authorization: 'Déclarer l’autorisation obtenue',
  record_refusal: 'Déclarer le refus reçu',
}
const PROCEDURE_LABELS: Record<string, string> = {
  city_aot: 'Autorisation d’occupation',
  police_declaration: 'Déclaration de manifestation',
  police_authorization: 'Accord de sécurité et d’ordre public',
  other_manager: 'Accord du gestionnaire',
  information_only: 'Information pratique',
  none: 'Aucune formalité identifiée',
  unknown: 'Règle à confirmer',
}
const LOAD_ERROR = 'Impossible de charger la qualification. Réessayez.'
const MANAGER_LABELS: Record<MobileActionFormalitiesFacts['manager']['kind'], string> = {
  paris_city: 'Ville de Paris', state: 'État', sncf: 'SNCF', haropa: 'HAROPA',
  other_public: 'Autre gestionnaire public', private: 'Gestionnaire privé', unknown: 'À préciser',
}

function requirementLabel(status: string) {
  if (status === 'required') return 'Obligatoire selon la règle'
  if (status === 'recommended') return 'Recommandé'
  if (status === 'not_required') return 'Non requis dans ce cas'
  return 'À confirmer'
}

function groupByRecipient(formalities: MobileActionFormalities['qualification']['formalities']) {
  const groups = new Map<string, typeof formalities>()
  for (const item of formalities) {
    const recipient = item.recipient?.trim() || item.competentAuthority.label
    groups.set(recipient, [...(groups.get(recipient) ?? []), item])
  }
  return [...groups.entries()].map(([recipient, items]) => ({ recipient, items }))
}

async function openExternal(url: string) {
  await Linking.openURL(url)
}

function ExternalLink({ label, url, onError }: { label: string; url: string; onError: (message: string) => void }) {
  if (!url) return <Text style={styles.caption}>{label}</Text>
  return <Pressable accessibilityRole="link" accessibilityLabel={label} onPress={() => { void openExternal(url).catch(() => onError('Impossible d’ouvrir ce lien. Copiez-le ou réessayez plus tard.')) }} hitSlop={8}>
    <Text style={styles.link}>{label}</Text>
  </Pressable>
}

function FormalityRow({
  item,
  data,
  busy,
  expanded,
  onToggleDetails,
  onTransition,
  onLinkError,
}: {
  item: MobileActionFormalities['qualification']['formalities'][number]
  data: MobileActionFormalities
  busy: boolean
  expanded: boolean
  onToggleDetails: () => void
  onTransition: (formalityId: string, kind: Transition) => void
  onLinkError: (message: string) => void
}) {
  const progress = data.workflow.progress.find(value => value.formalityId === item.id)
  const status = STATUS_LABELS[progress?.userStatus ?? 'not_started'] ?? 'À confirmer'
  const stale = progress?.validForQualification === false
  const statusNeedsAction = item.requirementStatus === 'required' && !stale && (progress?.userStatus === 'refused' || progress?.userStatus === 'not_started' || progress?.userStatus === 'prepared')
  return <View style={styles.formality}>
    <FormalitySummary item={item} status={status} statusNeedsAction={statusNeedsAction} stale={stale} />
    <FormalitySources item={item} onLinkError={onLinkError} />
    <FormalityTransitions item={item} data={data} busy={busy} onTransition={onTransition} />
    <FormalityDetails item={item} expanded={expanded} onToggleDetails={onToggleDetails} />
    <FormalityProof progress={progress} stale={stale} />
  </View>
}

function FormalitySummary({ item, status, statusNeedsAction, stale }: { item: MobileActionFormalities['qualification']['formalities'][number]; status: string; statusNeedsAction: boolean; stale: boolean }) {
  return <>
    <View style={styles.badgeRow}>
      <Text style={[styles.badge, item.requirementStatus === 'required' ? styles.required : styles.optional]}>{requirementLabel(item.requirementStatus)}</Text>
      <Text style={[styles.badge, statusNeedsAction || stale ? styles.attention : styles.neutral]}>{status}</Text>
    </View>
    <Text style={styles.procedure}>{PROCEDURE_LABELS[item.procedureKind] ?? 'Procédure locale à vérifier'}</Text>
    <Text style={styles.body}>{item.justification}</Text>
    {item.deadline ? <Text style={styles.body}><Text style={styles.strong}>Délai minimum : </Text>{item.deadline.minimumValue} {item.deadline.unit === 'months' ? 'mois' : 'jours'}. {item.deadline.note}</Text> : item.requirementStatus === 'required' ? <Text style={styles.attentionText}>Délai à confirmer auprès de l’autorité.</Text> : null}
  </>
}

function FormalitySources({ item, onLinkError }: { item: MobileActionFormalities['qualification']['formalities'][number]; onLinkError: (message: string) => void }) {
  return <>
    {item.source ? <View><Text style={styles.caption}>Source :</Text><ExternalLink label={item.source.title} url={item.source.url ?? ''} onError={onLinkError} />{item.source.verifiedOn ? <Text style={styles.caption}>Vérifiée le {item.source.verifiedOn}</Text> : null}</View> : <Text style={styles.attentionText}>Source officielle à confirmer.</Text>}
    {item.officialChannel ? <ExternalLink label={item.officialChannel.label} url={item.officialChannel.url ?? ''} onError={onLinkError} /> : <Text style={styles.caption}>Canal officiel à confirmer.</Text>}
  </>
}

function FormalityTransitions({ item, data, busy, onTransition }: { item: MobileActionFormalities['qualification']['formalities'][number]; data: MobileActionFormalities; busy: boolean; onTransition: (formalityId: string, kind: Transition) => void }) {
  const transitions = data.availableTransitions[item.id] ?? []
  if (!transitions.length) return null
  return <View style={styles.transitionList}>{transitions.map(kind => <Pressable key={kind} disabled={busy} onPress={() => onTransition(item.id, kind)} accessibilityRole="button" accessibilityState={{ disabled: busy }} style={[styles.button, busy && styles.disabled]}>
    <Text style={styles.buttonText}>{TRANSITION_LABELS[kind]}</Text>
  </Pressable>)}</View>
}

function FormalityDetails({ item, expanded, onToggleDetails }: { item: MobileActionFormalities['qualification']['formalities'][number]; expanded: boolean; onToggleDetails: () => void }) {
  return <>
    <Pressable onPress={onToggleDetails} accessibilityRole="button" accessibilityState={{ expanded }} style={styles.detailToggle}>
      <Text style={styles.link}>{expanded ? 'Masquer les détails' : 'Périmètre, informations et pièces'}</Text>
    </Pressable>
    {expanded ? <View style={styles.details}>
      <Text style={styles.body}><Text style={styles.strong}>Périmètre : </Text>{item.scope}</Text>
      {item.requestedInformation.length ? <View><Text style={styles.strong}>Informations à préparer</Text>{item.requestedInformation.map(value => <Text key={value} style={styles.body}>• {value}</Text>)}</View> : null}
      {item.requestedDocuments.length ? <View><Text style={styles.strong}>Pièces à préparer</Text>{item.requestedDocuments.map(value => <Text key={value} style={styles.body}>• {value}</Text>)}</View> : <Text style={styles.body}>Pièces supplémentaires : à confirmer dans la source officielle.</Text>}
    </View> : null}
  </>
}

function FormalityProof({ progress, stale }: { progress: MobileActionFormalities['workflow']['progress'][number] | undefined; stale: boolean }) {
  return <>
    {progress?.proof ? <Text style={styles.caption}>Déclaration enregistrée le {new Date(progress.proof.recordedAt).toLocaleDateString('fr-FR')} ; non vérifiée auprès de l’administration.</Text> : null}
    {stale ? <Text style={styles.attentionText}>Les faits ont changé : cette démarche doit être revue.</Text> : null}
  </>
}

function ContactRow({ contact, onLinkError }: { contact: MobileFormalitiesContact; onLinkError: (message: string) => void }) {
  const [expanded, setExpanded] = useState(false)
  return <View style={styles.contact}>
    <Pressable onPress={() => setExpanded(value => !value)} accessibilityRole="button" accessibilityState={{ expanded }} style={styles.contactToggle}>
      <Text style={styles.contactName}>{contact.name}</Text>
      <Text style={styles.caption}>Lien territorial officiel : {contact.communeCodes.join(', ') || 'à vérifier'}</Text>
    </Pressable>
    {expanded ? <View style={styles.details}>
      {contact.types.length ? <Text style={styles.caption}>Services : {contact.types.join(', ')}</Text> : null}
      <ExternalLink label="Fiche officielle du service" url={contact.directoryUrl} onError={onLinkError} />
      {contact.formUrl ? <ExternalLink label="Ouvrir le formulaire du service" url={contact.formUrl} onError={onLinkError} /> : null}
      {contact.phones.map(phone => <ExternalLink key={phone} label={`Appeler ${phone}`} url={`tel:${phone.replace(/[^+0-9]/g, '')}`} onError={onLinkError} />)}
      {contact.emails.map(email => <ExternalLink key={email} label={`Écrire à ${email}`} url={`mailto:${email}`} onError={onLinkError} />)}
      {contact.websites.map(url => <ExternalLink key={url} label="Site officiel" url={url} onError={onLinkError} />)}
      <Text style={styles.caption}>Lien DILA avec la commune vérifié. Rôle pour cette demande, disponibilité et accord à confirmer. Fiche consultée le {contact.retrievedAt.slice(0, 10)}.</Text>
    </View> : null}
  </View>
}

export function ActionFormalitiesPanel({ actionId, selectedNeeds = [] }: { actionId: string | null; selectedNeeds?: readonly SelectedNeed[] }) {
  const { isLoaded, isSignedIn, userId } = useAuth()
  const ownerId = isLoaded && isSignedIn ? userId ?? null : null
  return <FormalitiesPanel key={JSON.stringify([ownerId, actionId])} ownerId={ownerId} actionId={actionId} selectedNeeds={selectedNeeds} />
}

function FormalitiesPanel({ actionId, ownerId, selectedNeeds }: { actionId: string | null; ownerId: string | null; selectedNeeds: readonly SelectedNeed[] }) {
  const requestContextRef = useRef({ actionId, ownerId, generation: 0 })
  const mutationRef = useRef<number | null>(null)
  const mutationSequenceRef = useRef(0)
  const contactRequestRef = useRef<number | null>(null)
  const contactSequenceRef = useRef(0)
  const [data, setData] = useState<MobileActionFormalities | null>(null)
  const [contacts, setContacts] = useState<MobileActionFormalitiesContacts | null>(null)
  const [contactsContext, setContactsContext] = useState<{ actionId: string; ownerId: string | null; generation: number } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [contactError, setContactError] = useState<string | null>(null)
  const [linkError, setLinkError] = useState<string | null>(null)
  const [loading, setLoading] = useState(Boolean(actionId))
  const [searchingContacts, setSearchingContacts] = useState(false)
  const [busyMutation, setBusyMutation] = useState(false)
  const [failedFacts, setFailedFacts] = useState<MobileActionFormalitiesFacts | null>(null)
  const [expandedDetails, setExpandedDetails] = useState<Set<string>>(() => new Set())
  const [visibleContactCount, setVisibleContactCount] = useState(6)

  const isCurrentContext = useCallback((captured: typeof requestContextRef.current) => {
    const current = requestContextRef.current
    return current.actionId === captured.actionId && current.ownerId === captured.ownerId && current.generation === captured.generation
  }, [])

  const load = useCallback(() => {
    if (!actionId) return Promise.resolve()
    const captured = requestContextRef.current
    return loadMobileActionFormalities(actionId)
      .then(next => { if (isCurrentContext(captured)) setData(next) })
      .catch(() => { if (isCurrentContext(captured)) setError(LOAD_ERROR) })
      .finally(() => { if (isCurrentContext(captured)) setLoading(false) })
  }, [actionId, isCurrentContext])

  const reload = useCallback(async () => {
    setLoading(true)
    setError(null)
    setFailedFacts(null)
    await load()
  }, [load])

  useEffect(() => {
    if (actionId) void load()
    return () => {
      const current = requestContextRef.current
      requestContextRef.current = { ...current, generation: current.generation + 1 }
    }
  }, [actionId, load])

  async function searchContacts() {
    if (!actionId || contactRequestRef.current !== null) return
    const captured = requestContextRef.current
    const requestId = ++contactSequenceRef.current
    contactRequestRef.current = requestId
    setSearchingContacts(true)
    setContacts(null)
    setContactsContext(null)
    setContactError(null)
    setVisibleContactCount(6)
    try {
      const next = await loadMobileActionFormalitiesContacts(actionId, selectedNeeds.map(item => item.id))
      if (isCurrentContext(captured) && contactRequestRef.current === requestId) {
        setContacts(next)
        setContactsContext({ actionId, ownerId: captured.ownerId, generation: captured.generation })
      }
    } catch {
      if (isCurrentContext(captured) && contactRequestRef.current === requestId) setContactError('Annuaire indisponible. Réessayez ou consultez l’annuaire officiel.')
    } finally {
      if (isCurrentContext(captured) && contactRequestRef.current === requestId) {
        contactRequestRef.current = null
        setSearchingContacts(false)
      }
    }
  }

  async function transition(formalityId: string, kind: Transition) {
    if (!actionId || mutationRef.current !== null) return
    const captured = requestContextRef.current
    const mutationId = ++mutationSequenceRef.current
    mutationRef.current = mutationId
    setBusyMutation(true)
    setError(null)
    setFailedFacts(null)
    try {
      const next = await updateMobileActionFormality(actionId, formalityId, kind)
      if (isCurrentContext(captured) && mutationRef.current === mutationId) setData(next)
    } catch {
      if (isCurrentContext(captured) && mutationRef.current === mutationId) setError('État non enregistré. Réessayez ; vérifiez ensuite la démarche affichée.')
    } finally {
      if (isCurrentContext(captured) && mutationRef.current === mutationId) {
        mutationRef.current = null
        setBusyMutation(false)
      }
    }
  }

  async function updateFacts(facts: MobileActionFormalitiesFacts) {
    if (!actionId || mutationRef.current !== null) return
    const captured = requestContextRef.current
    const mutationId = ++mutationSequenceRef.current
    mutationRef.current = mutationId
    setBusyMutation(true)
    setError(null)
    setFailedFacts(null)
    try {
      const next = await updateMobileActionFormalitiesFacts(actionId, facts)
      if (isCurrentContext(captured) && mutationRef.current === mutationId) setData(next)
    } catch {
      if (isCurrentContext(captured) && mutationRef.current === mutationId) {
        setFailedFacts(facts)
        setError('Informations non enregistrées. Réessayez ; les obligations affichées restent celles du dernier calcul réussi.')
      }
    } finally {
      if (isCurrentContext(captured) && mutationRef.current === mutationId) {
        mutationRef.current = null
        setBusyMutation(false)
      }
    }
  }

  function cycleFact(key: keyof Omit<MobileActionFormalitiesFacts, 'territory' | 'manager' | 'isCleanwalk'>) {
    if (!data) return
    const current = data.facts[key]
    const next = current === 'unknown' ? true : current === true ? false : 'unknown'
    void updateFacts({ ...data.facts, [key]: next })
  }

  function cyclePublicSpace() {
    if (!data) return
    const next = data.facts.publicSpace === 'unknown' ? 'public_domain' : data.facts.publicSpace === 'public_domain' ? 'private_domain' : 'unknown'
    void updateFacts({ ...data.facts, publicSpace: next })
  }

  function cycleManager() {
    if (!data) return
    const kinds: MobileActionFormalitiesFacts['manager']['kind'][] = ['unknown', 'paris_city', 'state', 'sncf', 'haropa', 'other_public', 'private']
    const currentIndex = kinds.indexOf(data.facts.manager.kind)
    const kind = kinds[(currentIndex + 1) % kinds.length]!
    void updateFacts({ ...data.facts, manager: { kind, label: null } })
  }

  const factStateLabel = (value: boolean | 'unknown') => value === true ? 'Oui' : value === false ? 'Non' : 'À préciser'

  const contactHeading = useMemo(() => selectedNeeds.map(item => item.label).join(' · '), [selectedNeeds])
  const visibleData = data?.actionId === actionId ? data : null
  const visibleContactData = contactsContext?.actionId === actionId && contactsContext.ownerId === ownerId ? contacts : null

  return <FormalitiesPanelView panel={{
    actionId, ownerId, selectedNeeds, contactHeading, loading, visibleData, error, failedFacts,
    reload, updateFacts, busyMutation, cyclePublicSpace, cycleManager, cycleFact, factStateLabel,
    expandedDetails, setExpandedDetails, transition, setLinkError, searchingContacts, visibleContactData,
    contactError, searchContacts, visibleContactCount, setVisibleContactCount, data, linkError,
  }} />
}

type FormalitiesPanelViewProps = {
  actionId: string | null
  ownerId: string | null
  selectedNeeds: readonly SelectedNeed[]
  contactHeading: string
  loading: boolean
  visibleData: MobileActionFormalities | null
  error: string | null
  failedFacts: MobileActionFormalitiesFacts | null
  reload: () => Promise<void>
  updateFacts: (facts: MobileActionFormalitiesFacts) => Promise<void>
  busyMutation: boolean
  cyclePublicSpace: () => void
  cycleManager: () => void
  cycleFact: (key: keyof Omit<MobileActionFormalitiesFacts, 'territory' | 'manager' | 'isCleanwalk'>) => void
  factStateLabel: (value: boolean | 'unknown') => string
  expandedDetails: Set<string>
  setExpandedDetails: Dispatch<SetStateAction<Set<string>>>
  transition: (formalityId: string, kind: Transition) => Promise<void>
  setLinkError: (message: string | null) => void
  searchingContacts: boolean
  visibleContactData: MobileActionFormalitiesContacts | null
  contactError: string | null
  searchContacts: () => Promise<void>
  visibleContactCount: number
  setVisibleContactCount: Dispatch<SetStateAction<number>>
  data: MobileActionFormalities | null
  linkError: string | null
}

function FormalitiesPanelView({ panel }: { panel: FormalitiesPanelViewProps }) {
  return <View style={styles.root}>
    <Text accessibilityRole="header" style={styles.title}>Formalités et accompagnement</Text>
    <FormalitiesNeedSummary selectedNeeds={panel.selectedNeeds} contactHeading={panel.contactHeading} />
    <FormalitiesLoadStatus actionId={panel.actionId} loading={panel.loading} visibleData={panel.visibleData} error={panel.error} failedFacts={panel.failedFacts} reload={panel.reload} updateFacts={panel.updateFacts} />
    <FormalitiesFactsSection data={panel.visibleData} busy={panel.busyMutation} cyclePublicSpace={panel.cyclePublicSpace} cycleManager={panel.cycleManager} cycleFact={panel.cycleFact} factStateLabel={panel.factStateLabel} />
    <FormalitiesListSection title="Obligations et démarches requises" items={panel.visibleData?.qualification.formalities.filter(item => item.requirementStatus === 'required') ?? []} data={panel.visibleData} busy={panel.busyMutation} expandedDetails={panel.expandedDetails} setExpandedDetails={panel.setExpandedDetails} transition={panel.transition} onLinkError={panel.setLinkError} empty={panel.data && !panel.error ? 'Aucune démarche obligatoire n’est qualifiée. Vérifiez les faits et les sources affichés.' : null} />
    <FormalitiesListSection title="Autres démarches et contacts" items={panel.visibleData?.qualification.formalities.filter(item => item.requirementStatus !== 'required') ?? []} data={panel.visibleData} busy={panel.busyMutation} expandedDetails={panel.expandedDetails} setExpandedDetails={panel.setExpandedDetails} transition={panel.transition} onLinkError={panel.setLinkError} />
    <FormalitiesContactsSection actionId={panel.actionId} searching={panel.searchingContacts} contacts={panel.visibleContactData} error={panel.contactError} search={panel.searchContacts} visibleCount={panel.visibleContactCount} setVisibleCount={panel.setVisibleContactCount} selectedNeeds={panel.selectedNeeds} onLinkError={panel.setLinkError} />
    {panel.linkError ? <Text accessibilityRole="alert" style={styles.error}>{panel.linkError}</Text> : null}
    <ActionInformationSnapshot data={panel.data} />
    {panel.visibleData ? <Text style={styles.caption}>Les états de démarche sont déclarés par l’organisateur ; aucun envoi, récépissé ou accord n’est vérifié automatiquement.</Text> : null}
  </View>
}

function FormalitiesNeedSummary({ selectedNeeds, contactHeading }: { selectedNeeds: readonly SelectedNeed[]; contactHeading: string }) {
  return selectedNeeds.length ? <View style={styles.needSummary}>
    <Text accessibilityRole="header" style={styles.sectionTitle}>Demandes facultatives cochées</Text>
    <Text style={styles.body}>{contactHeading}</Text>
  </View> : <Text style={styles.caption}>Aucun besoin facultatif sélectionné. Les obligations éventuelles restent affichées ci-dessous.</Text>
}

function FormalitiesLoadStatus({ actionId, loading, visibleData, error, failedFacts, reload, updateFacts }: Pick<FormalitiesPanelViewProps, 'actionId' | 'loading' | 'visibleData' | 'error' | 'failedFacts' | 'reload' | 'updateFacts'>) {
  return <>
    {loading && !visibleData ? <View style={styles.state}><ActivityIndicator color="#34d399" accessibilityLabel="Chargement" /><Text accessibilityLiveRegion="polite" style={styles.body}>Chargement de la qualification officielle…</Text></View> : null}
    {!actionId ? <Text style={styles.attentionText}>Enregistrez le brouillon pour obtenir la qualification des formalités. Aucune absence d’obligation n’est déduite avant cette vérification.</Text> : null}
    {error ? <View accessibilityRole="alert" style={styles.state}><Text style={styles.error}>{error}</Text><Pressable onPress={() => { if (failedFacts) void updateFacts(failedFacts); else void reload() }} accessibilityRole="button" style={styles.button}><Text style={styles.buttonText}>Réessayer</Text></Pressable></View> : null}
  </>
}

function FormalitiesFactsSection({ data, busy, cyclePublicSpace, cycleManager, cycleFact, factStateLabel }: Pick<FormalitiesPanelViewProps, 'cyclePublicSpace' | 'cycleManager' | 'cycleFact' | 'factStateLabel'> & { data: MobileActionFormalities | null; busy: boolean }) {
  if (!data) return null
  return <View style={styles.section}>
    <Text accessibilityRole="header" style={styles.sectionTitle}>Vérifier les faits de l’action</Text>
    <Text style={styles.caption}>Ces réponses servent à recalculer les règles avec le serveur. Une localisation incertaine ne crée pas de règle locale.</Text>
    <Pressable disabled={busy} onPress={cyclePublicSpace} accessibilityRole="button" accessibilityLabel={`Type de lieu : ${data.facts.publicSpace === 'public_domain' ? 'domaine public' : data.facts.publicSpace === 'private_domain' ? 'lieu privé' : 'à préciser'}`} accessibilityState={{ disabled: busy }} style={styles.factButton}><Text style={styles.buttonText}>Lieu : {data.facts.publicSpace === 'public_domain' ? 'domaine public' : data.facts.publicSpace === 'private_domain' ? 'lieu privé' : 'à préciser'}</Text></Pressable>
    <Pressable disabled={busy} onPress={cycleManager} accessibilityRole="button" accessibilityLabel={`Gestionnaire : ${data.facts.manager.label ?? MANAGER_LABELS[data.facts.manager.kind]}`} accessibilityState={{ disabled: busy }} style={styles.factButton}><Text style={styles.buttonText}>Gestionnaire : {data.facts.manager.label ?? MANAGER_LABELS[data.facts.manager.kind]}</Text></Pressable>
    {([
      ['isPublicRoadwayActivity', 'Activité sur la voie publique'], ['isCortegeOrGathering', 'Cortège ou rassemblement'],
      ['isItinerant', 'Action itinérante'], ['isClaiming', 'Revendication ou message revendicatif'],
      ['hasInstallations', 'Installations prévues'], ['requiresPhysicalOccupation', 'Occupation physique du lieu'],
      ['localCustomaryUse', 'Usage local habituel'], ['largeCrowdOrComplexInstallations', 'Foule importante ou installations complexes'],
    ] as const).map(([key, label]) => <Pressable key={key} disabled={busy} onPress={() => cycleFact(key)} accessibilityRole="button" accessibilityLabel={`${label} : ${factStateLabel(data.facts[key])}`} accessibilityState={{ disabled: busy }} style={styles.factButton}><Text style={styles.buttonText}>{label} : {factStateLabel(data.facts[key])}</Text></Pressable>)}
    {busy ? <Text accessibilityLiveRegion="polite" style={styles.caption}>Enregistrement et recalcul des règles…</Text> : null}
  </View>
}

function FormalitiesListSection({ title, items, data, busy, expandedDetails, setExpandedDetails, transition, onLinkError, empty }: { title: string; items: MobileActionFormalities['qualification']['formalities']; data: MobileActionFormalities | null; busy: boolean; expandedDetails: Set<string>; setExpandedDetails: Dispatch<SetStateAction<Set<string>>>; transition: (id: string, kind: Transition) => Promise<void>; onLinkError: (message: string | null) => void; empty?: string | null }) {
  if (!items.length) return empty ? <Text style={styles.body}>{empty}</Text> : null
  if (!data) return null
  const grouped = groupByRecipient(items)
  return <View style={styles.section}>
    <Text accessibilityRole="header" style={styles.sectionTitle}>{title}</Text>
    {grouped.map(group => <View key={group.recipient} style={styles.group}>
      <Text accessibilityRole="header" style={styles.recipient}>{group.recipient}</Text>
      {group.items.map(item => <FormalityRow key={item.id} item={item} data={data} busy={busy} expanded={expandedDetails.has(item.id)} onToggleDetails={() => setExpandedDetails(current => { const next = new Set(current); if (next.has(item.id)) next.delete(item.id); else next.add(item.id); return next })} onTransition={(id, kind) => { void transition(id, kind) }} onLinkError={message => onLinkError(message)} />)}
    </View>)}
  </View>
}

function FormalitiesContactsSection({ actionId, searching, contacts, error, search, visibleCount, setVisibleCount, selectedNeeds, onLinkError }: { actionId: string | null; searching: boolean; contacts: MobileActionFormalitiesContacts | null; error: string | null; search: () => Promise<void>; visibleCount: number; setVisibleCount: Dispatch<SetStateAction<number>>; selectedNeeds: readonly SelectedNeed[]; onLinkError: (message: string | null) => void }) {
  const retrySearch = () => {
    search().catch(() => onLinkError('Impossible de rechercher les services du territoire. Réessayez.'))
  }
  return <View style={styles.section}>
    <Text accessibilityRole="header" style={styles.sectionTitle}>Services du territoire</Text>
    {!actionId ? <Text style={styles.caption}>Enregistrez l’action pour rechercher les services des communes concernées.</Text> : <Pressable onPress={() => void search()} disabled={searching} accessibilityRole="button" accessibilityState={{ disabled: searching }} style={[styles.button, searching && styles.disabled]}><Text style={styles.buttonText}>{searching ? 'Recherche en cours…' : contacts ? 'Actualiser les contacts' : 'Rechercher les contacts'}</Text></Pressable>}
    {error ? <View accessibilityRole="alert" style={styles.state}><Text style={styles.error}>{error}</Text><Pressable onPress={retrySearch} accessibilityRole="button" style={styles.button}><Text style={styles.buttonText}>Réessayer</Text></Pressable></View> : null}
    {contacts ? <FormalitiesContactResults contacts={contacts} visibleCount={visibleCount} setVisibleCount={setVisibleCount} selectedNeeds={selectedNeeds} onLinkError={onLinkError} /> : null}
  </View>
}

function FormalitiesContactResults({ contacts, visibleCount, setVisibleCount, selectedNeeds, onLinkError }: { contacts: MobileActionFormalitiesContacts; visibleCount: number; setVisibleCount: Dispatch<SetStateAction<number>>; selectedNeeds: readonly SelectedNeed[]; onLinkError: (message: string | null) => void }) {
  return <View style={styles.state} accessibilityLiveRegion="polite">
    <Text accessibilityLiveRegion="polite" style={styles.body}>{contacts.coverage.communeCodes.length ? `Communes recherchées : ${contacts.coverage.communeCodes.join(', ')}` : 'Aucune commune déterminée.'}</Text>
    <Text style={styles.caption}>Requêtes DILA : {contacts.lookupBudget.requestsUsed}/{contacts.lookupBudget.requestsAllowed} maximum.</Text>
    {contacts.coverage.reason ? <Text style={styles.attentionText}>{contacts.coverage.reason}</Text> : null}
    {contacts.status !== 'complete' ? <Text style={styles.attentionText}>Résultats partiels ou indisponibles : des services peuvent manquer au plafond de requêtes. {contacts.unresolvedCommuneCodes.length ? `Communes à compléter : ${contacts.unresolvedCommuneCodes.join(', ')}.` : ''}</Text> : null}
    {contacts.contacts.length ? <>
      {contacts.contacts.slice(0, visibleCount).map(contact => <ContactRow key={contact.id} contact={contact} onLinkError={message => onLinkError(message)} />)}
      {visibleCount < contacts.contacts.length ? <Pressable onPress={() => setVisibleCount(count => count + 6)} accessibilityRole="button" style={styles.detailToggle}><Text style={styles.link}>Afficher d’autres services ({contacts.contacts.length - visibleCount})</Text></Pressable> : null}
    </> : <Text style={styles.caption}>{contacts.countryCode === 'FR' ? 'Aucun service trouvé pour cette recherche. Consultez l’annuaire officiel des services publics.' : 'Aucun service du territoire n’est référencé ici. Vérifiez auprès de l’autorité compétente du lieu.'}</Text>}
    {contacts.resources?.length ? <View style={styles.resourceList}>
      <Text accessibilityRole="header" style={styles.sectionTitle}>Ressources d’orientation et documentaires</Text>
      <Text style={styles.caption}>Ces liens ne sont pas des contacts vérifiés compétents pour l’action.</Text>
      {contacts.resources.map(resource => <View key={resource.id} style={styles.resource}><Text style={styles.contactName}>{resource.label}</Text><Text style={styles.caption}>{resource.guidance}</Text><Text style={styles.caption}>Pour : {resource.needs.map(id => selectedNeeds.find(need => need.id === id)?.label).filter(Boolean).join(', ')}</Text><ExternalLink label={`Ouvrir ${resource.label}`} url={resource.url} onError={message => onLinkError(message)} /></View>)}
    </View> : null}
    {contacts.countryCode === 'FR' ? <ExternalLink label="Annuaire officiel des services publics" url="https://lannuaire.service-public.gouv.fr/" onError={message => onLinkError(message)} /> : <Text style={styles.attentionText}>Réglementation locale non documentée : vérifiez les démarches auprès de l’autorité compétente du lieu.</Text>}
  </View>
}

function ActionInformationSnapshot({ data }: { data: MobileActionFormalities | null }) {
  const actionData = data?.actionData
  if (!actionData) return null
  return <View style={styles.prefill}>
    <Text accessibilityRole="header" style={styles.sectionTitle}>Informations reprises de l’action</Text>
    {[["Titre", actionData.title], ["Lieu", actionData.location], ["Date", actionData.date], ["Horaires", [actionData.startTime, actionData.endTime].filter(Boolean).join('–')], ["Organisateur", actionData.organizerName], ["Participants prévus", actionData.participantCount?.toString()], ["Matériel fourni", actionData.materialsProvided], ["Matériel recommandé", actionData.recommendedMaterials], ["Consignes de sécurité", actionData.safetyInstructions]].map(([label, value]) => value ? <Text key={label} style={styles.caption}>{label} : {value}</Text> : null)}
    {actionData.equipmentInventory ? <Text style={styles.caption}>Inventaire : {Object.entries(actionData.equipmentInventory).map(([key, value]) => `${key} ${typeof value === 'boolean' ? value ? 'oui' : 'non' : value}`).join(' · ')}</Text> : null}
  </View>
}

const styles = StyleSheet.create({
  root: { marginTop: 12, gap: 12, padding: 14, borderRadius: 16, borderWidth: 1, borderColor: '#2b5948', backgroundColor: '#0b241b' },
  title: { color: '#e7fff3', fontSize: 18, fontWeight: '800' },
  section: { gap: 10 },
  sectionTitle: { color: '#e7fff3', fontSize: 15, fontWeight: '700' },
  body: { color: '#d4e8de', fontSize: 14, lineHeight: 21 },
  caption: { color: '#b5d9c8', fontSize: 13, lineHeight: 19 },
  recipient: { color: '#f1fff7', fontSize: 14, fontWeight: '800' },
  procedure: { color: '#e7fff3', fontSize: 14, fontWeight: '700' },
  strong: { color: '#f1fff7', fontWeight: '800' },
  attentionText: { color: '#fde68a', fontSize: 13, lineHeight: 19 },
  error: { color: '#fecaca', fontSize: 14, lineHeight: 20 },
  group: { gap: 8, padding: 12, borderRadius: 12, borderWidth: 1, borderColor: '#315849' },
  formality: { gap: 8, paddingVertical: 10, borderTopWidth: 1, borderTopColor: '#315849' },
  badgeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  badge: { overflow: 'hidden', borderRadius: 12, paddingHorizontal: 8, paddingVertical: 4, color: '#fff', fontSize: 12, fontWeight: '700' },
  required: { backgroundColor: '#7c2d12' },
  optional: { backgroundColor: '#334155' },
  attention: { backgroundColor: '#78350f' },
  neutral: { backgroundColor: '#164e3b' },
  link: { color: '#a7f3d0', fontSize: 14, lineHeight: 20, fontWeight: '700', textDecorationLine: 'underline' },
  button: { minHeight: 48, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12, paddingVertical: 10, borderRadius: 12, borderWidth: 1, borderColor: '#4b8068', backgroundColor: '#164e3b' },
  factButton: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 12, paddingVertical: 10, borderRadius: 12, borderWidth: 1, borderColor: '#4b8068', backgroundColor: '#123328' },
  buttonText: { color: '#f1fff7', fontSize: 14, lineHeight: 20, fontWeight: '700', textAlign: 'center' },
  disabled: { opacity: 0.55 },
  transitionList: { gap: 8, paddingTop: 2 },
  detailToggle: { minHeight: 44, justifyContent: 'center' },
  details: { gap: 8, padding: 10, borderRadius: 10, backgroundColor: '#123328' },
  contact: { gap: 6, paddingVertical: 8, borderTopWidth: 1, borderTopColor: '#315849' },
  contactToggle: { minHeight: 44, justifyContent: 'center', gap: 3 },
  contactName: { color: '#e7fff3', fontSize: 14, fontWeight: '700' },
  state: { gap: 8, padding: 10, borderRadius: 10, backgroundColor: '#123328' },
  needSummary: { gap: 4, padding: 10, borderRadius: 10, backgroundColor: '#123328' },
  prefill: { gap: 6, paddingTop: 8, borderTopWidth: 1, borderTopColor: '#315849' },
  resourceList: { gap: 8, paddingTop: 8, borderTopWidth: 1, borderTopColor: '#315849' },
  resource: { gap: 5, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: '#315849' },
})
