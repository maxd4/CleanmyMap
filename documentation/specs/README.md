# Specs temporaires — registre des chantiers actifs

**Statut : PLAN.** Cet index suit uniquement les candidats encore nécessaires à des chantiers ouverts. Il ne constitue pas une source `CURRENT`. Les contrats et connaissances durables appartiennent aux documents canoniques de leurs domaines.

## Cycle de vie

Consulter les règles canoniques dans [AGENTS.md](../AGENTS.md) et la [politique documentaire](../development/DOCUMENTATION_POLICY.md). Les dossiers consommés sont supprimés après vérification des owners et consommateurs. Les preuves historiques restent dans Git et les artefacts de validation, pas dans un journal permanent sous `specs/`.

## Dossiers versionnés sur `HEAD`

Cet inventaire correspond aux sous-dossiers réellement présents dans Git. Les
sections de programme et de réconciliation plus bas conservent le backlog et
l'historique ; leurs lignes ne signifient pas qu'un dossier existe encore.

| Dossier | État courant | Fiche conservée |
|---|---|---|
| [`cross-platform-compatibility`](./cross-platform-compatibility/README_CODEX.md) | `CANDIDATE / PLAN` ; compatibilité authentifiée et performances restent actives | Compatibilité Web, portabilité et sobriété |
| [`empreinte-ia`](./empreinte-ia/README_CODEX.md) | `ACTIF / PARTIEL` ; travaux conditionnels et preuves encore ouverts | Empreinte IA |
| [`performance-global-contribution`](./performance-global-contribution/README_CODEX.md) | `PARTIEL` ; `PERF-01`–`PERF-05` ne sont pas tous reçus ou arbitrés | Performance globale du cycle de contribution |

## Programme initial des 23 lots

| Lot | Statut courant | Suivi actif |
|---|---|---|
| 01 SEC | Réceptionné | Contrats sécurité existants |
| 02 SYNC-A | Runtime intégré ; réception des preuves SQL à confirmer | `documentation/plans/synchronisation-actions-externes.md` |
| 03 DS-BASE / DS-FINAL | Réceptionné (`DEVELOPMENT`) ; dossier supprimé | [Index Design System](../design-system/README.md) et [CONTRAT MODES](../design-system/DISPLAY_MODES_CANONICAL.md) |
| 04–06 ANN | Réceptionnés ; candidats supprimés | Fiches canoniques Annuaire |
| 07 DATA | Réceptionné ; candidat supprimé | Fiches canoniques Open Data |
| 08 FUND | Réceptionné ; candidat supprimé | Fiches canoniques financement |
| 09 REPORTS-BASE | Réceptionné ; candidat supprimé | Fiches canoniques Rapports |
| 10 PIL / 11 DASH / 12 ACC | Intégrés et réceptionnés selon les preuves existantes | Fiches canoniques des pages |
| 13 MAP | Reset prouvé par composant avec le hook de filtres réel ; contrat API public couvert séparément ; les anciennes preuves moteur et l'échec PNG WebKit restent historiques/non prouvés | [Source cartographique canonique](../pages_site/routes/03-cartographie-impact/actions-map/actions-map-README.md) |
| 14 GAME | Réceptionné ; campagne Clerk Development et persistance des acquittements vérifiées sur Supabase éphémère (run 46380713706) ; candidat consommé | [Contrats et preuves Gamification](../features/gamification/README.md) |
| 15 LEARN-1 | Réceptionné | Fiche canonique Apprendre |
| 16 LEARN-2 | Runtime publié (`1d81caeaa`), candidat consommé ; sélection E2E LEARN ciblée push/PR vérifiée ; gate V8 exact PASS pour `5824558ef120d3c3ed85d56d3d05136fae0ea1cc` depuis `873287ce1cb5165ae28cb0c994b7e868662ff68f` (21 fichiers runtime, tous conformes) | Tests et fiches canoniques Apprendre |
| 17 LEARN-3 | Réceptionné ; candidat consommé | Fiche canonique Bonnes pratiques |
| 18 LEARN-4 | Réceptionné ; candidat consommé | Fiches canoniques Mode École |
| 19 METHOD | Intégré et publié (`48a288776`) ; candidat consommé et dossier absent de `main` | Fiche canonique `/methodologie` ; aucun candidat restant |
| 20 REPORTS-HUB | Intégré (`7fdbc8840`, tests `3fa8ad4e5`) ; dossier `reports-ui` supprimé de `main` (voir aussi ligne 73) | Fiches canoniques Rapports, Méthodologie, Empreinte IA, Mon espace et Open Data |
| 21 CHAT | Réceptionné ; dossier candidat supprimé | [Fiche canonique Messagerie](../pages_site/routes/04-reseau-discussions/messagerie/messagerie-README.md) et [Permissions SPOGOMI](../security/authorization-capabilities-spogomi.md) |
| 22 AI-PROOF | Actif, preuves à compléter | [empreinte-ia](./empreinte-ia/README_CODEX.md) |
| 23 DS-FINAL | Réceptionné (`DEVELOPMENT`) : board régénéré, gouvernances `PASS`, dossier supprimé (E2E non bloquant) | [Index Design System](../design-system/README.md) |

