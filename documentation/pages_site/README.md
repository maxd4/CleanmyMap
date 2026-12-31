# Pages Site

Point d'entrée du registre documentaire route-first.

## Racine de `pages_site/`

Les rôles principaux sont :

| Élément | État / rôle |
|---|---|
| `README.md` | `CURRENT` — conventions locales |
| `INDEX.md` | `CURRENT` — inventaire maître |
| `PAGE_FAMILIES.md` | `CURRENT` — contrat des familles de pages |
| `audits/charte-pages-hors-blocs.md` | `AUDIT` — charte historique et propositions, sans autorité CURRENT |
| `plans/PAGE_FAMILIES_PLAN.md` | `PLAN` — décisions encore ouvertes |
| `plans/plan-correction-ui-contenu.md` | `PLAN` — travail UI/contenu résiduel |
| `plans/visual_transformation_plan.md` | `PLAN` — backlog de transformations visuelles non exécuté |
| `audits/AUDIT_BLOCS_RUBRIQUES.md` | `AUDIT` |
| `audits/AUDIT_PAGES_SITE_CODE.md` | `AUDIT / HISTORY` — orientation vers l'audit daté conservé intégralement |
| `rubriques_utilite_impact_.md` | `HISTORY` — photographie historique de l'organisation produit |
| `generate-canonical-pages.mjs` | `TOOLING` — registre et audit non destructifs |
| `screen/` | `TOOLING` — scripts de capture ; les sorties sont des `SNAPSHOT` |
| `routes/` | `CURRENT` — documentation fonctionnelle canonique page par page |

Les plans actifs ou à requalifier sont rangés dans `plans/` ; les audits
historiques et leur index de lecture restent dans `audits/`. Les documents
`HISTORY` et les outils gardent leur emplacement lorsque leur rôle est explicite.
Le Google Sheets natif désigné dans [`VUE_GLOBALE_IA.md`](./VUE_GLOBALE_IA.md)
reste l'owner des notes éditoriales et décisions du propriétaire ; elles ne
sont ni réécrites depuis les fiches ni dupliquées dans un registre concurrent.
Les sorties de `screen/` relèvent du pipeline d'artefacts et ne constituent pas
une source fonctionnelle `CURRENT`. Les familles et fiches propriétaires sous `routes/` ne changent pas d'emplacement.

## Documentation canonique — `routes/`

`documentation/pages_site/routes/` est la documentation fonctionnelle canonique
des pages, page par page. Chaque fiche `CURRENT` doit rester alignée sur le
comportement durable réellement livré.

Lorsqu'un lot modifie durablement une page, mettre à jour dans le même lot la
fiche concernée, et uniquement les fiches nécessaires. Cette maintenance
sémantique couvre notamment :

- objectif et parcours ;
- accès et AuthN/AuthZ visibles ;
- rôles et scopes visibles ;
- CTA ;
- contenu et données affichées ;
- états et erreurs ;
- fonctionnalités, relations entre pages et limites fonctionnelles.

La hiérarchie de vérité est :

```text
runtime réel
→ source canonique spécialisée du domaine
→ fiche fonctionnelle de page
→ capture ou snapshot
```

Une fiche décrit les conséquences fonctionnelles des contrats responsables et
référence leurs sources ; elle ne duplique pas le SQL/RLS, l'architecture
transverse ou la politique AuthZ globale.

La structure et les assets restent protégés. Sans instruction explicite pour
ce périmètre, il est interdit de renommer, déplacer, supprimer, fusionner,
réorganiser, normaliser massivement, nettoyer globalement ou réécrire les
fiches. Les captures et autres assets ne doivent pas être modifiés, remplacés
ou régénérés.

La maintenance fonctionnelle n'autorise aucune restructuration, suppression,
renommage, nettoyage global ou mutation automatique d'assets.

Les travaux de gouvernance documentaire peuvent donc maintenir les fiches
nécessaires sans ouvrir une restructuration de l'arborescence.

## Périmètre fonctionnel

`documentation/pages_site/` décrit les pages du point de vue utilisateur :

- rôle ;
- contenu ;
- parcours ;
- états ;
- UX/UI ;
- captures ;
- améliorations propres à la page.

Les sujets techniques transversaux restent dans leurs domaines :

```text
documentation/architecture/
documentation/database/
documentation/development/
documentation/design-system/
documentation/operations/
documentation/security/
```

