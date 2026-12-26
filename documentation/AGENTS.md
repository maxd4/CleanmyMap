# Gouvernance locale — `documentation`

Héritage : gouvernance racine → ce périmètre documentaire.

Ce fichier définit la structure et les règles de classement de
`documentation/`. Il ne remplace ni `AGENTS.md` racine ni les contrats
techniques spécialisés.

## Principe directeur

La documentation doit rester **cohérente**, pas parfaite.

Priorités :

1. une responsabilité claire par dossier ;
2. une source canonique par règle durable ;
3. distinction explicite entre état courant, plan, audit et historique ;
4. pas de duplication volontaire ;
5. pas de réorganisation cosmétique sans gain structurel.

Ne pas lancer une campagne de renommage, de déplacement ou de réécriture
uniquement pour homogénéiser l'arborescence.

## Architecture documentaire

### Domaines durables

Les dossiers suivants portent les responsabilités documentaires principales :

| Dossier          | Responsabilité                                                         |
| ---------------- | ---------------------------------------------------------------------- |
| `architecture/`  | architecture globale, frontières, ADR, décisions structurelles         |
| `database/`      | données, Supabase, requêtes, index, migrations                         |
| `design-system/` | règles UI transversales et design system                               |
| `development/`   | méthodes de développement, tests, qualité, modularisation              |
| `features/`      | moteurs et fonctionnalités transverses                                 |
| `legal/`         | juridique, conformité et contenus légaux                               |
| `operations/`    | exploitation, déploiement, plateformes, runbooks, audits opérationnels |
| `pages_site/`    | registre fonctionnel route-first et espace documentaire des pages      |
| `product/`       | vision, parcours, roadmap et décisions produit                         |
| `security/`      | AuthN, AuthZ, RLS et sécurité applicative                              |
| `seo/`           | stratégie et maintenance SEO                                           |

Ne pas créer un nouveau dossier racine si un de ces domaines peut porter le
contenu sans ambiguïté.

Pour les textes visibles Web et Mobile, le contrat spécialisé unique est
[`design-system/UI_COPY_CONCISION.md`](design-system/UI_COPY_CONCISION.md) ; les
autres consignes y renvoient sans en recopier les règles.

### Zones de cycle de vie et de support

Ces dossiers ne sont pas des domaines métier concurrents :

- `plans/` : plans transverses ou projet encore actifs ; un plan spécifique à
  un domaine peut vivre directement dans ce domaine ;
- `sessions/` : contexte, mémoire et historique de sessions ; jamais source
  `CURRENT` du produit ou du runtime ;
