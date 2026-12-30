import { MobileFormField } from '../../shared/ui/mobile-form-field'

export const ACTION_COUNTRY_FIELD_LABEL = 'Pays du lieu (code ISO à deux lettres)'

export function ActionCountryField({ countryCode, onChange }: { countryCode: string; onChange: (value: string) => void }) {
  return <MobileFormField
    label={ACTION_COUNTRY_FIELD_LABEL}
    value={countryCode}
    onChangeText={(value) => onChange(value.toUpperCase())}
    placeholder="Laisser vide si inconnu, ex. FR, BE, CH, CA, SN"
  />
}

export function actionCountryPreparationData(countryCode: string): { actionCountryCode?: string } {
  const normalized = countryCode.trim().toUpperCase()
  return normalized ? { actionCountryCode: normalized } : {}
}