Pour un sujet mixte :

```text
résumé fonctionnel ici
→ détail technique dans le domaine responsable
→ lien entre les deux
→ aucune duplication
```

## Une route, une fiche canonique

Principe :

```text
une route canonique
→ un dossier canonique
→ un nom stable
→ une documentation fonctionnelle unique
```

Les alias et redirections peuvent être inventoriés sans créer artificiellement
une nouvelle source fonctionnelle.

Cette règle décrit le modèle documentaire ; elle n'autorise pas une mutation
automatique de structure ou d'assets du sous-arbre `routes/`.

## Chemins publics et langues FR/EN

Les libellés et contenus peuvent être français ou anglais sans créer une
seconde URL par langue. `/en` est un alias historique qui redirige vers `/` ;
les routes actuelles restent communes aux deux langues. Les anciens noms de
route ne doivent donc pas être traduits au fil d'un changement de libellé :
toute migration d'URL doit être décidée par le propriétaire de la route,
rediriger l'ancienne URL en `308` et préserver ses paramètres utiles.

| Famille d'URL actuelle | Décision FR/EN | Motif documenté |
|---|---|---|
| `/dashboard`, `/reports`, `/explorer` | Conserver les chemins existants | Routes établies avec des consommateurs Web ; `/explorer` est aussi ouvert depuis Mobile. Une traduction ponctuelle créerait une nouvelle URL sans inventaire complet des liens diffusés. |
| `/partners/*`, `/sponsor-portal` | Conserver les chemins existants | Surfaces de compte et de partenariat déjà liées depuis le Web ; aucune migration complète de leurs consommateurs ni de leurs références externes n'est démontrée. |
| `/sections/*` | Conserver le registre et ses chemins actuels | Catalogue partagé par le Web et des liens Mobile (`/sections/annuaire`, `/sections/messagerie`, `/sections/feedback` et autres deep-links). Une traduction du préfixe ou des identifiants exige un lot dédié avec mise à jour des consommateurs et redirections testées. |

Les renommages ciblés et leurs alias `308` sont définis par le registre
technique [`SEO_REDIRECT_TARGETS`](../../apps/web/src/lib/seo/indexability.ts)
et inventoriés dans [`INDEX.md`](./INDEX.md). Les fiches de route décrivent
leurs conséquences utilisateur. La [convention de nommage des fichiers](../development/file-naming-conventions.md)
porte sur les basenames du dépôt et ne définit pas la traduction des URL.

Toute nouvelle redirection HTTP `308` passe exclusivement par
`SEO_REDIRECT_TARGETS` et le proxy ; aucun `permanentRedirect` isolé n'est
ajouté hors exception explicitement justifiée dans le contrat canonique. Avant
de créer une redirection sur une route privée ou non indexable, démontrer le
besoin utilisateur et la cible canonique finale. Les politiques
`SEO_REDIRECT_POLICIES` distinguent les alias `public_seo`,
`public_transition` et `private_transition` et datent leur revue. Un alias
`private_transition` porte une raison et une échéance de revue ; le retirer
uniquement après vérification que les références internes et le trafic
résiduel sont tous deux nuls. L'absence de lien interne ne prouve pas
l'absence de trafic.

## Statuts des artefacts route-first

Le statut d'un artefact est déterminé par son rôle et son nom canonique :

| Artefact | Statut | Règle |
|---|---|---|
| `*-README.md` | `CURRENT` | source fonctionnelle canonique obligatoire par route |
| `*-presentation-detaillee.md` | `CURRENT / PLAN`, **optionnel** | le conserver seulement pour un complément fonctionnel précis, tenu à jour, distinct du README ; annoter toute cible non livrée `PLAN` |
| `*-objectifs-non-pertinents.md` | `HISTORY`, **optionnel** | conserver les refus motivés comme mémoire produit avec leur portée ou motif ; supprimer les trames « aucune idée écartée » |
| captures et screenshots | `SNAPSHOT` | photographie figée, jamais source de vérité |

Une présentation détaillée peut donc contenir des parties `CURRENT` et `PLAN`,
mais une fonctionnalité non implémentée ne doit jamais être présentée comme
`CURRENT` simplement parce qu'elle figure dans ce fichier. Un `SNAPSHOT` ne
prouve pas la conformité fonctionnelle et reste inférieur au runtime et aux
fiches `CURRENT`.