## Réconciliation de l'inventaire initial

Les 18 dossiers de départ et les 42 patches numérotés sont réconciliés ci-dessous. « Intégré/adapté » signifie que l'owner runtime/documentaire existe dans l'historique local ou distant indiqué ; cela ne vaut pas preuve de publication des commits locaux en avance.

| Dossier initial | Candidats | État et preuve de consommation |
|---|---|---|
| `design-system-premium` | `01`–`03` | I1/I2 intégrés (`0ba42a949`, `e8f5b931b`), I3 clôturé (`DEVELOPMENT`), dossier supprimé |
| `annuaire-ui` | `06`–`17` | Intégrés en plusieurs lots, catalogue final `945f0e05b`; candidats supprimés |
| `dashboard-ui` | `01`–`04` | Intégrés (`085f5eba5`), candidats supprimés |
| `pilotage-ui` | `01`–`05` | Intégrés (`31503ecc5`), candidats supprimés |
| `accueil-pilotage-completion` | `01`–`04` | Intégrés (`739d564c0`), candidats supprimés |
| `reports-ui` | `01`–`04` | Remplacés par la décision ultérieure à quatre onglets REPORTS-HUB ; runtime/documentation locaux, publication bloquée par le pre-push partagé (ligne 20) |
| `methodologie-ui` | `01`–`02` | Intégrés (`48a288776`, tests `77c8d7c04`, `b221c8c29`, `1dcdf331e`); plan de transfert consommé ; aucun candidat restant |
| `open-data-sciences` | `01`–`02` | Intégrés (`857d7b2fd`), candidats supprimés |
| `funding-ui` | `01`–`02` | Intégrés (`b5080efbf`), candidats supprimés |
| `sentrainer-ui` | `01-sentrainer.patch` | Intégré/adapté (`77d46a7b0` et tests/coverage ultérieurs), candidat consommé |
| `vulgarisation-ui` | `01-vulgarisation.patch` | Intégré avec palette Apprendre (`58d611bff`), candidat consommé |
| `bonnes-pratiques-ui` | `01-bonnes-pratiques.patch` | Intégré (`f13cfa3ab`), candidat consommé |
| `ecole-ui` | `01-ecole.patch` | Intégré sur `origin/main` (`d205aff9f`), candidat consommé |
| `cartographie-ui` | candidats complets consommés | Runtime intégré ; compléments de réception navigateur publiés ; correctif de ciblage des filtres cartographiques en attente de preuve CI persistante, voir ligne 13 |
| `messagerie-ui` | candidats UI et SQL/API SPOGOMI consommés ; dossier supprimé | Lots 01 et 02 reçus et publiés ; preuves PostgreSQL portées par `spogomi-event-chat.pgtap.sql` (ligne 21) |
| `gamification-ui` | candidats consommés ; réception navigateur authentifiée exécutée, mutation persistée réservée à la lane éphémère | Moteur actif et expansion conditionnelle restent distincts ; réception finale selon la ligne 14 |
| `empreinte-ia` | solveur collecte V2 reçu, lots 0+08/1/2 et plans futurs | Contrats runtime reçus selon fiche; preuves SQL/RLS et E2E encore requises; roadmap future reste PLAN/CONDITIONAL (ligne 22) |
| `suppression-charte-dark` | plan historique | Non autorisé et contradictoire avec le contrat premium courant ; aucune action runtime ni candidate à reprendre |

Le total des plages numérotées est 42 : design system 3, annuaire 12, dashboard 4, pilotage 5, accueil 4, reports 4, méthode 2, Open Data 2, financement 2 et Apprendre 4. Les suites sans numérotation (cartographie, messagerie, gamification, transfert, empreinte IA, SYNC-A et SEC) restent suivies par leurs owners et statuts ci-dessus ou dans les lignes du programme ; aucun candidat n'est considéré consommé sur la seule base de son nom.

## Chantiers complémentaires actifs

