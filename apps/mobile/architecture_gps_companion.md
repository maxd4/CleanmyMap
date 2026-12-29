# Architecture Technique — Application Compagnon GPS

> Statut courant : `CURRENT / ACTIVE DEVELOPMENT`, `NOT_PRODUCTION_READY`.
> Le shell V1 est natif et réservé à l'application mobile ; il ne remplace ni
> `RootLayoutChrome`, ni `HomeFooter`, ni le contrat de rubans du site web.

## Périmètre V1 et frontières

La V1 est une application bénévole terrain volontairement réduite. Le site web
reste la surface complète et indépendante ; le mobile réutilise le backend,
les données, l'identité et les projections métier existantes, sans gamification
parallèle ni second modèle métier.

Cette frontière vaut aussi pour les Légendes territoriales : leur contrat
annuel, leurs campagnes `campaignYear`, leurs scores, titres, séries et
preuves sont calculés par le serveur Web commun. Une future lecture native
réutilise les routes publiques ou owner-scoped correspondantes avec l'identité
Clerk courante ; elle n'embarque ni moteur de classement, ni calendrier de
campagne, ni attribution locale. L'historique annuel, y compris les preuves
invalidées conservées pour audit, reste celui retourné par la source serveur.

La V1 couvre le mode activité GPS live avec carte et tracé temps réel, la
reprise/offline, la finalisation serveur, les contacts d'urgence, la découverte
publique bornée (actions, carte, partenaires, événements), le partage de détail
public et l'historique personnel borné de Compte, l'espace
Compte natif et les trois
parcours Agir natifs : `Rejoindre une action`, création/publication d'une action
et signalement terrain. La création réutilise les routes et services Actions
canoniques ; le signalement utilise `trash_spotter_spots` et les intents média
existants. La photo de mission ne fait pas partie de cette V1 ;
`mission_actions` reste une évolution future sans dépendance du runtime mobile.

Le shell expose une seule barre inférieure Lucide (`Accueil`, `Carte`, `Agir`,
`Réseau`, `Compte`). Accueil, carte publique, Réseau et historique Compte
consomment des projections existantes et ne créent pas de modèle métier mobile.
Le registre conserve `Apprendre` comme destination planifiée. Les liens
vers l'annuaire complet, les médias, les sondages, les nouveaux contacts et les
fils spécialisés restent des ponts Web explicitement annoncés. Le texte des
discussions communautaires, privées et d'action est natif et utilise les routes
Chat et RLS existantes.
Agir navigue vers une seule sous-vue à la fois, sans démonter les parcours et
leurs brouillons lors d'un changement d'onglet. Compte regroupe les utilitaires
du chrome web dans ses six sections natives ou dans un pont explicitement
étiqueté vers la surface web canonique.

## 1. Vue d'ensemble

Le diagramme ci-dessous est un schéma conceptuel historique, pas une preuve du
lifecycle natif courant : l'intervalle de cinq minutes, le deep link et le
parcours d'affectation illustrent une proposition antérieure. Le contrat
vérifié du runtime, ses limites de reprise et les validations Android/iOS
restent ceux décrits dans les sections courantes et dans le README mobile.

```mermaid
flowchart LR
    subgraph Site["Site Next.js (interface principale)"]
        A[Créer mission] --> B[Générer QR / deep link]
        G[Récupérer points GPS] --> H[Afficher tracé + stats]
    end

    subgraph App["App Mobile (compagnon)"]
        C[Scanner QR / ouvrir link] --> D["Bouton « Début »"]
        D --> E["GPS background ≈ 5 min"]
        E --> F["Bouton « Fin »"]
    end

    subgraph DB["Supabase"]
        T1[(missions)]
        T2[(gps_points)]
    end

    B -->|mission_id| C
    E -->|INSERT point| T2
    A -->|INSERT| T1
    F -->|UPDATE status| T1
    G -->|SELECT| T2
```

---

## 2. Architecture courante — Clerk, Supabase Third-Party Auth et RLS

L'application mobile utilise Clerk comme identité canonique, au même titre que
`apps/web`. Le flux courant est le suivant :