Le **seul fichier obligatoire d'une route canonique** est `nom-de-page-README.md`.
Les trois fichiers compagnons historiques ne sont ni obligatoires ni générés
à vide. Un dossier peut ne conserver aucun compagnon lorsque le README suffit.
Une présentation détaillée peut être pertinente pour des parcours riches :
elle doit alors documenter les états, interactions et limites réellement
livrés, avec les parties futures explicitement `PLAN`. Pour une information
isolée, compléter plutôt le README propriétaire.

La suppression ou consolidation d'un compagnon requiert une vérification de
sa connaissance distinctive et des liens consommateurs. Les captures et assets
restent protégés. Le contrôle strict conserve l'exigence du README canonique,
du registre de route et des liens Markdown effectivement publiés, sans imposer
un nombre artificiel de compagnons.

## Familles de pages

[`PAGE_FAMILIES.md`](./PAGE_FAMILIES.md) porte le contrat courant :

- sources de vérité runtime ;
- taxonomie ;
- routes structurantes ;
- exceptions ;
- invariants ;
- contrôles de dérive.

[`PAGE_FAMILIES_PLAN.md`](./plans/PAGE_FAMILIES_PLAN.md) contient uniquement le travail
encore ouvert. Il peut être supprimé lorsque ce travail est fermé.

Une fiche de route ne doit pas devenir une seconde source du mécanisme global de
résolution des familles.

## Propositions et idées écartées

- Les propositions opérationnelles d'évolution appartiennent exclusivement au backlog Google Sheets canonique référencé par [`AI_WORKFLOW.md`](../../AI_WORKFLOW.md#file-opérationnelle-de-prompts) ; aucun nouveau fichier `*-liste-propositions-a-traiter.md` ne doit être créé dans `documentation/pages_site/`.
- Les décisions futures et contrats non implémentés restent documentés `PLAN` dans les sources appropriées (`pages_site/plans/` ou sections `PLAN` dédiées).
- Les exclusions fonctionnelles applicables restent documentées `CURRENT` dans la fiche canonique concernée.
- Les refus motivés restent conservés comme mémoire produit (`*-objectifs-non-pertinents.md`, statut `HISTORY`) afin de ne pas être reproposés sans nouvelle décision explicite.
- Une fiche README canonique (`*-README.md`) demeure obligatoire par route.

## Captures

Les captures et screenshots ont le statut `SNAPSHOT`. Elles ne constituent
jamais une source supérieure au runtime ou à une fiche `CURRENT`.

Pour toute future capture, documenter lorsque l'information est disponible :

- route ou page ;
- viewport `desktop` ou `mobile` ;
- date ;
- SHA ou version de l'application, si disponible.

Une évolution fonctionnelle ne déclenche pas automatiquement une nouvelle
capture. Les snapshots existants sont conservés sans recompression ni
renommage cosmétique ; lorsqu'ils sont rattachés à une page, ils vivent dans
son dossier `screenshots/desktop/` ou `screenshots/mobile/`.

Les règles opérationnelles actuelles privilégient :

- WebP ;
- colocation avec la page canonique concernée ;
- nom explicite incluant page ou route ;
- desktop par défaut ;
- mobile uniquement lorsque demandé.

Les snapshots restent protégés : aucun nettoyage, remplacement, régénération ou
déplacement automatique n'est autorisé hors d'une migration explicitement
demandée.

## Fiches et captures : contrat de complétude

Pour chaque page réelle, la fiche propriétaire distingue la route et ses paramètres, l'utilité, les points d'entrée prouvés (menu, footer, CTA localisé, workflow, lien privé ou URL directe), les sous-vues et leurs états, les accès et capacités, les données et limites. Utiliser le [contrat de lecture transverse](./VUE_GLOBALE_IA.md) pour les catégories et ne pas transformer une absence de preuve en URL_ONLY. Le Google Sheets natif désigné par ce contrat conserve les notes éditoriales du propriétaire. La maturité fonctionnelle (comportement livré), la qualité UI (rendu observé) et les preuves disponibles (code, tests source/exécutés, navigateur) sont des dimensions distinctes : ne jamais déduire une note UI du code, d'une palette attendue ou d'une capture non liée au SHA courant. Une note UI suppose un rendu observé.

