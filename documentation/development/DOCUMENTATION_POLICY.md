# Documentation Policy

## Objet

Cette politique définit quand documenter, où placer une connaissance et comment
gérer son cycle de vie.

La structure canonique des dossiers est définie dans
`documentation/AGENTS.md`.

## Sources publiques et privées

GitHub `maxd4/CleanMyMap` sur `main` reste autoritaire pour le code, le runtime, la sécurité, l’architecture et la méthodologie scientifique. Le dossier privé Google Drive `cleanmymap` complète les documents de pilotage, finances, partenariats, ateliers, données de terrain et archives, sans créer de contrats techniques concurrents.

ChatGPT et Codex consultent Drive uniquement lorsque pertinent, via le connecteur Google Drive autorisé : rechercher `cleanmymap` par son nom, puis lire `AGENTS.md`, `README.md` et les règles du sous-dossier concerné. Le connecteur peut manquer dans certains environnements ; signaler son indisponibilité sans inventer d’information.

Distinguer `CURRENT`, `PLAN`, `HISTORY`, `SNAPSHOT`, propositions et preuves réellement observées. Aucun document privé ne remplace la vérification du code courant. Aucune synchronisation automatique ni copie de données privées vers GitHub sans autorisation explicite. Ne publier aucun lien ou identifiant Drive privé.

## Quand documenter

Documenter uniquement une connaissance durable pertinente, notamment :

- contrat ;
- comportement ;
- architecture ou frontière ;
- sécurité ;
- données ;
- exploitation ;
- validation ;
- décision produit ;
- limite ou hypothèse utile.

Une modification interne sans conséquence durable ne crée pas, à elle seule,
une obligation documentaire.

## Spécification proportionnée et critères comportementaux

Pour les macro-lots et lots XL complexes, inscrire les critères d'acceptation
dans le document de chantier déjà responsable. Ne pas créer une spec par défaut
ni un deuxième registre. Une correction simple et localisée peut rester sans
dossier spec ; sa taille seule n'impose pas de formalisation supplémentaire.

Le document de chantier distingue :

- **exigences produit** : comportements attendus et cas interdits, exprimés
  avec des scénarios observables (Given/When/Then ou Étant donné/Quand/Alors) ;
- **décisions techniques** : architecture ou choix d'implémentation retenus,
  avec leur rationale si nécessaire ;
- **candidats d'implémentation** : code, patchs ou migrations proposés, qui ne
  deviennent pas des contrats par leur seule présence ;
- **preuves exécutées** : validations réellement lancées, résultat, portée et
  provenance, selon `documentation/development/TESTING.md`.

Pour assurer la traçabilité sans recopier les contrats `CURRENT`, la matrice
reste limitée à : identifiant stable, comportement attendu, invariant, scénario
de validation et preuve nécessaire. Relier les exigences aux owners concernés,
aux dépendances entre lots et à une `STOP CONDITION` vérifiable. Le scénario
décrit ce qui doit être testé ; il ne prétend pas que le test a été exécuté.
L'exécution BDD est une façon de formuler et relier les critères, pas une
obligation d'installer un framework ou d'adopter un format machine particulier.

Les consignes de préparation et de découpage sont portées par la gouvernance
racine `AGENTS.md`. Ne pas réécrire systématiquement les anciennes specs ni
modifier des candidats actifs pour les conformer rétroactivement ; intégrer la
méthode lors de leur prochaine évolution justifiée. Aucun outillage Spec Kit,
Cucumber ou gouvernance parallèle n'est introduit.

## Où documenter

Choisir d'abord le domaine responsable :

```text
architecture/
database/
design-system/
development/
features/
legal/
operations/
pages_site/
product/
security/
seo/
```

Ne pas créer un nouveau domaine lorsqu'un emplacement existant convient.

Pour un sujet mixte :

- résumé fonctionnel dans la source utilisateur ou produit concernée ;
- détail technique dans le domaine responsable ;
- lien entre les deux ;
- aucune copie miroir.

## États documentaires

Toujours distinguer :

- `CURRENT` : état ou contrat applicable ;
- `PLAN` : travail ou décision encore ouverte ;
- `AUDIT` : preuve contextualisée ;
- `HISTORY` : contexte historique ;
- `SNAPSHOT` : photographie figée ;
- `ADR` : décision d'architecture ;
- `GENERATED` : sortie reproductible.
- `PROPOSITION` : piste ou offre non acceptée ;
- preuve observée : résultat étayé par une trace vérifiable, avec sa date,
  provenance, portée et limites.

Ne jamais présenter une `PROPOSITION`, un `PLAN`, un audit ou un snapshot comme
engagement acquis ou comportement implémenté. Un document privé peut apporter
du contexte ou une pièce justificative pour son domaine, mais ne constitue pas
à lui seul une preuve indépendante de réalisation, de paiement, d'accord ou de
mesure. Vérifier le code et l'état courant avant toute affirmation technique.

