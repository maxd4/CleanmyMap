# Administration

```capture-plan
{"sessionProfile":"admin","sessionRequirement":"authenticated admin or max role","views":[
{"id":"default","kind":"default","query":{},"expectedRole":"admin","dom":{"selector":"nav[aria-label=\"Navigation administrative\"] a[aria-current=\"page\"]","text":"Synthèse","panel":{"selector":"main","text":"Traitement des dossiers"}}},
{"id":"moderation","kind":"tab","query":{"tab":"moderation"},"expectedRole":"admin","dom":{"selector":"nav[aria-label=\"Navigation administrative\"] a[aria-current=\"page\"]","text":"Modération","panel":{"selector":"#workflow-administration"}}},
{"id":"legacy-moderation-signalements","kind":"url-state","query":{"moderation":"signalements"},"anchor":"#workflow-administration","expectedRole":"admin","dom":{"selector":"#workflow-administration","attribute":{"attribute":"id","contains":"workflow-administration"},"text":"Traitement des dossiers","panel":{"selector":"#workflow-administration"}}},
{"id":"creator-inbox","kind":"tab","query":{"tab":"inbox"},"expectedRole":"admin","dom":{"selector":"nav[aria-label=\"Navigation administrative\"] a[aria-current=\"page\"]","text":"Boîte créateur","panel":{"selector":"main","text":"Boîte créateur"}}},
{"id":"audit-journal","kind":"tab","query":{"tab":"audit"},"expectedRole":"admin","dom":{"selector":"nav[aria-label=\"Navigation administrative\"] a[aria-current=\"page\"]","text":"Journal","panel":{"selector":"main","text":"Journal administrateurs"}}},
{"id":"tools","kind":"tab","query":{"tab":"tools"},"expectedRole":"admin","dom":{"selector":"nav[aria-label=\"Navigation administrative\"] a[aria-current=\"page\"]","text":"Outils","panel":{"selector":"main","text":"Outils"}}},
{"id":"advanced","kind":"tab","query":{"tab":"advanced"},"sessionProfile":"max","expectedRole":"max","dom":{"selector":"nav[aria-label=\"Navigation administrative\"] a[aria-current=\"page\"]","text":"Administration avancée","panel":{"selector":"main","text":"Administration avancée"}}}
],"additionalAccessScenarios":[{"sessionProfile":"max","expected":"authorized max role; required for Administration avancée"}]}
```

## Fiche canonique

- **Route** : `/admin`
- **Fichier(s) source(s)** :
- `apps/web/src/app/(app)/admin/page.tsx`
- **Type fonctionnel** : administration
- **Famille / bloc fonctionnel** : Admin & Super-admin (hors bloc)
- **Statut** : technique
- **Contexte nécessaire** : Compte connecté, parfois rôle technique ou de supervision
- **Rôles effectifs** : seuls les rôles actifs `admin` et `max` ouvrent `/admin`. Le serveur lit d'abord la session, vérifie le rôle actif via `getCurrentUserIdentity()` / `isAdminLikeProfile()`, puis charge uniquement les sources correspondant à l'onglet sélectionné.
- **Objectif utilisateur principal** : Piloter les réglages avancés, la modération et la supervision.
- **Action principale attendue** : Consulter un panneau d'administration ou agir sur une ressource.
- **Palette attendue** : amber / brun sombre
- **Scope** : cockpit de supervision et files de modération
- **Terminée** : oui pour le périmètre UI du cockpit `/admin`
- **Couleurs actuellement détectées** : fond blanc chaud / pierre, accents amber et brun sombre
- **Incohérences de couleurs** : Aucune incohérence de couleur détectée avec la règle actuelle.
- **Risque de conflit avec les couleurs existantes** : moyen à élevé : la palette doit rester technique et ne pas ressembler au pilotage.
- **Niveau de surcharge textuelle** : modéré
- **Textes à conserver** :
- Accès de rôle
- tableaux
- actions critiques
- indicateurs de supervision
- **Textes à réduire ou supprimer** :
- Bannières techniques
- rappels de contexte
- textes non essentiels
- Le bloc `max` est accessible dans la vue Administration avancée du cockpit, uniquement sous le rôle actif autorisé. Aucun accès nouveau à God Mode.
- La page expose un seul `PageHeader`, avec l’état d’accès, le rôle actif et un unique lien vers le profil.
- Les cinq vues communes sont Synthèse, Modération, Boîte créateur, Journal, Outils ; Administration avancée est réservée au rôle actif max. Seule la vue sélectionnée est montée. Synthèse : alerte, quatre KPI et files ; Modération : workflow guidé et confirmations existantes ; Outils : accès techniques et profils. Les URLs de preset signalements et les anciennes ancres restent compatibles. Les saisies non confirmées restent volatiles ; aucune persistance locale de payload sensible ; le changement d’onglet est bloqué avec alerte lorsqu’une mutation de modération ou d’import est `pending`.
- Les cartes de file n’affichent plus les numéros de bloc et limitent les exemples visibles à deux éléments par file ; les états `Partiel` et `Indisponible` restent explicites.
- Le workflow conserve le filtrage, la prévisualisation, la confirmation, la journalisation et les exports. Son enveloppe adopte la variante claire et chaude du shell admin sans modifier le shell sombre de ses autres consommateurs.
- La synthèse charge indépendamment les actions pending, demandes de participation pending, signalements pending, inbox créateur, publications partenaires et journal d’audit. Les vues Boîte créateur et Journal ne chargent que leur source respective, sans dépendance de disponibilité mutuelle. Les autres vues ne chargent pas le snapshot de synthèse. Une erreur n’est jamais convertie en zéro métier ; les résultats bornés ne prouvent pas une file intégralement vide.