1. `ClerkProvider` initialise l'application avec le `tokenCache` sécurisé Expo ;
2. `useAuth` expose l'état de session et l'authentification hébergée Clerk ouvre
   le parcours de connexion ;
3. le client Supabase reste le data plane et reçoit le token Clerk courant via
   Third-Party Auth ; aucune session Supabase Auth n'est créée ou persistée ;
4. les appels mobiles aux missions et au GPS sont autorisés par les RLS à partir
   du `sub` Clerk transmis dans le JWT.

### Frontière HTTP mobile pour les actions et le compte

Les parcours natifs ne donnent pas au client mobile un accès direct aux
services serveur ni à `service_role`. Il appelle les routes bornées
`/api/mobile/actions`, `/api/mobile/account` et
`/api/mobile/account/deletion-request`, ainsi que les routes de mission
`/api/missions` et `/api/missions/:missionId/reconcile`, qui vérifient le header `Authorization: Bearer` avec
`clerkClient().authenticateRequest(request, { acceptsToken: "session_token" })`
avant de réutiliser les services métier existants. Cette vérification est
distincte de `auth()` utilisé par les routes web : l'acceptation d'un JWT Clerk
mobile est prouvée par la frontière dédiée et ses tests, elle n'est pas déduite
de la seule présence du header. Les tests de contrat ne remplacent pas la
preuve opérationnelle d'un JWT Clerk réel accepté par l'environnement distant.

La boîte de notifications est montée à la demande dans la section Activité de
Compte et liée au `userId` Clerk courant. Elle réutilise le contrat et le
service de lecture existants, projette uniquement les champs nécessaires à
l'affichage et exige l'accusé serveur avant de considérer une lecture acquise.
Le changement d'identité remonte le shell. Cela ne valide ni le push natif, ni
le rendu sur appareil, ni les policies RLS distantes.

La participation native vérifie la projection privée de l'action exacte et
l'intention juste avant d'appeler les mutations existantes ; elle valide ensuite
l'accusé serveur. Cette vérification client réduit les actions obsolètes, mais
le serveur conserve l'autorité et la décision finale.

Après finalisation, Compte rendu GPS peut afficher à la demande un aperçu privé
des points persistés de la mission owner-scoped. L'aperçu conserve segments et
anneaux valides, ne demande pas la position courante et ne recalcule aucune
métrique. Tests simulés des composants natifs ne constituent pas une preuve
d'intégration sur iOS ou Android.

`/api/mobile/account` est owner-scoped et ne projette que les données du compte
authentifié. Il réutilise l'identité, l'historique de participation, la
progression et les préférences canoniques. Les mutations de profil synchronisent
Clerk et Supabase ; le rôle attribué et le parcours actif restent distincts.

Les clés locales de mission active, de buffer GPS, de tracé foreground, de
réconciliation et de brouillon de création d'action sont namespacées par le
`userId` Clerk. Le contrôleur de création conserve le `clientRequestId` et
l'identifiant d'action dans ce même namespace, afin de préserver la reprise et
l'idempotence sans réutiliser un brouillon après déconnexion ou changement de
compte. Une lecture différée d'une ancienne identité est ignorée ; une clé
historique globale n'est migrée que si son `ownerId` Clerk exact est présent,
sinon elle n'est pas réutilisée. Le réveil headless compare l'identité Clerk
restaurée à l'owner stocké avant tout insert ou replay ; une session expirée
conserve les données du propriétaire sans les exposer à la session suivante.
Avant les permissions système, un dialogue natif décrit la collecte, le suivi
en arrière-plan, la transmission avec Clerk et la reprise locale ; le refus
bloque le démarrage sans effacer les données récupérables.

