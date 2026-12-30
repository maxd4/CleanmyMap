# Couverture runtime et SonarQube

> Module associé à [testing-quality.md](./testing-quality.md). Statut : `CURRENT` — qualité et couverture.

Les clauses explicitement marquées `CURRENT` définissent la politique active.
Les blocs `PLAN` sont des propositions et ne modifient pas les gates actuels.
Les photographies, bilans et plans datés conservent leur contexte historique ;
ils ne décrivent pas l'état courant et ne remplacent pas les règles `CURRENT`.

## Tests par propriétés Vitest

Les suites Vitest peuvent utiliser `fast-check` pour exercer des invariants sur
des entrées générées. Les propriétés restent dans le test de l'owner du contrat
et ne déplacent pas les calculs dans un harness partagé. Le périmètre actuel
protège les contrats suivants :

| Owner | Invariants exercés |
| --- | --- |
| Web `lib/geo/geodesic-distance` | distance finie, positive ou nulle et symétrique ; distances équatoriale et méridienne cohérentes avec le rayon terrestre ; conservation de la longueur d'une polyline |
| Web `lib/waste/collection-declaration` | conservation des masses actives en mode simple, y compris les zéros ; refus au-delà de la borne déclarée |
| Web `lib/actions/action-collection-balance` | agrégats d'attributions invariants à l'ordre des entrées |
| Web `lib/impact/impact-terrain-2026` | comparaison linéaire aux références annuelles, cohérence fraction/mois et distinction `null`/zéro |
| Web `lib/gamification/progression/terrain-specializations` | seuils atteints strictement croissants et bornés par le compte ; déduplication idempotente des preuves action/rôle |
| Web `lib/spogomi/preparation/team-composition` | empreinte déterministe de l'état de composition et prise en compte de sa révision |
| Web `lib/auth/role-resolution` | normalisation des rôles canoniques publics ; métadonnées privées et champs historiques sans autorité pour accorder admin |
| Web `lib/auth/active-role-projection` | lecture et mise à jour de la projection `ACTIVE_ROLE` filtrées sur l'identifiant Clerk courant (preuve comportementale mockée ; ne remplace pas une preuve RLS PostgreSQL) |
| Mobile `features/tracking/track-geometry` | tri indépendant de l'ordre des sources, fusion idempotente, distance finie et non négative |
| Mobile `features/actions/collection-distribution` | conservation de la projection valide et rejet des quantités négatives côté consommateur |

Les calculs Web restent l'owner des contrats partagés ; les propriétés Mobile
portent seulement sur ses responsabilités de présentation GPS et de décodage.
Les propriétés utilisent 100 essais par défaut. `FC_SEED` remplace la seed fixe
`74694`; lorsqu'un échec est réduit, `FC_PATH` accepte le chemin de shrink
fourni par fast-check. Un échec affiche seed et chemin, permettant de rejouer
le même contre-exemple. Les tests attendent `fc.assert`, asynchrone dans la
version 5, afin que Vitest et Stryker observent bien ses échecs. Ces fichiers
sont découverts par les suites Vitest existantes ; aucun pipeline séparé n'est
requis.

```bash
npm run test -w apps/web -- src/lib/geo/geodesic-distance.property.test.ts
npm run test -w apps/mobile -- tests/track-geometry.property.test.ts
```

## Inventaire CURRENT des scénarios critiques

Cet inventaire relie les frontières prioritaires à leurs owners de contrat et
aux tests déjà en place. Il décrit le niveau de preuve que les tests peuvent
fournir ; il ne certifie pas qu'une suite a été exécutée sur un SHA donné. Les
preuves d'exécution et leur candidat sont consignés dans la réception du lot.

| Périmètre critique | Contrat CURRENT | Tests propriétaires à réutiliser | Limite de preuve à garder explicite |
| --- | --- | --- | --- |
| AuthN et AuthZ | [`authz-authn-regles.md`](../security/authz-authn-regles.md) | `lib/auth/role-resolution.test.ts`, `role-resolution.property.test.ts`, `lib/authz.guards.test.ts`, `lib/auth/mobile-bearer.test.ts`, `lib/auth/action-request-access.test.ts` | Les tests de gardes exécutent le comportement applicatif avec Clerk simulé ; ils ne prouvent pas la vérification d'une session auprès du fournisseur réel. |
| Ownership et RLS | [`authz-authn-regles.md`](../security/authz-authn-regles.md), [`apps/web/supabase/AGENTS.md`](../../apps/web/supabase/AGENTS.md) | `lib/auth/active-role-projection.test.ts`, `lib/supabase/mission-clerk-rls.test.ts`, `supabase/tests/user-data-boundaries.pgtap.sql` | La projection mockée vérifie le filtre du sujet Clerk ; seul un replay PostgreSQL sous les rôles et JWT concernés prouve RLS réelle. |
| Calculs scientifiques | [`SCIENTIFIC_PROTOCOL.md`](../product/SCIENTIFIC_PROTOCOL.md) et contrat du calcul propriétaire | `lib/geo/geodesic-distance.property.test.ts`, `lib/impact/impact-terrain-2026.property.test.ts`, propriétés et cas limites du calcul modifié | Les propriétés exécutées prouvent les invariants numériques qu'elles énoncent, pas la validité scientifique de facteurs ou méthodes externes. |
| Attribution de collecte | contrat d'attribution Action et [`collection-part-choice-runtime.test.tsx`](../../apps/mobile/tests/collection-part-choice-runtime.test.tsx) | `lib/actions/action-collection-balance.property.test.ts`, `tests/collection-distribution.property.test.ts`, `tests/collection-part-choice-runtime.test.tsx` | Les tests de calcul et d'interface ne prouvent pas seuls la persistance ou l'autorisation des écritures de collecte. |
| Mesures individuelles et collectives | contrat d'impact individuel et de répartition de collecte | `migration-contracts/action-participant-individual-impact-migration.test.ts`, `migration-contracts/action-collection-participation-migration.test.ts`, `supabase/tests/collection-part-distribution.pgtap.sql`, `supabase/tests/action-participant-individual-impact-optimistic-concurrency.sql` | Les tests de migration peuvent être des contrats statiques ; la réconciliation, les contraintes et la concurrence exigent l'exécution PostgreSQL isolée applicable. |
| Import de fichiers | contrats d'import du domaine concerné et [`apps/web/src/lib/admin/import/README.md`](../../apps/web/src/lib/admin/import/README.md) | `lib/admin/import/dry-run-proof.test.ts`, `app/api/actions/import/route.test.ts`, tests d'import SPOGOMI propriétaires | Un jeton de dry-run ou un handler mocké ne prouve pas l'atomicité de toutes les écritures persistées ni le contrat d'un fournisseur externe. |
| Transactions et migrations | [`apps/web/supabase/AGENTS.md`](../../apps/web/supabase/AGENTS.md) et contrat CURRENT de chaque RPC | tests `migration-contracts/*atomic*`, `*transaction*`, `*individual-impact*` et tests pgTAP correspondants sous `apps/web/supabase/tests/` | Les assertions sur le texte SQL sont `STATIC_CONTRACT`; `INTEGRATION_PROOF` requiert le replay PostgreSQL éphémère, jamais une base de production. |
| Contrats API Web et Mobile | [`api-standard.md`](./api-standard.md), `apps/web/src/app/api/AGENTS.md` et [`apps/mobile/AGENTS.md`](../../apps/mobile/AGENTS.md) | tests de routes API Web propriétaires, `app/api/mobile/**/route.test.ts`, `tests/mobile-api-client.test.ts` | Les tests de transport avec services simulés protègent codes et payloads ; ils ne remplacent ni Clerk réel, ni persistance, ni intégration fournisseur. |

Pour chaque lot, compléter cette liste avec le nom du cas exécuté, le niveau
réel (`STATIC_CONTRACT`, `EXECUTED_BEHAVIOR` ou `INTEGRATION_PROOF`), son
résultat et le SHA exact. Ne pas promouvoir un test présent mais non exécuté,
un test mocké en preuve d'intégration, ou un contrat SQL textuel en preuve de
sémantique PostgreSQL.

### Matrice unique CURRENT des cinq zones Agir — base `c91324c9`

Cette matrice relie les cinq zones du parcours Web aux owners métier existants.
Le contrat de cycle de vie, d'inscription, de présence, de claim et de
projection publique reste [`group-action.md`](../features/group-action.md) ;
les tests restent dans les owners runtime et SQL ci-dessous. Les libellés de
zone sont des étapes utilisateur, pas de nouveaux domaines ni dénominateurs de
couverture.

