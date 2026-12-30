# Apprendre

Le bloc Apprendre associe des ressources numériques — Comprendre, Bonnes pratiques et S'entraîner — à des activités pédagogiques physiques. La page « École et ateliers pédagogiques » présente une vingtaine d'ateliers scolaires en cours de conception, prévus en complément des cleanwalks.

## Inventaire des pages

L’inventaire exhaustif des routes canoniques, alias et fiches est tenu dans
[`INDEX.md`](../../INDEX.md). Le contrat de famille runtime est décrit dans
[`PAGE_FAMILIES.md`](../../PAGE_FAMILIES.md).

## Décisions produit et backlog

- Les propositions opérationnelles d'évolution sont gérées exclusivement dans le classeur Google Sheets canonique référencé par [`AI_WORKFLOW.md`](../../../../AI_WORKFLOW.md#file-opérationnelle-de-prompts).
- [`apprendre-objectifs-non-pertinents.md`](./apprendre-objectifs-non-pertinents.md) conserve les propositions explicitement écartées afin qu'elles ne soient pas reproposées sans nouvelle décision produit.

## Surfaces intégrées

| Surface | Statut | Rôle |
|---|---|---|
| Point de départ | intégré | orientation répartie dans les pages canoniques |
| Ressources | intégré | ressources principalement intégrées à Bonnes pratiques |
| École et ateliers pédagogiques | page canonique | accès au kit numérique collectif existant et lien vers Mode Ateliers |
| Mode Ateliers | catalogue public | vingt concepts, nouveaux parcours numériques non disponibles |

## Sitemap

Le runtime possède des pages :

```txt
/learn/ateliers
/learn/bonnes-pratiques
/learn/comprendre
/learn/ecole
/learn/s-entrainer
/learn/empreinte-ia
```

Aucune page canonique `/learn` n'est définie dans l'état audité.

Le sitemap ne doit pas inventer `/learn` sans page ou redirection réelle.

Depuis le contenu « Énergie, carbone et IA » de `/learn/comprendre`, le lien
« Ouvrir le calculateur d'empreinte IA » mène à la vue existante
`/reports?tab=empreinte-ia`. Le panneau de scénario présente aussi les liens
volontaires vers la découverte publique des actions futures
`/sections/rejoindre-une-action`, la carte `/actions/map` et la proposition
d'action `/actions/new`; aucun objectif ou scénario n'est enregistré par ces
liens.

## Palette

Famille :

```txt
apprendre
```

Teintes :

```txt
yellow / amber
```

## Règles

- ne pas inventer une source scientifique ;
- signaler les contenus à vérifier ;
- distinguer fait, estimation et conseil ;
- conserver les détails lourds à la demande ;
- respecter la promesse « sans compte élève » tant qu'elle est affichée ;
- garder les routes publiques alignées entre code, documentation et sitemap ;
- ne pas reproposer un objectif classé `NON_PERTINENT` sans nouvelle décision produit explicite.

## Snapshots

Les snapshots sont colocalisés dans le dossier de chaque page canonique, sous
`screenshots/desktop/` ou `screenshots/mobile/`. Les captures historiques des
surfaces intégrées `learn-hub` et `learn-ressources` sont conservées dans la
page `learn-bonnes-pratiques`, qui les consomme réellement ; elles ne
constituent pas des pages autonomes.