Lors de la restauration d'une mission `tracking`, l'identifiant local et les
points récupérables sont conservés, mais le statut serveur ne suffit pas à
afficher la mission comme active : le mobile vérifie l'enregistrement réel de
`GPS_TRACKING` auprès de `TaskManager`. Une tâche absente est réactivée après
vérification de l'owner Clerk, sans recréer la mission ni modifier
`started_at`. Une tâche déjà active est réutilisée sans double enregistrement
seulement si son contexte local correspond à la mission et à l'owner courant.
Une vérification indisponible, un refus de reprise ou un changement d'identité
pendant l'opération expose l'état interrompu avec une reprise explicite ; une
opération obsolète ne peut pas arrêter la tâche d'une opération plus récente.
Le contrôleur associe aussi la mission, la durée, le compteur de points en
attente, l'étape de finalisation et le bilan à l'`ownerId` Clerk vérifié. Leur
projection est masquée dès le rendu où l'identité change, et les résultats
tardifs du démarrage, de la restauration ou de la finalisation sont ignorés.
`missions.volunteer_id` n'est jamais utilisé pour remplacer une identité Clerk
courante absente ou non vérifiée.
Les callbacks différés de démarrage, de confirmation de finalisation et de
retour à l'accueil capturent la session d'identité ; s'ils deviennent
obsolètes, ils sont rejetés avant toute mutation d'état, arrêt de timer,
permission GPS ou appel au service de tracking.

La suppression de compte reste une demande RGPD, pas une suppression
automatique. `Compte` appelle `/api/mobile/account/deletion-request`, qui
authentifie le Bearer Clerk, applique un quota, réutilise `contact_requests`,
retourne un identifiant de demande et distingue `notificationStatus` de
`deletionProcessed`. `/contact` reste le point d'entrée public après
désinstallation.

La projection conserve la frontière métier : les inscriptions futures vivent
dans `action_registrations`, tandis qu'un rattachement à une action passée crée
un claim `action_participants` `post_action_claim` `pending`, soumis à la review
serveur. Les décisions d'organisateur/coorganisateur, invitations, annulation
et audit restent côté serveur ; le mobile ne confirme jamais une présence par
la seule inscription.

### Tables courantes

| Table | Colonne | Type | Contrat |
|---|---|---|---|
| `missions` | `volunteer_id` | `text` | Identifiant propriétaire correspondant au `sub` Clerk |
| `missions` | `created_by` | `text` | Identifiant Clerk du créateur côté site |
| `missions` | `action_id` | `uuid` nullable, FK | Relation serveur optionnelle vers l'action ; une mission autonome reste à `NULL` et plusieurs observations peuvent être arbitrées par le serveur |
| `missions` | `idempotency_key` | `text` nullable, unique par `volunteer_id` | Clé serveur d'une tentative de création liée mobile ; le client ne peut pas l'écrire directement, et un rejeu compatible retourne la mission existante |
| `missions` | `status`, `started_at`, `ended_at` | états et timestamps | Seules ces colonnes sont directement modifiables par le mobile |
| `missions` | `distance_m`, `duration_s` | `integer` | Métriques dérivées finalisées par le trigger serveur |
| `gps_points` | `mission_id`, `client_point_id`, coordonnées et timestamps | schéma GPS | Accès autorisé seulement pour une mission appartenant au `sub` Clerk ; `client_point_id` est stable côté mobile et unique par mission lorsqu'il est présent |

Les policies courantes ciblent le rôle `authenticated` et rapprochent le
`sub` du JWT Clerk de `missions.volunteer_id`. Les policies de `gps_points`
utilisent la même identité par l'intermédiaire de la mission liée et
n'acceptent un nouvel enregistrement que lorsque la mission est `tracking`.
Les missions `completed` et `cancelled` sont terminales pour la surface mobile :
elles ne peuvent pas être rouvertes pour ajouter des points. Le mobile
ne reçoit pas de droit d'écriture sur `distance_m` ou `duration_s`, ni sur
`action_id`. Lorsqu'une mission doit être liée à une action, l'app appelle la
route web authentifiée dédiée avec le Bearer Clerk ; la frontière commune
accepte aussi le parcours web cookie autorisé, puis le site vérifie le créateur,
l'organisateur ou la participation confirmée avant que le serveur n'écrive cette
relation. Une clé d'idempotence est bornée par le propriétaire et réutilisée
après une perte de réponse ; une clé réutilisée pour un autre payload est
refusée. La mission reste ensuite la même jusqu'à la finalisation et au handoff
de réconciliation, qui reste idempotent.

### Finalisation des métriques

