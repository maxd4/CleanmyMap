import React, { useCallback, useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Image, StyleSheet, Text, TouchableOpacity, View } from 'react-native'
import * as Location from 'expo-location'
import { Ionicons } from '@expo/vector-icons'
import { createMobileSignalement, loadMyMobileSignalements } from '../actions/mobile-actions-service'
import { loadSignalementMedia, pickSignalementPhotos, uploadSignalementPhotos, type MobileMediaItem, type MobilePickedPhoto } from './signalement-media-service'
import { MobileFormField } from '../../shared/ui/mobile-form-field'
import { decodePublicGeometry, mapCoordinate } from '../../shared/lib/geometry-preview'
import { GeometryPreviewMap } from '../../shared/ui/geometry-preview-map'
import type { PreviewGeometry } from '../../shared/lib/geometry-preview'

type SignalementProps = { onSessionExpired: () => void }
type ReportType = 'spot' | 'clean_place'
type ObservationsLoadState = 'loading' | 'success' | 'error'
type GeometryMode = 'point' | 'declared_area' | 'reference_area'
const CATEGORY_OPTIONS = [
  ['plastic', 'Plastique'], ['glass', 'Verre'], ['cigarette_butt', 'Mégots'], ['metal', 'Métal'], ['mixed_residual', 'Résiduel'],
] as const

function parseCoordinates(latitude: string, longitude: string): { latitude: number; longitude: number } | null {
  try { return mapCoordinate(latitude.trim() ? Number(latitude) : Number.NaN, longitude.trim() ? Number(longitude) : Number.NaN) }
  catch { return null }
}

function isValidSignalementInput(type: ReportType, mode: GeometryMode, label: string, coordinate: { latitude: number; longitude: number } | null, area: Array<[number, number]>): boolean {
  return Boolean(label.trim()) && (type !== 'spot' && mode !== 'point' || Boolean(coordinate)) &&
    (type !== 'clean_place' || mode !== 'declared_area' || area.length >= 3)
}

function buildSignalementBody(type: ReportType, label: string, notes: string, observedAt: string, mode: GeometryMode, area: Array<[number, number]>, coordinate: { latitude: number; longitude: number } | null, categories: string[]) {
  if (type !== 'clean_place') return { type, label: label.trim(), latitude: coordinate!.latitude, longitude: coordinate!.longitude, notes: notes || undefined, wasteCategories: categories }
  return {
    type, label: label.trim(), ...(mode === 'point' && coordinate ? { latitude: coordinate.latitude, longitude: coordinate.longitude } : {}),
    ...(notes.trim() ? { notes: notes.trim() } : {}), ...(observedAt ? { observedAt } : {}),
    ...(mode === 'declared_area' ? { geometry: { kind: 'polygon' as const, coordinates: area } } : {}),
    ...(mode === 'reference_area' ? { geometry: { kind: 'reference' as const } } : {}),
  }
}

function buildPreviewGeometry(mode: GeometryMode, coordinate: { latitude: number; longitude: number } | null, area: Array<[number, number]>): PreviewGeometry | null {
  if (mode === 'declared_area' && area.length >= 3) return { kind: 'polygon', rings: [[...area.map(([latitude, longitude]) => ({ latitude, longitude })), { latitude: area[0]![0], longitude: area[0]![1] }]] }
  if (mode !== 'reference_area' && coordinate) return { kind: 'point', point: coordinate }
  const last = area.at(-1)
  return last ? { kind: 'point', point: { latitude: last[0], longitude: last[1] } } : null
}