| Zone | Owners et invariants | Tests directs / niveau | Réception à `c91324c9e13d9d0e5025a2fb5af8fcfc11698051` |
| --- | --- | --- | --- |
| Définir | `action-creation-shell`, navigation, `before/form-logic`, identité, type organisateur et préremplissage ; l'édition, la duplication et la validation restent dans le formulaire canonique. | `action-creation-shell*.test.tsx`, `action-creation-validation-navigation.behavior.test.tsx`, `before/form*.test.*`, `essential-action-section.test.tsx`, `identity-and-sharing-section.behavior.test.tsx`, `duplicate-prefill.test.ts` ; `EXECUTED_BEHAVIOR`. | Les suites sélectionnées passent dans le checkout partagé. `NOT_ATTESTED_CANDIDATE` pour les chemins consommant le `before/form.tsx` modifié par un autre lot. V8 `NOT_MEASURED`. |
| Préparer | `draft-storage`, `draft-storage-preparation`, contexte de préparation, checklist, accessibilité et attachement du planner ; hydratation et reprise gardent l'ID d'action et les données persistées canoniques. | `draft-storage*.test.ts`, `use-before-action-workflow*.test.*`, `use-before-action-recovery.test.tsx`, `use-before-action-form.persistence.test.ts`, tests de checklist/accessibilité et `planner-form-attachment.behavior.test.tsx` ; `EXECUTED_BEHAVIOR`. | Les suites sélectionnées passent dans le checkout partagé. Le graphe ne trouve pas `steps/action-step-preparation.tsx` : cette étape est portée par les owners `before/`, stockage et contexte listés ici. V8 `NOT_MEASURED`. |
| Jour J | `action-attendance-registry-panel`, `use-action-attendance-registry`, API du registre, participation et visibilité titulaire. L'ID de registre est conservé entre Préparer, Jour J et Bilan ; bénévoles et inscrits `pending` ne voient pas la liste privée. | Tests comportementaux du panneau, HTTP et route de registre, claims, review, visibilité et tests de migration ; `EXECUTED_BEHAVIOR` et `STATIC_CONTRACT`. | Les tests ciblés passent dans le checkout partagé. Les migrations `20261122000014_private_action_attendance_registry.sql` (P1) et `20261123000003_action_attendance_claims_and_visibility.sql` (P2/P3) ont des tests de contrats statiques et des suites pgTAP présentes. La preuve PostgreSQL compatible de ces cibles n'est pas établie ici : `DB_SEMANTICS_NOT_EXECUTED`. V8 `NOT_MEASURED`. |
| Bilan mesures | `action-step-harvest`, `use-harvest-logic`, `payload-measurements`, `action-update-measurements` et moteur scientifique partagé ; inconnue, zéro, provenance, méthode, état et version de formule sont conservés sans second moteur. | Récolte déchets/mégots/photos, payload, mise à jour, provenance et `cigarette-butts-engine` ; `EXECUTED_BEHAVIOR`. | Les tests ciblés passent. Les assertions historiques v1/v2/v3 conservent 600 mégots/L en v3 et les facteurs 0,22/0,50/0,90 g par état, soit 0,132/0,300/0,540 kg pour 600 mégots. V8 `NOT_MEASURED`. |
| Bilan soumission | Hook de soumission, validation, éligibilité de finalisation et route Actions ; reprise/idempotence gardent l'action cible, et enregistrement, participation finale et publication restent distincts. | Validation, eligibility, récupération du brouillon, formulaire, route `route.submit` et publication ; `EXECUTED_BEHAVIOR`. | Les tests ciblés passent. Les chemins qui importent `action-declaration/model.ts`, `payload-preparation.ts` ou `lib/actions/types.ts` modifiés par d'autres lots ne sont pas attestés sur l'arbre exact de `main`. V8 `NOT_MEASURED`. |

La campagne de consolidation a exécuté 51 fichiers Vitest ciblés (455 tests,
tous réussis) au checkout dont `HEAD` est ce SHA. Le checkout partagé contient
76 chemins étrangers modifiés ou non suivis, dont `before/form.tsx`,
`action-declaration/model.ts`, `payload-preparation.ts` et `lib/actions/types.ts`.
Les tests sont donc une preuve `EXECUTED_BEHAVIOR` du worktree observé, pas une
attestation globale de l'arbre propre publié. `discover:related-tests` au même
SHA a fourni des candidats statiques d'import ; ses limites excluent notamment
les appels HTTP/RPC, SQL et associations hors imports.

Les P1/P2/P3 conservent les mêmes niveaux : P1 registre privé et frontière
`service_role` ; P2 claim `pending`, reprise/unicité, absence de recherche
nominative et liaison de la ligne présente ; P3 projection publique par
consentement titulaire, désactivée par défaut, révocable, et refus pour mineur,
`pending` ou action privée. Les tests de route couvrent ces décisions avec des
services simulés ; les fichiers pgTAP définissent les assertions de base. La
préflight Supabase `--dry-run` de cette réception est `BLOCKED` car
l'authentification CLI et l'identité distante ne sont pas vérifiées. Son
résultat ne prouve ni l'état distant ni l'exécution PostgreSQL. Le run SQL
historique `51310897084` documenté plus bas n'est pas promu en preuve P1/P2/P3
sans compatibilité d'empreintes et cibles démontrée.

Le catalogue `report:quality-index` a été généré sur le SHA indiqué : inventaire
et graphe sont présents et vérifiés ; la provenance Web de couverture est
`NOT_MEASURED / NO_FRESH_COVERAGE_REPORT`. Ses zones sont techniques
(`web:components:actions`, `web:lib:actions`, `web:app:api`, etc.) et ne
correspondent pas aux cinq découpes du parcours. Les anciens rapports aux SHA
`9191785f` et `c940079b` ne sont pas réutilisables pour cette base. Les quatre
métriques — statements, branches, functions et lines — sont donc
`NOT_MEASURED` pour chacune des cinq zones, par fichier et en agrégat ; aucun
fichier ne peut être classé à 0 % sur la base de l'absence de rapport. Les
fichiers de types purs restent soumis aux exclusions techniques déjà définies
plus bas. La cible informative de 80 % et `COVERAGE_ENFORCEMENT_SUSPENDED`
restent inchangés.

### Matrice de réception des scénarios critiques — lot `c7d2f395`

Cette matrice conserve le résultat observé sur le candidat publié. `PASS`
qualifie uniquement la couche nommée : les tests unitaires avec services mockés
ne prouvent ni l'authentification fournisseur ni l'application réelle des
politiques RLS. Les commandes locales ciblées ont été relancées après publication
dans le worktree partagé; leurs fichiers de test, runtime consommé et
configuration sont identiques au SHA indiqué, mais cette exécution n'est pas un
artefact d'exécution isolé du worktree.

| Scénario | Contrat CURRENT | Tests exécutés et niveau de preuve | Résultat et candidat |
| --- | --- | --- | --- |
| AuthN / AuthZ et rôles | [`authz-authn-regles.md`](../security/authz-authn-regles.md) | 6 suites Web (résolution, propriétés de rôles, bearer mobile, guards, accès aux actions, projection active); `EXECUTED_BEHAVIOR`. Mutation de `active-role-projection.test.ts` en retirant le filtre propriétaire Clerk : le test échoue (1 test en échec), puis repasse après restauration. | `PASS` comportement simulé et mutation détectée; intégration Clerk réelle `NOT_RUN`. SHA `c7d2f395841025d73a646737687d158ca899a603`. |
| Ownership et RLS | [`authz-authn-regles.md`](../security/authz-authn-regles.md), [gouvernance Supabase](../../apps/web/supabase/AGENTS.md) | Le test de projection ACTIVE_ROLE vérifie les filtres `select` et `update` du sujet Clerk; migration contracts statiques; `EXECUTED_BEHAVIOR` + `STATIC_CONTRACT`. Replay pgTAP sur Supabase éphémère, incluant `user-data-boundaries.pgtap.sql`; `INTEGRATION_PROOF`. | `PASS` couches applicative, statique et PostgreSQL ciblée; intégration Clerk réelle `NOT_RUN`. SHA candidat `c7d2f395841025d73a646737687d158ca899a603`, workflow `51310897084`. |
| Calculs scientifiques et géodésie | [`SCIENTIFIC_PROTOCOL.md`](../product/SCIENTIFIC_PROTOCOL.md) et contrats propriétaires | Propriétés géodésiques et impact terrain; Web 7 tests, Mobile inclus dans la suite ciblée de 52 tests; `EXECUTED_BEHAVIOR`. | `PASS` invariants exécutés; validation des facteurs scientifiques externes hors portée. SHA `c7d2f395841025d73a646737687d158ca899a603`. |
| Attribution des collectes | Contrats d'attribution Action et de répartition Mobile | Propriétés de balance et de déclaration Web, répartition Mobile, choix individuel/collectif et reprise réseau; `EXECUTED_BEHAVIOR`. | `PASS` : Web 19 tests et cas inclus dans les 52 tests Mobile; persistance/RLS reste portée par la preuve PostgreSQL en attente. SHA `c7d2f395841025d73a646737687d158ca899a603`. |
| Mesures individuelles et collectives | Contrats d'impact individuel et de répartition de collecte | Migration contracts individuels/collectifs et tests Mobile de participation; `STATIC_CONTRACT` + `EXECUTED_BEHAVIOR`. Replay PostgreSQL de `collection-part-distribution.pgtap.sql`, `action-participant-individual-impact-optimistic-concurrency.sql` et intégrité de collecte; `INTEGRATION_PROOF`. | `PASS` couches statique, cliente et PostgreSQL ciblée. Le scénario d’intégration SPOGOMI « composition-11-équipes-et-verrouillage » du run CI `51309715404` échoue avec HTTP 500 / SQLSTATE `23514`; contrainte précise non exposée, attribution non déterminée. SHA candidat `c7d2f395841025d73a646737687d158ca899a603`, workflow SQL `51310897084`. |
| Import de fichiers | Contrats d'import admin, Actions et SPOGOMI | Dry-run, route Actions, mesure SPOGOMI, préparation de tournoi et schémas; 5 suites, 50 tests; `EXECUTED_BEHAVIOR`. | `PASS` parsing/validation/route simulée; atomicité persistée et fournisseurs externes non prouvés par ces suites. SHA `c7d2f395841025d73a646737687d158ca899a603`. |
| Transactions et migrations | Contrats RPC CURRENT et [gouvernance Supabase](../../apps/web/supabase/AGENTS.md) | 5 migration contracts, 16 tests; `STATIC_CONTRACT`. Replay PostgreSQL isolé des écritures atomiques et de concurrence; `INTEGRATION_PROOF`. Les contrats SPOGOMI de frontière/capacité ont aussi passé sur le candidat documentaire `00954db6`. | `PASS` assertions statiques et replays PostgreSQL ciblés. SHA `c7d2f395841025d73a646737687d158ca899a603`, workflow `51310897084`; SPOGOMI SHA `00954db6c8fcf6e507dc09ba669798cc1e099176`, workflow `51312995467`, artefact SHA-256 `a48751e8f410a5a2560145e1433b1a965cb76066e917b86593c7fd32935985ff`. |
| Contrats API Web et Mobile | [`api-standard.md`](./api-standard.md), contrats API mobiles | 6 suites de routes Web, 37 tests, et tests client Mobile inclus dans la suite ciblée de 52 tests; `EXECUTED_BEHAVIOR`. | `PASS` payloads, codes et cas négatifs simulés; intégration fournisseur réelle non établie. SHA `c7d2f395841025d73a646737687d158ca899a603`. |