La finalisation est portée par le trigger
`public.finalize_completed_mission_metrics()` de la migration corrective
`apps/web/supabase/migrations/20260827100000_clerk_mission_completion_metrics_trigger.sql`.
Lorsqu'une mission passe à `completed`, ce trigger `BEFORE UPDATE` lit les
`gps_points` visibles au propriétaire Clerk, calcule la distance Haversine et
la durée, puis renseigne `NEW.distance_m` et `NEW.duration_s`. Il est
`SECURITY INVOKER` et n'ajoute aucun droit d'écriture client sur ces colonnes.

Après cette étape, le trigger serveur de la migration
`apps/web/supabase/migrations/20261003000004_action_geometry_contributions.sql`
enregistre chaque mission liée, `completed`, disposant d'au moins deux
coordonnées valides distinctes, dans `action_geometry_contributions`. La
LineString est construite depuis les `gps_points` persistés, dans l'ordre
`recorded_at, id`, avec seulement les doublons consécutifs manifestes retirés.
Le serveur conserve la distance individuelle issue de `missions.distance_m` ;
le mobile ne calcule ni ne persiste ces métriques. Une mission autonome
n'alimente aucune action. Un contributeur non confirmé et non organisateur
canonique produit une observation refusée, jamais une récompense.

L'insertion d'un point verrouille la ligne de mission et revalide son état dans
un trigger invoker. Une finalisation concurrente attend donc l'insertion déjà
engagée et inclut son point dans les métriques, ou bien l'insertion observe
`completed` et est rejetée. Ce verrou ne déplace ni ne duplique la source
serveur des métriques.

Plusieurs missions terminées liées à la même action restent des observations
distinctes : elles ne sont ni concaténées ni remplacées. La projection active
devient une `MultiLineString` de couverture observée, avec le nombre de traces
et leurs distances individuelles ; aucune distance collective n'est annoncée.
Une zone polygonale conservée par l'action reste primaire et les traces sont
complémentaires. La même action ne compte qu'une fois dans la progression
cartographique d'un bénévole, même avec plusieurs missions ou un GPX en plus.

`missions` et `gps_points` restent des données privées owner-scoped. La carte
publique ne lit jamais ces tables : elle reçoit seulement la géométrie
`gps_tracking` via le contrat normal de l'action. Ici, le tracking GPS est une
observation terrain ; une reconstruction réseau reste une hypothèse.

Chaque nouveau point mobile reçoit un `client_point_id` avant toute tentative
d'insertion. Cette identité accompagne le point dans l'insertion directe, le
buffer SecureStore/AsyncStorage et les rejeux après redémarrage. La contrainte
`(mission_id, client_point_id)` est nullable seulement pour préserver les lignes
historiques ; les rejeux utilisent un upsert idempotent et ne modifient jamais
les métriques dérivées. Les ajouts et suppressions des files de réconciliation
sont sérialisés par propriétaire Clerk. Une session devenue différente de la
propriété persistée ne lit ni ne synchronise le namespace de l'ancien compte.

Le chemin de reprise est donc : produire l'identité du point, tenter l'envoi,
conserver exactement le même enregistrement local en cas d'échec, puis rejouer
avec la contrainte d'unicité serveur. Une perte d'acquittement ne crée pas une
seconde observation ; un point historique sans identité reste lisible mais n'est
pas utilisé comme modèle pour inventer une identité différente à chaque reprise.
Avant chaque mutation sensible, le mobile vérifie à nouveau l'identité Clerk
courante après la résolution du client. Les tests couvrent aussi l'interruption
entre ces deux étapes, le redémarrage d'un buffer au format historique et la
concurrence ajout/suppression d'une réconciliation. Ces preuves ne valent pas
exécution SQL concurrente : la validation PostgreSQL réelle doit être rapportée
séparément et porte `DB_SEMANTICS_NOT_EXECUTED` lorsqu'elle n'a pas été exécutée.