### Administration avancée

Dans Outils (`/admin?tab=tools`), admin et max ont les CTA Feature flags, XP Audit, Relations institutionnelles, Revue des partenaires, Banque de quiz et Services & santé. Dans Avancé (`/admin?tab=advanced`), les CTA Contrôle système et Brigade Verte sont réservés au rôle actif max. Chaque destination conserve son propre contrôle serveur ; ces liens ne confèrent aucune permission. Le cockpit vérifie session puis rôle actif avant de lire les sources propres à l'onglet. L'accès autonome `/admin/console` reste réservé au rôle actif `max`; l'ancienne URL `/admin/godmode` redirige définitivement vers cette cible.

### Boîte créateur unifiée et réponse privée

La surface admin regroupe les feedbacks, promotions, partenariats, événements
et notifications de contenu dans une `Boîte créateur unifiée`, à côté du
`Journal administrateurs`. Les filtres de source, statut et priorité ainsi que
la recherche et le tri permettent de retrouver les feedbacks nouveaux sans
créer une file parallèle. Un feedback sans qualification de sévérité fiable
reste en priorité normale ; un bug n'est pas urgent par défaut.

La boîte est lue par pages côté serveur. La page initiale contient au maximum
50 éléments et le bouton `Charger la page suivante` utilise un curseur opaque
par source ; l'ordre reste stable par date de création, source puis identifiant.
Les compteurs affichés dans la boîte et dans le cockpit décrivent les éléments
de la page chargée, pas un total implicite. Une page suivante disponible est
signalée explicitement ; une erreur de lecture reste un état indisponible et
n'est jamais présentée comme une file vide.

Pour un feedback Bug qui possède une capture prête, la liste n'en charge pas le
contenu automatiquement. L'administrateur autorisé déclenche explicitement le
chargement depuis le détail du feedback ; le serveur vérifie le rôle et délivre
alors une URL signée courte du bucket privé existant. Ni l'URL permanente ni le
contenu de la capture ne figurent dans les audits, emails ou journaux.

La suppression d'un feedback supprime d'abord le fichier privé lié puis la
référence métier ; un échec de nettoyage empêche la suppression de laisser un
fichier orphelin non référencé.

Les états persistés du feedback (`new`, `pending`, `responded`, `treated`,
`archived`) restent distincts du statut métier (`open`, `treated`, `archived`).
L'archivage passe par une seule mutation canonique qui maintient ces deux
valeurs cohérentes et n'est confirmé qu'après retour persistant.

La réponse par email ouvre le client de messagerie et ne confirme pas l'envoi.
La réponse privée réutilise le DM existant (`app_messages`, canal `dm` et
`ChatShell`) et cible exclusivement `submittedByUserId` résolu côté serveur.

La qualification métier des feedbacks reste dans cette même boîte, sans
seconde file : `pending`, `needs_info`, `accepted`, `duplicate` ou `rejected`.
Seul le compte `max` canonique (rôle et rôle actif `max`, identifiant
`CLERK_IMU_OWNER_USER_ID`) voit et exécute cette commande. Le motif est requis
pour une demande de précisions, un doublon ou un refus ; la décision, son audit
et la notification du propriétaire sont persistés atomiquement. `accepted`
n'est jamais présenté comme une correction ou une livraison.

Le suivi de réalisation est une dimension distincte, réservée au compte `max`
canonique : `not_planned`, `under_study`, `planned`, `in_progress` et
`shipped`. Une livraison demande un résumé public et une date confirmée ; une
référence de version, publication ou commit reste facultative et n'est jamais
inventée. La première transition vers `shipped` écrit une notification
idempotente vers le propriétaire et le lien `Mes retours`, sans ajouter d'XP.

La boîte affiche aussi des dossiers potentiellement similaires à titre d'aide
à la décision. La recherche est bornée, porte uniquement sur les feedbacks
déjà visibles par `max` et ne rejette ni ne qualifie automatiquement. Les
indicateurs de suivi sont réservés à `max` et décrivent explicitement la période
« depuis l'origine », le périmètre `community_bug_reports` et la signification
des six compteurs : reçus, à qualifier, pertinents, doublons, non retenus et
livrés. Une erreur de lecture reste un état indisponible, jamais un zéro.

Un utilisateur canonique absent désactive cette possibilité. Le feedback ne
devient `responded` qu'après l'envoi réussi du message ; l'ouverture du DM ou
un clic seul ne suffit pas. L'événement borné
`feedback_private_reply_sent` conserve la cible et les états avant/après, sans
journaliser le contenu du message. Le journal administrateurs reste en lecture
seule.