Un historique reste historique. Il n'est pas réécrit uniquement pour refléter
le présent.

## Zones internes et temporaires

Les chemins suivants ne constituent pas des sources publiques `CURRENT` :

- `documentation/sessions/` — mémoire et continuité de session ;
- `documentation/plans/` — plans transverses ou projet ;
- `documentation/specs/` — zone strictement temporaire des chantiers actifs ;
- `documentation/operations/agent-memory-governance.md` ;
- `documentation/operations/session-standard-runbook.md`.

Cette classification décrit le statut et l'audience des documents ; elle
n'interdit pas de les citer dans un contrat technique interne. Une référence
devient une violation seulement si le document est réellement destiné à une
surface publique et expose un chemin privé ou une donnée qui ne doit pas y
figurer. Les sources `CURRENT`, `PLAN`, `AUDIT`, `HISTORY`, `SNAPSHOT`, `ADR`
et `GENERATED`, ainsi que l'audience et la destination, sont évaluées ensemble
par le contrôle documentaire. Les liens internes valides vers les plans
versionnés restent permis ; un défaut secondaire de découverte est signalé en
`PASS_WITH_WARNINGS`, tandis qu'une contradiction canonique ou une exposition
`BLOCKING` échoue.

Règles de cycle de vie de `documentation/specs/` :

- le dossier ne contient que les candidats non consommés, les instructions
  nécessaires à l'intégration/réception, les décisions encore nécessaires et
  les preuves manquantes des chantiers actifs ;
- aucun `README_CODEX.md`, manifeste ou autre fichier de `specs/` n'est une
  source `CURRENT` du produit, du runtime ou de la gouvernance. Les contrôles
  documentaires doivent rejeter ce classement ;
- toute connaissance durable est intégrée dans l'owner documentaire canonique
  existant, dans le même lot que le code. Ne pas créer de fiche miroir ni
  recopier une décision déjà présente ;
- les décisions futures encore pertinentes rejoignent les plans existants avec
  le statut `PLAN` ou `CONDITIONAL` ; ne pas créer un second plan ou registre ;
- les preuves historiques restent accessibles dans Git et les artefacts de
  validation. Ne pas garder de journal d'exécution permanent dans `specs/` ;
- la réception complète impose de vérifier consommateurs et références, puis
  d'absorber uniquement les connaissances durables absentes des owners et de
  supprimer tout le sous-dossier candidat, README et manifestes compris ;
- un candidat partiellement intégré conserve uniquement les éléments encore
  nécessaires à sa réception ;
- interdire la duplication documentaire et la réapplication de candidats déjà
  consommés. Ne pas déplacer les candidats supprimés dans un dossier d'archives.

Le registre `documentation/specs/README.md` reste un index temporaire tant que
des chantiers suivis dans cette zone sont actifs. Une fois le programme clos,
le remplacer par un README court décrivant le rôle temporaire et le cycle de vie
de `specs/`, accompagné d'un exemple minimal de matrice d'acceptation. Ne pas
modifier le README du programme avant cette clôture.

Règles générales :

- une spec terminée doit céder sa connaissance durable au domaine canonique ;
- un plan terminé ne reste pas présenté comme backlog actif ;
- une mémoire de session ne devient jamais un contrat produit ou runtime ;
- ces zones ne doivent pas être utilisées comme raccourci pour éviter de
  choisir un domaine responsable.

## `pages_site/`

`documentation/pages_site/` reste route-first.

`README.md` porte les conventions locales et `INDEX.md` l'inventaire maître.

`documentation/pages_site/routes/` est la documentation fonctionnelle canonique
page par page. Lorsqu'un lot modifie durablement une page, sa fiche `CURRENT`
doit être mise à jour dans le même lot. Cette maintenance sémantique est
limitée aux fiches concernées et couvre le parcours, l'accès visible, les rôles
et scopes visibles, les CTA, le contenu et les données affichées, les états et
erreurs, les fonctionnalités, les relations entre pages et les limites
fonctionnelles.

La hiérarchie de vérité est :

```text
runtime réel
→ source canonique spécialisée du domaine
→ fiche fonctionnelle de page
→ capture ou snapshot
```

Les fiches décrivent les conséquences fonctionnelles des contrats transversaux
et référencent leur source responsable ; elles ne dupliquent pas le SQL/RLS,
l'architecture transverse ou la politique AuthZ globale.

Le mapping normatif des statuts des fiches route-first est tenu dans
`documentation/pages_site/README.md`. Une capture ou un screenshot est un
`SNAPSHOT` : il ne constitue jamais une source supérieure au runtime ou à une
fiche `CURRENT`.

La structure et les assets restent protégés. Sans instruction explicite pour
ce périmètre, aucune fiche de `routes/` ne peut être renommée, déplacée,
supprimée, fusionnée, réorganisée, normalisée massivement, nettoyée
cosmétiquement ou réécrite globalement ; les captures et assets ne peuvent pas
être modifiés, remplacés ou régénérés.