L'identité Clerk, les RLS missions/GPS, la finalisation des métriques et le
chargement Clerk headless avec le `tokenCache` SecureStore sont finalisés et
restent invariants pendant le développement actif. Au retour au premier plan,
le mobile tente le replay du buffer avec la session Clerk courante ; les flush
concurrents sont sérialisés, et un échec conserve la mission et les points
locaux pour reprise. Le tracé foreground reste une projection UX locale : il
n'écrit ni `gps_points`, ni `distance_m`, ni `duration_s`. Le socle serveur de
contributions multi-traces, de projection `MultiLineString`, de contribution
attribuable/idempotente et de progression par action est `CURRENT`. Le handoff
serveur de réconciliation après finalisation est idempotent ; son échec ne
retire jamais une contribution GPS valide et peut être rejoué depuis les faits
canoniques. Le suivi des réconciliations est owner-scoped : une reprise
concurrente du même propriétaire est coalescée, mais elle ne peut pas être
exécutée sous une identité Clerk obsolète.
Les sujets encore ouverts et non prêts pour la production sont le background
headless et la validation opérationnelle de l'application mobile. `mission_actions`
et la photo de mission sont hors V1 et relèvent d'une évolution future. Les
preuves photo de signalement restent bornées par le service média serveur. La cible
`PLAN / TARGET` décrite dans
[`../../documentation/product/couverture-gps-multi-groupes.md`](../../documentation/product/couverture-gps-multi-groupes.md)
vise le modèle « une mission GPS par sous-groupe → plusieurs traces pour une
action » ; elle ne modifie pas le statut `NOT_PRODUCTION_READY` de l'application
mobile ni la nécessité d'une validation opérationnelle séparée.

### Proposition historique — non cible actuelle

La première proposition de cette fiche reposait sur Supabase Auth/anonyme, des
colonnes `profiles` en UUID et des policies de la forme `auth.uid() =
volunteer_id`. Elle prévoyait également un login Supabase et une finalisation
ancienne par RPC `compute_mission_distance(uuid)`. Ces éléments sont conservés
uniquement comme historique de conception : ils ne décrivent ni l'identité,
ni les policies, ni le flux de métriques courants et ne doivent pas être
réintroduits comme cible.

---

## 3. Flux utilisateur complet

```mermaid
sequenceDiagram
    participant Admin as Admin (site)
    participant DB as Supabase
    participant Vol as Bénévole (app)

    Admin->>DB: INSERT mission (status='pending')
    Admin->>Admin: Génère QR code / deep link<br/>contenant mission_id

    Vol->>Vol: Scanne QR ou clique deep link
    Vol->>DB: GET mission (vérif volunteer_id)
    Vol->>Vol: Écran mission → bouton "Début"

    Vol->>DB: UPDATE mission status='tracking', started_at=now()
    loop Toutes les ~5 minutes
        Vol->>Vol: Fix GPS (background)
        Vol->>DB: INSERT gps_point
    end

    Vol->>Vol: Bouton "Fin"
    Vol->>DB: UPDATE mission status='completed', ended_at=now()
    DB->>DB: BEFORE UPDATE trigger<br/>calcule distance + durée
    DB->>DB: AFTER UPDATE trigger<br/>projette la trace liée vers l'action

    Site->>DB: SELECT action via le contrat public
    Site->>Site: Affiche la projection publique de la trace
```

### Détail des étapes

1. **Côté site** : l'admin crée la mission, elle passe en `pending`. Le site génère un QR code encodant : `https://monapp.fr/mission/{mission_id}` (deep link universel).

2. **Côté app** : la bénévole scanne le QR. L'app résout le deep link, extrait `mission_id`, puis les RLS vérifient dans Supabase que le `sub` Clerk courant correspond à la mission assignée.

3. **Début** : l'app met à jour `status → tracking` et `started_at`. Le service de localisation background démarre.

4. **Tracking** : un point GPS est enregistré toutes les ~5 minutes. Chaque point est envoyé à Supabase dès que possible (avec retry si hors réseau, stockage local temporaire).

5. **Fin** : la bénévole appuie sur "Fin". Le buffer GPS est d'abord vidé, puis
   `status → completed` et `ended_at` sont envoyés. Le trigger serveur calcule
   les métriques dans la même mise à jour.

6. **Consultation** : pour une mission liée, le site lit l'action et son contrat
   géométrique `gps_tracking`. La mission et ses points restent consultables
   uniquement dans leur surface privée autorisée ; la carte n'effectue aucune
   requête GPS par action.

