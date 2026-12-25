import { useEffect, useState } from 'react'
import { Text, TouchableOpacity, View } from 'react-native'
import { loadMobileDemographicCategory, updateMobileDemographicCategory, type DemographicCategory } from './mobile-demographic-category-service'

const OPTIONS: ReadonlyArray<{ value: DemographicCategory; label: string }> = [
  { value: null, label: 'Non renseigné' },
  { value: 'child', label: 'Enfant' },
  { value: 'adult', label: 'Adulte' },
  { value: 'retired', label: 'Retraité' },
]

export function MobileDemographicCategorySetting() {
  const [category, setCategory] = useState<DemographicCategory>(null)
  const [state, setState] = useState<'loading' | 'ready' | 'saving' | 'error'>('loading')
  useEffect(() => {
    let active = true
    void loadMobileDemographicCategory().then((result) => {
      if (active) { setCategory(result.demographicCategory); setState('ready') }
    }).catch(() => { if (active) setState('error') })
    return () => { active = false }
  }, [])
  async function save(next: DemographicCategory) {
    const previous = category
    setCategory(next)
    setState('saving')
    try {
      const result = await updateMobileDemographicCategory(next)
      setCategory(result.demographicCategory)
      setState('ready')
    } catch {
      setCategory(previous)
      setState('error')
    }
  }
  return <View style={{ marginTop: 16, padding: 14, borderRadius: 16, borderWidth: 1, borderColor: '#bae6fd', backgroundColor: '#f0f9ff' }}>
    <Text style={{ fontWeight: '700', color: '#0f172a' }}>Catégorie démographique personnelle</Text>
    <Text style={{ marginTop: 5, color: '#334155', fontSize: 13 }}>Facultative et privée. Elle ne sera utilisée dans une action qu’avec votre autorisation de partage propre à cette action.</Text>
    <View accessibilityRole="radiogroup" accessibilityLabel="Catégorie démographique personnelle" style={{ marginTop: 10, gap: 8 }}>
      {OPTIONS.map((option) => <TouchableOpacity key={option.value ?? 'unset'} onPress={() => { void /* fire-and-forget -- save owns pending, success and error state. */ save(option.value) }} disabled={state === 'loading' || state === 'saving'} accessibilityRole="radio" accessibilityState={{ checked: category === option.value, disabled: state === 'loading' || state === 'saving' }} style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 10, borderWidth: 1, borderColor: category === option.value ? '#0284c7' : '#cbd5e1', borderRadius: 10, backgroundColor: '#fff' }}><Text style={{ color: '#0f172a' }}>{category === option.value ? '◉' : '○'} {option.label}</Text></TouchableOpacity>)}
    </View>
    <Text accessibilityRole={state === 'error' ? 'alert' : 'text'} style={{ marginTop: 8, color: state === 'error' ? '#9a3412' : '#475569', fontSize: 12 }}>{state === 'loading' ? 'Chargement…' : state === 'saving' ? 'Enregistrement…' : state === 'error' ? 'Enregistrement impossible. Réessayez.' : category ? 'Choix enregistré. Vous pouvez le retirer à tout moment.' : 'Aucune catégorie enregistrée.'}</Text>
  </View>
}
