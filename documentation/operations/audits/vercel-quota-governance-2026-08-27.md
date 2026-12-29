# Gouvernance des quotas Vercel de CleanMyMap

Dernière vérification: 2026-08-27

Objectif: repérer tôt les régressions de coût Vercel avant qu'une fonctionnalité ne fasse grimper les quotas sans alerte.

## QUOTA-01 — résumé borné de la homepage

Le lot QUOTA-01 est porté par le commit
`7c7d15f2017dba02186480738f1d3a5e1ef619a3`. Il remplace la reconstruction
complète de l'overview pilotage (`periodDays=365`, `limit=5000`) par
`loadLandingSummary()` :

- les compteurs du hero sont produits par la RPC agrégée
  `public.load_public_landing_action_summary(date)` ;
- les trois activités récentes restent chargées depuis la source canonique
  avec une borne de trois lignes ;
- le unified loader ne consulte pas `trash_spotter_spots` lorsque
  `types=["action"]` ;
- le snapshot `cleanmymap-landing-summary`, version
  `landing-summary-2026.08-v1`, est conservé pendant 60 minutes ;
- les règles métier restent inchangées : période de 365 jours, statut public
  `approved`, marqueurs de test exclus et mêmes compteurs.

Avant ce lot, le loader demandait `limit + 1`, ce qui produisait des lectures
`5001` sur `actions` et `trash_spotter_spots`. Après le lot, le payload de la
landing est borné et le chemin `types=["action"]` est documenté et testé.

### Preuves de validation

- tests ciblés landing/unified loader/migration/snapshot : `5` fichiers,
  `28` tests réussis ;
- `npm run typecheck` réussi ;
- lint ciblé des fichiers du lot réussi ;
- `npm run backend:supabase:quota-audit` réussi ;
- build web réussi après correction temporaire de l'environnement local
  `CONTACT_EMAIL` par override de processus, sans modification de fichier.

La migration
`apps/web/supabase/migrations/20260827130000_public_landing_action_summary.sql`
a ensuite été appliquée en production et enregistrée dans l'historique
Supabase. Le dry-run CLI initial était bloqué par une divergence d'historique
(migration distante `20260827171557` absente du checkout) ; aucune migration
parallèle n'a été réparée ou réécrite.

### Limite de la preuve runtime du 27 août

Le déploiement Vercel `dpl_8xx3CCoNDWeNEffAvTwJqM6sVuQb` est `READY` sur le SHA
`40a777add39329a7d4f6a367b3d7435bed422422`, descendant de QUOTA-01. Le smoke
`GET https://cleanmymap.fr/` a retourné `200` entre
`2026-08-27T18:06:40.912Z` et `2026-08-27T18:06:41.686Z`.

Le snapshot attendu existait, mais son `generated_at`
(`2026-08-27T18:02:36.171Z`) était antérieur au déploiement et au smoke. Les
réponses étaient servies `PRERENDER`/`HIT`, et les logs Vercel de la fenêtre ne
contenaient pas d'invocation runtime exploitable ni d'erreur RPC. La clôture
runtime est donc **partielle** : la migration, le build, le déploiement et le
`200` sont prouvés, mais pas une régénération post-déploiement du snapshot.

La télémétrie `pg_stat_statements` indiquait des appels historiques à la RPC,
sans timestamp permettant de les attribuer à ce smoke. Aucun secret ou contenu
d'environnement n'est conservé dans cette documentation.

Ce guide se concentre sur les surfaces Vercel que CleanMyMap utilise réellement:
- `Invocations`
- `Edge Requests`
- `Fast Origin Transfer`
- `Fluid Memory` / mémoire provisionnée des fonctions
- `Fast Data Transfer`

## OPT-028 — mesures de build et garde-fous

`npm run check:vercel-build-artifacts -w apps/web` lit les sorties du build Next Web et
mesure les routes générées, routes prérendues/dynamiques, octets des bundles
serveur, fichiers statiques, chunks client, assets publics, source maps et
durée couverte par la trace Next. `npm run build -w apps/web` le lance après la
génération Next et avant la publication des source maps par Sentry, dans la lane
build Web CI. L'audit
échoue si les manifests requis manquent ou sont invalides; il ne transforme pas
une sortie absente en zéro.

