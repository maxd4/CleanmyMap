export const PLANNED_CAPABILITIES = [
  {
    id: 'post-action-summary',
    title: 'Bilan après action',
    subtitle: 'Relire une action une fois terminée',
    description: 'Un bilan mobile pourra réunir les éléments confirmés après action sans recalculer localement les indicateurs produits par le serveur.',
  },
  {
    id: 'action-management',
    title: 'Gestion avancée des actions',
    subtitle: 'Piloter les étapes et les participants',
    description: 'Les outils de gestion avancée attendent des contrats web stabilisés pour rester cohérents avec les droits et le cycle de vie des actions.',
  },
  {
    id: 'notifications',
    title: 'Notifications push',
    subtitle: 'Recevoir des alertes hors de l’application',
    description: 'La boîte de réception native ne fournit pas de push. Leur activation attend le consentement, le cycle de vie des jetons appareil et une validation Android/iOS.',
  },
  {
    id: 'discussions',
    title: 'Discussions avancées',
    subtitle: 'Pièces jointes, sondages et espaces spécialisés',
    description: 'Les discussions textuelles natives sont distinctes des sondages, médias et espaces événementiels privés. Ces extensions restent à recevoir.'
  },
  {
    id: 'route-planning',
    title: "Préparation d'itinéraires",
    subtitle: 'Préparer un parcours avant le terrain',
    description: 'Une préparation d’itinéraire pourra accompagner les missions lorsque les contrats de carte, de GPS et de partage seront définis.',
  },
  {
    id: 'impacts-reports',
    title: 'Impacts et rapports',
    subtitle: 'Comprendre les résultats de ses actions',
    description: 'Les impacts et rapports mobiles attendent des projections et des contrats web stabilisés avant toute adaptation native.',
  },
] as const

export type PlannedCapabilityId = (typeof PLANNED_CAPABILITIES)[number]['id']

export type PlannedCapability = (typeof PLANNED_CAPABILITIES)[number]

export function getPlannedCapability(id: PlannedCapabilityId): PlannedCapability {
  return PLANNED_CAPABILITIES.find((capability) => capability.id === id) ?? PLANNED_CAPABILITIES[0]
}