---

## 4. Notes de plateforme historiques — à ne pas lire comme validation runtime

Les tableaux et recommandations de cette section proviennent d'une proposition
initiale. Ils ne décrivent pas les comportements garantis par Expo sur les
versions Android/iOS actuelles, ni un résultat observé sur appareil. Le runtime
actuel et les configurations natives sont les sources pour les capacités
câblées ; lifecycle, permissions réelles, arrêt système, reprise et builds
doivent encore être validés séparément sur chaque plateforme. En particulier,
aucun intervalle GPS fixe ni résistance au kill de processus n'est garanti ici.

| Aspect | Android | iOS |
|---|---|---|
| **GPS en arrière-plan** | ✅ Foreground Service avec notification persistante. Fiable, pas de kill. | ⚠️ `allowsBackgroundLocationUpdates` + `significantLocationChange`. Apple peut throttle. |
| **Fréquence 5 min** | ✅ Contrôle fin possible via Foreground Service | ⚠️ iOS ne garantit pas un intervalle fixe en background. `significantLocationChange` donne ~500m de déplacement OU ~15 min. Alternative : `startMonitoringVisits`. |
| **Kill par l'OS** | Rare avec Foreground Service | Possible si pression mémoire. Relance partielle via `significantLocationChange`. |
| **Notification obligatoire** | Oui (notification persistante du Foreground Service) | Non obligatoire mais recommandée pour UX |
| **Précision atteignable** | GPS fin (~5m) même en background | GPS fin en foreground, dégradé possible en background prolongé |
| **Permissions** | `ACCESS_FINE_LOCATION` + `ACCESS_BACKGROUND_LOCATION` (popup séparée Android 11+) | `Always` location (2 étapes : "When In Use" → "Always" via Settings) |

> [!WARNING]
> **iOS est le point dur.** Apple limite volontairement le GPS background pour économiser la batterie. Un intervalle strict de 5 min n'est pas garanti. En pratique, avec `significantLocationChange` + `allowsBackgroundLocationUpdates`, on obtient un point toutes les 5-15 minutes selon le mouvement. C'est acceptable pour le besoin exprimé.

### Stratégie iOS recommandée