Le runner documentaire unique est `documentation/pages_site/screen/capture-pages.mjs` (`npm run screenshots:screen`). Il utilise Chromium par défaut ou Google Chrome (`--browser=chrome`), captures desktop 1440 × 960 CSS px et mobile 390 × 844 CSS px, échelle et zoom 100 %, captures pleine page, français, mode exhaustif et thème applicatif `mixed`. Le refus des cookies passe par le helper E2E partagé; le runner ne neutralise pas les animations et ne modifie pas artificiellement le rendu. Il attend les polices et contenus différés et déclenche leur chargement par défilement d'entrée navigateur.

Les options permettent de sélectionner famille, route, rôle et viewport, de limiter la concurrence et de reprendre une exécution par son identifiant. Les états de session viennent des mécanismes Clerk E2E pour le compte bénévole courant ou de fichiers autorisés distincts par rôle; aucun état d'une autre fonction n'est réutilisé. Les captures WebP lossless et leurs provenances SHA-256 sont créées dans un dossier unique sous `artifacts/validation/pages-site-captures/`. Les fichiers préexistants ne sont jamais remplacés; cette sortie temporaire ne modifie pas les snapshots des fiches propriétaires. La commande `node documentation/pages_site/screen/capture-pages.mjs --help` décrit les filtres et options. Aucune extension de capture tierce n'est nécessaire.

Pour une page dynamique, utiliser une instance autorisée représentative, sans jeton ni identifiant sensible dans les métadonnées. Pour une page privée, employer des données de test et des rôles authentifiés autorisés ; ne jamais photographier des données personnelles réelles ou provoquer une mutation métier. Les alias purement redirigés ne reçoivent pas une seconde capture. Capturer les sous-vues principales distinctes, pas toutes les combinaisons possibles de filtres. Attendre le rendu des contenus différés et cartes avant capture. Les images anciennes sont conservées comme SNAPSHOT jusqu'à remplacement vérifié.

Chaque nouvelle capture doit être liée à sa fiche avec chemin, SHA/version effectivement rendue, date, outil, viewport, mode, langue, rôle et sous-vue, ainsi qu'une empreinte SHA-256. Ne pas annoncer une capture sans fichier réel et ne pas confondre capture de gate/erreur et capture nominale. Les captures manquantes restent NOT_RUN/BLOCKED avec leur cause. Aucun outil automatique ne doit écraser une capture de référence.

## Générateur et contrôle de drift

`generate-canonical-pages.mjs` est non destructif. Il ne doit jamais écraser
automatiquement les fiches enrichies, les parties `PLAN` ou les snapshots ; ses
flags d'écriture sont refusés. Il sert à produire un rapport d'audit, pas à
réécrire `INDEX.md`, les fiches ou les captures.

`check-pages-site-route-drift.mjs` est un contrôle structurel. Son résultat
signifie :

```text
PASS = cohérence route ↔ INDEX ↔ fiche
```

Le contrôle strict vérifie aussi les liens Markdown relatifs des fiches
`*-README.md` et `*-presentation-detaillee.md` ; il ignore les URLs de
navigation, liens externes et ancres. Les contenus `PLAN`, `HISTORY` et
snapshots ne sont pas réécrits par ce garde-fou.

Un `PASS` ne prouve pas que le contenu d'une fiche est sémantiquement conforme
au runtime : cette vérification reste fonctionnelle et ciblée.

## Vérification UI

Lorsqu'une vérification visuelle est explicitement demandée :

1. capture desktop ;
2. export `.MD this page` ;
3. comparaison visuelle et sémantique ;
4. vérification des titres, CTA, statistiques, sources, états et accessibilité.

Une capture seule ne suffit pas.

## Maintenance de la racine

La maintenance structurelle autorisée par défaut peut :

- mettre à jour ce README ;
- maintenir `INDEX.md` lorsqu'une modification autorisée l'exige ;
- maintenir les contrats et plans racine ;
- clarifier le statut d'un audit ou d'un plan ;
- maintenir l'outil de contrôle documentaire.

Elle ne doit pas dériver en restructuration ou nettoyage global de `routes/`.

## Références

- [`INDEX.md`](./INDEX.md)
- [`PAGE_FAMILIES.md`](./PAGE_FAMILIES.md)
- [`PAGE_FAMILIES_PLAN.md`](./plans/PAGE_FAMILIES_PLAN.md)
- [`charte-pages-hors-blocs.md`](./audits/charte-pages-hors-blocs.md)