export function SignalementScreen({ onSessionExpired }: SignalementProps) {
  const [type, setType] = useState<ReportType>('spot')
  const [label, setLabel] = useState('')
  const [notes, setNotes] = useState('')
  const [observedAt, setObservedAt] = useState('')
  const [geometryMode, setGeometryMode] = useState<GeometryMode>('point')
  const [areaCoordinates, setAreaCoordinates] = useState<Array<[number, number]>>([])
  const [latitude, setLatitude] = useState('')
  const [longitude, setLongitude] = useState('')
  const [categories, setCategories] = useState<string[]>([])
  const [items, setItems] = useState<Awaited<ReturnType<typeof loadMyMobileSignalements>>['items']>([])
  const [busy, setBusy] = useState(false)
  const [observationsLoadState, setObservationsLoadState] = useState<ObservationsLoadState>('loading')
  const [observationsError, setObservationsError] = useState<string | null>(null)
  const observationsRefreshGeneration = useRef(0)
  const creationRetry = useRef<{ fingerprint: string; key: string } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [photos, setPhotos] = useState<MobilePickedPhoto[]>([])
  const [pendingMediaRetry, setPendingMediaRetry] = useState<{ signalementId: string; photos: MobilePickedPhoto[] } | null>(null)
  const [evidence, setEvidence] = useState<Record<string, MobileMediaItem[]>>({})

  const refreshAsync = useCallback(() => {
    const generation = ++observationsRefreshGeneration.current
    return loadMyMobileSignalements()
      .then(result => {
        if (generation !== observationsRefreshGeneration.current) return
        setItems(result.items)
        setObservationsLoadState('success')
      })
      .catch((value: unknown) => {
        if (generation !== observationsRefreshGeneration.current) return
        setObservationsLoadState('error')
        if ((value as { status?: number }).status === 401) onSessionExpired()
        else setObservationsError(value instanceof Error ? value.message : 'Mes observations sont indisponibles.')
      })
  }, [onSessionExpired])
  const refresh = useCallback((): void => {
    setObservationsLoadState('loading'); setObservationsError(null)
    void refreshAsync().catch(() => undefined)
  }, [refreshAsync])
  useEffect(() => { void refreshAsync() }, [refreshAsync])

  async function getCurrentPositionAsync() {
    const permission = await Location.requestForegroundPermissionsAsync()
    if (permission.status !== 'granted') { setError('La permission de localisation est nécessaire pour ce signalement.'); return }
    const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced })
    setLatitude(position.coords.latitude.toFixed(6)); setLongitude(position.coords.longitude.toFixed(6)); setMessage('Position actuelle ajoutée.')
  }

  function getCurrentPosition(): void {
    void getCurrentPositionAsync().catch((value: unknown) => {
      setError(value instanceof Error ? value.message : 'La position actuelle est indisponible.')
    })
  }

  async function submitAsync() {
    setBusy(true); setError(null); setMessage(null)
    if (pendingMediaRetry) {
      try {
        const upload = await uploadSignalementPhotos(pendingMediaRetry.signalementId, pendingMediaRetry.photos)
        if (upload.failed.length > 0) {
          const failedPhotos = upload.failed.map(({ photo }) => photo)
          setPendingMediaRetry({ signalementId: pendingMediaRetry.signalementId, photos: failedPhotos })
          setPhotos(failedPhotos)
          setMessage(`${upload.uploadedCount} preuve(s) transmise(s), ${failedPhotos.length} à reprendre.`)
        } else {
          setPendingMediaRetry(null); setPhotos([])
          setMessage(`${upload.uploadedCount} preuve(s) photo confirmée(s).`)
        }
      } catch (value) {
        setError(value instanceof Error ? value.message : 'Les preuves photo ne peuvent pas être reprises.')
      } finally { setBusy(false) }
      return
    }
    const coordinate = parseCoordinates(latitude, longitude)
    if (!isValidSignalementInput(type, geometryMode, label, coordinate, areaCoordinates)) { setError('Indiquez le lieu et un point valide ou un contour de zone.'); setBusy(false); return }
    try {
      const body = buildSignalementBody(type, label, notes, observedAt, geometryMode, areaCoordinates, coordinate, categories)
      const fingerprint = JSON.stringify(body)
      const existing = creationRetry.current
      const creationRequestId = existing?.fingerprint === fingerprint ? existing.key : makeCreationRequestId()
      if (type === 'clean_place') creationRetry.current = { fingerprint, key: creationRequestId }
      const result = await createMobileSignalement({ ...body, ...(type === 'clean_place' ? { creationRequestId } : {}) })
      creationRetry.current = null
      let confirmation = result.status === 'created' ? 'Signalement transmis et confirmé par le serveur.' : 'Signalement transmis.'
      if (photos.length > 0) {
        const upload = await uploadSignalementPhotos(result.item.id, photos)
        confirmation += upload.failed.length > 0
          ? ` ${upload.uploadedCount} photo(s) transmise(s), ${upload.failed.length} à reprendre.`
          : ` ${upload.uploadedCount} preuve(s) photo confirmée(s).`
        const failedPhotos = upload.failed.map(({ photo }) => photo)
        setPendingMediaRetry(upload.failed.length > 0 ? { signalementId: result.item.id, photos: failedPhotos } : null)
        setPhotos(failedPhotos)
      }
      setMessage(confirmation)
      setLabel(''); setNotes(''); setCategories([]); setObservedAt(''); setAreaCoordinates([]); setGeometryMode('point')
      setObservationsLoadState('loading'); setObservationsError(null); await refreshAsync()
    } catch (value) { if ((value as { status?: number }).status === 401) onSessionExpired(); else setError(value instanceof Error ? value.message : 'Le signalement n’a pas abouti.') }
    finally { setBusy(false) }
  }

  function submit(): void {
    void submitAsync().catch((value: unknown) => {
      setError(value instanceof Error ? value.message : 'Le signalement n’a pas abouti.')
    })
  }

  function toggleCategory(value: string) { setCategories((current) => current.includes(value) ? current.filter((item) => item !== value) : [...current, value]) }

  function makeCreationRequestId() {
    const randomUUID = globalThis.crypto?.randomUUID
    return typeof randomUUID === 'function' ? randomUUID.call(globalThis.crypto) : `signalement-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 18)}`
  }

  function handleMapPress(coordinate: { latitude: number; longitude: number }) {
    if (type !== 'clean_place') return
    if (geometryMode === 'point') {
      setLatitude(coordinate.latitude.toFixed(6)); setLongitude(coordinate.longitude.toFixed(6)); setMessage('Point observé sélectionné sur la carte.'); return
    }
    if (geometryMode === 'declared_area') setAreaCoordinates((current) => [...current, [Number(coordinate.latitude.toFixed(6)), Number(coordinate.longitude.toFixed(6))] as [number, number]].slice(0, 400))
  }

  const currentCoordinate = (() => { try { return mapCoordinate(Number(latitude), Number(longitude)) } catch { return null } })()
  const previewGeometry = buildPreviewGeometry(geometryMode, currentCoordinate, areaCoordinates)

  async function choosePhotosAsync() {
    try { setPhotos(await pickSignalementPhotos()); setError(null) }
    catch (value) { setError(value instanceof Error ? value.message : 'Les photos ne peuvent pas être sélectionnées.') }
  }

  function choosePhotos(): void {
    void choosePhotosAsync().catch((value: unknown) => {
      setError(value instanceof Error ? value.message : 'Les photos ne peuvent pas être sélectionnées.')
    })
  }

  async function showEvidenceAsync(signalementId: string) {
    try { const media = await loadSignalementMedia(signalementId); setEvidence((current) => ({ ...current, [signalementId]: media })) }
    catch (value) { if ((value as { status?: number }).status === 401) onSessionExpired(); else setError(value instanceof Error ? value.message : 'Les preuves photo sont indisponibles.') }
  }

  function showEvidence(signalementId: string): void {
    void showEvidenceAsync(signalementId).catch((value: unknown) => {
      setError(value instanceof Error ? value.message : 'Les preuves photo sont indisponibles.')
    })
  }

  return <View style={styles.root}>
    <Text style={styles.eyebrow}>TERRAIN</Text><Text style={styles.title}>Signaler un déchet</Text>
    <Text style={styles.body}>Le serveur fixe le statut et la modération après l’envoi.</Text>
    {error ? <Text style={styles.error} accessibilityRole="alert">{error}</Text> : null}{message ? <Text style={styles.success}>{message}</Text> : null}
    <View style={styles.card}><Text style={styles.cardTitle}>Nouvelle observation</Text><View style={styles.segment}><TouchableOpacity onPress={() => setType('spot')} accessibilityRole="radio" accessibilityState={{ checked: type === 'spot' }} style={[styles.segmentButton, type === 'spot' && styles.segmentSelected]}><Text style={styles.segmentLabel}>Déchet à traiter</Text></TouchableOpacity><TouchableOpacity onPress={() => setType('clean_place')} accessibilityRole="radio" accessibilityState={{ checked: type === 'clean_place' }} style={[styles.segmentButton, type === 'clean_place' && styles.segmentSelected]}><Text style={styles.segmentLabel}>Lieu propre</Text></TouchableOpacity></View><MobileFormField label="Lieu ou repère" value={label} onChangeText={setLabel} placeholder="Rue, parc, repère" />{type === 'spot' || geometryMode === 'point' ? <View style={styles.row}><MobileFormField label="Latitude" value={latitude} onChangeText={setLatitude} keyboardType="numeric" placeholder="48.8566" /><MobileFormField label="Longitude" value={longitude} onChangeText={setLongitude} keyboardType="numeric" placeholder="2.3522" /></View> : null}{type === 'clean_place' ? <CleanPlaceFields observedAt={observedAt} setObservedAt={setObservedAt} geometryMode={geometryMode} setGeometryMode={setGeometryMode} areaCoordinates={areaCoordinates} setAreaCoordinates={setAreaCoordinates} previewGeometry={previewGeometry} handleMapPress={handleMapPress} /> : null}<TouchableOpacity style={styles.outlineButton} onPress={() => void getCurrentPosition()} accessibilityRole="button"><Ionicons name="locate-outline" size={18} color="#a7f3d0" /><Text style={styles.secondaryLabel}>Utiliser ma position actuelle</Text></TouchableOpacity>{type === 'spot' ? <><Text style={styles.label}>Catégories observées</Text><View style={styles.chips}>{CATEGORY_OPTIONS.map(([value, display]) => <TouchableOpacity key={value} onPress={() => toggleCategory(value)} accessibilityRole="checkbox" accessibilityState={{ checked: categories.includes(value) }} style={[styles.chip, categories.includes(value) && styles.chipSelected]}><Text style={styles.chipLabel}>{display}</Text></TouchableOpacity>)}</View></> : null}<MobileFormField label="Observations" value={notes} onChangeText={setNotes} placeholder="Précisions utiles, sans donnée personnelle" multiline /><TouchableOpacity style={styles.outlineButton} onPress={() => void choosePhotos()} accessibilityRole="button"><Ionicons name="camera-outline" size={18} color="#a7f3d0" /><Text style={styles.secondaryLabel}>{photos.length > 0 ? `${photos.length} photo(s) sélectionnée(s)` : 'Ajouter des preuves photo (facultatif)'}</Text></TouchableOpacity><Text style={styles.helper}>Les photos sont compressées et transmises séparément. En cas de succès partiel, vous pouvez reprendre sans recréer le signalement.</Text><TouchableOpacity style={styles.primaryButton} disabled={busy} onPress={() => void submit()} accessibilityRole="button" accessibilityState={{ disabled: busy }}><Text style={styles.primaryLabel}>{busy ? 'Transmission...' : pendingMediaRetry ? 'Reprendre les preuves photo' : 'Transmettre le signalement'}</Text></TouchableOpacity></View>
    <View style={styles.card}><View style={styles.listHeader}><Text style={styles.listHeaderTitle}>Mes observations</Text><TouchableOpacity onPress={() => void refresh()} accessibilityRole="button" accessibilityLabel="Actualiser mes observations" style={styles.refreshButton}><Ionicons name="refresh-outline" size={20} color="#a7f3d0" /></TouchableOpacity></View>{observationsLoadState === 'loading' ? <ActivityIndicator color="#34d399" /> : observationsLoadState === 'error' ? <>{observationsError ? <Text style={styles.error} accessibilityRole="alert">{observationsError}</Text> : null}{items.map((item) => <ObservationItem key={item.id} item={item} evidence={evidence} onShowEvidence={showEvidence} />)}</> : observationsLoadState === 'success' && items.length === 0 ? <Text style={styles.helper}>Aucune observation transmise depuis ce compte.</Text> : items.map((item) => <ObservationItem key={item.id} item={item} evidence={evidence} onShowEvidence={showEvidence} />)}</View>
  </View>
}

