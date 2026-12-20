# Référentiel métier global des déchets

## Décision

Le référentiel canonique est `apps/web/src/lib/waste/`. Il décrit les déchets
indépendamment de la surface qui les collecte, les signale, les cartographie ou
les explique. Le slug est l'identifiant métier stable ; les libellés, exemples
et consignes sont des contenus localisés.

Le référentiel couvre actuellement :

`cigarette_butt`, `nicotine_pouch`, `plastic`, `glass`, `broken_glass`, `metal`,
`mixed_residual`, `bulky_furniture`, `wood`, `electrical_equipment`, `battery`,
`medicine`, `sharps`, `rubber`, `textile`, `paper_cardboard`, `ceramic`,
`sanitary_medical` et `other`.

Chaque définition porte la famille, les labels FR/EN, des exemples, le niveau
de danger (`hazardLevel`), la politique de prise en charge (`pickupPolicy`), la
filière indicative (`disposalRoute`), les EPI, les consignes terrain, les
interdictions et les tags pédagogiques. Les consignes locales et les règles de
la collectivité restent prioritaires sur la route indicative.

## Périmètre et compatibilité

L'audit a trouvé plusieurs vocabulaires historiques :

| Surface | Vocabulaire observé | Décision |
| --- | --- | --- |
| `ActionWasteBreakdown` | `megotsKg`, `plastiqueKg`, `verreKg`, `metalKg`, `mixteKg` | Contrat de stockage conservé ; adaptateur vers les slugs canoniques |
| `recycling/breakdown.ts` | lignes `megots`, `plastique`, `verre`, `metal`, `mixte` | Sortie publique conservée ; calcul interne relié au référentiel |
| `QuickSignalementForm` | IDs historiques `megots`, `plastique`, `encombrant`, `mixte` | IDs de payload conservés ; labels issus du référentiel |
| formulaires d'action et admin | champs historiques `waste*Kg` et conditions de mégots | Pas de migration fonctionnelle dans ce lot |
| communauté | types attendus historiques (`megots`, `plastique`, `verre`, `metal`, `mixte`) | Valeurs de transport conservées ; labels reliés au référentiel |
| assistant recyclage | reconnaissance et réponses sensibles via `findWasteCategorySlug` et `getWastePedagogicalProjection` ; compléments sans catégorie conservés localement | projection canonique avant les fallbacks complémentaires |
| Learning / quiz / bonnes pratiques | sécurité terrain et exemples pédagogiques | les règles de catégorie sont dérivées ou validées contre `lib/waste` ; les contenus génériques ou sans catégorie distincte restent pédagogiques |
| `trash_spotter_spots` | table de signalements `spot` / `clean_place` | Provenance de données, jamais taxonomie de déchets |

Les anciens slugs ne doivent pas être supprimés tant que les payloads et les
données existantes les utilisent. La table `trash_spotter_spots` n'est ni
renommée ni transformée par cette décision.

### Caractérisation facultative du bilan historique

Le contrat historique du bilan après action proposait une présentation compacte et spécifique composée
de neuf slugs (`plastic`, `rubber`, `textile`, `paper_cardboard`, `wood`,
`metal`, `glass`, `ceramic`, `sanitary_medical`). Elle est repliée par défaut
et persiste, dans `ActionWasteBreakdown.characterizationKg`, uniquement les
masses effectivement renseignées, à la résolution de 0,1 kg. Cette ventilation
partielle ne remplace ni `wasteKg` ni les résultats des mégots : elle peut rester
inférieure au total et n'est jamais additionnée une seconde fois.

`cigarette_butt` et `nicotine_pouch` ne sont pas proposés dans cette vue. Les
quatre champs historiques (`recyclablesKg`, `glassKg`, `householdWasteKg` et
`otherWasteKg`) restent lisibles et persistés pour la compatibilité ; aucune
conversion silencieuse ne les transforme en catégories détaillées. `sharps`
reste une catégorie `no_pickup` pour les seringues et aiguilles : observation,
sécurisation et signalement uniquement. Les précautions du catalogue pour le
verre cassé, les médicaments et les déchets sanitaires restent applicables.
La validation serveur signale une caractérisation supérieure au total lorsque
les intervalles de mesure ne sont plus compatibles.

## Offres documentées de filière mégots

Le contrat public code-first `lib/waste/cigarette-butt-offers.ts` référence
les identifiants de l'annuaire et de l'organisation publique existants.
Il sépare opérateur, rôle, destination annoncée, conditions d'admission,
modalités de remise, prix et preuve datée. Les prix non connus restent
`null`, un devis ne signifie pas gratuit et l'enlèvement REP gratuit
reste conditionnel au contrat de la collectivité. Les capacités annoncées
par un fabricant sont commerciales, sans conversion scientifique implicite.
Les sources consultées le 17 décembre 2026 sont des déclarations publiques,
pas des devis signés ni une preuve de traitement. Aucune adresse
professionnelle n'est considérée comme un dépôt autorisé.

