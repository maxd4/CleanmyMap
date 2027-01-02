# Analyse des 665 signaux `SINGLE_USE_TRIVIAL_HELPER`

Statut : `AUDIT` (instantané du `2027-01-01`).
Source analysée : `artifacts/audits/over-fragmentation-calibrated.json` (après `OVER-FRAG-CALIBRATION-01`).
Outil de reproduction : `node scripts/audits/analyze-single-use-helpers.mjs --input=artifacts/audits/over-fragmentation-calibrated.json`.

Le relevé historique ci-dessous porte sur 665 signaux. Au contrôle du
`2027-01-02`, l'outil exécuté sur le fichier source actuellement versionné
retourne 552 signaux (`402` à une instruction, `95` à deux et `55` à trois).
Le snapshot exact utilisé pour produire les 665 lignes n'est pas conservé ici;
les tableaux et exemples ci-dessous décrivent donc cet instantané historique
et ne sont pas reproductibles à partir du fichier source courant.

Dans l'instantané historique, les 665 signaux avaient une complexité cognitive
de `0` et `consumerCount === 1` (dans le même fichier).

## 1. Répartition quantitative

| Dimension | Détail | Nombre | Part |
|---|---|---:|---:|
| Nombre d'instructions | `1` instruction | 491 | 73,8 % |
| | `2` instructions | 116 | 17,4 % |
| | `3` instructions | 58 | 8,7 % |
| Localisation | `apps/web/src/lib` | 405 | 60,9 % |
| | `apps/web/src/components` | 222 | 33,4 % |
| | `apps/web/src/app` | 12 | 1,8 % |
| | `apps/mobile` | 26 | 3,9 % |

### Familles identifiées (sur les 665 signaux)

| Famille | Nombre | Qualification |
|---|---:|---|
| Composants React / fonctions `render*` en `.tsx` | 84 | **Faux positif** (à exclure) |
| Construction / mapping / sérialisation (`build*`, `create*`, `make*`, `map*`, `to*`, `serialize*`) | 177 | Majoritairement légitimes (typage/lisibilité), à trier au cas par cas |
| Lecture / agrégation (`get*`, `read*`, `load*`, `fetch*`, `count*`, `filter*`) | 71 | Majoritairement légitimes ou petits alias 1-ligne |
| Actions / événements (`handle*`, `set*`, `update*`, `commit*`, `reset*`) | 64 | Souvent handlers locaux ou délégations directes |
| Parsing / normalisation (`parse*`, `normalize*`, `trim*`, `clamp*`) | 50 | Légitimes si règle claire ; sinon doublons de helpers partagés |
| Calcul / résolution (`resolve*`, `compute*`, `estimate*`) | 34 | Quelques alias 1-ligne à nettoyer |
| Formatage / libellés / icônes (`format*`, `*Label`, `*Icon`, `*Copy`) | 19 | **Faux positif** (intent UI / i18n / Leaflet) |
| Gardes / assertions (`assert*`, `ensure*`, `require*`, `throw*`) | 4 | **Faux positif** (invariants métier/contrats) |
| Autres fonctions nommées (inclut hooks `use*` dans `.ts`) | 162 | Mixte (exclure hooks `use*` hors `/hooks/`) |

## 2. Faux positifs à exclure des futurs rapports

Dans `scripts/audits/over-fragmentation-diagnostic.mjs`, ajouter ces exclusions motivées réduit fortement le bruit sans perdre les vrais défauts :

1. **Composants React locaux dans `.tsx` (84 cas)** : toute fonction en PascalCase (`^[A-Z]`) dans un fichier `.tsx` (ex. `InvitationCard`, `SectionMenu`, `InfoCard`, `PrimaryButton`, `ContactFacts`, `ParticipationPrinciples`, `ActionsMapPageContent`). Ce sont des sous-composants d'interface, pas des helpers sur-fragmentés.
2. **Hooks React `use*` dans les fichiers `.ts` hors `/hooks/`** : la règle actuelle n'exclut `^use[A-Z]` que dans `/hooks/` ou `.tsx`, ce qui laisse passer des hooks dans `*.controller.ts` ou `*-controller.ts` (ex. `useSetTerritorialLegendConsent`, `useCompactViewport`).
3. **Helpers de formatage / icônes / libellés UI (19 cas)** : `formatTrendLine`, `createClusterIcon`, `createGeometryDirectionIcon`, `createActionIcon`, `campaignStateLabel`, `alertCopy`, `formattedDate`.
4. **Gardes et assertions métier (`assert*`, `ensure*`, `require*`, `throw*`) (4 cas)** : nommer explicitement un invariant est une bonne pratique.
5. **Helpers de 2–3 instructions** (174 cas, optionnel ou rétrogradés en `low`) : avec `instructionCount >= 2`, un helper local évite souvent de dépasser la longueur/lisibilité d'une fonction parente. Garder `SINGLE_USE_TRIVIAL_HELPER` concentré sur les fonctions à **1 seule instruction** qui ne font qu'un alias/appel direct.