function CleanPlaceFields(props: {
  observedAt: string; setObservedAt: (value: string) => void; geometryMode: GeometryMode;
  setGeometryMode: (value: GeometryMode) => void; areaCoordinates: Array<[number, number]>;
  setAreaCoordinates: React.Dispatch<React.SetStateAction<Array<[number, number]>>>;
  previewGeometry: PreviewGeometry | null; handleMapPress: (coordinate: { latitude: number; longitude: number }) => void;
}) {
  const helper = props.geometryMode === 'point' ? 'Touchez la carte pour choisir le point observé.'
    : props.geometryMode === 'declared_area' ? 'Touchez au moins trois sommets pour déclarer un contour ; cette zone ne prouve pas une observation exhaustive.'
      : 'Le serveur cherchera un contour associé au libellé. Une emprise de parc ne prouve pas que toute sa surface est propre.'
  return <>
    <MobileFormField label="Date observée (facultative, AAAA-MM-JJ)" value={props.observedAt} onChangeText={props.setObservedAt} placeholder="2026-12-27" />
    <View style={styles.segment}>
      {(['point', 'declared_area', 'reference_area'] as const).map((mode) => <TouchableOpacity key={mode} onPress={() => props.setGeometryMode(mode)} accessibilityRole="radio" accessibilityState={{ checked: props.geometryMode === mode }} style={[styles.segmentButton, props.geometryMode === mode && styles.segmentSelected]}>
        <Text style={styles.segmentLabel}>{mode === 'point' ? 'Point observé' : mode === 'declared_area' ? 'Zone déclarée' : 'Emprise de référence'}</Text>
      </TouchableOpacity>)}
    </View>
    <Text style={styles.helper}>{helper}</Text>
    {props.geometryMode === 'declared_area' ? <TouchableOpacity style={styles.outlineButton} onPress={() => props.setAreaCoordinates([])} accessibilityRole="button"><Text style={styles.secondaryLabel}>Effacer le contour ({props.areaCoordinates.length} points)</Text></TouchableOpacity> : null}
    <GeometryPreviewMap geometry={props.previewGeometry} label={props.geometryMode === 'declared_area' ? 'Sélection du contour de zone' : 'Sélection du point ou aperçu cartographique'} onMapPress={props.handleMapPress} />
  </>
}

