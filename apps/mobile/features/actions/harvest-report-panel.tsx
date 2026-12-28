import React, { useEffect, useRef, useState } from 'react'
import { Text, TextInput, TouchableOpacity, View } from 'react-native'
import {
  MOBILE_HARVEST_MATERIALS,
  MOBILE_WASTE_MEASUREMENT_METHODS,
  loadMobileHarvest,
  saveMobileHarvest,
  type MobileCollectionDeclaration,
  type MobileHarvestProjection,
  type MobileWasteMeasurementMethod,
} from './mobile-harvest-service'

type Mode = 'simple' | 'detailed'
type Inputs = {
  total: string
  method: string
  mode: Mode
  masses: Record<string, string>
  participants: string
  duration: string
  collectors: string
}
const SIMPLE = [['recyclablesKg', 'Recyclables'], ['glassKg', 'Verre'], ['householdWasteKg', 'Déchets ménagers']] as const
const UNKNOWN_ROUTING = { status: 'unknown', destination: 'unknown', destinationName: null, treatment: 'unknown', verificationReference: null }

function value(value: unknown): string { return typeof value === 'number' ? String(value) : '' }
function parseMass(value: string, label: string): number {
  if (!value.trim()) throw new Error(`${label} : renseignez une valeur ou indiquez 0 si aucune masse n’a été mesurée.`)
  const parsed = Number(value.replace(',', '.'))
  if (!Number.isFinite(parsed) || parsed < 0) throw new Error(`${label} : masse invalide.`)
  return parsed
}
function parseCount(value: string, label: string, allowEmpty = false): number | null {
  if (!value.trim() && allowEmpty) return null
  if (!/^\d+$/.test(value.trim())) throw new Error(`${label} : nombre entier invalide.`)
  const parsed = Number(value)
  if (parsed < 0 || parsed > 500) throw new Error(`${label} : valeur hors limite.`)
  return parsed
}
function parseMethod(value: string): MobileWasteMeasurementMethod {
  if (MOBILE_WASTE_MEASUREMENT_METHODS.some(([method]) => method === value)) return value as MobileWasteMeasurementMethod
  throw new Error('Choisissez une méthode de mesure.')
}

function initialInputs(projection: MobileHarvestProjection): Inputs {
  const existing = projection.wasteBreakdown
  const declaration = existing?.collectionDeclaration as MobileCollectionDeclaration | undefined
  const masses: Record<string, string> = {}
  if (declaration?.mode === 'detailed') {
    for (const [key] of MOBILE_HARVEST_MATERIALS) masses[key] = value(declaration.detailedKg[key])
    masses.remainderKg = value(declaration.remainderKg)
    masses.specialKg = value(declaration.specialKg)
  } else {
    for (const [key] of SIMPLE) masses[key] = value(declaration?.simpleKg?.[key] ?? existing?.[key])
    masses.specialKg = value(declaration?.specialKg)
  }
  return { total: value(projection.wasteKg), method: projection.wasteMeasurementMethod ?? '', mode: declaration?.mode ?? 'simple', masses,
    participants: value(projection.volunteersCount), duration: value(projection.durationMinutes), collectors: value(projection.collectorsCount) }
}