Le contrat ne crée ni annuaire, ni partenariat, ni commande, ni stockage
de lots. Le choix de filière et son intégration aux interfaces restent
distincts. Les conditions de reprise des mégots au sol sont inconnues tant
qu'elles ne sont pas confirmées. Voir l'étude [Valorisation des mégots](../product/valorisation-megots.md).

## Persistance future

La capacité actuelle ne nécessite pas de table : le registre code-first est la
source de vérité runtime. Si une administration éditoriale ou une persistance
devient nécessaire, la table autorisée sera `public.waste_categories`, avec une
migration dédiée et un contrat de compatibilité explicite. Il ne faut pas
créer une table de taxonomie couplée à la source Trash Spotter.

## Gouvernance

- Un nouveau slug nécessite un cas métier distinct et un test de contrat.
- Un slug existant ne doit pas être réutilisé pour un autre déchet.
- Les anciens slugs sont traités dans `apps/web/src/lib/waste/legacy.ts`.
- Les données d'action ne sont pas refondues pour introduire les nouveaux slugs
  sans migration et plan de lecture rétrocompatible.
- `hazardLevel`, `pickupPolicy` et `prohibitions` servent d'abord à éviter une
  collecte dangereuse ; ils ne constituent pas une habilitation réglementaire.
- `getWastePedagogicalProjection` est la projection neutre pour les assistants,
  le Learning et les quiz ; elle expose les labels, exemples, danger, politique
  de ramassage, EPI, consignes, interdictions, filière et tags sans dépendance UI.
- Les consignes locales de collecte et les services habilités priment toujours.
- Les formulaires, la carte et les quiz peuvent afficher des vues adaptées,
  mais ne doivent pas créer une deuxième définition contradictoire d'une
  catégorie.

## Limites métier des catégories sensibles

### `medicine`

`medicine` désigne un médicament non utilisé, périmé ou un contenant qui porte
encore du médicament. La consigne de référence est le retour en pharmacie dans
le périmètre de Cyclamed. Une boîte, un blister, un flacon ou un autre emballage
totalement vide ne doit pas être envoyé automatiquement en pharmacie : sa
matière et la consigne locale de tri déterminent la suite. Le référentiel ne
choisit pas la filière locale à la place de la collectivité.

Référence interne : [Info-tri médicament Adelphe / Cyclamed](https://www.cyclamed.org/wp-content/uploads/2025/07/ADELPHE_CYCLAMED_FICHE-REFLEXE_INFO_TRI-MEDICAMENT.pdf), qui distingue les emballages vides des emballages contenant encore un médicament.

### `sharps`

`sharps` est réservé aux seringues et aiguilles à risque, notamment lorsqu'une
seringue ou une aiguille est trouvée sur le terrain. La politique reste
`no_pickup` : ne pas ramasser, sécuriser la zone et signaler au service local ou
habilité approprié. Les lames, cutters et objets coupants génériques ne sont
pas assimilés à cette catégorie ; ils nécessitent leur propre description et la
consigne locale appropriée, généralement via `other` lorsque le référentiel ne
permet pas une qualification plus précise.

DASTRI n'est pas une filière universelle pour tout objet trouvé : son périmètre
concerne les DASRI perforants produits par les patients en auto-traitement et
les utilisateurs d'autotests de diagnostic. La décision runtime ne déduit donc
pas automatiquement « DASTRI » d'un signalement de terrain.

Références internes : [DASTRI — qui sommes-nous ?](https://www.dastri.fr/qui-sommes-nous/) et [DASTRI — autres profils et limites d'agrément](https://www.dastri.fr/espace-dedie-autres-profils/).

## Déclaration de collecte version 1

L'owner `lib/waste/collection-declaration.ts` définit les masses simples,
les matières détaillées, le reliquat et leurs projections. La distinction
aluminium, acier et métal non caractérisé est conservée dans la déclaration.
Les projections historiques agrègent ces trois masses sous métal. Les mégots
restent une mesure indépendante. La liste s'inspire des pratiques de
caractérisation de terrain, notamment Surfrider et Retrace, sans revendiquer
une conformité OSPAR intégrale. Les consignes de sécurité du catalogue restent
applicables aux déchets sanitaires et particuliers.
La projection environnementale utilise uniquement le mode actif. Les recyclables
mixtes et le métal non caractérisé ne sont pas assimilés au plastique ou à
l’aluminium. Les matières spécifiques sont rapprochées du registre scientifique
avec une hypothèse explicite de compatibilité de filière. Les déchets résiduels
et particuliers ne reçoivent aucun crédit automatique de substitution. La
destination prévue, déclarée ou vérifiée reste distincte de l’incorporation.
Le prix privé des mégots ne fait pas partie du bilan public.