function ObservationItem({ item, evidence, onShowEvidence }: { item: Awaited<ReturnType<typeof loadMyMobileSignalements>>['items'][number]; evidence: Record<string, MobileMediaItem[]>; onShowEvidence: (signalementId: string) => void }) {
  let geometry: PreviewGeometry | null = null
  try {
    if (item.geometryKind && item.geometryGeoJson) geometry = decodePublicGeometry({ kind: item.geometryKind, geojson: item.geometryGeoJson })
  } catch { geometry = null }
  return <View style={styles.item}><View style={styles.itemCopy}><Text style={styles.itemTitle}>{item.label}</Text><Text style={styles.itemMeta}>{item.type === 'spot' ? 'Déchet' : 'Lieu propre'} · Date observée {item.observedAt ?? 'inconnue'} · Créée {new Date(item.createdAt).toLocaleDateString('fr-FR')}</Text>{item.geometrySource ? <Text style={styles.itemMeta}>{item.geometrySource === 'reference' ? 'Emprise géographique de référence' : item.geometryKind === 'point' ? 'Point observé' : 'Zone déclarée'}</Text> : null}{geometry ? <GeometryPreviewMap geometry={geometry} label="Géométrie enregistrée" /> : null}{evidence[item.id] !== undefined ? <>{evidence[item.id].length === 0 ? <Text style={styles.itemMeta}>Aucune preuve photo accessible.</Text> : <View style={styles.evidenceGrid}>{evidence[item.id].map((media) => <Image key={media.id} source={{ uri: media.signedUrl }} style={styles.evidenceImage} accessibilityLabel={`Preuve photo ${media.originalName}`} />)}</View>}</> : null}<TouchableOpacity onPress={() => onShowEvidence(item.id)} accessibilityRole="button" style={styles.evidenceButton}><Text style={styles.evidenceLink}>Voir les preuves photo</Text></TouchableOpacity></View><Text style={styles.status}>{item.status}</Text></View>
}


