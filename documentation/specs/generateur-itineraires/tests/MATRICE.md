# Matrice de réception ciblée (DEVELOPMENT)

## R01–R08 — réception ciblée SPEC-ROUTE-001-REV

Commits fonctionnels `ffdedc9655e0945adc659551351c8a469eb6f55a` et
`dc078f00584e62498b19f7bc51e770076dc7f70f`. Les patches 00–03 et les trois
fichiers candidates ont été consommés. R09–R15 restent soumis à leurs propres preuves.

| ID | Preuve comportementale ciblée |
|---|---|
| R01 | Préremplissage et garde des effectifs vides, connus et hors limites. |
| R02 | Rattachement atomique, preuve expirée, route incompatible et action étrangère. |
| R03 | Réponses primary et alternative tardives après B avec SWR réel, annulation et sélection de B. |
| R04 | StrictMode, refus GPS, sélection carte/zone, contexte réinitialisé et choix explicite de l’alternative. |
| R05 | Mise à jour du formulaire et restauration du brouillon par le writer réel. |
| R06 | Erreur de stockage visible distincte du rattachement, reprise legacy et duplication sans preuve source. |
| R07 | Signature HMAC réelle falsifiée, identité incohérente et action hors périmètre refusées avant écriture ; changement de contexte côté formulaire. |
| R08 | Deux requêtes concurrentes sur une action publiée, une seule mise à jour acceptée et conflit 409 pour l’autre. Le transport de persistance simule le compare-and-swap ; aucune exécution PostgreSQL n’est revendiquée. |

La sélection Vitest des quatre suites formulaire/hook et de la route serveur a passé
82 tests avant le dernier scénario concurrent, puis la suite serveur a passé 50 tests.
Les suites de duplication et de confiance du planner ont aussi passé. La mesure V8
sur la même sélection est ciblée. Les valeurs sont présentées dans l’ordre statements,
lignes, fonctions et branches.

| Owner | Avant (%) | Après (%) |
|---|---|---|
| `action-before-route-planner.tsx` | 0 / 0 / 0 / 0 | 100 / 100 / 100 / 94,11 |
| `planner-form-attachment.ts` | 87,5 / 98,14 / 85,71 / 74,01 | 87,5 / 98,14 / 85,71 / 75,14 |
| `use-route-data.ts` | 69,26 / 71,56 / 63,63 / 65,64 | 90,47 / 94,6 / 90,9 / 82,82 |
| `route-version/route.ts` | 92,75 / 93,82 / 90,69 / 89,06 | 92,82 / 93,88 / 90,69 / 89,69 |

## Duplication ciblée avant / après

Détection jscpd 5.4.3, seuils 5 lignes et 50 tokens, sur les 11 fichiers
du périmètre et leurs versions Git avant/après. Lignes distinctes appartenant
à un clone, par fichier. Les autres huit fichiers mesurés ont 0 / 0.

| Fichier | Avant | Après |
|---|---:|---:|
| route-version/route.test.ts | 168 | 166 |
| action-route-refresh-panel.behavior.test.tsx | 28 | 28 |
| planner-form-attachment.behavior.test.tsx | 18 | 18 |

Le détecteur canonique de tests strictement identiques ne trouve aucun nouveau
doublon. Cette sélection ne mesure pas les clones avec les fichiers hors périmètre.
Le contrôle `check:reception` sans preuves de publication de couverture et de
duplication retourne PARTIEL (preuves et scénarios non attestés par ce contrôle).

