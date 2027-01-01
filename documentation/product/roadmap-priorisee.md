# Roadmap priorisée — CleanMyMap

> **Statut : `CURRENT` — cadrage stratégique, distinct de l'exécution.** Ce
> document fixe l'ordre de priorité produit et les critères d'arrêt globaux.
> L'exécution opérationnelle passe par la file canonique référencée dans
> `AI_WORKFLOW.md`. Aucun jalon n'est présumé livré sans preuve séparée ; les
> contrats runtime, juridiques et scientifiques restent propriétaires de leurs
> sources spécialisées.

## 1. Principe et ordre de priorité

Le projet dispose déjà d'un périmètre fonctionnel vaste. Le plan privilégie les parcours fiables, l'impact interprétable et les preuves de valeur avant l'expansion technique.

```mermaid
flowchart LR
  A[Fiabilité parcours terrain P0] --> B[Rapports d'impact reproductibles P0]
  B --> C[Prestations pilotes P0 commercial]
  S[Structuration associative + activité professionnelle P0 parallèle] --> C
  C --> D[Programmes partenaires P1]
  D --> E[Extensions P2 conditionnel]
  Q[Qualité, AuthZ, données, coûts] -. transverse .-> A
  Q -. transverse .-> B
```

La publication du commit de référence inclut le partage de PDF historiques par lien temporaire et révocable. Cette fonctionnalité existe dans le code ; son déploiement et la migration en production ne sont **pas attestés** ici. Son chantier d'intégration fonctionnelle ne doit pas être redemandé à Codex sans défaut actuel démontré.

Le web est la surface complète. La V1 mobile est en développement actif mais **non prête pour production**. L'objectif du lot P0 n'est pas de transformer une capacité future en fonctionnalité supposée actuelle.

## 2. Jalons, livrables et conditions d'arrêt

| Lot | Priorité | Résultat attendu | Critères de clôture |
|---|---|---|---|
| I-01 | P0 | Parcours action complet et persistant | Création/reprise/participation/déclaration/finalisation vérifiées, erreurs et droits testés |
| I-02 | P0 | Restitution action fidèle et reproductible | Mesures et `NA` cohérents, provenance, génération/export sans donnée manquante silencieuse |
| I-02b | P0/P1 | Partage contrôlé du PDF historique déjà intégré au code | Expiration, révocation, owner-scoped et téléchargement bearer testés ; état migration/déploiement vérifié séparément |
| I-03 | P0 transverse | Accès et intégrité des données | AuthN/AuthZ/RLS validées aux frontières réelles, aucun accès inter-utilisateur indu |
| I-04 | P0 commercial | Preuve de valeur d'un livrable | Usage avec acteur réel documenté, sans présumer vente ou partenariat |
| I-05 | P0 parallèle | Cadre associatif + activité professionnelle et opérations | Deux circuits financiers et contractuels séparés ; choix juridiques, contrats et assurances traités selon décisions réellement prises |
| I-06 | P1 | Optimiser les requêtes coûteuses prouvées | Gain mesuré, parité des agrégats, aucune fuite ou troncature |
| I-07 | P1 | Prévisibilité des opérations d'export/sauvegarde | Pagination exhaustive, sauvegarde cohérente, restore inchangé |
| I-08 | P1 | Cohérence scientifique offline | Mesures manquantes non converties en observations nulles ; tests Pandas |
| I-09 | P1 | Convergence UX/UI des parcours utiles | Réutilisation des composants, accessibilité, états d'erreur et navigation |
| I-10 | P2 conditionnel | Release mobile V1 | Auth réelle, GPS/background, reprise, sécurité, validation physique et distribution prouvées |
| I-11 | P2 conditionnel | Amélioration CPU offline | Seulement après profilage et gain reproductible |
| I-12 | FUTURE | Entrepôt/analytique distribué | Un besoin, volume, coûts et règles de confidentialité démontrés avant tout choix |

L'ordre I-06 à I-08 est technique et ne remplace pas les STOP CONDITIONS et priorités globales ci-dessus.

## 3. Priorités produit héritées et conditions d'arrêt

Les priorités produit ci-dessous sont conservées de l'ancienne roadmap parce
qu'elles décrivent des conditions de preuve, et non une liste de fonctionnalités
à construire automatiquement. Elles se rattachent aux lots I-01 à I-12 ci-dessus.

### P0 — Parcours bénévole et rapports