## 3. Vrais candidats à corriger (haute confiance)

Parmi les 491 helpers à 1 instruction, voici les **alias/délégations directes les plus nets** (en plus des 3 déjà supprimés par `OVER-FRAG-CLEANUP-01` : `buildCigaretteFields`, `serializeInitialPage`, `createFeedbackOperationId`) :

| Fichier | Helper actuel | Cible directe |
|---|---|---|
| `apps/web/src/components/actions/action-declaration/hooks/use-action-declaration-submission.ts` | `retryActionMediaUploadBatch` | `uploadActionMedia` |
| `apps/web/src/components/actions/action-declaration/hooks/use-action-declaration-form-submission-state.ts` | `resolveFormGeometry` | `resolveActionDeclarationGeometryState` |
| `apps/web/src/components/actions/map/layers/map-layers-shape-item-model.ts` | `resolveCurrentPlaceStateForItem` | `resolveMapPlaceStateForItem` |
| `apps/web/src/components/chat/hooks/use-chat-shell-poll-voting.ts` | `fetchPollVoteSummary` | `requirePollVoteSummary` |
| `apps/web/src/components/layout/app-shell-surface.tsx` | `resolveProfileFromUser` | `resolveActiveProfileFromMetadata` |
| `apps/web/src/components/account/greater-paris-select.tsx` | `commitSelection` | `commitTerritorySelection` |
| `apps/web/src/components/account/greater-paris-select.tsx` | `handleCountryChange` | `changeTerritoryCountry` |
| `apps/web/src/components/account/greater-paris-select.tsx` | `handleLevelChange` | `changeTerritoryLevel` |
| `apps/web/src/components/account/greater-paris-select.tsx` | `handlePickSuggestion` | `selectTerritorySuggestion` |
| `apps/web/src/lib/actions/map/map-route.ts` | `parseContextFilterParam` | `normalizeActionContextFilter` |
| `apps/web/src/lib/actions/signalement/signalement-media-client.ts` | `randomClientUploadId` | `createClientIdentifier` |
| `apps/web/src/lib/community/creator-inbox-email.ts` | `resolveCreatorReplyTo` | `resolveEmailReplyTo` |
| `apps/web/src/lib/reports/report-pdf-data.ts` | `detailLevelShortLabel` | `detailLevelLabel` |
| `apps/web/src/lib/route/route-operational-budget.ts` | `defaultEstimateDuration` | `estimateRouteCleanupDuration` |
| `apps/mobile/shared/lib/storage.ts` | `makeBufferRecordKey` | `normalizeSecureStoreKey` |

### Cas à ne **pas** toucher
- `clamp` (`Math.min(max, Math.max(min, value))`) et `snapDurationToStep` : expriment clairement une formule mathématique.
- `uniqueMessages` (`Array.from(new Set(...))`) et `inventoryStatusLines` (`flatMap`) : améliorent la lisibilité locale.
- `chooseSchoolFormat`, `handleLaunchSchoolSession`, `handleSelectAccessType` dans `environmental-quiz.tsx` : délégations vers l'instance `mode.*` passées en callbacks JSX.

## 4. Recommandation finale
1. Appliquer les 5 exclusions ci-dessus dans `scripts/audits/over-fragmentation-diagnostic.mjs`.
2. Traiter en lots courts uniquement les 15 alias ci-dessus.
3. Conserver `SINGLE_USE_TRIVIAL_HELPER` en **informatif (`medium`/`low`)**, jamais bloquant.