| ID | Niveau et scénario | Critère observable |
|---|---|---|
| R01 | Unit, prefill | Date, coordonnées, arrivée, groupes et objectif projetés sans valeurs fictives ni conversion durée collecte en trajet |
| R02 | Unit, attachement | Snapshot signé valide + route utilisable => patch atomique ; vide, expiré, incompatible ou action étrangère => refus |
| R03 | Hook, promesses différées | Génération A puis changement d'options et B ; seule B peut être affichée/exportée/attachée même si A répond après B |
| R04 | Hook, origine/mode et remount | Annulation, cache isolé, GPS refusé, StrictMode, clic rapide, alternatives acceptées/refusées |
| R05 | Intégration formulaire | Rattachement automatique visible dans la carte de terrain, aucun push router ni seconde mutation de création |
| R06 | Persistance | Reprise après reload, mode guidé, contraintes et groupes, erreur stockage visible ; reprise legacy et duplication |
| R07 | Intégration auth | Changement compte/site/organisation/action, absence de droits, preuve falsifiée, action ID étranger : aucune fuite ni mutation |
| R08 | Versions | Action publiée : refresh propose, refuse/annule sans mutation, confirme explicitement ; contrôle de version et refus concurrent |
| R09 | E2E arrivée | `PARTIEL` — E2E ciblés sur Supabase éphémère; le run `49187173470` s'est arrêté après deux échecs (additionnalité et partage responsive), `49187295782` a échoué à l'accès contextuel cartographique, et les runs `49331396663`, `49335527656`, `49337836692`, `49339732269` ont échoué dans le formulaire ou l'accès contextuel avant réception complète. Arrivée GPS/adresse/clic carte et départ/arrivée distincts restent à recevoir |
| R10 | E2E parcours | `PARTIEL` — les scénarios ouverts/boucles sur desktop et mobile ont réussi dans `49331396663`; les scénarios groupes, waypoints, comparaison géométrique et Jour J ne sont pas couverts par ce run ciblé. Le rendez-vous de groupe et le briefing restent couverts par la preuve `action-finalization.test.ts` déjà consignée ci-dessous |
| R11 | E2E UX | `PARTIEL` — le formulaire v3 échoue à sélectionner « Départ → arrivée » dans `49331396663`, `49335527656` et `49339732269`. Dans le dernier run, à 1440 px, le radio `loop` unique et visible reste coché; le clic atteint le label et l'input, aucun événement `change` n'est observé, et le brouillon contient déjà `point_to_point`. La cause de l'absence d'activation native reste à établir. Le scénario de signalement anonyme passe, y compris 401, conservation/rechargement du brouillon et lien de reprise. Le scénario carte/calques responsive précédent a réussi sur 320–1920 px; thème, clavier, focus et parcours dégradé restent à recevoir |
| R12 | Unit/pipeline | `PASS` — `node --test` : 3/3 tests d'import; Vitest ciblé géospatial/régression : 43/43 sur 5 fichiers. Le contrat rejette notamment schéma incompatible, fraîcheur invalide et contributions actives. Le loader et son test lisent le snapshot expérimental comme `unknown`, puis valident le contrat |
| R13 | Science | `PASS` ciblé — tests de provenance, facteurs actifs et invariance du classement passés; snapshot v2 observé à 7 024 géométries, identifiants composites uniques, contributions inactives. Aucun coefficient scientifique actif modifié |
| R14 | E2E calques | `PARTIEL` — le navigateur a vérifié l'ouverture du panneau, les toggles « Calques visibles », la légende, l'attribution et les bornes responsive sur 320–1920 px; l'absence de requête de recommandation causée par un toggle reste à vérifier |
| R15 | E2E accès | `PARTIEL` — le clic cartographique vers le formulaire a échoué dans `49187295782`, `49335527656` et `49337836692`; dans `49331396663` et `49335527656`, le clic sur « Se connecter pour calculer » n'a pas quitté `/actions/new?panel=itineraire` vers la destination de connexion attendue. Les diagnostics compacts attestés ont été publiés; le dernier run a publié 3 113 octets (`compactDiagnosticIncluded=true`). Les scopes coordinateur/entreprise restent à vérifier |

## Diagnostic composant ciblé sur `SESSION_START_SHA=5e59320f4761bec625b38e3b87df547fa7160105`

