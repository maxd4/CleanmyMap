import React from 'react'
import { Text, View } from 'react-native'
import { discoveryStyles as styles } from '../discovery/discovery-ui'
import type { MobileAccountPayload } from './mobile-account-service'
import { progressionView, recentMissionMonths } from './progression-view'

function number(value: number | null, unit = '') { return value === null ? 'Non disponible' : value.toLocaleString('fr-FR', { maximumFractionDigits: 1 }) + unit }
function Meter({ label, value }: { label: string; value: number | null }) {
  return <View style={styles.root}>
    <Text style={styles.text}>{label} : {number(value, ' %')}</Text>
    {value !== null ? <View accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: value }} style={{ height: 8, borderRadius: 4, backgroundColor: '#334155' }}>
      <View style={{ height: 8, borderRadius: 4, backgroundColor: '#34d399', width: `${value}%` }} />
    </View> : null}
  </View>
}
export function ProgressionScreen({ account }: { account: MobileAccountPayload }) {
  const p = progressionView(account)
  const months = recentMissionMonths(account.missions)
  const max = Math.max(1, ...months.map(month => month.distanceM))
  return <View style={styles.card}>
    <Text accessibilityRole="header" style={styles.title}>Progression et données disponibles</Text>
    <Text style={styles.text}>Actions validées : {number(p.validated)}</Text>
    <Text style={styles.text}>Contributions vérifiées : {number(p.verified)}</Text>
    <Text style={styles.text}>Diversité des contributions : {number(p.diversity)}</Text>
    <Text style={styles.text}>Événements collectifs : {number(p.collective)}</Text>
    <Meter label="Taux de validation des actions" value={p.validationRatio === null || p.total === 0 ? null : p.validationRatio * 100} />
    <Meter label="Couverture des masses sur actions validées" value={p.validated === 0 ? null : p.coverage} />
    <Text style={styles.text}>Masse renseignée sur les actions validées : {number(p.mass, ' kg')}</Text>
    <Text style={styles.text}>Masse mesurée : {p.measuredActions ? number(p.measured, ' kg') : 'Aucune mesure classée'}</Text>
    <Text style={styles.text}>Masse estimée visuellement : {p.estimatedActions ? number(p.estimated, ' kg') : 'Aucune estimation classée'}</Text>
    <Text style={styles.helper}>Actions avec masse connue : {number(p.known)}; méthode non classée : {number(p.unclassifiedActions)}. Une absence de valeur reste distincte d'un zéro.</Text>
    <Text style={styles.title}>Distances GPS par mois</Text>
    <Text style={styles.helper}>Mois UTC, jusqu’aux six mois présents dans les 30 dernières missions reçues. Historique incomplet ; pas de cumul annuel ni d’impact déduit.</Text>
    {months.length ? months.map(month => <View key={month.month} style={styles.root}>
      <Text style={styles.text}>{month.month} : {number(month.known ? month.distanceM / 1000 : null, ' km')}</Text>
      {month.known ? <View style={{ height: 8, borderRadius: 4, backgroundColor: '#334155' }}>
        <View style={{ height: 8, borderRadius: 4, backgroundColor: '#38bdf8', width: `${month.distanceM / max * 100}%` }} />
      </View> : null}
      <Text style={styles.helper}>{month.known}/{month.count} mission(s) terminée(s) avec distance connue</Text>
    </View>) : <Text style={styles.helper}>Aucune mission terminée datée dans la projection reçue.</Text>}
  </View>
}