Le total `Deployment Storage local estimate` additionne `.next/server`,
`.next/static` et `apps/web/public`, en retirant les source maps que le pipeline
supprime avant déploiement. C'est un proxy local de taille de sortie,
pas une mesure du stockage facturé Vercel : métadonnées de déploiement,
déduplication et comptabilisation du fournisseur ne sont pas observées par ce
checkout. La trace Next fournit une durée du build observé, pas la durée Vercel
du déploiement. Les mesures servent de points de comparaison CI; aucun seuil
budgétaire durable n'est établi avant de rattacher une baseline à un build du
candidat exact.

Une lecture locale du `.next` déjà présent a mesuré 366 routes générées,
32 routes prérendues, 0 route dynamique, 43,5 MiB sous `server`, 25,9 MiB sous
`static`, 19,2 MiB de chunks client, 26,7 MiB d'assets publics, 77,6 MiB de
source maps sous `.next` (dont 0 map dans `server` et `static` après nettoyage)
et 93 228 ms de trace. Le SHA source de cet artefact n'est pas
établi : ces chiffres sont une observation de travail, pas une baseline ni une
preuve sur le candidat publié.

L'inventaire actuel de `revalidatePath` ne contient que deux chemins ciblés
pour le répertoire publié des partenaires. Les caches `unstable_cache` ont des
clés bornées pour les classements; le cache unifié d'actions inclut un hash des
IDs de scope, donc ses cardinalités réelles restent à mesurer par trafic. Ne
pas réduire ces clés sans préserver les scopes et l'isolation des résultats.
`next.config.ts` ne fixe pas `deviceSizes` / `imageSizes`; les transformations
peuvent donc produire plusieurs tailles et deux formats (`avif`, `webp`). Le
volume réel de variantes n'est pas observable dans le build local et doit être
mesuré depuis la télémétrie Vercel avant d'attribuer un coût.

`ConditionalAnalytics` reste suspendu sans consentement et utilise désormais
le mode Vercel Analytics `production` ainsi qu'un `sampleRate` Speed Insights de
`0.25`. Le provider d'éligibilité ne demande plus la tranche d'âge serveur
avant consentement; l'éligibilité mineur déjà en place continue de bloquer les
trackers. `apps/web/vercel.json` conserve `git.deploymentEnabled: false` : la
publication reste réservée au publisher canonique.

## OPT-013 — décision Lighthouse local et analyse des bundles

**Décision :** conserver l'analyseur natif de Next et ne pas ajouter Lighthouse
CI, de dépendance ni de gate dans ce lot. Le workspace déclare Next `16.5.3`;
`next analyze` et son export par route sont disponibles sans plugin Webpack.
L'analyseur s'exécute sur le build déjà présent dans `.next` :

```bash
npm exec --workspace=apps/web -- next analyze --output --snapshot <nom> --experimental-app-only
npm exec --workspace=apps/web -- next analyze export --snapshot <nom> --route <route>
```

Le snapshot local exploratoire du 29 décembre 2026 indique `gitDirty=true`. Il
ne constitue donc pas une référence attribuable à un candidat source propre et
ne permet pas de comparer des changements. L'export expose le graphe par route
et les chaînes d'import; les tailles du rapport d'artefacts Vercel restent la
référence de build pour routes, chunks client, serveur, statiques et source
maps. Ces mesures décrivent des artefacts locaux, pas le poids réellement
transféré par visite ni des Web Vitals utilisateurs.

Lighthouse CLI n'est pas installé dans le workspace. Chrome est présent, mais
aucun candidat local propre et isolé ne permet ici de comparer des routes avec
le même build, cache, profil réseau/CPU et répétitions. LCP, CLS, requêtes et
ressources n'ont donc pas été mesurés; aucune conclusion de gain ou de goulot
runtime n'est établie. Installer une chaîne Lighthouse maintenant ajouterait
un coût de CI non mesuré sans référence avant/après fiable. Reconsidérer
l'intégration uniquement après un candidat propre reproductible et une mesure
locale appariée; mesurer alors la durée marginale et conserver les rapports
dans les artefacts canoniques, sans seuil global arbitraire. Aucune campagne
E2E n'est requise pour cette décision.

## Ce que mesure chaque quota