function buildDeclaration(inputs: Inputs, projection: MobileHarvestProjection): { declaration: MobileCollectionDeclaration; breakdown: Record<string, unknown> } {
  const existing = projection.wasteBreakdown ?? {}
  const declaration = existing.collectionDeclaration as MobileCollectionDeclaration | undefined
  const simpleKg = {
    recyclablesKg: inputs.mode === 'simple' ? parseMass(inputs.masses.recyclablesKg ?? '', 'Recyclables') : null,
    glassKg: inputs.mode === 'simple' ? parseMass(inputs.masses.glassKg ?? '', 'Verre') : null,
    householdWasteKg: inputs.mode === 'simple' ? parseMass(inputs.masses.householdWasteKg ?? '', 'Déchets ménagers') : null,
  }
  const detailedKg: Record<string, number | null> = {}
  if (inputs.mode === 'detailed') for (const [key, label] of MOBILE_HARVEST_MATERIALS) detailedKg[key] = parseMass(inputs.masses[key] ?? '', label)
  const remainderKg = inputs.mode === 'detailed' ? parseMass(inputs.masses.remainderKg ?? '', 'Reste non ventilé') : null
  const specialKg = inputs.masses.specialKg?.trim() ? parseMass(inputs.masses.specialKg, 'Masse spéciale') : null
  const result: MobileCollectionDeclaration = { version: 1, mode: inputs.mode, simpleKg, detailedKg, remainderKg, specialKg,
    wasteRouting: declaration?.wasteRouting ?? UNKNOWN_ROUTING, buttsRouting: declaration?.buttsRouting ?? UNKNOWN_ROUTING }
  return { declaration: result, breakdown: { ...existing, collectionDeclaration: result } }
}

function Field({ label, value: current, onChange, disabled = false }: { label: string; value: string; onChange: (value: string) => void; disabled?: boolean }) {
  return <View style={{ gap: 4 }}><Text>{label}</Text><TextInput accessibilityLabel={label} keyboardType="decimal-pad" editable={!disabled} value={current} onChangeText={onChange} style={{ borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 8, padding: 8 }} /></View>
}