Le parcours terrain doit être prouvé de bout en bout sur `/actions/new` :
création, reprise, authentification tardive, changement de phase sans doublon,
résultats persistés et état final relu depuis la base. La chaîne média à vérifier
est `sélection → intent → upload → finalize → rattachement → relecture`, avec
retry, erreurs partielles et absence d'orphelins. La géométrie doit couvrir
itinéraire automatique, GPX, dessin manuel, boucle, point-à-point, fallback
estimé et export de la géométrie effectivement retenue. Les participants et
organisateurs doivent rester distincts : inscription future, présence finale,
attribution post-action et droits de modification sont des scénarios séparés.

Ces détails, repris de la roadmap désormais `HISTORY`, restent les critères
actifs du plan canonique ; ils ne créent pas un second moteur ni un second
parcours métier.

La clôture de ce P0 exige plusieurs scénarios réalistes avec persistance
vérifiée, dont un scénario mobile et un scénario d'erreur/reprise.

Le rapport d'impact doit rester un moteur unique et permettre :

```text
action admissible → scope single_action résolu côté serveur
→ aperçu → génération → historique / réexport du même snapshot
```

La génération, l'analyse, les snapshots, l'historique et les exports restent
les capacités du même moteur. Les niveaux `Concis`, `Par défaut` et `Exhaustif`
ne redeviennent des choix produit que s'ils produisent réellement des sorties
différentes ; sinon le contrat historique est conservé.

La reproductibilité doit conserver schéma, template, méthodologie, facteurs,
renderer et provenance. Les niveaux `Concis`, `Par défaut` et `Exhaustif` ne
doivent être proposés que s'ils produisent réellement des sorties différentes.
Le PDF vise plusieurs usages (bénévole, association, collectivité, partenaire,
recherche) sans masquer les proxys, la qualité, les méthodes ni les limites.

**Export Markdown IA local — P0 `CURRENT` :** le fichier versionné est
téléchargeable depuis `/reports` et l'historique mono-action après
confirmation. Il réutilise les données canoniques et une projection
allowlistée ; aucun modèle n'est appelé. Le PDF natif et ses snapshots restent
le parcours de rapport livré ; les exports JSON/CSV historiques restent des
lectures du snapshot immuable. Le [contrat Markdown](../features/reports/ai-markdown-export.md)
décrit le format et ses limites.

**Rédaction par IA — `PLAN` :** étudier après benchmark le pipeline
`données canoniques → projection sûre → prompt versionné → modèle API ou local
évalué → JSON structuré → validation factuelle → template HTML/CSS fixe → PDF
→ relecture humaine facultative`. Aucun fournisseur, coût, gain, appel de modèle
ou PDF rédigé par IA n'est `CURRENT` sans intégration et preuve.

Le pilote distinct d’estimation photographique de masse des déchets hors
mégots reste `PLAN` dans le [cadrage ACT-004](../plans/estimation-photographique-dechets.md).
Il attend le contrat de provenance ACT-020 et une évaluation scientifique
consentie ; aucune estimation photo n’est activée dans le parcours actuel.

### P0 — Validation commerciale et structuration

La validation commerciale reste une hypothèse `PLAN` : une preuve nécessite un
besoin identifié, un périmètre écrit, une proposition acceptée, une prestation
livrée, le temps et les coûts, l'usage du livrable et, s'il existe, un signal de
réachat. Proposition, facturation, encaissement, soutien et financement sont
suivis séparément. Sans preuve de livrabilité ou de demande, conserver une
offre ponctuelle ou financée et ne pas construire de paywall.

La structuration associative, contractuelle et financière est parallèle au
runtime. Tant qu'aucune structure n'est effectivement constituée et qu'aucun
transfert n'est décidé, CleanMyMap reste porté par la personne physique
actuelle ; ne pas anticiper dans le site, les documents juridiques ou les
données un transfert d'actifs, de responsabilités ou de contrats.

Le modèle cible distingue :

- l'association loi 1901 `PLAN / TARGET`, destinée aux financements et dépenses
  d'intérêt collectif, aux actions citoyennes, aux ateliers scolaires, aux
  événements bénévoles et au développement gratuit au service de son objet ;
- la microentreprise personnelle du fondateur `PLAN / TARGET`, destinée, si elle
  est effectivement créée et déclarée, aux prestations de développement,
  intégration, déploiement, maintenance, configuration et adaptations commandées,
  notamment pour SPOGOMI, ainsi qu'aux cleanwalks, team buildings et ateliers
  commandés par des entreprises.