| Quota | Ce que Vercel mesure | Pourquoi cela compte dans CleanMyMap |
| --- | --- | --- |
| `Invocations` | Le nombre d'exécutions de fonctions Vercel | Toute route API, page dynamique, export ou cron ajoute des exécutions. |
| `Edge Requests` | Les requêtes traitées par le CDN / l'edge | Chaque visite ou appel vers Vercel passe par l'edge, même si la réponse est ensuite cachée. |
| `Fast Origin Transfer` | Les données transférées entre l'edge et l'origine compute | Les réponses JSON/CSV lourdes, les pages SSR fréquentes et les revalidations augmentent vite ce volume. |
| `Fluid Memory` | La mémoire provisionnée pendant l'exécution d'une fonction | Les routes qui chargent beaucoup de données ou gardent une réponse longue vivent plus longtemps et consomment plus. |
| `Fast Data Transfer` | Les octets transférés entre l'edge et le visiteur | Les bundles client lourds, les gros assets et les exports téléchargeables font monter ce compteur. |

Les définitions ci-dessus suivent la logique documentée par Vercel au 2026-06-05:
- [Vercel Pricing](https://vercel.com/pricing)
- [Calculating usage of resources](https://vercel.com/docs/pricing/how-does-vercel-calculate-usage-of-resources)
- [CDN pricing and usage](https://vercel.com/docs/manage-cdn-usage)
- [Monitoring Reference](https://vercel.com/docs/query/monitoring/monitoring-reference)

## Mécanismes qui font grimper les quotas

### Rendu dynamique et cache faible

Les pages ou routes marquées `force-dynamic`, `revalidate = 0` ou des fetchs `cache: "no-store"` se rapprochent d'un comportement "tout passe par l'origine".

Effets typiques:
- plus d'invocations,
- plus de requêtes edge,
- plus de transfert origine,
- plus de mémoire provisionnée si le rendu agrège beaucoup de données.

### Routes API fréquentes

Les route handlers sont des fonctions Vercel. Chaque hit compte, même si la route ne fait qu'assembler des données ou proxyfier un service tiers.

Effets typiques:
- invocation à chaque appel,
- transfert origine si la réponse est volumineuse,
- consommation mémoire plus élevée si la route charge plusieurs sources en parallèle.

### Exports et téléchargements

Les exports CSV, JSON ou PDF sont très sensibles au volume:
- la réponse est souvent plus grosse qu'un affichage UI,
- les téléchargements répétés augmentent le `Fast Data Transfer`,
- les exports admin peuvent déclencher des agrégations coûteuses côté serveur,
- si un artefact stable existe, il doit être servi via Storage / cache court au lieu d'être reconstruit à chaque `GET`.

### Images distantes et optimisation à la volée

`next/image` reste utile pour les assets locaux, mais il devient un point de coût quand il optimise des images distantes ou déjà préparées.

Règle de base pour CleanMyMap:
- compresser avant upload quand c'est possible;
- préparer les tailles nécessaires à l'avance plutôt que les générer à chaque lecture;
- utiliser `unoptimized` pour les images distantes ou déjà optimisées quand aucune transformation serveur n'est nécessaire;
- éviter de compter sur le resize à la volée comme mécanisme standard du produit;
- si une image distante est déjà dimensionnée et servie via CDN ou Storage, préférer un rendu direct plutôt qu'une optimisation supplémentaire.

Conséquences côté quota:
- moins de travail serveur pour la transformation d'image;
- moins de risque d'augmenter `Invocations` et le transfert origine pour un simple média;
- moins de dépendance à un plan image plus coûteux.

Exemples dans CleanMyMap:
- [apps/web/src/app/learn/ressources/learn-ressources-client.tsx](../../../apps/web/src/app/learn/ressources/learn-ressources-client.tsx) affiche des références artistiques distantes sans optimisation serveur à la volée;
- [apps/web/src/components/chat/ui/chat-message-item.tsx](../../../apps/web/src/components/chat/ui/chat-message-item.tsx) rend les avatars et pièces jointes sans pipeline d'optimisation Vercel.

### Crons et tâches planifiées

Un cron Vercel compte même sans utilisateur connecté. Si la tâche appelle une route lourde, le coût devient invisible côté produit mais réel côté quota.

### Quand le graphe monte sans visites humaines

Une hausse quotidienne du CPU ou des invocations ne vient pas forcément d'une consultation utilisateur.
Les sources les plus fréquentes dans ce dépôt sont:

- les robots, previewers de liens et autres crawlers qui frappent des routes publiques;
- les monitors externes qui appellent `GET /api/health` et `GET /api/uptime`;
- le cron Vercel défini dans `apps/web/vercel.json` sur `/api/cron/storage-usage`;
- les boucles de polling visibles dans l'interface quand une page reste ouverte;
- les revalidations SWR sur les panneaux de supervision;
- les routes dynamiques protégées qui déclenchent le proxy Clerk dès qu'un robot ou un monitor les touche.

Points de vérification concrets dans ce dépôt:

- `apps/web/src/app/api/health/route.ts` interroge Supabase pour valider la connectivité;
- `apps/web/src/app/api/uptime/route.ts` sert de cible de supervision légère;
- `apps/web/src/components/navigation/notification-bell.tsx` relance la lecture des notifications toutes les 2 ou 10 minutes selon l'état du panneau;
- `apps/web/src/lib/swr-config.ts` maintient certains flux vivants avec `refreshInterval: 120_000`;
- `apps/web/src/components/sections/rubriques/elus-section.tsx` revalide `GET /api/pilotage/overview` toutes les 10 minutes;
- `apps/web/src/components/actions/map-feed/use-actions-map-viewport.ts` fait un fetch de fallback au montage de la carte;
- `apps/web/proxy.ts` ne couvre que les surfaces protégées, donc il ne s'exécute pas sur tout le site, mais il reste compté quand les routes protégées sont touchées.

Lecture pratique:

- si le trafic continue alors que personne ne navigue, vérifier d'abord les monitors, les crons et les bots;
- si le trafic suit les heures de présence sur le site, vérifier le polling visible et les `refreshInterval`;
- si le CPU est dominé par `middleware`, inspecter les surfaces protégées et les prévisualisations automatiques plutôt qu'une page publique.

Mitigations déjà appliquées dans le code:

- `GET /api/health` et `GET /api/uptime` renvoient maintenant des réponses cacheables par le CDN;
- le polling du centre de notifications est plus lent quand le panneau est fermé;
- la surface backpressure UI/API a été retirée après confirmation de l'absence de consommateur runtime;
- les refresh SWR les plus visibles ont une cadence plus espacée pour éviter les revalidations inutiles sur les onglets inactifs.

## Bilan du plan Vercel désormais archivé

Le backlog `vercel-reduction-backlog.md` a été consolidé dans la documentation courante et ne comporte plus de lot actif.

Les points utiles à conserver sont désormais résumés ici, dans `./vercel-route-cost-audit.md` et dans `./vercel-surface-report.md`:

- le proxy `apps/web/proxy.ts` ne couvre que les surfaces protégées, pas tout le site;
- `/reports` ne prépare plus les deux branches coûteuses en même temps et le rendu serveur est piloté par l'onglet actif;
- la surface backpressure UI/API a été supprimée après vérification de l'absence de consommateur runtime;
- les assets déterministes ont été statifiés sous `apps/web/public/`;
- un seul cron Vercel reste planifié dans `apps/web/vercel.json`, sur `/api/cron/storage-usage`.

Le dernier rappel historique de l'ancien backlog concernait la génération PDF serveur de `governance-monthly`. Il n'y a plus de lot actif à exécuter, mais ce flux reste le bon point d'attention si sa logique de génération change à nouveau.

### Bundles client et composants dynamiques

Les composants chargés en `dynamic(..., { ssr: false })` protègent parfois le SSR, mais ils déplacent le coût vers:
- la taille du bundle,
- le temps d'hydratation,
- le `Fast Data Transfer`.

## Exemples concrets dans CleanMyMap

| Fichier | Pourquoi c'est sensible | Lecture pratique |
| --- | --- | --- |
| [apps/web/src/app/page.tsx](../../../apps/web/src/app/page.tsx) | La page d'accueil est en ISR avec `revalidate = 300` et recharge périodiquement ses compteurs. | Chaque visite ne passe plus par un rendu dynamique permanent, mais la régénération périodique et les lectures serveur restent à surveiller. |
| [apps/web/src/app/(app)/reports/page.tsx](../../../apps/web/src/app/(app)/reports/page.tsx) | La page agrège Supabase + météo externe avec un fetch météo en `revalidate: 900`. | Chaque rendu déclenche des lectures serveur et une requête externe cacheable, donc le coût vient surtout du volume de données et des doublons de chargement. |
| [apps/web/src/lib/actions/http.ts](../../../apps/web/src/lib/actions/http.ts) + RPC `actions_map_feed` | La carte lit directement Supabase avec bounding box, zoom, filtres et limite. | Le coût Vercel baisse, mais il faut surveiller la taille des réponses et la fréquence des rerenders côté client. |
| [apps/web/src/app/api/actions/[actionId]/group-join/route.ts](../../../apps/web/src/app/api/actions/[actionId]/group-join/route.ts) | Route dynamique de rapprochement d'actions groupées. | Chaque adhésion ou synchronisation déclenche une exécution serveur supplémentaire. |
| [apps/web/src/app/api/actions/route.ts](../../../apps/web/src/app/api/actions/route.ts) | GET dynamique pour la vue liste + POST de création avec rate limit. | C'est une surface de forte activité: lecture, écriture et déclencheurs d'événements. |
| [apps/web/src/app/api/reports/actions.csv/route.ts](../../../apps/web/src/app/api/reports/actions.csv/route.ts) | Export CSV admin avec artefact cache-first et borne stricte. | Chaque téléchargement ajoute du `Fast Data Transfer`, mais le cache court limite les reconstructions. |
| [apps/web/src/app/api/reports/actions.json/route.ts](../../../apps/web/src/app/api/reports/actions.json/route.ts) | Export JSON admin avec artefact cache-first et borne stricte. | Le format JSON est pratique mais coûteux si les filtres et les bornes ne restent pas serrés, même avec cache court. |
| [apps/web/src/app/api/reports/elus-dossier/route.ts](../../../apps/web/src/app/api/reports/elus-dossier/route.ts) | Dossier élus en markdown, JSON et PDF précompilé. | Le markdown et le JSON restent dynamiques mais court-cachés, le PDF passe par un artefact stocké. |
| [apps/web/src/app/api/reports/governance-monthly/route.ts](../../../apps/web/src/app/api/reports/governance-monthly/route.ts) | Rapport mensuel gouvernance avec JSON court-caché et PDF précompilé. | La lecture reste serveur, mais la réponse JSON et la redirection PDF ne doivent plus être no-store. |
| [apps/web/src/app/api/geo/address-suggestions/route.ts](../../../apps/web/src/app/api/geo/address-suggestions/route.ts) | Appel de géocodage à la demande pendant la saisie. | Les appels répétitifs sur la frappe peuvent produire beaucoup d'invocations très courtes. |
| [apps/web/src/app/api/geo/reverse-location/route.ts](../../../apps/web/src/app/api/geo/reverse-location/route.ts) | Reverse geocoding au clic / déplacement de carte. | Très utile UX, mais sensible au volume de clics et de drag sur la carte. |
| [apps/web/src/app/api/documentation/[slug]/route.ts](../../../apps/web/src/app/api/documentation/[slug]/route.ts) | Téléchargement de documents Markdown avec cache CDN. | Les fichiers restent statiques, donc le cache Vercel absorbe la majorité des téléchargements et réduit l'origine. |
| [apps/web/src/app/api/gamification/analytics/funnel/route.ts](../../../apps/web/src/app/api/gamification/analytics/funnel/route.ts) | Route analytique avec `revalidate = 300`. | Coût plus contrôlé qu'un `no-store`, mais toujours à surveiller si le trafic grimpe. |
| [apps/web/src/lib/gamification/badges/badge-list-client.ts](../../../apps/web/src/lib/gamification/badges/badge-list-client.ts) | Client de badges qui fetch `/api/gamification/badges/list` en `cache: "no-store"`. | La liste est simple, mais l'appel côté client ajoute des hits Vercel répétés si la page se recharge souvent. |
| [apps/web/vercel.json](../../../apps/web/vercel.json) | Un cron Vercel appelle `/api/cron/storage-usage`, qui exécute aussi la capture environnementale utile au rapport de gouvernance. | Chaque exécution planifiée crée des invocations sans trafic utilisateur, donc réduire le nombre de schedules reste le levier principal. |

## Garde-fous mis en place

Le dépôt inclut maintenant un audit statique dédié:

- script: `scripts/audits/audit-vercel-quota.mjs`
- baseline: `scripts/audits/vercel-quota-audit-baseline.json`
- commande: `npm run audit:vercel-quota`
- audit par route: `./vercel-route-cost-audit.md`
- retour d'expérience: `documentation/development/vercel-anti-regression-playbook.md`
- stratégie de répartition: `documentation/development/vercel-supabase-browser-strategy.md`

Ce script:
- inventorie les routes API et pages dynamiques,
- signale les fetchs `no-store`,
- repère les fetchs externes directs,
- remonte les exports CSV / JSON,
- relit les crons présents dans `apps/web/vercel.json`,
- compare le résultat au baseline pour détecter les nouveaux hotspots.

Si un changement volontaire augmente le coût attendu, il faut:
1. documenter la raison,
2. mesurer le nouveau profil,
3. mettre à jour le baseline avec `npm run audit:vercel-quota -- --write-baseline`.

## Comportement de la CI

La CI applique une règle simple:

- les régressions critiques font échouer la build;
- les surfaces sensibles mais non bloquantes génèrent seulement des avertissements;
- les inventaires restent visibles dans les logs pour guider la revue.

Concrètement:
- `npm run test:regression-gates -w apps/web` bloque sur les cas critiques déjà couverts par les tests:
  - augmentation non justifiée du nombre de routes API,
  - `force-dynamic` sans commentaire explicatif,
  - `no-store` sans justification,
  - polling sans documentation.
- `npm run audit:vercel:ci` publie un rapport d'avertissement non bloquant sur:
  - routes API,
  - pages dynamiques,
  - `force-dynamic`,
  - `revalidate=0`,
  - `no-store`,
  - `cookies()`,
  - `headers()`,
  - `auth()`,
  - imports lourds,
  - polling,
  - fetchs externes.

Le but est d'empêcher les vrais accidents de coût sans transformer chaque surface sensible en échec de CI.

## Checklist avant merge

- aucune nouvelle page ou route dynamique sans justification de coût,
- aucun `cache: "no-store"` ajouté sans besoin produit réel,
- aucun export CSV / JSON lourd sans borne stricte et sans garde-fou d'accès,
- aucun cron ajouté sans propriétaire clair et sans estimation du volume mensuel,
- aucun gros bundle client ajouté sans revue de l'impact `Fast Data Transfer`,
- tout changement de quota dispose d'un point de contact de suivi.

## Règle simple

Si une fonctionnalité ne peut pas expliquer quel quota elle augmente, elle n'est pas encore assez cadrée.

## Coupe d'accès en 3 niveaux

Pour les surfaces qui coûtent cher, ne pas seulement compter sur le cache: réserver aussi l'accès.

Le modèle à appliquer est détaillé dans [`documentation/security/authorization-capabilities.md`](../../security/authorization-capabilities.md). En pratique:

- le niveau `Public léger` doit rester cacheable et borné;
- le niveau `Connecté standard` doit rester personnel et limité à la session;
- le niveau `Privilégié` doit absorber les exports, rapports de supervision, backfills et vues d'audit.

Quand une fonctionnalité peut attendre un compte connecté ou un rôle privilégié, il vaut mieux la bloquer tôt que laisser la page ou la route s'ouvrir à tout le monde.

## Commandes d'audit

- `npm run audit:vercel:api-routes`
- `npm run audit:vercel:dynamic-pages`
- `npm run audit:vercel:force-dynamic`
- `npm run audit:vercel:revalidate-zero`
- `npm run audit:vercel:no-store`
- `npm run audit:vercel:cookies`
- `npm run audit:vercel:headers`
- `npm run audit:vercel:auth`
- `npm run audit:vercel:heavy-imports`
- `npm run audit:vercel:polling`
- `npm run report:vercel-surface`

Ces commandes s'appuient sur [`scripts/vercel-audit-core.mjs`](../../../scripts/vercel-audit-core.mjs), [`scripts/reports/generate-vercel-surface-report.mjs`](../../../scripts/reports/generate-vercel-surface-report.mjs) et la baseline [`scripts/vercel-api-routes-baseline.json`](../../../scripts/vercel-api-routes-baseline.json).

Lectures associées:
- [Gouvernance des coûts plateforme](../platform-cost-governance.md)