- **R11, WORKTREE_LIVE** — `route-topology-interaction.behavior.test.tsx` monte le vrai `RouteTopologyFieldset` avec `useBeforeActionFieldUpdates` et le writer local réel. Dans ses variantes desktop et mobile primaire, la séquence observée est `click → input → change`, aucune phase n'a `defaultPrevented=true`, React et le brouillon brut valent `point_to_point`, le radio reste coché après rendu et son identité DOM ne change pas. Le cas clavier émet explicitement le clic d'activation après `keydown`; jsdom ne prouve pas l'activation native du navigateur. Le défaut historique du formulaire v3 n'est pas reproduit dans ce composant isolé; R11 reste `PARTIEL`.
- **R15, WORKTREE_LIVE** — `action-popup-navigation.behavior.test.tsx` monte le vrai `ActionPopupContentBody`, `CmmButton` et `next/link` avec le `RouterContext` d'application. L'URL interne `/actions/new?...` appelle `router.push` une fois. Le clic remonte au parent avec `defaultPrevented=true`, posé par Next Link après son interception normale. Le test ne monte pas Leaflet ni le handler de sélection cartographique; il ne prouve pas l'absence de navigation concurrente de l'URL `actionId`. R15 reste `PARTIEL`.
- Ces diagnostics n'établissent aucune cause racine des échecs navigateur historiques; aucun correctif runtime n'est justifié par eux. Il reste à observer l'activation native sur le formulaire v3 complet, puis le clic depuis la sélection Leaflet avec l'ordre réel des appels `router.push` (navigation vers le formulaire et mise à jour éventuelle de `actionId`). Aucun E2E n'a été exécuté.

Candidats test fournis : `planner-form-attachment.test.ts`, test de writer inclus au patch 01. Les autres lignes sont des spécifications de tests, non des tests exécutés. Étendre les tests existants `route-section.test.tsx`, `route-campaign-3c.spec.ts`, `route-additionality.spec.ts` et les suites des owners réels. Utiliser fixtures canoniques et signatures du harness serveur pour les tests positifs ; ne pas assimiler un mock de validation à une preuve cryptographique ou DB. Vérifier les scripts npm du checkout et lancer les sélections pertinentes selon TESTING.md. En cas de fail, corriger ou établir la comparaison au parent sans abaisser les exigences. Pas de FULL systématique ni de migrations à appliquer sans besoin démontré. Couverture ciblée réelle : à mesurer. Consigner chaque commande et résultat, SHA/arbre exact, limites et preuves CI/navigateur.

État vérifié sur le worktree basé sur `47262bdb4216e694d54c49ae0e5574dbc1540746` : R12/R13 repassés (`node --test` : 3/3 ; Vitest géospatial : 42/42 ; typecheck Web : PASS). R14/R15 : Vitest ciblé déjà passé (61/61) sur le commit qui raccorde ces accès ; la validation navigateur reste absente. Le scan local `npm run artifacts:clean` a préservé les traces `ACTIVE`, `OWNER_UNKNOWN` et archives non prouvées sûres ; aucune suppression n’a été effectuée. Cette preuve ne vaut pas réception end-to-end.

État au SHA `7c4c86e` : Vitest ciblé `43/43` PASS; CI `49183380497` PASS sur `web-tests`, `web-build` et `web-static`. Le typecheck et build locaux échouent au contrôle TypeScript d'une modification concurrente non liée dans `apps/web/src/components/learn/ai-collection-scenario-panel.tsx`; ce défaut n'a pas été modifié ici. La CI initiale `49171494934` a échoué par épuisement du heap; son parent `49170530465` a ignoré build/static, donc aucune comparaison de mémoire n'est disponible. Le nettoyage canonique a supprimé 13 candidates prouvées sûres (~6,95 Go cumulés); l'inventaire après nettoyage conserve ~16,04 Go inconnus et 1,10 Go de runs actifs, sans candidates supprimables. Le préflight local reste bloqué par les limites de budget et les données non qualifiées préservées. E2E `49187173470` : 3 réussis, 2 échoués, 6 non exécutés; E2E `49187295782` : 10 réussis, 2 échoués. Son test d'accès contextuel a utilisé un stub sans contrat canonique alors que le renderer exige `contract.type === "action"`; le test a été corrigé localement pour construire le contrat via `buildActionDataContract`, mais ce candidat n'a pas été rejoué en navigateur. Le test formulaire desktop/mobile demeure en échec au choix du parcours ouvert. Aucun candidat de spécification n'est supprimé avant réception complète.