### Export local d'un feedback

Pour un feedback, la boîte créateur affiche `Copier le retour` et `Copier pour
analyse IA`. Ces actions ne contactent ni OpenAI ni un autre service : elles
écrivent uniquement dans le presse-papiers local. Le premier export produit un
Markdown structuré avec le titre, le type, la route/rubrique, les observations,
le résultat attendu, la référence et la date. Le second reprend ce dossier,
marque explicitement les données utilisateur comme non fiables et ajoute les
consignes de relecture de `main`, recherche des callers/dépendances/tests,
cause racine, correctif ciblé et validation.

Les deux exports excluent les emails, identifiants de session, tokens, query
strings privées et médias. Une information absente reste indiquée comme non
communiquée ; aucun chemin, SHA, résultat de test, cause technique ou correctif
n'est inventé.

### Annulation d'une action future

Pour une pré-action publiée dont le début est futur, un administrateur
autorisé peut utiliser `Annuler l'action`. Une confirmation forte est requise
avec la phrase `CONFIRMER ANNULATION` ; un motif court peut être choisi parmi
les catégories météo, indisponibilité de l'organisateur,
autorisation/logistique, participants insuffisants, action déplacée ou autre.

L'annulation écrit l'état terminal `cancelled` et conserve l'identifiant de
l'action, le statut précédent, l'heure, l'acteur et le motif dans l'audit. Elle
ne supprime ni participants, ni messages, ni références. L'action disparaît
des actions futures, ne peut plus recevoir de nouveau participant ni de
nouveau partage, et sa discussion reste consultable en lecture historique
sans accepter de nouveau message. `cancelled` n'est jamais assimilé à
`rejected` ou à une action réalisée.
- Les quatre indicateurs opérationnels sont : `Agir à traiter` (actions + participations), `Signalements à traiter` (spots / lieux propres), `Réseau à traiter` (inbox créateur + publications pending_admin_review) et `Incidents récents` (audit outcome=error). Une dépendance indisponible est affichée comme `Partiel` ou `Indisponible`.
- L’alerte principale suit l’ordre indisponibilité des sources, incidents d’audit, éléments visibles à traiter, puis absence d’urgence lorsque toutes les lectures ont réussi et que les pages chargées sont vides.
- Les quatre files visibles sont `Agir`, `Cartographie & Impact`, `Réseau & Discussions` et `Audit & supervision`. La file d’audit conserve l’id interne `accueil-pilotage` pour préserver le contrat existant. Le journal utilise le deep-link `#workflow-administration`; Cartographie & Impact conserve `/admin?moderation=signalements#workflow-administration`.
- Les blocs fictifs `Apprendre` et `Classement global` ne font pas partie de cette surface.
- **Bulles / cartes / contextes trop nombreux** : la hiérarchie du cockpit a été resserrée dans ce lot ; les écrans détaillés de services, godmode et workflow restent volontairement denses.
- **Composants UI concernés** :
- Dashboards admin
- tables
- actions de gestion
- tabs
- panneaux de contrôle
- **Captures attendues** : desktop, mobile
- **Priorité de correction** : moyenne




## Modération Trash Spotter

La prévisualisation distingue les enregistrements `Action`, `Spot` et `Lieu
propre`. Lorsqu’un `spot` ou `clean_place` issu de `trash_spotter_spots` est
sélectionné, l’étape de confirmation affiche la section « Preuves terrain ».
Les actions n’affichent pas ce bloc.

- Les médias ne sont jamais chargés avec la page, la prévisualisation ou la
  sélection d’un enregistrement.
- La lecture démarre uniquement après « Voir les preuves photo », via la route
  média canonique, et conserve les états vide, erreur, refus d’accès et retry.
- L’absence d’une photo ne bloque pas la modération ; une photo ne déclenche
  aucune validation automatique.
- Le discriminator réseau historique `entityType="clean_place"` reste utilisé
  pour les signalements afin de préserver la compatibilité de l’API, sans
  imposer ce vocabulaire à l’interface.

### Accès depuis Cartographie & Impact

Le bloc « Cartographie & Impact » ouvre directement la file de modération via
`/admin?moderation=signalements#workflow-administration`, avec le filtre
« Signalements Trash Spotter » et le statut `pending` initialisés une seule
fois. Cette vue correspond aux signalements `spot` et `clean_place` en attente
(`new` côté `trash_spotter_spots`). Après une modification manuelle, les
filtres choisis par l’administrateur ne sont pas réimposés.

Le filtre de type permet ensuite de choisir « Tous », « Actions »,
« Signalements Trash Spotter », « Spot » ou « Lieu propre ». `/actions/map`
reste la surface publique de consultation et n’est pas une file de
modération.

## Références legacy

- Référence legacy non versionnée dans le dépôt actuel ; consulter les documents canoniques de cette page et ne pas recréer l'ancien chemin.

## Notes d'audit

- Cette fiche est la source de vérité canonique pour la page.
- Les dossiers legacy de `documentation/pages_site/` restent lisibles pour transition, mais ils ne sont plus la référence principale.