- `specs/` : zone temporaire de réception des chantiers actifs.
  Aucun candidat ou manifeste de cette zone ne constitue un contrat CURRENT.
  Les contrats durables rejoignent leurs owners existants avec le code,
  sans fiche miroir ni journal permanent d’exécution.
  - La contribution intégrable rejoint directement ses owners et chemins
    définitifs, selon le [contrat de contribution ChatGPT](../CHATGPT.md#contribution-directe-et-complément-codex).
    Réserver cette zone aux candidats dont l'intégration directe sûre est
    matériellement empêchée. Chaque chantier candidat substantiel qui en a
    réellement besoin possède un dossier autonome
    `documentation/specs/<chantier>/` contenant les candidats complets ou patches
    ciblés, la base exacte, le manifeste d’intégrité, les tests, la recette,
    les décisions et les sources utiles. Ne pas recopier le runtime inchangé.
    Un lot intégrable, même substantiel, ne nécessite pas de dossier artificiel.
  - Le prompt exécutable et son ordre résident dans l’onglet privé
    « spec <nom du chantier> » du classeur actif. Aucun prompt ne doit
    exiger de prérequis sur un autre lot, et chaque lot porte une
    STOP CONDITION. Les instructions
    techniques et la recette restent utilisables depuis Git, sans dépendance
    runtime ni divulgation du classeur.
  - Les specs ouvertes ont une priorité indicative sur les chantiers ordinaires.
    La sécurité, les dépendances obligatoires, les writers actifs et les
    autorisations priment. Un lot bloqué ne déclenche aucun autre lot.
  - À chaque réception, établir la consommation exacte du candidat, vérifier
    ses consommateurs et transférer seulement les connaissances durables
    manquantes vers les owners CURRENT. Retirer les candidats consommés dans
    le même lot conforme, avec leurs références devenues inutiles. Conserver
    les éléments encore nécessaires et actualiser leur manifeste.
  - À réception complète, supprimer le sous-dossier entier, README et manifestes
    compris. Les décisions futures rejoignent les owners PLAN/CONDITIONAL
    existants sans activation implicite. Les preuves restent dans Git et les
    artefacts de validation, sans archive miroir.
  - Une référence de `documentation/specs/README.md` devenue obsolète peut être
    corrigée de façon ciblée lors du retrait prouvé du dossier. Préserver le
    programme historique jusqu’à sa clôture. Après clôture du programme,
    remplacer l’index par le README court prévu par la politique documentaire.
- `quarto-templates/` et `_quarto*.yml` : outillage de publication documentaire,
  pas documentation métier.

Un nouveau dossier de cycle de vie n'est créé que s'il porte une responsabilité
durable absente des zones existantes.

## États documentaires

Toujours distinguer :

```text
CURRENT
PLAN
AUDIT
HISTORY
SNAPSHOT
ADR
GENERATED
```

Règles :

- `CURRENT` décrit l'état actuel ou le contrat applicable ;
- `PLAN` décrit un travail ou une décision encore ouverte ;
- `AUDIT` est une preuve contextualisée ;
- `HISTORY` et `SNAPSHOT` conservent un état passé ;
- un ADR conserve une décision structurante ;
- `GENERATED` est reproductible et ne devient pas une seconde source de vérité ;
- maintenir une source canonique par contrat ; ne pas modifier un statut
  `CURRENT`, `PLAN`, `HISTORY` ou `LEGACY` sans preuve, ni déduire un état de
  production d'une migration SQL, d'un fichier de configuration ou d'un test
  local.

Un audit ou un historique peut rester dans son domaine si son statut est
évident. Il n'est pas nécessaire de créer une arborescence parfaite autour de
chaque ancien document.

## Source durable et sélection

Documenter uniquement une connaissance durable pertinente :

- contrat ;
- architecture ou frontière de responsabilité ;
- règle de sécurité ;
- comportement ;
- exploitation ;
- validation ;
- décision produit ;
- limite ou hypothèse nécessaire.

Modifier la source spécialisée réellement concernée. Préférer un lien à une
copie.

Lorsqu'un lot modifie durablement un comportement, un contrat, une route, une
règle ou une procédure, les documents canoniques spécialisés et les fiches
`CURRENT` réellement concernées doivent être mis à jour dans le même lot. Une
documentation protégée qui deviendrait fausse doit être signalée
`DOCUMENTATION_DRIFT`; ne pas créer une copie de session, un snapshot ou un
document parallèle pour contourner cette obligation.

## Information dérivable et métriques CURRENT

Une information entièrement dérivable du runtime, du code ou d'un registre
canonique ne doit pas devenir une seconde source manuelle de vérité. Pour les
inventaires de routes, aliases, statuts SEO, capacités, registres, métriques
ou surfaces, préférer :

1. une génération depuis l'owner canonique ;
2. une vérification automatique de dérive ;
3. une duplication manuelle seulement si une information documentaire non
   dérivable justifie la table.

La documentation humaine conserve prioritairement le pourquoi, les exceptions,
les décisions produit et les limites. Ne pas ajouter dans un document `CURRENT`
un compteur ou un snapshot mutable simplement parce qu'il est disponible au
moment du chantier. Toute métrique conservée doit indiquer son owner, son
périmètre et sa date de mesure, ou être générée et contrôlée automatiquement.

## Documents explicitement fournis par l'utilisateur

Un document explicitement fourni ou téléchargé par l'utilisateur est une entrée intentionnelle.
Ne pas le supprimer, le restaurer depuis Git, le remplacer par une ancienne version ou le traiter comme un artefact disposable uniquement parce qu'il est untracked ou différent de `HEAD`.
Sa seule présence dans le checkout n'impose pas son intégration ni son commit.
Une demande explicite « publie tout le worktree » autorise toutefois la prise
en charge des documents préexistants destinés au dépôt, après inventaire et
inspection de leur contenu. Leur publication respecte le statut porté par le
document : un `CANDIDAT` ou `PLAN` reste tel quel et n'est ni validé ni promu en
`CURRENT` par le seul fait d'être commité.
S'il appartient explicitement au lot demandé, l'intégrer dans le domaine documentaire canonique approprié en appliquant la règle racine « Protection des entrées utilisateur et des changements préexistants ».
Si l'utilisateur fournit un document pour remplacer ou mettre à jour un fichier existant, le document fourni constitue la candidate autoritative de ce chemin pour le lot courant.

## Règle spéciale — `impact_IA` : hypothèses et ordres de grandeur

Pour tout chantier portant sur `documentation/plans/rapport_impact/impact_IA/`
ou sur ses scripts consommateurs, l'absence d'un chiffre exact publiquement ou
techniquement accessible ne doit pas conduire à classer automatiquement le
poste `unproved` puis à l'abandonner. L'objectif du rapport est de connaître
des ordres de grandeur défendables, pas de fabriquer une précision inexistante.

La méthode doit, dans cet ordre :

1. rechercher et conserver toute mesure ou donnée fournisseur réellement
   accessible ;
2. formuler une hypothèse explicite lorsque la mesure exacte manque ;
3. produire une fourchette basse/centrale/haute ou un scénario documenté, avec
   unité, période, périmètre, facteurs utilisés et source ;
4. indiquer la sensibilité et la confiance, ainsi que les éléments restant
   réellement inconnus.

Une hypothèse n'est jamais présentée comme une mesure prouvée : utiliser les
statuts `OBSERVED/MEASURED`, `DERIVED`, `HYPOTHESIS/PROXY` et `NA/UNKNOWN` de
manière explicite. `unproved` est réservé à une affirmation qui exige une
preuve pour être retenue comme fait, non à une estimation prudente clairement
étiquetée comme telle. Si aucun ordre de grandeur défendable ne peut être
construit sans inventer une source, conserver `NA` et expliquer le blocage.

Cette règle ne justifie ni l'invention de chiffres, ni la mise à jour
silencieuse des données environnementales, ni la transformation d'une
hypothèse en fait. Toute modification d'une hypothèse centrale, d'un facteur,
d'une période ou d'une fourchette doit rester traçable dans la source canonique
concernée.

Les README servent d'orientation et d'index. Ils ne doivent pas recopier les
documents canoniques.

## Règle spéciale — `pages_site/`

`documentation/pages_site/` reste route-first.

- `README.md` porte les conventions locales ;
- `INDEX.md` reste l'inventaire maître ;
- les fichiers à la racine de `pages_site/` peuvent être maintenus dans le
  cadre de la gouvernance documentaire ;
- `documentation/pages_site/routes/` est la documentation fonctionnelle
  canonique, page par page.

La maintenance sémantique de cette zone est requise : lorsqu'un lot modifie
durablement le comportement d'une page, sa fiche `CURRENT` concernée doit être
mise à jour dans le même lot. La mise à jour est limitée aux fiches nécessaires
et couvre notamment le parcours, l'accès visible, les rôles et scopes visibles,
les CTA, le contenu affiché, les états et erreurs, les fonctionnalités, les
relations entre pages et les limites fonctionnelles.

La hiérarchie de vérité est :

```text
runtime réel
→ source canonique spécialisée du domaine
→ fiche fonctionnelle de page
→ capture ou snapshot
```

Une fiche décrit les conséquences fonctionnelles des contrats responsables et
les référence ; elle ne duplique pas le SQL/RLS, l'architecture transverse ou
la politique AuthZ globale.

Les statuts détaillés des artefacts route-first sont définis dans
`documentation/pages_site/README.md`. Les captures restent des snapshots et ne
peuvent jamais supplanter le runtime ou une fiche `CURRENT`.

La structure et les assets restent protégés. Sans instruction explicite pour
ce périmètre, il est interdit dans `pages_site/routes/` de :

- renommer, déplacer ou supprimer ;
- réorganiser l'arborescence, normaliser massivement ou fusionner des fiches ;
- lancer un nettoyage cosmétique global ou une réécriture générale ;
- modifier, remplacer ou régénérer des captures et autres assets.

Une correction fonctionnelle doit toucher uniquement les fiches concernées.
La maintenance sémantique n'autorise aucune restructuration, suppression,
renommage, nettoyage global ou mutation automatique d'assets.

La maintenance sémantique nécessaire d'une fiche `CURRENT` concernée par un
changement fonctionnel fait partie du lot fonctionnel normal. Lorsqu'un lot
autorise déjà la modification fonctionnelle concernée, elle ne nécessite pas
d'autorisation séparée supplémentaire ; elle reste strictement limitée aux
fiches concernées. Cette règle ne couvre ni le renommage, ni le déplacement, ni
la suppression, ni la fusion, ni la restructuration, ni le nettoyage massif,
ni la modification ou la régénération d'assets : ces opérations structurelles
restent protégées et exigent une autorisation explicite.

Si un changement rend fausse une fiche `CURRENT` protégée sous
`documentation/pages_site/routes/` et que le lot n'autorise pas sa
modification, signaler explicitement `DOCUMENTATION_DRIFT` avec le chemin de
la fiche et la contradiction observée. Lorsque le lot autorise déjà le
changement fonctionnel concerné, mettre à jour la fiche dans le même lot selon
la règle ci-dessus. Ne jamais modifier le produit uniquement pour faire
correspondre le runtime à une fiche devenue obsolète.

La restructuration globale de `documentation/` doit respecter cette frontière
et ne pas utiliser ce sous-arbre comme cible de nettoyage automatique.

## Déplacement et suppression

Avant de déplacer ou supprimer un document :

1. ne jamais supprimer un document uniquement pour sa taille, son ancienneté ou
   l'absence de consommateur technique ; préserver décisions historiques,
   preuves, spécifications `PLAN` et contrats de compatibilité ;
2. identifier son état (`CURRENT`, `PLAN`, `AUDIT`, `HISTORY`, `LEGACY`, etc.) ;
3. vérifier s'il porte encore une connaissance unique ;
4. rechercher et vérifier les références actives (et les mettre à jour après
   tout déplacement) ;
5. déplacer vers le domaine responsable seulement si cela réduit réellement
   l'ambiguïté ;
6. préserver les références historiques lorsqu'elles décrivent volontairement
   l'ancien état.

Ne pas réécrire un snapshot ou un audit uniquement pour moderniser ses chemins.

## Public, interne et généré

Respecter `development/DOCUMENTATION_POLICY.md`.

En particulier :

- les mémoires de session et plans internes ne deviennent pas des index publics ;
- les secrets, tokens, identifiants de session et données privées ne sont jamais
  documentés ;
- les sorties générées restent sous leur emplacement d'artefact ou de
  publication prévu ;
- une preuve générée ne remplace pas une source éditable.

## Critère de création d'un nouveau document

Créer un nouveau fichier uniquement si :

1. la connaissance mérite d'être conservée ;
2. aucun document canonique existant ne peut l'absorber proprement ;
3. son domaine et son état documentaire sont explicites.

Sinon, enrichir la source existante.

## Clôture

Après une réorganisation significative :

- vérifier les README réellement concernés ;
- vérifier les références actives ;
- confronter les documents `CURRENT` au code ou au contrat actuel lorsque
  pertinent ;
- exécuter les checks documentaires applicables.

Ne pas poursuivre une restructuration uniquement pour atteindre une
arborescence idéale.

## Skills applicables

Charger `.agents/skills/cleanmymap-documentation/SKILL.md` ; pour les fiches rapports/PDF/evals, compléter avec `cleanmymap-reports`, `pdf` et `promptfoo-evals` ; pour les audits qualité, `cleanmymap-quality-audits`.