La preuve d'intégration SQL ciblée est publiée dans l'artefact GitHub Actions
`cleanmymap-supabase-sql-evidence` du run `51310897084` (candidat
`c7d2f395841025d73a646737687d158ca899a603`, SHA-256
`ab384b91e03a250ce1efda906eeef499098d0ab15283acd6455f3d7e58f46f7e`).
Les parcours navigateur E2E restent `SUSPENDED / NOT_RUN` par la politique en
vigueur et ne sont pas assimilés à un succès. La réception stricte du candidat
est `PARTIEL` : `NO_MEASURABLE_RUNTIME_PERIMETER` (lot tests/documentation
uniquement) et `DUPLICATION_NOT_MEASURED` / `DUPLICATION_EVIDENCE_UNVERIFIED`;
ces statuts sont indépendants des résultats comportementaux ci-dessus.

Les cas déterministes de bornes restent utiles à côté des propriétés générées.
Pour vérifier qu'une suite distingue une violation réelle, utiliser Stryker sur
un owner borné et ses tests sélectionnés ; son résultat reste une preuve de
mutation distincte d'un passage Vitest.

## Scénario comportemental Mobile : attribution de collecte

`apps/mobile/tests/collection-part-choice-runtime.test.tsx` protège le parcours
de choix individuel, collectif ou vers une structure après une action terminée.
Le test distingue une mesure individuelle d'une quote-part estimée, maintient
`NA` lorsque la mesure manque, exige l'identifiant d'une structure avant la
confirmation et vérifie que la révision source et la clé d'idempotence sont
conservées lors d'une reprise après erreur réseau.

## Couverture runtime et ratchet

La couverture est mesurée par le provider officiel V8 correspondant à la
version de Vitest installée (`@vitest/coverage-v8@4.1.12`). La commande :

```bash
npm run test:coverage
```

exécute la suite Vitest Web complète et produit le résumé JSON ignoré par Git
dans `apps/web/coverage/coverage-summary.json`, ainsi qu'une preuve liée au
candidat dans `apps/web/coverage/coverage-evidence.json`. Cette preuve contient
l'empreinte du candidat Git, de la configuration Vitest/coverage et de
l'environnement pertinent ; elle n'est réutilisable que si tous ces éléments
convergent. Le périmètre instrumenté est
le runtime testable sous `apps/web/src`. Les tests, déclarations `.d.ts`,
fichiers générés, les fichiers de types purs explicitement référencés dans la
configuration Vitest et les conventions d'entrée App Router Next (`page`,
`layout`, `loading`, `error`, `not-found`, `robots`, `sitemap`, `template`,
`default`, etc.) sont exclus. Les routes API et les modules métier restent
inclus ; aucune exclusion n'est motivée par une couverture faible.

Le Mobile dispose d'un producteur Vitest indépendant :

```bash
npm run mobile:coverage -- --measure
```

Pendant la suspension de l'enforcement, `quality:mobile-coverage` exécute les
tests sans instrumentation V8; il ne renouvelle donc pas les rapports. La
commande informative ci-dessus produit
`apps/mobile/coverage/coverage-summary.json`, son LCOV et sa preuve
`coverage-evidence.json` avec `scope: mobile`, sans réactiver le gate. Les agrégations et
préparations SonarQube consomment les rapports Web et Mobile séparément ; il
n'existe pas de couverture monorepo déduite par addition des deux résumés.
Une preuve est réutilisable uniquement pour le même SHA, la même configuration
et le même scope. `generate-module-test-metrics.mjs` applique la même règle aux
deux scopes et classe une observation non attestée sans la convertir en PASS.

Les producteurs Node et Python disposent également d'un mode de mesure
informative ciblée ou complète pendant la suspension (`--measure`), sans
réactiver de gate bloquant la publication :

```bash
npm run test:coverage -- --measure
npm run test:coverage:node -- --measure
npm run mobile:coverage -- --measure
npm run test:coverage:python -- --measure
```

`npm run test:coverage` sans `--measure` conserve le parcours de réception
Web existant; lorsque l'enforcement global est suspendu, il exécute les tests
sans instrumenter V8. Avec `--measure`, le full-suite Web produit des rapports
V8 et une preuve d'observation persistante, tout en laissant les seuils et le
gate en suspension. Une preuve issue d'un worktree dirty reste une observation
de ce worktree et ne devient pas une attestation du SHA committé.

## Politique ciblée de couverture runtime et objectifs de réception

La politique canonique de `scripts/checks/coverage-policy.mjs` impose les
seuils par fichier créé ou modifié dans le diff exact du candidat. La mesure
historique globale conserve son statut actuel et n'active pas ces seuils sur
tout le stock ancien.

Le gate local `npm run check:lot-quality` peut appliquer un plancher minimal de
lot distinct des cibles de réception : pour chaque fichier runtime Web ou Mobile
créé ou modifié parmi les chemins attribués, les tests Vitest directement liés
sont sélectionnés et V8 doit mesurer au moins 50 % sur les lignes et les
statements de ce fichier. Ce moteur est désactivé par défaut en local; l'activer
avec `--with-coverage` ou `LOT_QUALITY_WITH_COVERAGE=1`. Lorsqu'il est activé,
le contrôle utilise `vitest related` et limite `coverage.include` aux seuls
fichiers runtime du lot. Les scripts Node, tests, fichiers de configuration et
documentation ne sont pas instrumentés par cette règle.

Sans fichier runtime Web/Mobile, une mesure opt-in est `NOT_APPLICABLE`. Si
aucun test directement lié ne peut être exécuté, ou si V8 ne fournit pas ses
deux métriques, une mesure opt-in est `NOT_MEASURED` et le gate échoue avec une
action pour ajouter ou corriger un test ciblé. Une mesure sous 50 % sur les
lignes ou les statements échoue également. Sans opt-in local, la couverture du
gate reste `NOT_RUN`; les workflows CI exécutent toujours le runner ciblé Web
pour les changements dont le scope active `web-coverage`. Ces choix ne
modifient pas les cibles nominales, les métriques supplémentaires ni la
suspension des seuils `FULL` portée par `COVERAGE_ENFORCEMENT_SUSPENDED`.

La mesure Node ciblée sélectionne les suites liées et les suites non classées.
Un seul processus c8 collecte les résultats V8 des processus de test Node,
avec au plus trois fichiers exécutés simultanément. L'isolation par fichier,
le budget de 120 secondes, la détection de sélection incomplète et la vérification
du candidat propre restent applicables. Un timeout ou un test en échec invalide
la preuve.
Lors d'une matérialisation de candidat, les processus de test Node utilisent
Git directement et ne reçoivent pas l'identité ni le shim Git du matérialiseur.
Les fixtures conservent ainsi leurs dépôts et leur contexte indépendants.