export function HarvestReportPanel({ actionId }: { actionId: string }) {
  const [projection, setProjection] = useState<MobileHarvestProjection | null>(null)
  const [inputs, setInputs] = useState<Inputs | null>(null)
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const requestId = useRef(0)
  useEffect(() => () => { requestId.current += 1 }, [actionId])

  async function reload() {
    const request = ++requestId.current
    setBusy(true); setError(null)
    try {
      const current = await loadMobileHarvest(actionId)
      if (requestId.current !== request) return
      setProjection(current); setInputs(initialInputs(current)); setOpen(true)
    } catch (reason) {
      if (requestId.current === request) setError(reason instanceof Error ? reason.message : 'Bilan indisponible.')
    } finally { if (requestId.current === request) setBusy(false) }
  }

  async function save(finalize: boolean) {
    if (!projection || !inputs) return
    const request = ++requestId.current
    setBusy(true); setError(null); setMessage(null)
    try {
      const total = parseMass(inputs.total, 'Masse totale')
      const { breakdown } = buildDeclaration(inputs, projection)
      const patch = {
        actionPhase: finalize ? 'post_action_complete' as const : 'post_action_draft' as const,
        wasteKg: total,
        wasteMeasurementMethod: parseMethod(inputs.method),
        wasteBreakdown: breakdown,
        ...(finalize ? {
          volunteersCount: parseCount(inputs.participants, 'Participants') as number,
          durationMinutes: parseCount(inputs.duration, 'Durée') as number,
          collectorsCount: parseCount(inputs.collectors, 'Ramasseurs', true),
          collectorsCountProvenance: inputs.collectors.trim() ? 'user_confirmed' as const : 'user_unknown' as const,
        } : {}),
      }
      const saved = await saveMobileHarvest(actionId, projection, patch)
      if (requestId.current !== request) return
      setProjection(saved); setInputs(initialInputs(saved)); setMessage(finalize ? 'Bilan finalisé par le serveur.' : 'Brouillon du bilan enregistré.')
    } catch (reason) {
      if (requestId.current === request) setError(reason instanceof Error ? reason.message : 'Le bilan n’a pas été enregistré.')
    } finally { if (requestId.current === request) setBusy(false) }
  }

  function runRequest(action: () => Promise<void>) {
    action().catch((reason: unknown) => setError(reason instanceof Error ? reason.message : 'Le bilan n’a pas été enregistré.'))
  }

  const update = (key: keyof Inputs, next: string | Mode) => setInputs((current) => current ? { ...current, [key]: next } : current)
  const changeMass = (key: string, next: string) => setInputs((current) => current ? { ...current, masses: { ...current.masses, [key]: next } } : current)
  return <View style={{ gap: 8, paddingVertical: 8 }}>
    {!open ? <TouchableOpacity accessibilityRole="button" accessibilityState={{ disabled: busy }} disabled={busy} onPress={() => runRequest(reload)}><Text>{busy ? 'Chargement…' : 'Ouvrir le bilan quantitatif'}</Text></TouchableOpacity> : null}
    {open && inputs ? <>
      <Text accessibilityRole="header">Bilan quantitatif</Text>
      <Text>Les masses inconnues restent à renseigner; seul un zéro saisi vaut zéro. Les mégots, photos et tracé existants sont conservés par le serveur.</Text>
      <Field label="Masse totale collectée (kg)" value={inputs.total} disabled={busy} onChange={(next) => update('total', next)} />
      <Text>Méthode de mesure</Text>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {MOBILE_WASTE_MEASUREMENT_METHODS.map(([method, label]) => <TouchableOpacity key={method} accessibilityRole="button" accessibilityState={{ selected: inputs.method === method, disabled: busy }} disabled={busy} onPress={() => update('method', method)}><Text>{label}</Text></TouchableOpacity>)}
      </View>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {(['simple', 'detailed'] as const).map((mode) => <TouchableOpacity key={mode} accessibilityRole="button" accessibilityState={{ selected: inputs.mode === mode, disabled: busy }} disabled={busy} onPress={() => update('mode', mode)}><Text>{mode === 'simple' ? 'Ventilation simple' : 'Ventilation détaillée'}</Text></TouchableOpacity>)}
      </View>
      {(inputs.mode === 'simple' ? SIMPLE : MOBILE_HARVEST_MATERIALS).map(([key, label]) => <Field key={key} label={`${label} (kg)`} value={inputs.masses[key] ?? ''} disabled={busy} onChange={(next) => changeMass(key, next)} />)}
      {inputs.mode === 'detailed' ? <Field label="Reste non ventilé (kg)" value={inputs.masses.remainderKg ?? ''} disabled={busy} onChange={(next) => changeMass('remainderKg', next)} /> : null}
      <Field label="Masse spéciale (kg, facultatif)" value={inputs.masses.specialKg ?? ''} disabled={busy} onChange={(next) => changeMass('specialKg', next)} />
      <TouchableOpacity accessibilityRole="button" accessibilityState={{ disabled: busy }} disabled={busy} onPress={() => runRequest(() => save(false))}><Text>Enregistrer le brouillon</Text></TouchableOpacity>
      <Text>La finalisation des mesures reste une mutation distincte; la publication et l’impact peuvent suivre leurs workflows actuels.</Text>
      <Field label="Participants présents" value={inputs.participants} disabled={busy} onChange={(next) => update('participants', next)} />
      <Field label="Durée réelle (minutes)" value={inputs.duration} disabled={busy} onChange={(next) => update('duration', next)} />
      <Field label="Ramasseurs (vide si inconnu)" value={inputs.collectors} disabled={busy} onChange={(next) => update('collectors', next)} />
      <TouchableOpacity accessibilityRole="button" accessibilityState={{ disabled: busy || (!projection?.finalizationEligible && projection?.actionPhase !== 'post_action_complete') }} disabled={busy || (!projection?.finalizationEligible && projection?.actionPhase !== 'post_action_complete')} onPress={() => runRequest(() => save(true))}><Text>{busy ? 'Enregistrement…' : 'Finaliser le bilan'}</Text></TouchableOpacity>
      <TouchableOpacity accessibilityRole="button" accessibilityState={{ disabled: busy }} disabled={busy} onPress={() => setOpen(false)}><Text>Fermer</Text></TouchableOpacity>
    </> : null}
    {message ? <Text accessibilityLiveRegion="polite">{message}</Text> : null}
    {error ? <Text accessibilityRole="alert">{error}</Text> : null}
  </View>
}
