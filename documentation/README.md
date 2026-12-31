# Documentation — CleanMyMap

La politique des sources privées complémentaires et leur hiérarchie figurent dans [DOCUMENTATION_POLICY.md](development/DOCUMENTATION_POLICY.md).

Point d'entrée de la documentation technique, produit et opérationnelle du
projet.

Le [backlog opérationnel ChatGPT/Codex](../AI_WORKFLOW.md#file-opérationnelle-de-prompts)
est géré dans le Google Sheets référencé par `AI_WORKFLOW.md`, qui porte les règles
d’utilisation. Les plans et contrats du dépôt conservent leurs responsabilités.

L'objectif est une structure lisible et durable, pas une arborescence figée.
La documentation continuera d'évoluer avec le produit.

## Source de vérité

Avant toute modification ciblant le dépôt :

1. lire les consignes locales applicables ;
2. vérifier l'état courant sur GitHub `maxd4/CleanmyMap`, branche `main` ;
3. consulter uniquement les sources canoniques utiles au périmètre ;
4. confronter tout plan ou audit ancien au code et aux contrats actuels.

## Lecture opérationnelle par Codex

1. Identifier les consignes scoped du chemin réellement modifié.
2. Choisir une source canonique par domaine dans la table ci-dessous ; ne lire que les documents nécessaires au contrat affecté.
3. Distinguer `CURRENT`, `COMPATIBILITY`, `PLAN`, `AUDIT`, `HISTORY`, `SNAPSHOT`, `ADR`, `GENERATED` avant de réutiliser un énoncé.
4. Comparer systématiquement les constats documentaires avec le code, les tests et l'environnement effectivement vérifiés.
5. En cas de suppression ou déplacement, rechercher chemins historiques dans scripts, CI, Markdown et skills ; ne pas masquer un défaut en désactivant un contrôle.

Le critère d'optimisation est la **précision de récupération de contexte**, pas la lisibilité éditoriale ni un nombre minimal de fichiers. Une source spécialisée peut rester longue si son contrat n'est pas divisible. La politique de formats appartient à [`development/DOCUMENTATION_POLICY.md`](./development/DOCUMENTATION_POLICY.md).

## Domaines documentaires

| Domaine | Responsabilité principale |
|---|---|
| `architecture/` | architecture, frontières, ADR et décisions structurelles |
| `database/` | données, Supabase, migrations, requêtes et index |
| `design-system/` | design system et règles UI transversales |
| `development/` | développement, tests, qualité et modularisation |
| `features/` | fonctionnalités et moteurs transverses |
| `legal/` | juridique et conformité |
| `operations/` | exploitation, déploiement, plateformes et runbooks |
| `pages_site/` | documentation fonctionnelle route-first |
| `product/` | vision, parcours et décisions produit |
| `security/` | AuthN, AuthZ, RLS et sécurité applicative |
| `seo/` | stratégie et maintenance SEO |

Les zones internes de planification, de session, de spécification temporaire et
les outils de publication sont gouvernés par
`documentation/development/DOCUMENTATION_POLICY.md` ; ils ne constituent pas de nouveaux
domaines métier.

## Où chercher

| Besoin | Référence |
|---|---|
| Architecture globale | `architecture/master-architecture.md` |
| Vue système | `architecture/master-architecture.md` (la façade `system-overview.md` reste compatible) |
| ADR | `architecture/adr/` |
| Refactors structurels | `architecture/refactor-priorities-plan.md`, `architecture/monolith-split-plan.md` (radar généré) et `architecture/modularity-decisions.md` (décisions humaines) |
| Données | `database/README.md` |
| Design system | `design-system/README.md` |
| Développement | `development/README.md` |
| Tests et validation | `development/TESTING.md` |
| Fonctionnalités | `features/README.md` |
| SPOGOMI | `features/spogomi.md` et `features/spogomi-references/README.md` |
| Produit | `product/README.md` |
| Plans de référence | [plans/README.md](plans/README.md) (file active dans [`AI_WORKFLOW.md`](../AI_WORKFLOW.md#file-opérationnelle-de-prompts)) |
| Exploitation | `operations/README.md` |
| Contexte et mémoire des agents | [Gouvernance mémoire](operations/agent-memory-governance.md) |
| Rédaction des prompts et revue de commits | [Protocole de rédaction](operations/PROMPT_AUTHORING_PROTOCOL.md), [protocole de revue](operations/COMMIT_REVIEW_PROTOCOL.md) |
| Application mobile : EAS, APK et contrôles Android | `../apps/mobile/README.md` |
| Sécurité | `security/README.md` |
| Juridique et conformité | `legal/README.md` et [audit 13 axes du 30/12/2026](legal/audit-conformite-numerique-2026-12-30.md) (`AUDIT`, en cours de correction) |
| Pages et routes | `pages_site/README.md` puis `pages_site/INDEX.md` |
| SEO | `seo/README.md` |

Les index techniques locaux complètent cette carte : le code SPOGOMI,
les migrations Supabase et l'orchestration CI renvoient vers leurs propriétaires
depuis les README de leurs sous-arbres.

## Règles de classement

Une règle durable doit avoir une seule source canonique.

Pour un sujet mixte :

```text
résumé dans le domaine utilisateur concerné
→ détail dans le domaine technique responsable
→ lien entre les deux
→ pas de copie miroir
```

Un README oriente. Il ne doit pas reproduire un guide entier.

Un document daté, un audit, un plan ou un historique ne doit pas être présenté
comme l'état courant.

## `pages_site/`

`pages_site/` est la documentation fonctionnelle canonique des pages : rôle,
contenu, parcours, états et UX/UI. Lorsqu'un lot modifie durablement une page,
sa fiche `CURRENT` sous `pages_site/routes/` doit être mise à jour dans le même
lot, uniquement pour les fiches concernées.

`pages_site/README.md` porte les conventions locales et `pages_site/INDEX.md`
reste l'inventaire maître.

La hiérarchie de vérité des fiches est :

```text
runtime réel
→ source canonique spécialisée du domaine
→ fiche fonctionnelle de page
→ capture ou snapshot
```

Une fiche décrit les conséquences fonctionnelles des contrats responsables et
les référence sans dupliquer SQL/RLS, architecture transverse ou politique
AuthZ globale.

La structure et les assets de `pages_site/routes/` restent protégés. Sans
instruction explicite, aucune restructuration, suppression, renommage,
déplacement, fusion, normalisation massive, nettoyage global, réécriture
générale ou mutation d'asset n'est autorisée. Une correction fonctionnelle doit
toucher uniquement les fiches nécessaires.

La maintenance sémantique n'autorise aucune restructuration, suppression,
renommage, nettoyage global ou mutation automatique d'assets.

## Documentation courante et historique

Les statuts utiles sont :

```text
CURRENT
PLAN
AUDIT
HISTORY
SNAPSHOT
ADR
GENERATED
```

Ils peuvent être matérialisés par le nom, le dossier ou une mention explicite
dans le document.

Il n'est pas nécessaire de déplacer un ancien document uniquement pour rendre
l'arborescence plus esthétique. Le classement doit surtout éviter qu'il soit
pris pour une source `CURRENT`.

## Workflow de modification

Avant :

```text
□ Lire les consignes applicables
□ Vérifier `main`
□ Identifier le domaine responsable
□ Identifier la source canonique
□ Définir le plus petit périmètre utile
```

Après :

```text
□ Vérifier les références actives
□ Vérifier le diff exact
□ Exécuter les checks documentaires pertinents
□ Ne pas annoncer de validation non exécutée
```

Commandes usuelles :

```bash
npm run check:doc-governance
npm run check:stack-doc-drift
npm run check:agent-skills
git diff --check
```

Les validations plus larges sont exécutées seulement lorsque le périmètre les
justifie.

## Principes de maintenance

- une responsabilité claire par dossier ;
- une règle durable = une source canonique ;
- préférer les liens aux duplications ;
- ne pas créer un nouveau dossier racine pour un besoin ponctuel ;
- ne pas conserver un backlog terminé comme source active ;
- ne pas réécrire l'historique pour le faire ressembler au présent ;
- ne pas poursuivre une restructuration pour atteindre une perfection
  documentaire artificielle.

Pour les règles complètes de classement :
`documentation/development/DOCUMENTATION_POLICY.md`.