Pour une mesure locale rapide, `npm run test:coverage:node -- --files=<fichier> --fast`
privilégie les imports directs et diffère les suites transitives ainsi que les
suites d’intégration explicitement classées. Le fichier `selection.json` du rapport indique les suites exécutées et
différées. Le résultat `DIAGNOSTIC_FAST` ne produit aucune attestation de
réception. Sans `--fast`, la sélection complète et ses contrôles restent requis
pour une preuve canonique et en CI.

### Objectifs Web (`COVERAGE_RISK_FAMILIES`)

| Famille primaire | Instructions / lignes | Branches | Fonctions |
| --- | ---: | ---: | ---: |
| Sécurité (`security`) | 90 % | 80 % | 90 % |
| Métier (`business`) | 80 % | 70 % | 80 % |
| API et persistance (`api-persistence`) | 80 % | 70 % | 80 % |
| UI présentative et autres modules (`ui-presentational`, `new-code-non-critical`, `unclassified`) | 70 % | 70 % | 70 % |

### Objectifs Node et Python (`NODE_PYTHON_RISK_FAMILIES`)

| Catégorie | Statements | Lines | Functions | Branches |
| --- | ---: | ---: | ---: | ---: |
| Sécurité, AuthZ, intégrité des données et preuves (`security-authz-integrity`) | 90 % | 90 % | 90 % | 80 % |
| CI, migrations, publication et gates critiques (`ci-migrations-publication`) | 90 % | 90 % | 90 % | 80 % |
| Métier, API et persistance (`business-api-persistence`) | 80 % | 80 % | 80 % | 70 % |
| Autres modules Node et Python (`other-node-python`) | 80 % | 80 % | 80 % | 75 % |
| UI présentative (`ui-presentational`) | 70 % | 70 % | 70 % | 70 % |

Pour Python (`maintenance/python/coverage.xml`, format Cobertura), seules les
métriques `lines` et `branches` sont publiées par l'outil : `statements` et
`functions` restent explicitement `NOT_MEASURED` (`COBERTURA_METRIC_NOT_PUBLISHED`)
sans bloquer la réception lorsque `lines` et `branches` respectent la cible.
Mobile conserve ses seuils existants (`80 %` sur les quatre métriques).

Les seuils s'appliquent à chacune des métriques applicables : statements,
lignes, fonctions et branches. Aucun taux moyen ou domaine agrégé ne compense
un fichier insuffisant. La cible nominale reste l'objectif qualité. Le gate
ciblé par fichier accepte une tolérance maximale de 5 points de pourcentage sous
chaque cible nominale, indépendamment pour chaque métrique ; un tel résultat est
affiché `PASS_WITH_TOLERANCE` avec le détail des métriques concernées. Un écart
supérieur à 5 points échoue et interdit la réception (`PARTIEL`). Cette
tolérance n'est appliquée qu'une fois au gate par fichier, ne se cumule pas avec
d'autres marges et ne constitue jamais un objectif nominal. Elle ne dispense
jamais de tests comportementaux des invariants critiques de sécurité,
d'autorisation, d'intégrité des données et de persistance, ni de preuves
PostgreSQL/RLS, concurrence ou E2E lorsqu'elles sont applicables. Les tests
artificiels, mocks neutralisant le comportement contrôlé, assertions
tautologiques ou faibles, et changements opportunistes des cibles nominales,
baselines, exclusions ou dénominateurs sont interdits.

### Restitution des mesures de couverture

Mesurer et vérifier chaque fichier du périmètre sur toutes les métriques
applicables. Dans le compte rendu, indiquer uniquement le nombre de fichiers
conformes à toutes leurs cibles nominales idéales sur le nombre de fichiers
du périmètre, par exemple `N/M fichiers conformes aux cibles idéales`. Omettre
ces fichiers du tableau détaillé, tout en conservant les mesures et leurs
preuves dans les rapports de validation.

Réserver le tableau détaillé aux fichiers sous au moins une cible nominale,
en erreur ou non mesurés. Pour chacun, indiquer les numérateurs, dénominateurs,
pourcentages et écarts disponibles, ainsi que le statut et la cause des données
manquantes. Une tolérance de gate ne rend pas un fichier conforme à sa cible
idéale. Une métrique non applicable doit être justifiée par la preuve de mesure.
Cette présentation ne modifie aucun seuil, baseline, exclusion ni contrôle de
réception.

### Regroupement des correctifs de couverture après revue

La mesure et les objectifs restent appliqués à chaque fichier créé ou modifié,
pour chaque métrique applicable, sans compensation par moyenne. Le regroupement
concerne uniquement l'émission des prompts correctifs après revue. Ne pas ouvrir
de prompt autonome uniquement pour la couverture d'un ou deux fichiers isolés.
Rattacher ces cibles au prochain passage utile du lot propriétaire existant
(par exemple OPT-031), ou regrouper les fichiers sous-couverts d'un même
sous-dossier ou d'une famille critique cohérente dans un unique prompt correctif.
Réutiliser l'identifiant canonique du lot ou un identifiant explicitement
attribué. Ne pas présenter de sous-identifiants inventés comme des lots du
backlog. Le regroupement ne modifie aucun seuil, baseline ou exclusion et ne
dispense pas de la réception conjointe couverture/duplication par fichier.

## Boucle obligatoire de développement, tests discriminants et réception runtime

<a id="corrections-runtime-apres-revue-de-commits"></a>

Cette politique universelle s'applique à ChatGPT, Codex, Gemini et à tous les
agents intervenant sur CleanMyMap pour **toute création ou modification runtime**
(y compris un prompt correctif rédigé après revue de commits). Les corrections
exclusivement documentaires restent exemptées de tests runtime artificiels.

### Distinction publication / réception

`COVERAGE_ENFORCEMENT_SUSPENDED` reste à `true` et la suspension E2E actuelle
(`scripts/ci/e2e-campaign-policy.mjs`) est conservée : aucun gate global ne
bloque la publication Git (`git commit`, `npm run publish:main`). En revanche,
**il est interdit de déclarer `TERMINÉ` ou `réceptionné` un lot runtime dont les
objectifs de tests ciblés par fichier, les scénarios comportementaux et les
preuves discriminantes ne sont pas atteints**. Les corrections conformes sont
publiées progressivement, mais le verdict reste `PARTIEL` tant que la réception
reste insatisfaite. Une simple progression de couverture ne permet jamais de
clôturer un lot.

### Boucle obligatoire

Pour chaque création ou modification runtime :

1. Identifier les owners, consommateurs directs et indirects, dépendances et
   invariants concernés.
2. Mesurer la couverture et la duplication initiales sur le périmètre attribué
   (`npm run audit:quality -- coverage-duplication`).
3. Cartographier tous les chemins pertinents, fonctions, conditions, branches et
   transitions.
4. Construire une matrice des scénarios attendus.
5. Ajouter les tests comportementaux positifs, négatifs, limites, erreurs,
   permissions, concurrence, idempotence et persistance applicables (sans
   introduire de nouveaux tests strictement identiques).
6. Couvrir également les chemins préexistants insuffisamment testés dans le
   périmètre directement concerné.
7. Exécuter les véritables points d'entrée et vérifier les contrats entre
   modules, scripts, workflows et services (pour Supabase : preuves
   PostgreSQL, pgTAP, RLS et concurrence sur environnements éphémères).
8. Mesurer la couverture et la duplication finales sur le périmètre attribué,
   traiter les duplications significatives dans les fichiers modifiés ou
   justifier les répétitions intentionnelles conservées, et poursuivre les
   ajouts jusqu'à atteindre les objectifs. La dette historique hors périmètre
   ne bloque pas une correction indépendante.

### Objectifs d'amélioration de la duplication (distincts des seuils bloquants)

- `runtime` : maintenir puis réduire progressivement sous **1 %** ;
- `tests` : atteindre moins de **3 %** ;
- `fixtures/data` : éviter toute régression injustifiée (`0` nouveau clone).

Ces objectifs d'amélioration orientent la trajectoire qualité sans remplacer les
seuils bloquants du ratchet canonique. Toute modification artificielle des
seuils, exclusions, baselines, assertions ou classifications est interdite.

Ne jamais s'arrêter au seul test de reproduction du défaut initial. Toute
exception résiduelle nécessite une justification précise et un arbitrage
explicite du propriétaire (`ownerApprovedBy` + `approvalRef`). Une mesure
indisponible reste `NOT_MEASURED`, jamais `PASS`.

### Qualité discriminante des tests

Pour chaque correction critique, démontrer que les tests détectent réellement le
défaut corrigé, par caractérisation avant/après ou mutation ciblée lorsque
possible (en réutilisant l'outillage existant `scripts/checks/check-mutation.mjs`
sans lancer de campagne globale systématique). Ne fixer aucun quota minimal de
tests ou de lignes de tests : privilégier la protection effective des
comportements.