État de réception locale après `170f96ea` (worktree vivant, non attestable) : canal de diagnostic ciblé `79/79` PASS; les 3 fichiers demandés ont été lancés en DEVELOPMENT et ont produit 16 succès, 3 échecs, 1 skip, 4 non exécutés, plus un échec du préflight `ARTIFACT_DISK_BUDGET_EXCEEDED`. La preuve E2E n'est pas recevable : un serveur Next existant occupait le port 3000, le contournement autorisé `PLAYWRIGHT_SKIP_WEBSERVER=1` a laissé le gate budgétaire actif et celui-ci a refusé le run; aucun diagnostic compact attesté local n'a été publié. `action-finalization.test.ts` a validé le rendez-vous par groupe et le briefing. Le parcours ouvert/boucle a d'abord exposé un locator ambigu, corrigé en locator accessible exact, puis le cas ciblé a passé. Le formulaire v3 a révélé des assertions héritées des sections pré-v3; elles ont été réalignées, mais la sélection de la topologie ouverte reste en échec malgré une interaction via son label. Le test public signalement n'a pas trouvé le CTA anonyme de reprise sur le serveur existant; la cause applicative reste indéterminée car l'état rendu exposait déjà la zone « Mes observations ». R09–R11 restent `PARTIEL`; R14–R15 restent `PARTIEL` selon les preuves précédentes. Aucun candidat n'a atteint la réception complète et aucun n'a été supprimé.

État navigateur sur le candidat attesté `41986a732685cbc7c4a3a9c73750d07e23154c98` (arbre `12f5d30bee88cd4770781ac31f6d5279a86e5048`) : workflow `49331396663`, `workflow_dispatch`, DEVELOPMENT, sélection exacte de `e2e/public-first-campaign.spec.ts` et `e2e/route-campaign-3c.spec.ts`, Supabase éphémère. Le runner a produit 14 tests attendus, 2 échecs, 6 ignorés et aucun flaky; les tests ouverts/boucles desktop/mobile et le signalement anonyme ont passé. Le signalement a reçu 401 de `/api/signalements/me`; le brouillon et le lien de reprise ont survécu au rechargement. Le formulaire unique a échoué à la ligne 263 : le radio `point_to_point` est resté décoché après le clic normal sur son label; le run ne permet pas de trancher entre un défaut d'état/hydratation et un problème de rendu/interaction. Un autre scénario d'accès contextuel a conservé l'URL `/actions/new?panel=itineraire` après le clic de connexion. Le diagnostic compact qualifié CI_CHECKOUT de 2 994 octets a été inclus dans l'artefact public (`compactDiagnosticIncluded=true`); l'artefact brut de Playwright n'a pas été publié. R09, R11 et R15 restent `PARTIEL`; aucun candidat n'est entièrement réceptionné ni supprimé.

État navigateur sur le candidat attesté `61c7180522453cc9794ce671b16cd5f4f13d41fd` (arbre `49af1bdb6d850e7ddb90cea4701dcfe360895fa7`) : workflow `49339732269`, DEVELOPMENT, fichier unique `e2e/public-first-campaign.spec.ts`, Supabase éphémère. Résultat : 10 tests réussis, 2 échoués, aucun ignoré ni flaky. Le signalement anonyme passe de nouveau. La capture DOM à 1440 px montre le radio `loop` coché, le radio `point_to_point` visible avec un seul label associé; le clic capture les cibles `SPAN` et `INPUT` mais aucun événement `change`, tandis que `cmm_action_draft.routeTopology` vaut `point_to_point`. Cela établit que le clic arrive à l'input visible sans transition de sélection; la cause de la suppression ou absence d'activation n'est pas établie. Le parcours contextuel reste sur `/actions/map?actionId=e2e-context-map-action` au lieu du formulaire attendu. Le diagnostic compact attesté a été publié dans l'artefact public; le run n'a pas reçu R09/R11/R15 et aucun candidat n'est entièrement réceptionné.

## Requalification ciblée SPEC-ROUTE-002 sur `HEAD=98d7c1a720883bc4143d6779ef31e6ff289f6620`