Le tableau ci-dessous conserve les statuts du programme, y compris les dossiers
déjà consommés ou retirés. L'inventaire des seuls dossiers versionnés est donné
dans la section précédente.

| Dossier | État | Portée conservée |
|---|---|---|
| `ai-discovery-p0`, `ai-discovery-p1-p2` | Réceptionnés ; supprimés | Sources canoniques enrichies, aucune candidature restante |
| `annuaire-ui` | Réceptionné ; supprimé | Owners route-first Annuaire |
| `cross-platform-compatibility` | Lot public reçu par tests ciblés DEVELOPMENT ; candidat conservé pour authentifié/performance, patch 01 consommé | [Compatibilité Web, portabilité et sobriété](./cross-platform-compatibility/README_CODEX.md) ; E2E/moteurs non prouvés restent suspendus ou différés |
| `display-modes-experience` | Réceptionné (`DEVELOPMENT`) ; dossier supprimé | [DISPLAY_MODES_CANONICAL](../design-system/DISPLAY_MODES_CANONICAL.md) et [MOTION_TRANSITIONS](../design-system/MOTION_TRANSITIONS.md) |
| `public-ai-discovery` | Réceptionné ; dossier candidat supprimé après intégration | Sources SEO canoniques et contrôles de crawl publics |
| `design-system-premium` | Réceptionné (`DEVELOPMENT`) ; dossier supprimé | [Index Design System](../design-system/README.md) et [UI_EXCEPTION_PAGES](../design-system/UI_EXCEPTION_PAGES.md) |
| `empreinte-ia` | Partiellement reçu, plusieurs travaux conditionnels | Candidats et décisions nécessaires aux preuves et lots encore autorisés |
| `entreprise-rse` | Réceptionné ; dossier supprimé | [Contrat organisations CURRENT](../features/enterprise-organizations-CURRENT.md) |
| `formalites-territoriales` | Réceptionné ; dossier supprimé | [Domaine Actions — Formalités](../../apps/web/src/lib/actions/README.md#formalités-territoriales-et-couverture) et [fiche `/actions/new`](../pages_site/routes/02-agir/actions-new/actions-new-README.md) |
| `funding-ui`, `open-data-sciences`, `reports-ui` | Réceptionnés ; supprimés | Owners canoniques financement, Open Data et Rapports |
| `gamification-engine-refactor` | Réceptionné ; dossier supprimé | [Moteur de gamification CURRENT](../features/gamification/GAMIFICATION_ENGINE.md) (`582` tests `PASS` ; limites SQL/AuthZ documentées sans activation implicite) |
| `gamification-expansion` | Réceptionné ; dossier supprimé | [Moteur CURRENT](../features/gamification/GAMIFICATION_ENGINE.md) et [inventaire produit](../product/gamification-inventory.md) (`engagement-expansion-v2` reçue ; décisions futures `PLAN` conservées dans l'inventaire) |
| `gamification-economy-calibration` | Réceptionné ; dossier supprimé | [Moteur CURRENT](../features/gamification/GAMIFICATION_ENGINE.md) et [spécification canonique](../pages_site/routes/03-cartographie-impact/gamification/gamification-SPEC_CANONIQUE.md) |
| `messagerie-ui` | Réceptionné ; dossier supprimé | [Fiche canonique Messagerie](../pages_site/routes/04-reseau-discussions/messagerie/messagerie-README.md) et [Permissions SPOGOMI](../security/authorization-capabilities-spogomi.md) |
| Mobile natif | A–H intégrés aux owners en `DEVELOPMENT`; réception encore `PARTIEL`, preuve PostgreSQL/RLS dédiée à F/H et preuves physiques Android/iOS à obtenir | [Contrat mobile CURRENT](../../apps/mobile/README.md) et [gouvernance mobile](../../apps/mobile/AGENTS.md) ; aucun dossier de spec mobile natif n'est conservé |
| [`performance-global-contribution`](./performance-global-contribution/README_CODEX.md) | `PARTIEL` (`PERF-01`, `OPT-031` et `PERF-05` ouverts ; aucun arbitrage `PLAN`) | [Performance globale du cycle de contribution](./performance-global-contribution/README_CODEX.md) et [CI/CD Metrics Report](../operations/ci-cd-metrics-report.md) |
| `suppression-charte-dark` | Historique sans chantier autorisé ; aucun travail à reprendre | Contrat du design system canonique |

Les plans fournis à la racine de ce dossier restent des instructions de programme en cours. Les tâches closes ne doivent pas être réappliquées. Une fois tous les lots reçus, cet index sera remplacé par un README court décrivant seulement le rôle temporaire et le cycle de vie de `specs/`.