const styles = StyleSheet.create({ root: { paddingBottom: 16 }, eyebrow: { color: '#34d399', fontSize: 10, fontWeight: '900', letterSpacing: 2, marginBottom: 8 }, title: { color: '#f8fafc', fontSize: 30, fontWeight: '900', marginBottom: 12 }, body: { color: '#cbd5e1', fontSize: 14, lineHeight: 21, marginBottom: 16 }, card: { backgroundColor: '#0f172a', borderColor: '#1e293b', borderRadius: 18, borderWidth: 1, padding: 16, marginBottom: 14 }, cardTitle: { color: '#e2e8f0', fontSize: 17, fontWeight: '900', marginBottom: 14 }, segment: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 14 }, segmentButton: { flex: 1, alignItems: 'center', borderColor: '#334155', borderRadius: 10, borderWidth: 1, justifyContent: 'center', minHeight: 44, minWidth: '46%', padding: 11 }, segmentSelected: { backgroundColor: '#064e3b', borderColor: '#34d399' }, segmentLabel: { color: '#d1fae5', flexShrink: 1, fontSize: 13, fontWeight: '800', textAlign: 'center' }, field: { flex: 1, marginBottom: 12, minWidth: '46%' }, label: { color: '#a7f3d0', fontSize: 13, lineHeight: 18, fontWeight: '800', marginBottom: 6 }, input: { backgroundColor: '#020617', borderColor: '#334155', borderRadius: 10, borderWidth: 1, color: '#f8fafc', minHeight: 44, paddingHorizontal: 12, paddingVertical: 10 }, multiline: { minHeight: 76, textAlignVertical: 'top' }, row: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 }, outlineButton: { alignItems: 'center', borderColor: '#475569', borderRadius: 10, borderWidth: 1, flexDirection: 'row', gap: 8, justifyContent: 'center', marginBottom: 12, minHeight: 44, padding: 12 }, secondaryLabel: { color: '#a7f3d0', flexShrink: 1, fontSize: 13, fontWeight: '800', textAlign: 'center' }, chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginBottom: 12 }, chip: { borderColor: '#475569', borderRadius: 10, borderWidth: 1, minHeight: 44, justifyContent: 'center', paddingHorizontal: 10, paddingVertical: 8 }, chipSelected: { backgroundColor: '#064e3b', borderColor: '#34d399' }, chipLabel: { color: '#d1fae5', fontSize: 13, fontWeight: '700', textAlign: 'center' }, helper: { color: '#94a3b8', fontSize: 12, lineHeight: 18, marginBottom: 12 }, primaryButton: { alignItems: 'center', backgroundColor: '#34d399', borderRadius: 12, minHeight: 48, padding: 14 }, primaryLabel: { color: '#022c22', flexShrink: 1, fontSize: 13, fontWeight: '900', textAlign: 'center' }, error: { backgroundColor: '#451a1a', borderRadius: 10, color: '#fecaca', fontSize: 12, lineHeight: 18, marginBottom: 12, padding: 12 }, success: { backgroundColor: '#064e3b', borderRadius: 10, color: '#d1fae5', fontSize: 12, lineHeight: 18, marginBottom: 12, padding: 12 }, listHeader: { alignItems: 'center', flexDirection: 'row', gap: 8, justifyContent: 'space-between' }, listHeaderTitle: { color: '#e2e8f0', flex: 1, fontSize: 17, fontWeight: '900' }, refreshButton: { alignItems: 'center', flexShrink: 0, justifyContent: 'center', marginLeft: 8, minHeight: 44, minWidth: 44 }, item: { alignItems: 'flex-start', borderTopColor: '#1e293b', borderTopWidth: 1, flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 12 }, itemCopy: { flex: 1, minWidth: 0, paddingRight: 8 }, itemTitle: { color: '#f8fafc', fontSize: 13, fontWeight: '800' }, itemMeta: { color: '#94a3b8', fontSize: 12, lineHeight: 18, marginTop: 4 }, evidenceGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 }, evidenceImage: { borderRadius: 8, height: 88, width: 88 }, evidenceButton: { alignSelf: 'flex-start', justifyContent: 'center', minHeight: 44 }, evidenceLink: { color: '#a7f3d0', fontSize: 13, fontWeight: '800', marginTop: 6 }, status: { color: '#a7f3d0', flexShrink: 1, fontSize: 12, lineHeight: 18, fontWeight: '900', maxWidth: 100, textAlign: 'right', textTransform: 'uppercase' },
})
