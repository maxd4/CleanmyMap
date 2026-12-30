# Démonstration SPOGOMI Cachan

## Fiche canonique

- **Route** : `/spogomi/demonstration/cachan`
- **Source** : `apps/web/src/app/(app)/spogomi/demonstration/cachan/page.tsx`
- **Type fonctionnel** : démonstration publique en lecture seule
- **Famille / bloc fonctionnel** : Agir
- **Statut** : CURRENT — fixture documentaire mixed Cachan
- **Objectif et public** : présenter un exemple complet de compétition et de clôture SPOGOMI aux participants, organisateurs et personnes qui découvrent le format, sans activité réelle.
- **Accès / SEO** : `public-visible` ; `NOINDEX`, `INTERNAL_ONLY`, `SELF` (canonical produit par `buildPageMetadata` ; route exclue du sitemap)
- **Points d'entrée** : carte de démonstration du catalogue `/spogomi` et URL directe. Retour explicite vers `/spogomi`.
- **Provenance** : la page lit le manifeste historique `scenario_cachan_cleanmymap_mixed.json` et son extension additive `scenario_cachan_cleanmymap_mixed_closure_SYNTHETIQUE.json` via la projection typée `apps/web/src/lib/spogomi/cachan-closure.ts`. Elle affiche deux divisions, onze équipes, 37 places, une chronologie fictive, des classements indépendants et un bilan environnemental dérivé avec le marqueur `DEMONSTRATION / NON OFFICIEL`.
- **Navigation et paramètres** : la démonstration réutilise l’interface publique commune aux fiches d’événement : en-tête contextualisé, sélecteur Casual / World Cup et cinq sections `overview`, `teams`, `rankings`, `balance`, `information`, montées simultanément (ce ne sont pas des panneaux mutuellement exclusifs). En plus, un parcours guidé World Cup présente six étapes sélectionnables : cadrage et règlement fictif, inscriptions en trios, équipes et état des arbitrages (absents des fixtures), collecte et pesées, classements et pénalités, puis bilan public. Les commandes et compositions proposées viennent du paquet World Cup synthétique ; la clôture conserve les zéros explicites distincts des mesures encore absentes au dépôt initial. Ce parcours reste limité aux données synthétiques de la division World Cup ; il n’invente pas les informations absentes des fixtures et ne modifie pas le sélecteur ni l’affichage mixte existant. Les liens d’onglet définissent `tab` et une ancre de section; les liens de division définissent `division` et conservent l’onglet actif. En lecture, `focus` reste accepté en compatibilité et sélectionne un onglet seulement lorsque `tab` est absent; il ne correspond pas au paramètre utilisé par ces liens de navigation. Sans onglet ou focus reconnu, l’aperçu est sélectionné ; sans division valide, Casual est sélectionnée par défaut et filtre les équipes, classements et bilan. Aucun lien ne déclenche de mutation et les classements affichent explicitement leur statut simulé et non officiel.
- **Limites** : aucun événement, action, participant, mesure, statistique environnementale, classement officiel, gamification ou historique Supabase n'est créé ou consulté. Les présences, résultats, comptages directs de mégots et mesures ajoutées sont synthétiques ; les scores affichés sont des résultats de calcul de simulation et non des résultats sportifs certifiés.
- **Sécurité** : la route est publique parce qu'elle ne contient aucune donnée personnelle ni donnée persistée ; elle ne remplace ni le catalogue des éditions publiées ni le parcours privé organisateur.
- **Décision d'URL** : `/spogomi/demonstration/cachan` reste la route canonique active. Le parcours courant est lié à une fixture synthétique propre à cette démonstration ; aucune URL générique de remplacement ni migration de ses liens n'est justifiée dans ce lot.

```capture-plan
{"views":[
  {"id":"casual","kind":"selector","query":{"tab":"overview","division":"casual"},"anchor":"#spogomi-tab-overview","sessionProfile":"anonymous","dom":{"selector":"nav[aria-label=\"Sélection du format\"] a[aria-current=\"page\"]","text":"Casual"}},
  {"id":"world-cup","kind":"selector","query":{"tab":"overview","division":"world_cup"},"anchor":"#spogomi-tab-overview","sessionProfile":"anonymous","dom":{"selector":"nav[aria-label=\"Sélection du format\"] a[aria-current=\"page\"]","text":"World Cup"}}
]}
```

Le contrat métier est [`documentation/features/spogomi.md`](../../../../features/spogomi.md).