Chaque offre doit d'abord qualifier le cocontractant, le bénéficiaire
économique, le flux, les coûts, l'assurance et les responsabilités. Une
prestation entre les deux portages exige besoin réel, prix justifié, contrat
écrit, décision indépendante, conflit déclaré et abstention du fondateur ;
`LEGAL_REVIEW_REQUIRED` avant signature ou paiement. Aucun financement
associatif, actif, contrat ou droit d'exploitation n'est transféré par défaut.
La validation commerciale de SPOGOMI reste un test conditionnel, sans
partenariat, licence officielle ou revenu acquis présumé.

### P1 — Territoires, communauté, messagerie et administration

Après les preuves P0, mener une expérimentation territoriale à Paris sur un
périmètre et avec des partenaires effectivement confirmés. La cible de long
terme — un à deux brigadiers référents par arrondissement, en lien avec les
mairies, la DPE, les associations, les habitants et les établissements
d'enseignement — est décrite dans l'[ambition territoriale de référence](./ambition-territoriale-paris.md) ; elle ne constitue ni un effectif acquis ni un rôle applicatif.
Valider l'utilité, la charge, la coopération et les résultats documentés avec
les acteurs avant tout essaimage dans d'autres communes. Paris reste un terrain
d'expérimentation, pas une limite géographique du produit. Aucun workflow
partenaire ne s'ouvre sans périmètre, responsabilités, confidentialité et
provenance écrits. Une communauté déjà équipée doit d'abord être rendue lisible
et testée : ne pas recréer un réseau social, dupliquer la messagerie ou ajouter
des fils publics sans besoin démontré.

La messagerie existante (privé, communauté, territoire, action, annonces,
pièces jointes, recherche, pagination, notifications et exclusions) doit être
validée sur les accès, l'historique, les brouillons et le mobile avant toute
nouvelle capacité ; les sondages avancés restent différés. `/admin` doit
prouver la séquence refus anonyme → refus membre ordinaire → capacité admin/max
→ mutation auditée. `/dashboard` est à simplifier autour de la prochaine action
utile, tandis que `/reglages` reste correctif. Le formulaire bénévole doit
réduire la charge cognitive sans réécrire le produit : mobile first, un objectif
par écran, CTA stable, aide et erreurs contextualisées, unités explicites,
brouillon visible et distinction mesure/estimation.

Le compte, le dashboard et les profils restent un travail de recentrage sur
l'état courant, la prochaine action, les notifications et les préférences
utiles. La communauté, la messagerie et l'administration doivent d'abord être
validées sur leurs accès, leur modération, leur compréhension mobile et leurs
transitions sensibles avant toute extension fonctionnelle.

### P2 et P3 — Mobile, UX et extensions conditionnelles

Le mobile reste `CURRENT / ACTIVE DEVELOPMENT` et `NOT_PRODUCTION_READY`. Sa V1
reste ciblée : mission GPS, permission, carte/tracé, reprise locale, finalisation
serveur, actions, signalement, bilan quantitatif lié, retour d'expérience,
participation exacte, messagerie textuelle, boîte de notifications et
progression projetée par le serveur. Le shell a cinq destinations. Les preuves
Android/iOS, le background après interruption ou kill, les builds compatibles
et la distribution restent à établir ; pause/reprise métier, feed personnalisé,
push et partage avancé restent `PLAN`. La parité Web/mobile et une gamification
parallèle ne sont pas visées.

Les abonnements, la facturation récurrente, les espaces multi-organisations et
les services professionnels avancés restent `FUTURE` : ils exigent d'abord une
preuve commerciale, juridique, économique et de sécurité explicite.

La convergence UX/UI cible les états `loading`, `empty`, `error`, `forbidden` et
`offline`, le responsive, clavier/focus, reduced motion, densité et impression,
sans refonte globale. Les campagnes multi-actions, usages institutionnels et
Open Data avancé, spécialisations `scientifique`/`entreprise`, partenariats
externes, abonnements et espaces multi-organisations restent conditionnels à un
besoin réel, une gouvernance des données, des coûts et une sécurité démontrés.

### Horizons, indicateurs et règle de décision

L'horizon de convergence donne priorité au parcours bénévole, au rapport d'une
action, aux pilotes de prestations, à la structuration, aux tests utilisateurs,
à la simplification Communauté/Dashboard et aux permissions de modération.
Les pilotes ultérieurs doivent produire des usages de rapports, des besoins
partenaires répétés, des données de complétion/rétention et un modèle économique
testé avant toute montée en échelle.