Une correction fonctionnelle doit toucher uniquement les fiches nécessaires.
La maintenance fonctionnelle n'autorise aucune restructuration, suppression,
renommage, nettoyage global ou mutation automatique d'assets.

La maintenance sémantique nécessaire d'une fiche `CURRENT` concernée par un
changement fonctionnel fait partie du lot fonctionnel normal. Si ce lot
autorise déjà la modification fonctionnelle concernée, aucune autorisation
séparée supplémentaire n'est requise ; la modification reste limitée aux
fiches nécessaires. Le renommage, le déplacement, la suppression, la fusion,
la restructuration, le nettoyage massif et toute modification ou régénération
d'assets restent des opérations structurelles protégées et nécessitent une
autorisation explicite.

Une restructuration documentaire globale peut modifier les fichiers à la racine
de `pages_site/`, mais ne doit pas restructurer automatiquement `routes/`.

## README et index

Un README :

- explique le rôle du dossier ;
- oriente vers les sources canoniques ;
- peut résumer la structure ;
- ne duplique pas les règles détaillées.

Après une réorganisation significative, mettre à jour uniquement les README et
index réellement concernés.

## Schémas et visuels

Ajouter un schéma lorsqu'il réduit réellement l'ambiguïté.

Préférer une source éditable et versionnable, notamment Mermaid, lorsqu'elle
convient.

Une image statique n'est pas une seconde source de vérité.

Les captures et assets sous `documentation/pages_site/routes/` suivent la règle
de protection de ce sous-arbre et les règles Git du dépôt.

## Génération et publication

`documentation/quarto-templates/` et `_quarto*.yml` sont de l'outillage de
publication.

Les sorties générées doivent rester identifiées comme telles et ne remplacent
pas la source éditable.

Les rapports reproductibles destinés à la validation ou au diagnostic vivent
dans l'emplacement d'artefact prévu par le dépôt, sauf exception explicitement
documentée.

## Public et interne

Les domaines publics peuvent être orientés depuis `documentation/README.md`.

Les documents de session, mémoires internes, plans internes, secrets, tokens,
backups et dumps ne doivent pas être exposés comme documentation publique.

Ne jamais inventer une source, une mesure, un chiffre ou une validation.

## Suppression et déplacement

Avant de déplacer ou supprimer :

1. identifier l'état du document ;
2. vérifier s'il porte encore une connaissance unique ;
3. rechercher les références actives ;
4. déplacer seulement si cela clarifie réellement la responsabilité ;
5. préserver les références historiques qui décrivent volontairement l'ancien
   état.

Ne pas lancer de réorganisation cosmétique globale.

## Vérification avant clôture

Pour un document `CURRENT`, vérifier sa cohérence avec le code ou le contrat
actuel lorsque pertinent.

Puis :

- contrôler les liens actifs ;
- contrôler le diff ;
- exécuter les checks documentaires du périmètre ;
- signaler explicitement les validations non exécutées.

Le critère de réussite est une documentation compréhensible et correctement
classée, pas une arborescence parfaite.

## Format orienté Codex (choix de représentation)

L'audience de travail principale de cette documentation technique est Codex, intégrateur du dépôt. **Machine-readable** signifie ici : chemins canoniques explicites, états non ambigus, titres stables, exemples exécutables et données vérifiables. Cela **n'autorise pas** à retirer un invariant nécessaire au seul motif qu'il est long. Les contenus légaux, publics et institutionnels gardent leur audience propre.

| Information | Format préférentiel | Condition |
|---|---|---|
| Contrat, ADR, guide, index | `.md` à rubriques stables | Lecture ciblée et diff Git |
| Spécification OpenAPI réellement consommée | `.yaml` ou `.json` | Validée dans le workflow ; ne pas créer un second contrat |
| JSON Schema réellement contrôlé | `.json` | Le schéma possède un propriétaire et un consommateur |
| Diagramme de contrat | bloc `mermaid` dans `.md` | Un `.mmd` autonome seulement si partagé ou rendu séparément |
| Rapport scientifique reproductible | `.qmd` / `.tex` | Calculs, sources et publication justifient le format |
| Notebook exécutable | `.ipynb` | Exécution et artefacts reproductibles nécessaires |
| Journal / sortie machine | `.json` / `.txt` | Généralement généré, non CURRENT |
| MDX ou formats alternatifs | selon moteur existant | Jamais pour cosmétique ou sans outil consommateur |

Pour chaque création, conversion ou fusion : `owner`, `état`, `source canonique`, `consommateurs`, `preuve`, `chemin stable`. Réutiliser une source et lier plutôt qu'instaurer un registre JSON/YAML miroir. Les compteurs, listes de routes et valeurs runtime dérivables doivent rester générés ou contrôlés, pas figés dans un inventaire manuel.