- **Intégrité des candidats encore ouverts** : les SHA256 canoniques de `03-operationnel.md`, `04-ux-ui.md` et `06-calques.md` ne correspondent pas aux entrées de `SHA256SUMS` sur `HEAD`. Le patch 04 lui-même correspond à son empreinte et son `git apply --check` ne s'applique plus aux deux hunks de `route-draft-storage.ts` et `route-origin.ts`; les arrivées `address`/`gps` du brouillon et le message d'erreur neutre sont déjà dans l'owner. Ne pas rejouer le patch; qualifier les candidats documentaires restants comme non attestés tant que leur owner ne régénère pas le manifeste.
- **R09/R10, WORKTREE_LIVE** : `npm run test -w apps/web -- src/components/actions/action-declaration/action-location-inputs.test.tsx src/components/actions/action-declaration/before/planned-action-location-section.timezone.behavior.test.tsx src/components/actions/action-declaration/before/terrain-map-panel.test.tsx src/components/actions/action-declaration/before/action-route-refresh-panel.behavior.test.tsx src/components/actions/action-declaration/route-guided-editor.test.tsx src/components/actions/action-declaration/operational-route-map.test.tsx src/components/actions/action-day-briefing.test.ts src/components/actions/action-day-route-map.test.tsx` — 7 fichiers, 27 tests PASS. Cela couvre les champs topologie/adresse, la résolution de fuseau, la carte vide, la proposition/refus/acceptation simulée, les groupes guidés et passages, le rendu des routes opérationnelles et le briefing par groupe. Les transports du refresh sont mockés dans cette suite; aucune concurrence PostgreSQL n'est attestée ici.
- **R11/R15, preuve compatible réutilisée** : les tests composants ajoutés au commit `18701827221ed188d28c81ce574b15ec0b75675e` restent compatibles car leurs owners d'interaction n'ont pas changé depuis ce commit. Ils prouvent le comportement isolé du champ contrôlé et de `next/link`; ils ne montent ni le formulaire complet versionné ni la sélection Leaflet réelle. Aucun scénario E2E n'a été exécuté.
- **Statut maintenu** : R09/R10/R11 restent `PARTIEL`. La sélection d'une arrivée GPS/sur carte, le rendu au clavier natif et la propagation/navigation depuis la vraie sélection Leaflet ne sont pas prouvés par ces tests; aucune cause racine supplémentaire n'est démontrée. Aucun candidat opérationnel/UI n'est retiré.

## Réception SPEC-ROUTE-003 — R12/R13, contrat scientifique expérimental

- **Contrat snapshot** — tests ciblés Vitest sur `paris-experimental-micro-location-contract.test.ts`, `paris-pressure-risk.test.ts`, `urban-morphology-prior.test.ts` et `route-predicted-targets.test.ts` : `PASS`, 61/61 au passage final. La suite couvre le snapshot existant, les quatre familles versionnées, la fraîcheur des sources, l'identité composite par famille, la disponibilité, les calendriers inconnus, les géométries GeoJSON, le rejet des contributions actives et les owners de facteurs/ranking. Un identifiant brut identique entre deux familles distinctes reste valide car son identité est composite.
- **Import existant** — `node --test apps/web/scripts/paris-micro-locations-import.test.mjs` : `PASS`, 6/6. Aucune collecte ni exécution de l'importeur réel n'a été effectuée.
- **Types et limites** — vérification TypeScript ciblée des deux fichiers contrat/test : `PASS`. `npm run typecheck -w apps/web` est `FAIL` à cause de modifications concurrentes hors lot dans `apps/web/src/lib/impact/impact-terrain-2026.ts` (`WATER_LITERS_PER_CIGARETTE_BUTT`, `IMPACT_TERRAIN_2026_SEMANTIC_LAYERS` inutilisés et `ImpactTerrain2026LocalizedText` absent). Aucun de ces fichiers n'a été modifié dans ce lot.
- **Hot path et non-redondance** — la recherche des imports/lectures du snapshot et de son contrat ne trouve que le test de contrat, aucun appel depuis la route de recommandation ou le runtime de ranking. Les facteurs actifs `marketPressure` et `eventPressure` ainsi que le prior `parkInterior` gardent leurs owners et formules ; aucune contribution expérimentale ne leur est ajoutée. Aucune requête fournisseur n'est créée dans le hot path.
- **Limite et statut** — R12/R13 sont reçus pour l'ingestion et la traçabilité du snapshot v2, pas pour les fusions BDCOM/OSM, le rattachement au graphe piéton, la projection carte/planner ou la calibration. Les conditions de phase 2 restent celles du plan micro-lieux §2 ; la calibration de durée est hors de ce lot. Les candidats `05-science.md`, la recette patch 05 et la fiche source scientifique sont retirés après transfert de leurs clauses durables au plan/owners.