- Utiliser `Background Location` capability
- Combiner `significantLocationChange` (pour le réveil de l'app) + un fix GPS ponctuel haute précision à chaque réveil
- Stocker les points localement (SQLite/AsyncStorage) et sync vers Supabase quand le réseau est disponible

---

## 5. Permissions nécessaires

### Android
| Permission | Quand |
|---|---|
| `ACCESS_FINE_LOCATION` | Au lancement |
| `ACCESS_BACKGROUND_LOCATION` | Avant le premier tracking (popup séparée sur Android 11+) |
| `FOREGROUND_SERVICE_LOCATION` | Déclaré dans le manifest |
| `POST_NOTIFICATIONS` | Android 13+ pour la notification du foreground service |

### iOS
| Permission | Quand |
|---|---|
| `NSLocationWhenInUseUsageDescription` | Au lancement |
| `NSLocationAlwaysAndWhenInUseUsageDescription` | Quand l'utilisateur demande le tracking |
| Background Mode `location` | Déclaré dans `Info.plist` |

> [!IMPORTANT]
> **App Store Review** : Apple exige une justification claire de l'usage "Always" location. Le cas d'usage "suivi de mission bénévole" est légitime mais doit être bien documenté dans la soumission.

---

## 6. Comparatif des options techniques

| Critère | **Capacitor** | **React Native (Expo)** |
|---|---|---|
| **Réutilisation du code site** | ✅ Très forte (même React/TS) | ✅ Forte (React/TS, mais composants natifs) |
| **GPS Background** | ⚠️ Plugin `@capacitor-community/background-geolocation` — maintenu par la communauté, moins fiable | ✅ `expo-location` avec `startLocationUpdatesAsync` — bien documenté, API officielle |
| **Foreground Service Android** | ⚠️ Nécessite un plugin tiers ou du code natif | ✅ Géré nativement par `expo-location` + `expo-task-manager` |
| **iOS Background** | ⚠️ Dépend du plugin WebView, moins de contrôle natif | ✅ Accès direct aux APIs natives via le bridge |
| **Taille de l'app** | ~5-10 MB (WebView) | ~15-25 MB (runtime RN) |
| **Complexité de setup** | Faible (wrapper sur le site existant) | Moyenne (nouveau projet, mais SDK bien outillé) |
| **Fiabilité du tracking** | ⚠️ Moyenne — le WebView peut être suspendu | ✅ Haute — code natif réel |
| **Publication stores** | ✅ OK | ✅ OK (EAS Build pour Expo) |
| **Maintenance** | ⚠️ Plugins communautaires moins stables | ✅ Expo SDK maintenu par l'équipe Expo |

---

## 7. Historique — recommandation MVP initiale

Cette section conserve la recommandation technique initiale pour référence. Elle
ne constitue pas une nouvelle cible : l'identité Clerk, les RLS missions/GPS et
la finalisation des métriques sont déjà finalisées et invariantes. Les sujets
encore ouverts sont le background headless et la validation opérationnelle ;
`mission_actions` reste une évolution future hors V1 ; les preuves photo de
signalement ne modifient pas ce périmètre et n'introduisent aucune table mobile.

> [!TIP]
> **Expo (React Native) avec `expo-location` + `expo-task-manager`**

### Pourquoi Expo

1. **Fiabilité GPS background** : `expo-location.startLocationUpdatesAsync()` est la solution la plus testée et documentée pour le GPS background en React Native. Elle gère nativement :
   - Android : Foreground Service avec notification
   - iOS : `significantLocationChange` + `allowsBackgroundLocationUpdates`

2. **Stack compatible** : React + TypeScript → même langage que le site Next.js. Le client Supabase JS (`@supabase/supabase-js`) fonctionne tel quel.

3. **Build simplifié** : EAS Build génère les binaires iOS/Android sans Xcode/Android Studio en local.

4. **App minimale** : 2-3 écrans max (login, mission, tracking). Pas besoin de navigation complexe.

### Architecture de l'app Expo

```
apps/mobile/
├── features/
│   ├── actions/             # Création et participation
│   ├── account/             # Profil, préférences et identité
│   ├── signalements/        # Signalements et médias
│   └── tracking/            # GPS, carte active et finalisation
├── navigation/              # Shell et contrats de navigation
├── shared/
│   ├── lib/                 # Client HTTP, stockage et environnement
│   └── ui/                  # Primitive visuelle partagée
├── tasks/
│   └── gps-task.ts          # TaskManager background task
└── app.json                 # Config Expo
```

### Code clé — Task GPS background

```typescript
// tasks/gps-task.ts
import * as TaskManager from 'expo-task-manager';
import { getAuthenticatedSupabaseClient, getClerkUserId } from '../shared/lib/supabase';
import { getStoredActiveMissionContext, bufferPoint, flushBuffer } from '../shared/lib/storage';

const TASK_NAME = 'GPS_TRACKING';

TaskManager.defineTask(TASK_NAME, async ({ data, error }) => {
  if (error || !data) return;

  const { locations } = data as { locations: Location.LocationObject[] };
  const context = await getStoredActiveMissionContext();
  if (!context) return;
  const { missionId, ownerId } = context;
  const currentUserId = await getClerkUserId();
  if (currentUserId && currentUserId !== ownerId) return;
  const client = await getAuthenticatedSupabaseClient();
  if (!client) {
    for (const loc of locations) {
      await bufferPoint(ownerId, {
        mission_id: missionId,
        latitude: loc.coords.latitude,
        longitude: loc.coords.longitude,
        accuracy_m: loc.coords.accuracy,
        altitude_m: loc.coords.altitude,
        recorded_at: new Date(loc.timestamp).toISOString(),
      });
    }
    return;
  }

  for (const loc of locations) {
    const point = {
      mission_id: missionId,
      latitude: loc.coords.latitude,
      longitude: loc.coords.longitude,
      accuracy_m: loc.coords.accuracy,
      altitude_m: loc.coords.altitude,
      recorded_at: new Date(loc.timestamp).toISOString(),
    };

    // Tenter l'envoi, sinon buffer local
    const { error } = await client.from('gps_points').insert(point);
    if (error) {
      await bufferPoint(ownerId, point);
    }
  }

  // Tenter de flush les points buffered
  await flushBuffer(ownerId);
});
```

### Démarrage du tracking

```typescript
import * as Location from 'expo-location';

async function startTracking() {
  await Location.startLocationUpdatesAsync('GPS_TRACKING', {
    accuracy: Location.Accuracy.Balanced,    // ~100m, économe en batterie
    timeInterval: 5 * 60 * 1000,             // 5 min (Android)
    distanceInterval: 100,                    // 100m min entre 2 points
    deferredUpdatesInterval: 5 * 60 * 1000,  // iOS deferred
    showsBackgroundLocationIndicator: true,   // iOS : indicateur bleu
    foregroundService: {                      // Android : notification
      notificationTitle: 'Mission en cours',
      notificationBody: 'Suivi GPS actif',
      notificationColor: '#4F46E5',
    },
  });
}
```

---

## 8. Authentification et liens entrants

Le seul lien entrant déclaré par la V1 est le scheme `companion`, conservé pour
le retour de l'authentification hébergée Clerk. `@clerk/expo` utilise le
callback natif géré par son plugin (`clerk://...hosted-callback` sur Android et
le callback lié à l'identifiant bundle sur iOS) ; l'application ne traite pas
elle-même un token dans une URL.

Les URLs HTTPS du site, notamment `/mission/start`, restent des liens web
sortants depuis l'application. Elles ne sont pas déclarées comme App Links ou
Universal Links dans la V1 car aucun routeur natif ne les consomme. Ne pas
ajouter `assetlinks.json`, `apple-app-site-association` ou une déclaration
`intentFilters`/`associatedDomains` avant l'implémentation et les tests réels
du parcours entrant.

---

## 9. Affichage côté site (post-mission)

### Récupération des données

```typescript
// Côté Next.js
const { data: points } = await supabase
  .from('gps_points')
  .select('latitude, longitude, recorded_at')
  .eq('mission_id', missionId)
  .order('recorded_at');

const { data: mission } = await supabase
  .from('missions')
  .select('started_at, ended_at, distance_m, duration_s')
  .eq('id', missionId)
  .single();
```

### Affichage carte (Leaflet)

```typescript
import { MapContainer, TileLayer, Polyline, Marker } from 'react-leaflet';

function MissionMap({ points }) {
  const positions = points.map(p => [p.latitude, p.longitude]);
  return (
    <MapContainer center={positions[0]} zoom={13}>
      <TileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
      <Polyline positions={positions} color="#4F46E5" />
      <Marker position={positions[0]} /> {/* Départ */}
      <Marker position={positions.at(-1)} /> {/* Arrivée */}
    </MapContainer>
  );
}
```

---

## 10. Limites et compromis

| Limite | Impact | Mitigation |
|---|---|---|
| iOS throttle le GPS background | Points espacés de 5-15 min au lieu de 5 min pile | Acceptable pour le besoin. Combiner `significantLocationChange`. |
| Pas de réseau pendant la mission | Points non envoyés en temps réel | Buffer local SQLite/AsyncStorage + sync au retour réseau. |
| Batterie | ~2-5% / heure avec GPS balanced | `Accuracy.Balanced` au lieu de `High`. Notification claire à l'utilisateur. |
| Permission "Always" iOS | UX friction (2 étapes) | Guidage in-app avec screenshots expliquant comment activer. |
| Review App Store | Apple peut questionner l'usage location | Justification claire : suivi mission bénévole, consentement explicite, durée limitée. |

---

## 11. Résumé des livrables MVP

| Livrable | Stack | Effort estimé |
|---|---|---|
| Tables Supabase + RLS + fonction distance | SQL | 0.5j |
| App Expo (login, scan, tracking) | Expo / React Native / TS | 3-4j |
| Composant QR côté site | Next.js / React | 0.5j |
| Page résultats mission (carte + stats) | Next.js / Leaflet | 1j |
| Tests + polish + deep links | — | 1-2j |
| **Total MVP** | | **~6-8 jours** |