### Contrôle automatique de réception (`npm run check:reception`)

Le contrôle `npm run check:reception` (`scripts/checks/check-reception.mjs` et
`scripts/checks/reception-gate.mjs`) vérifie automatiquement :

- le profil de réception : `development` par défaut, sélectionnable par
  `--profile=development`; `full` est sélectionnable par
  `--profile=full`, `--full` ou `--strict` (qui retourne aussi un code non nul
  si le verdict n'est pas `TERMINÉ`) ;
- en profil `development`, l'identité du candidat, l'attribution et l'intégralité
  du périmètre Git, les preuves comportementales applicables, l'intégration,
  les scénarios discriminants et les autorisations restent obligatoires. Les
  preuves globales V8 et duplication absentes sont explicitement
  `NOT_REQUIRED_IN_DEV`; une preuve fournie mais périmée ou invalide reste
  signalée et bloquante. Ce statut ne vaut jamais `PASS` ni `MEASURED` ;
- en profil `full`, les mesures V8 par fichier et les preuves de duplication
  attestées restent exigées avec les contrôles ci-dessous.

- les fichiers sous cible (refusant une couverture insuffisante malgré une
  progression, sans compensation par moyenne globale) ;
- les fichiers instrumentables omis par rapport au diff candidat ;
- les preuves périmées ou rattachées à un autre SHA candidat ;
- les métriques manquantes (`NOT_MEASURED` refusé, hors métriques Cobertura
  non publiées pour Python) ;
- les scénarios critiques non validés et preuves discriminantes manquantes (chaque
  preuve d'exécution exige un artefact vérifié rattaché au SHA candidat exact et
  portant un résultat effectif `PASS` / `exitCode: 0`, sans assimiler une
  commande déclarée à une preuve indépendante) ;
- les exceptions non autorisées (refusées sans arbitrage explicite) ;
- la duplication via les rapports attestés (`--coverage-duplication-report` ou
  `duplication`) : refus en cas de nouveaux clones injustifiés, de nouveaux tests
  strictement identiques, de duplications significatives non traitées dans les
  fichiers modifiés, de preuve absente ou périmée, de rapport `JSCPD_SCOPED_RUN`
  non rattaché au `candidateTreeSha` exact du candidat (`candidateTreeVerified`),
  ou de métriques/politique manipulées (sans bloquer sur la dette historique
  hors périmètre).

Ce contrôle est informatif pour la publication et **ne doit jamais devenir un
hook bloquant le push**.

Les exigences de réception ci-dessus sont normatives ; la présence d'un
contrôle automatique ne garantit pas encore qu'il vérifie toutes ses preuves.
Au SHA `80507611`, les chemins déclaratifs du CLI, la qualification des
exceptions et la validation de certains rapports conjoints ne suffisent pas
à établir une attestation indépendante. Le verdict automatique seul ne
dispense donc pas de la revue des preuves.

#### Durcissement de la réception conjointe (PLAN)

La réception doit être vérifiable indépendamment du JSON soumis. Lier le
diff attribué à un parent et un candidat vérifiés ; refuser une base absente,
arbitraire ou un périmètre artificiellement réduit. Sélectionner également les
tests modifiés et les changements non instrumentables pertinents pour la
duplication. Les suppressions et renommages conservent leur traçabilité.
Une absence de fichier applicable ou de métrique ne vaut pas PASS.

Réutiliser les producteurs et validateurs d'artefacts existants : vérifier
les SHA/arbre, hashes, empreintes de politiques, versions, sélections effectives,
résultats d'exécution et rapports sources. Une projection conjointe doit
dériver ses données des rapports validés, et non leur substituer des valeurs
déclarées. Le résultat d'un scan jscpd, son ratchet et sa réception de lot
sont des états distincts ; les fingerprints sont qualifiés dans leur catégorie
et sur les occurrences pertinentes.

Les métriques avant/après proviennent de références compatibles et sont
rapportées par fichier sans compensation globale. Un dénominateur nul doit
être prouvé par le rapport instrumenté ; une métrique non publiée (notamment
Cobertura) est distinguée d'une absence de mesure. La tolérance de couverture
reste distincte de l'atteinte nominale et d'un arbitrage propriétaire.
Les scénarios et preuves discriminantes sont liés à une exécution réelle.
Une approbation propriétaire doit provenir d'une source indépendante du rapport
soumis et couvrir le fichier, la métrique et l'écart exacts.

Tester la CLI et les producteurs avec des rapports fabriqués, des fichiers
omis, des preuves incompatibles, des approbations inventées et des métriques
invalides, ainsi qu'avec un rapport effectivement produit et vérifié.
La détection de tests identiques suit le contrat structurel décrit dans
[Duplication et structure](./testing-quality-structure.md).
Le producteur distingue aussi les modules propriétaires des symboles importés
utilisés dans le corps : deux appels homonymes vers des owners différents ne
sont pas qualifiés comme tests identiques, tandis que le même scénario visant
le même owner reste détectable.
Aucun nouveau hook de publication ni levée de suspension n'est introduit.
Les critères d'acceptation restent ceux de la boucle obligatoire ci-dessus.

#### Classification de risque actuelle (CURRENT)

L'implémentation attribue chaque fichier Web instrumentable à un owner primaire
déterministe : sécurité d'abord, puis API/persistance, métier, UI explicitement
présentative, les chemins explicitement qualifiés non critiques, ou
`unclassified` lorsque la qualification manque. Les règles sont ordonnées dans
le moteur unique ; un fichier peut correspondre à plusieurs préfixes
historiques, mais une seule famille de risque reçoit ses métriques.
Les routes `src/app/api/**` restent donc dans la mesure et sont attribuées à
`api-persistence`, sauf les routes d'account qui relèvent prioritairement de la
sécurité. La projection historique `persistence` conserve son préfixe API pour
ne pas invalider la baseline actuelle ; elle reste une vue informative de
compatibilité et ne doit pas être additionnée aux familles de risque.
La vue historique `actions` peut conserver son préfixe large
`src/components/actions/` pour la compatibilité des baselines. Dans le moteur
de risque, ce préfixe qualifie explicitement les composants du workflow métier
des actions ; cette qualification est une attribution de responsabilité par
préfixe, pas une preuve détaillée indépendante pour chaque fichier. Les règles
plus spécifiques et l'ordre de priorité restent la source de l'attribution
primaire.

Les propriétaires sensibles connus sont explicitement qualifiés dans le moteur,
notamment le fournisseur de jetons Clerk/Supabase, les contrats runtime Chat,
la gestion des rôles d'administration, le langage d'autorisation serveur, la
préparation métier SPOGOMI et la transition de modération. Les primitives
`src/lib/time/civil-date.ts` et `src/lib/time/utc-runtime.ts` relèvent du
métier ; le répertoire `src/lib/time/` n'est donc pas qualifié globalement en
UI. Les services communautaires de pagination et de lecture sont attribués à
`api-persistence`, tandis que la similarité relève de `business` selon leurs
responsabilités exécutées.

Les fichiers instrumentables non reconnus par une règle explicite restent
dans `unclassified` et reçoivent le seuil générique de 70 % sur les quatre
métriques. Ils ne sont ni omis ni traités comme non concernés.

## Cartographie fonctionnelle des déficits

Le rapport `coverage-final.json` complète résumé et LCOV par les positions exactes Istanbul. Son SHA est lié à
`coverage-evidence.json` schema 4. Ne jamais déduire les statements des lignes ni confondre 0 % avec une
mesure absente ou périmée.

Le quality index réutilise le graphe architectural `runtime > domaine > sous-domaine > fichier > symbole/bloc`
. Additionner les compteurs avant le ratio, séparer Web et Mobile. Un test direct commun forme un groupe de
contrat ; une dépendance partagée ne fusionne pas les zones. `testAttribution: COMPLETE` exige un graphe
vérifié au SHA sans import interne non résolu ; `INCOMPLETE` et `UNVERIFIED` ne prouvent pas l’absence de
tests.

Le catalogue autonome utilise inventaire Git, architecture et couverture fraîche, avec provenances `inventory`
, `architecture` et `coverage` . Une source absente reste `NOT_MEASURED` . Le catalogue est informatif ;
l’index complet conserve les cinq gates, auxiliaires présents et agrégat `all` .

~~~bash
npm run report:quality-index -- --catalog --sha=<SHA> --output=artifacts/coverage-publication/<SHA>/web/zone-catalog.json --runtime=web
npm run report:quality-index -- --offline --sha=<SHA> --run-id=<runId>
npm run report:quality-index -- --zones --index=<index.json> --runtime=web --domain=components --subdomain=actions --zone=web:components:actions
~~~

La consultation ne lance aucun test. La mesure volontaire Web exige un index vérifié à HEAD, un candidat
propre et une zone unique ; elle exécute les consommateurs `vitest related` , échoue sans test consommateur et
conserve rapport, manifeste et observation sous
`artifacts/coverage-publication/<SHA>/web/zone-observations/<id>/` . Elle reste informative, sans gate ni
levée de suspension.

~~~bash
npm run report:quality-index -- --zones --index=<index.json> --zone=web:components:actions --measure --base-ref=<SHA-complet>
~~~

Exclusions techniques : tests, `__tests__` , déclarations `.d.ts` , générés, types purs explicitement listés
et entrées App Router (`page`, `layout` , `loading` , `error` , `not-found` , `robots` , `sitemap` ,
`template` , `default` ). Aucune exclusion pour faible couverture.

Snapshots descriptifs : [27 novembre](../operations/audits/coverage-reference-2026-11-27.md) ,
[matrice](../operations/audits/coverage-reference-2026-11-27.json) ,
[métriques modules](../operations/audits/module-test-metrics.json) ,
[26 octobre](../operations/audits/coverage-reference-2026-10-26.md) ,
[matrice octobre](../operations/audits/coverage-reference-2026-10-26.json) ,
[26 novembre](../operations/audits/coverage-reference-2026-11-26.md) . Les observations non attestées restent
`EVIDENCE_UNVERIFIED` ou `OBSERVED_NOT_ATTESTED` . Une nouvelle empreinte de classification invalide les
rapports incompatibles, sans changer les baselines.

### Classification P2-A — photographie HISTORY du 27 octobre 2026

Reclassification de 1 445 fichiers auparavant non classifiés sur 2 326 fichiers Web. Aucun gain de couverture
démontré ; empreinte de classification modifiée. Le snapshot du 26 octobre reste inchangé. Données historiques
détaillées conservées dans Git au SHA `04ffefa182dfe77353b57b81ae6bd3e8966080ba` de ce document. Elles ne
constituent ni une baseline courante ni une preuve de couverture actuelle.

### Photographie mesurée HISTORY du 31 octobre 2026 — cible 80 %

Photographie du SHA `e99974f003c62def97073732f5591eaac69ba19d` : Web et Mobile mesurés séparément, Node
`DIAGNOSTIC_ONLY` après trois tests en échec, Python sans statements/functions. Rapports historiques non
comparables à une mesure ciblée actuelle. Données historiques détaillées conservées dans Git au SHA
`04ffefa182dfe77353b57b81ae6bd3e8966080ba` de ce document. Elles ne constituent ni une baseline courante ni
une preuve de couverture actuelle.

#### Déficits Web observés par fichier

Les localisations LCOV et dénominateurs détaillés appartiennent à la photographie historique. Utiliser les
rapports frais pour sélectionner les branches réelles ; aucun taux agrégé ne remplace la preuve par fichier.
Données historiques détaillées conservées dans Git au SHA `04ffefa182dfe77353b57b81ae6bd3e8966080ba` de ce
document. Elles ne constituent ni une baseline courante ni une preuve de couverture actuelle.

#### Classement du potentiel de traitement

Classement historique par branches non couvertes, fonctions, statements, lignes puis chemin. Il indique un
volume observé sans garantir un gain. Données historiques détaillées conservées dans Git au SHA
`04ffefa182dfe77353b57b81ae6bd3e8966080ba` de ce document. Elles ne constituent ni une baseline courante ni
une preuve de couverture actuelle.

#### Plan HISTORY de campagnes vers 80 %

Les campagnes sont ordonnées par risque et responsabilité, en priorisant les
contrats AuthN/AuthZ, API/persistance, modération et géométrie avant la UI
présentative. Les gains et les déficits résiduels après campagne sont
`NON MESURÉS` : ils devront être recalculés après l'exécution des tests ; aucun
gain prévisionnel n'est déduit du volume de lignes.

| Priorité | Campagne indépendante | Périmètre / invariants | Preuve attendue | Gain et résidu |
| ---: | --- | --- | --- | --- |
| P0 | Sécurité et frontières privées | `use-chat-shell-*`, account, creator inbox, `app-errors`, routes API ; AuthN/AuthZ, erreurs 4xx/5xx, no-store et absence de fuite | tests comportementaux Web + routes HTTP | `NON MESURÉ` jusqu'au run |
| P1 | Actions et soumission | formulaire de promotion, action-buddy, past-actions, before workflow ; rôles actifs, transitions, idempotence, erreurs de persistance | tests composant/API et fixtures canoniques | `NON MESURÉ` jusqu'au run |
| P1 | Cartographie et exports | `actions-map-export.utils`, map-feed et géométrie ; topologie, GeoJSON, données absentes et export | tests de contrat et intégration locale | `NON MESURÉ` jusqu'au run |
| P1 | SPOGOMI et modération | admission card/panels, review/closure/import routes ; autorisation, transitions et refus | tests HTTP/route + contrats de service | `NON MESURÉ` jusqu'au run |
| P2 | Communauté et apprentissage | action-needs, trash-spotter, quiz, gamification ; projections, états vides et branches de contenu | tests comportementaux ciblés | `NON MESURÉ` jusqu'au run |
| P3 | UI présentative | navigation ribbon/theme, feedback callout et composants sans effet métier | tests de rendu/interaction, sans déplacer les seuils métier | `NON MESURÉ` jusqu'au run |

Après chaque campagne, le même producteur et le même moteur doivent être
rejoués ; l'acceptation est le compteur exact `covered / total`, la preuve
candidate du même SHA, zéro test échoué et le recalcul indépendant des quatre
métriques. Une couverture Vitest ne constitue toujours pas une preuve
`EXECUTED_DB_CONTRACT` pour PostgreSQL/RLS/RPC/triggers, ni une preuve Clerk,
production ou d'intégration SonarQube Cloud.

Les métriques globales Web, mobile, Node et Python restent des indicateurs de
suivi ; cette politique ne crée aucun objectif global obligatoire de 70 % ou
80 %, et ne remplace aucune baseline sans nouvelle mesure fiable ratifiée.
Pour Supabase SQL, RLS, RPC et triggers, la couverture Vitest de lignes n'est
pas une preuve : les invariants critiques exigent un `EXECUTED_DB_CONTRACT`
réel, conformément aux niveaux de preuve de `TESTING.md`. En l'absence de cette
exécution, le compte rendu doit conserver `DB_SEMANTICS_NOT_EXECUTED`.

## Exécution substantielle des macro-lots de couverture

Cette section s'applique à tout lot de couverture qui vise plusieurs fonctions,
routes, services, propriétaires runtime ou invariants métier. Elle ne transforme
pas une correction locale en campagne globale. Pour les prompts correctifs après
revue de commits, la portée ciblée définie dans « Corrections runtime après revue
de commits » s'applique aussi lorsqu'une seule régression a déclenché le travail.
Les changements exclusivement documentaires restent hors de ce périmètre.

### Matrice d'acceptation obligatoire

Avant la première modification, le lot établit une matrice bornée, à partir du
`main` réellement inspecté, des instructions de dépôt applicables, des contrats `CURRENT`
et des tests existants. Pour chaque objectif ou invariant retenu, la matrice
contient au minimum :

| Champ | Contenu attendu |
| --- | --- |
| Objectif / invariant | propriété métier ou technique à démontrer |
| Owner runtime | fichier ou module canonique qui prend la décision |
| Preuve existante | tests, assertions et niveau de preuve réellement exécuté |
| Lacune | scénario absent, assertion trop faible ou branche non exercée |
| Risque | impact sécurité, données, métier, concurrence ou confidentialité |
| Validation | suite ciblée, mesure, contrat PostgreSQL ou autre preuve requise |

La présence d'un fichier de test ne vaut pas couverture comportementale : la
matrice examine les assertions, les effets observables et les chemins réellement
exécutés. Elle inclut, lorsque le contrat le requiert, les chemins positifs et
négatifs, l'identité ou le rôle insuffisant, la ressource étrangère, l'entrée
invalide, les erreurs de dépendance et de persistance, la reprise, le retry,
l'idempotence, la concurrence, les projections et l'absence d'effets indus.

### Règle d'exécution complète

Revenir à la matrice après chaque correction, compléter les chemins et propriétaires encore non traités,
exécuter les validations applicables et mesurer le même périmètre si la couverture est un objectif. Une
publication intermédiaire reste partielle jusqu'à la STOP CONDITION globale.

### Tests à valeur métier

Les assertions portent sur résultats, mutations, effets et données exposées. Couvrir les refus, limites,
erreurs, concurrence et idempotence applicables. Pour les règles numériques, distinguer valeur absente, zéro,
négatif, dénominateur absent et valeurs autour du seuil. Pour les mutations, vérifier aussi l'absence
d'écriture privilégiée après refus. Les mocks neutralisant le comportement, snapshots non analysés, scénarios
supprimés et tests artificiels sont interdits.

### Validation ciblée et réutilisation

Appliquer les deux paliers du
[guide de validation](validation-execution-guardrails.md#validation-en-deux-paliers).
Les mesures intermédiaires ne remplacent pas les preuves par fichier du candidat
final. Un scan réutilisé conserve son SHA et sa provenance. Vérifier les
empreintes de l’outil, de la configuration et des fichiers concernés avant de
l’accepter. Une entrée modifiée invalide la mesure correspondante.

### Mesure comparable et limites de preuve

Comparer même projet, périmètre, méthode, configuration et exclusions. Conserver SHA et quatre ratios
`covered / total` par fichier, ainsi que les branches critiques non exercées. Une mesure ciblée ne remplace
pas une mesure globale requise. `NOT_MEASURED` , `NOT_RUN` , `BLOCKED_*` , `FAIL` et
`DB_SEMANTICS_NOT_EXECUTED` ne valent jamais PASS. Ne pas modifier baseline, seuil ou dénominateur pour
améliorer un résultat.

### Clôture ciblée HISTORY des lots Web et Mobile — 22 novembre 2026

Bilan historique ciblé sur les commits `e046996` , `6d623eb` , `81cd574` et `e174cd8` . Web : 101 tests sur
six owners, branches résiduelles 8/18 et 27/41. Mobile : 402 tests dans 45 fichiers, cinq helpers
tests/support instrumentés ; deux écrans restaient sous 80 %. `expo-doctor` échouait à 20/21, le scénario E2E
de partage était `NOT_RUN` . Les mesures avant/après et les limites sont conservées dans Git au SHA
`04ffefa182dfe77353b57b81ae6bd3e8966080ba` de ce document. Ces résultats ciblés ne démontrent aucune
couverture globale.

### Porte de clôture et livrable

Avant `VERDICT_REVIEW: terminé`, le compte rendu répond explicitement à ces
questions :

1. Tous les objectifs et propriétaires du périmètre ont-ils été traités ?
2. Quels nouveaux tests protègent chaque invariant retenu ?
3. Quelles branches critiques restent sans preuve ?
4. Quels fichiers runtime ont réellement gagné en couverture ?
5. Quels échecs sont préexistants, parallèles, introduits ou bloquants ?
6. Les validations et niveaux de preuve sont-ils correctement qualifiés ?
7. Le candidat publié et la convergence du `main` ont-ils été vérifiés ?

Si un objectif important, un fichier sous cible, une métrique manquante ou une
preuve indispensable reste non traité, le verdict est `PARTIEL` ou `BLOQUÉ`, même
si les tests exécutés sont verts et que le commit est publié. Chaque bilan
runtime fournit obligatoirement :

- les fichiers concernés et leur catégorie de risque ;
- les quatre métriques applicables avant/après, par fichier, avec numérateurs et
  dénominateurs (`covered / total`) ;
- les nouveaux scénarios comportementaux réellement exécutés ;
- les preuves discriminantes et d'intégration pertinentes ;
- les déficits résiduels et exceptions autorisées (avec référence d'arbitrage) ;
- le verdict de réception (`TERMINÉ`, `PARTIEL` ou `BLOQUÉ`) lié au candidat
  exact et contrôlable par `npm run check:reception`.

Cette porte de clôture reste proportionnée : elle n'impose ni `FULL`, ni une
quantité arbitraire de tests, ni une nouvelle abstraction de harness. Elle
interdit seulement de présenter un sous-ensemble validé comme l'achèvement
d'un objectif de couverture plus large.

### Garde progressive et activation explicite

La politique `COVERAGE_ENFORCEMENT_POLICY` de `scripts/checks/coverage-policy.mjs` distingue `OBSERVE` et
`ENFORCE` . Depuis le 29 novembre 2026, `COVERAGE_ENFORCEMENT_SUSPENDED = true` rend les mesures informatives
pour tous les scopes. La reprise exige une instruction explicite, sans modification de seuil, baseline,
exclusion ou ratchet. Les preuves comportementales et d’intégrité restent requises.

Hors suspension, seuls les scopes activés `ENFORCE` bloquent. Une activation exige policyVersion, version et
SHA source complet, seuil et mesure implémentée. Un rapport absent, invalide, périmé, incomplet ou
incompatible échoue ; `NOT_MEASURED` et `UNAVAILABLE` obligatoires ne valent jamais PASS. Les comparaisons
historiques `PASS_WITH_GRACE` et `INFORMATIVE_REGRESSION` ne neutralisent pas un échec du gate. Node et Python
restent OBSERVE ; Web candidateFiles et Mobile sont OBSERVE sous suspension.

En Web ciblé, conserver les mesures conformes ou tolérées et remesurer les seuls fichiers déficitaires, avec
LCOV complet et SHA/base exacts. Un diff cumulé inférieur à 100 lignes peut être `EXEMPT_SMALL_DIFF` sans
valoir PASS. Les changements critiques, binaires, générés et lockfiles restent mesurés ; un déficit
obligatoire empêche l’exemption. À partir de 100 lignes, la preuve par fichier est obligatoire hors
suspension. FULL/RELEASE gardent leurs exigences globales.

Web, Mobile, Node (`scripts/coverage/`) et Python (`maintenance/python/coverage.xml`) restent séparés. SQL/RLS/RPC/triggers exigent une preuve PostgreSQL exécutée.

### Preuve de publication et rattachement au candidat

[AGENTS.md](../../AGENTS.md) R05 régit la publication et les hunks étrangers. Un échec global préexistant ne
peut être écarté qu’avec preuve sur la base et indépendance du candidat. Une régression introduite ou une
dépendance affectée non validée reste bloquante. FULL/RELEASE_READY conservent leurs exigences globales. La CI
post-push ne bloque pas rétroactivement une publication.

Le validateur `scripts/ci/coverage-publication.mjs` vérifie SHA, arbre, configuration, empreintes des
fichiers, résumé et LCOV. `WORKTREE` exige HEAD, main et worktree cohérents ; `DYNAMIC_CANDIDATE` utilise
l’arbre exact. Web dérive les fichiers du diff base→candidat de chaque commit envoyé, même annulé ensuite,
sans allowlist réductrice. La preuve lie sources, tests, politique et quatre dénominateurs par fichier. Les
documents seuls n’exigent pas de V8 ; les changements de moteur, policy, publisher et workflow exigent leurs
contrôles de gouvernance et sécurité. SQL exige PostgreSQL.

Les preuves sous `artifacts/coverage-publication/<SHA>/<scope>/` sont ignorées par Git. Réutiliser le même
SHA, ou pour Web la même base et le même arbre vérifiés par le gate avec tests comportementaux réexécutés. Une
preuve absente, modifiée ou incompatible échoue en ENFORCE et reste informative sous suspension. Aucune preuve
ne modifie baseline, classification ou exclusion.

Pour les mesures ciblées Node, Mobile et Python, une matérialisation dynamique vérifiée conserve les
rapports et les sorties d’exécution sous `artifacts/coverage-publication/<SHA>/targeted-*/` avant sa
suppression. Le manifeste conserve le SHA et la commande d’origine. La réception vérifie les empreintes
des rapports et sorties, la sélection complète des tests, la configuration et les versions des outils.
Deux commits distincts peuvent partager une mesure ciblée uniquement si leur parent unique et leur arbre
Git sont identiques. Le SHA attesté reste celui de l’exécution et figure dans `coverageProvenance` avec
le SHA candidat vérifié. Des preuves indépendantes peuvent couvrir
une partie du périmètre demandé, avec vérification de chaque sélection complète. Les fichiers restants
demeurent non mesurés. Un checkout modifié ne constitue pas une attestation du SHA.

La réception exécutée sur un candidat dynamique vérifié résout les attestations Git et les preuves
publiées dans le dépôt canonique. Les diagnostics de preuve indiquent la cause d’un rejet ou d’une
absence. La présence d’un rapport seul ne remplace ni la preuve d’exécution ni l’attestation Git.

Schéma v3 : rapprocher clés JSON et `SF:` LCOV par chemin POSIX relatif ; rejeter collisions et ambiguïtés.
`summarySha256` couvre le résumé canonique, `summaryRawSha256` et `lcovSha256` les octets bruts. Le lecteur
accepte v2 avec son calcul historique ; les producteurs émettent v3. `coverage-diagnostics.json` sous le scope
Web distingue tests échoués, déficit et preuve invalide, avec fichiers, métriques et suites. Il réutilise LCOV
sans relancer Vitest et est téléversé séparément en cas d’échec.

En CI, `web-tests` et `web-coverage` transportent ensemble `apps/web/coverage/**` et la preuve de publication.
FULL exécute `quality:coverage` global. `npm run quality:coverage -- --from-existing-summary` ne relance pas
Vitest ; sous suspension, une preuve invalide reste `NOT_MEASURED` . Les étapes CI de duplication et cycles
utilisent `continue-on-error: true` pour conserver les preuves ; le résumé exige SHA candidat et baseline
ancêtre pour PASS/PASS_WITH_GRACE. `SKIPPED_BY_POLICY` ne vaut pas PASS. Un FAIL ou une preuve invalide fait
échouer web-quality.

Pour les lignes modifiées :

~~~bash
node scripts/checks/check-coverage.mjs --base-ref=<commit-ou-ref> --current-ref=<commit-ou-ref>
npm run quality:coverage
npm run quality:mobile-coverage
~~~

Base vérifiable obligatoire. Sans base, ligne instrumentable ou LCOV complet :
`COVERAGE_CHANGED_LINES_STATUS: NOT_MEASURED` . `DA:<ligne>,0` indique zéro mesuré. Lignes non critiques :
minimum 80 %, cible 90 % ; critiques : 90 %. `unclassified` reste non mesuré jusqu’à qualification. Seules les
lignes non exécutables démontrées sont exclues ; comparer les ratios sans arrondi. Cette méthode reste OBSERVE
jusqu’à ratification du coût, de la reproductibilité et de l’identité.

Le ratchet global `scripts/checks/coverage-baseline.json` est issu du SHA
`a900d227041b1dcd39cf9a971b4fa31d8eb1e643` (18 septembre 2026) : statements 56,86 %, branches 47,22 %,
functions 57,19 %, lines 57,39 %. Marge globale 0,25 point, effective au minimum d’une unité
`100 / baseline.total` . Domaines `auth-authz` (0,25 point), `actions` , `formalities` , `route-calculs` ,
`persistence` (0,75 point chacun) suivent la même règle. Comparer les ratios exacts. `PASS_WITH_GRACE` et
`INFORMATIVE_REGRESSION` restent informatifs, sans modification automatique. Baseline absente ou obsolète :
comparaison `UNAVAILABLE` en OBSERVE, échec si obligatoire en ENFORCE. Toute amélioration de baseline exige
ratification explicite.

Mobile : `apps/mobile/vitest.config.ts` exclut tests, déclarations et vendor, mais instrumente `tests/support`
. Baseline indépendante `scripts/checks/coverage-mobile-baseline.json` , SHA
`5c0a7bde2193fe4ac88241bc0f06aa5bab6068c2` : statements 420/883 (47,56 %), branches 196/485 (40,41 %),
functions 114/238 (47,89 %), lines 396/804 (49,25 %). La preuve `apps/mobile/coverage/coverage-evidence.json`
et `artifacts/coverage-publication/<SHA>/mobile/` lie SHA, configuration, résumé et LCOV. Tests, sécurité,
typecheck et lint restent indépendants.

Vitest Web/Mobile, c8/V8 Node et coverage.py Python ont des périmètres séparés. SonarQube recalcule ses
dénominateurs sur les rapports importés ; comparer seulement méthode, fichiers, exclusions et dénominateurs
compatibles, sinon `NON_COMPARABLE` .

Les générateurs informatifs conservent leurs contrats sans gate supplémentaire. `module-test-metrics` schema 4
(`scripts/reports/generate-module-test-metrics.mjs`, `scripts/reports/test-quality-signals.mjs` ) distingue
campaignCompleteness, proofQuality et diagnostics, suites statiques et exécutions, signaux heuristiques et
défauts attestés. `coverage-insights` (`scripts/checks/check-coverage-insights.mjs`) publie
differentialCoverage avec base ou NOT_MEASURED. `quality-index` (`scripts/reports/quality-index-triage.mjs`)
dérive triage.testQuality des mesures. `cicd-metrics-report` (`scripts/reports/cicd-metrics-report.mjs`)
compare coût et fiabilité par workflow, SHA, OS et périmètre, en distinguant annulation, infrastructure, échec
persistant et résultats incomplets.

### Rapports de couverture importés par SonarQube Cloud

Le workflow manuel `sonarqube-manual.yml` produit quatre rapports distincts
avant le scan : les LCOV Web et mobile générés par Vitest, le LCOV Node généré
par `c8` à partir de la suite `node:test` des répertoires `scripts/` et
`apps/web/scripts/`, et le rapport Cobertura XML de `coverage.py` pour
`maintenance/python/src` et `maintenance/python/scripts`. Les tests, fixtures
et fichiers de test sont exclus du périmètre Node ; les tests Python ne sont
pas une source instrumentée.

Les chemins déclarés dans `sonar-project.properties` restent la source
canonique. `scripts/checks/prepare-sonarqube-coverage.mjs` possède deux modes.
Le mode `STRICT`, utilisé par les producteurs, échoue si un rapport est
absent, vide, pointe vers un fichier inexistant, ne contient aucune mesure de
ligne, ou si les sources et métriques LCOV ne correspondent pas à leur résumé
JSON. Le même contrôle vérifie les classes et mesures du rapport Python.

Le workflow manuel sépare la préparation des couvertures du scan. Les quatre
producteurs sont indépendants et un échec reste publié comme `FAIL`. Un rapport
n'est téléversé que si son producteur et sa validation stricte ont réussi ; un
LCOV partiellement écrit après un échec n'est jamais récupéré. Le job d'analyse
canonique utilise le mode `SONAR_FULL` : les quatre producteurs, les quatre
validations, les rapports importables et leur provenance du même SHA/run sont
nécessaires avant d'autoriser le scanner. Le mode `SONAR_PARTIAL` reste
disponible pour un diagnostic indépendant, mais il n'autorise plus une nouvelle
publication sur le projet SonarQube canonique.

En mode `FULL` explicite de `ci.yml`, le garde-fou final attend les cinq jobs
de tests `web-tests`, `web-coverage`, `mobile-validation`, `node-coverage` et
`python-validation` en état `success`. Pendant la suspension, les artefacts V8
peuvent manquer et leur provenance n'est pas vérifiée par ce garde-fou ; un job
de tests absent, `skipped`, annulé ou en échec reste bloquant.

Les résultats indépendants sont affichés sous la forme :

```text
SONAR_ANALYSIS_STATUS: COMPLETE | FAILED | NOT_RUN
SONAR_COVERAGE_STATUS: COMPLETE | PARTIAL | UNAVAILABLE
SONAR_TESTS_STATUS: PASS | FAIL | NOT_RUN
SONAR_INTEGRITY_STATUS: PASS | FAIL | NOT_RUN
ANALYZED_SHA: <sha>
```

Pour chaque domaine, la preuve indique le producteur, le validateur,
l'import ou l'omission et sa raison. Une analyse `COMPLETE` avec une couverture
`PARTIAL`, des tests `FAIL` ou une intégrité `FAIL` est refusée par la
finalisation et ne constitue pas une publication canonique valide.
`SONAR_INTEGRITY_STATUS: PASS` exige que chaque rapport importé soit validé et
rattaché au même SHA et au même `run_id`; un rapport absent, corrompu, malformé
ou d'une autre provenance est omis, documenté dans le manifeste et empêche le
mode `SONAR_FULL`. Les artefacts sont nommés avec le `run_id` et rattachés au
SHA exact du workflow.
Le manifeste final permet de retrouver le SHA réellement analysé et les
couvertures effectivement transmises. Une couverture partielle ne peut pas
devenir, sans qualification, une nouvelle référence comparable pour la
couverture globale SonarQube Cloud.

Les rapports locaux sont des artefacts ignorés (`apps/*/coverage/`,
`scripts/coverage/` et `maintenance/python/coverage.xml`). Ils décrivent la
couverture observée par la candidate exécutée, pas le nouveau score SonarQube
Cloud : seul un scan réel peut confirmer l'import et le score final. Les
fichiers exécutables non chargés par les tests restent présents dans le
rapport Node avec une couverture nulle lorsque `c8 --all` les découvre ; les
scripts opérationnels nécessitant des services externes, et les modules
Python hors des deux racines instrumentées, restent des limites de preuve
explicites.

### Preuves d’exécution des scénarios de réception

Les scénarios et preuves discriminantes exigent un SHA candidat complet, un code
sortie nul et un artefact de commande vérifiable. Depuis un checkout propre,
`node scripts/checks/execution-evidence.mjs --artifact artifacts/validation/<run>.json -- <exécutable> [arguments...]`
exécute la commande sans shell et produit le JSON ainsi que les sorties standard
et erreur hachées. Le rapport de réception référence le JSON par son chemin et
son SHA-256 et reprend le vecteur `argv` exact et le SHA du candidat. Le champ
`command` sert uniquement à l’affichage. La vérification en ligne de commande
accepte `--argv-json <tableau JSON>`. Une référence historique dépourvue de
`argv` reste vérifiable si le consommateur fournit indépendamment le vecteur
attendu et qu’il correspond exactement à celui de la preuve V1. Le texte seul
ne permet pas de retrouver les limites des arguments. Une déclaration de
commande ou un JSON de statut seul ne constitue pas une preuve d’exécution.
Les empreintes contrôlent la cohérence des fichiers fournis et ne constituent
pas une attestation cryptographique de leur auteur.