Les indicateurs suivent l'usage, la qualité des données, les rapports réellement
utilisés, la continuité communautaire, la structuration et la preuve commerciale
ou territoriale. Aucune cible numérique n'est ajoutée sans baseline observée,
owner, source et période.

Avant tout nouveau chantier : problème observé, fonctionnalité déjà présente,
source canonique, fiabilité de la donnée, coût de maintenance, surface
web/mobile/organisationnelle et contribution à la boucle cœur. La stop condition
globale reste :

```text
action réelle → données fiables → rapport exploitable
→ acteur qui l'utilise → valeur documentée → action suivante facilitée
```

### Pistes de contenus éditoriaux ou pédagogiques (`PLAN`)

Ces dix usages sont des pistes à évaluer, pas des fonctionnalités disponibles,
des engagements de livraison ou une décision d'adopter MDX. L'atelier
pédagogique interactif est le premier cas proposé pour une expérimentation
future; il ne remplace ni le dispositif d'ateliers déjà `PLAN` dans le PRD ni
sa validation pédagogique.

| Ordre d'exploration | Usage potentiel (`PLAN`) |
| --- | --- |
| 1 | Ateliers pédagogiques interactifs — pilote d'expérimentation éditoriale |
| 2 | Documentation scientifique et méthodologique publique |
| 3 | Centre d'aide et guides pratiques |
| 4 | Articles de sensibilisation |
| 5 | Contextualisation des jeux de données Open Data |
| 6 | Documentation des API publiques |
| 7 | Bilans d'impact éditoriaux |
| 8 | Ressources pour les organisateurs |
| 9 | Ressources partenaires et événements |
| 10 | Journal des nouveautés |

Le format de source et les contraintes de rendu Web sont définis dans les
[conventions de fichiers](../development/file-naming-conventions.md#rôle-des-extensions)
et les [frontières frontend/backend](../architecture/frontend-backend-boundaries.md#contenu-web-éditorial-plan).

## 4. Non-chantiers assumés

- **MongoDB :** pas de deuxième base métier ; PostgreSQL reste l'owner des données persistantes.
- **Spark :** pas de moteur distribué sans besoin de calcul distribué prouvé.
- **BigQuery :** envisager plus tard un entrepôt si sources externes, volumétrie, séparation analytique, coût, droit d'usage et sécurité le justifient.
- **Nouvelle abstraction générique d'agrégation :** aucune sans usages concrets multiples et absence de propriétaire existant.

## 5. Livrables de suivi et points de décision

| Livrable | Contenu minimal | Autorité |
|---|---|---|
| PRD | Besoin, objectifs, acteurs et critères de réception | `vision-et-objectifs.md`, `roadmap-priorisee.md` |
| TRD | Contraintes architecture, sécurité, données, tests | `master-architecture.md` et contrats spécialisés |
| APP-flow | Flux, états, parcours et droits UX distincts | `parcours-utilisateurs.md`, `pages_site/INDEX.md` |
| Design system | Usage des primitives et tokens existants | `design-system/README.md` et contrats spécialisés |
| Schéma back-end | Familles de tables, liens et frontière SQL | Migrations `apps/web/supabase/migrations/`, `data-governance.md` |
| Plan | Séquencement et STOP CONDITIONS | `roadmap-priorisee.md` |

**Revue de plan :** si la dernière version de `main` a déjà intégré un chantier, supprimer son étape d'intégration. Si une estimation ne repose pas sur des données de workload, elle reste hypothétique. Aucun résultat de test ni état distant ne doit être inventé.

## 6. Références

- `documentation/product/roadmap-priorisee.md`.
- `documentation/product/vision-et-objectifs.md`.
- `documentation/product/SCIENTIFIC_PROTOCOL.md`.
- `documentation/database/supabase-table-optimization-playbook.md`.
- `documentation/operations/platform-cost-governance.md`.
- `documentation/development/TESTING.md`.
- `documentation/security/authz-authn-regles.md`.
- `apps/web/scripts/export-actions-backup.mjs`.
- `apps/web/src/app/api/recycling/breakdown/route.ts`.
- `apps/web/src/app/api/reports/governance-monthly/route.ts`.
- `apps/web/src/lib/gamification/progression/progression-ranking-batch.ts`.
- `maintenance/python/src/analytics.py`.
- `documentation/features/reports/report-pdf-themes-and-reuse.md`, `apps/web/supabase/migrations/20261018000002_report_generation_pdf_shares.sql`.
