# Règlements et documents SPOGOMI

```capture-plan
{"sessionProfile":"anonymous","sessionRequirement":"anonymous public access","views":[
{"id":"legacy-participants","kind":"url-state","query":{},"anchor":"#participants","expectedRole":"anonymous","dom":{"selector":"nav a[href=\"#participants\"]","attribute":{"attribute":"href","contains":"#participants"},"text":"Participants","panel":{"selector":"#spogomi-participant-quiz-guide-title"}}},
{"id":"arbitres","kind":"url-state","query":{},"anchor":"#arbitres","expectedRole":"anonymous","dom":{"selector":"nav a[href=\"#arbitres\"]","attribute":{"attribute":"href","contains":"#arbitres"},"text":"Arbitres","panel":{"selector":"#spogomi-referees-title"}}},
{"id":"casual","kind":"url-state","query":{},"anchor":"#casual","expectedRole":"anonymous","dom":{"selector":"nav a[href=\"#casual\"]","attribute":{"attribute":"href","contains":"#casual"},"text":"Casual","panel":{"selector":"#casual"}}},
{"id":"world-cup","kind":"url-state","query":{},"anchor":"#world-cup","expectedRole":"anonymous","dom":{"selector":"nav a[href=\"#world-cup\"]","attribute":{"attribute":"href","contains":"#world-cup"},"text":"World Cup","panel":{"selector":"#world-cup"}}},
{"id":"documents","kind":"url-state","query":{},"anchor":"#documents","expectedRole":"anonymous","dom":{"selector":"nav a[href=\"#documents\"]","attribute":{"attribute":"href","contains":"#documents"},"text":"Documents","panel":{"selector":"#spogomi-documents-title"}}}
]}
```

## Fiche canonique

- **Route** : `/spogomi/reglements-documents`
- **Source** : `apps/web/src/app/(app)/spogomi/reglements-documents/page.tsx`
- **Type fonctionnel** : bibliothèque publique de référence
- **Famille / bloc fonctionnel** : Agir
- **Statut** : CURRENT — règlements, guides et sources SPOGOMI
- **Accès / SEO** : `public-visible` ; page indexable ; la session éventuelle ne sert qu'à adapter les informations personnelles affichées
- **Objectif et public** : aider participants, arbitres, organisateurs et personnes souhaitant comprendre le SPOGOMI à consulter les règles, guides et sources de référence.
- **Accès et points d'entrée** : lecture publique sans compte ; retour explicite vers `/spogomi`. Liens contextuels depuis les explications des formats et du déroulement SPOGOMI (`/spogomi/reglements-documents#participants`, `#casual`, `#world-cup`) et lien documentaire depuis la page SPOGOMI. La session éventuelle adapte le contexte d'affichage, sans capacité de gestion.
- **Sections et URL** : ancres `#participants`, `#arbitres`, `#casual`, `#world-cup` et `#documents`, avec navigation interne. La page ne lit pas de paramètres de recherche (`?division=...`) : le choix de section se fait par l’ancre, et sans ancre le navigateur commence au haut de la bibliothèque.
- **Contenu et interactions** : `SpogomiRegulationsLibrary` présente déroulement, composition, processus et points des formats Casual et World Cup, règles communes, exemples historiques sourcés, guides participants/arbitres et documents officiels datés. Les disclosures de règles/exemples s’ouvrent à la demande ; les sources officielles s’ouvrent dans un nouvel onglet.
- **États** : le rendu est une bibliothèque statique de contenus localisés ; aucun chargement de données métier ou état de refus d'accès n'est prévu. Une source externe peut devenir indisponible hors de la page.
- **Limites** : la consultation ne constitue pas une inscription ni une habilitation à gérer une compétition. Les sources sont contextualisées par date de vérification et doivent être consultées pour leur version à jour.
- **Famille de captures** : `02-agir`, slug `spogomi-reglements-documents`.

Le contrat métier est [`documentation/features/spogomi.md`](../../../../features/spogomi.md).
