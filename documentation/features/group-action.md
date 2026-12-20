# Group Action

Cette page documente le flux `Rejoindre une action` pour CleanMyMap.

## Espace entreprise

L’onglet « Mes collectes » intègre `ActionCreationShell` en mode embarqué et
réutilise `useJoinFormSectionActions` pour rejoindre et annuler. Les vues
« À venir », « Mes inscriptions » et « Historique » sont limitées aux actions
rattachées au workspace autorisé. Si le workspace n’a aucune collecte, le
contrôleur ne charge pas la liste globale. Les onglets suivent le modèle ARIA
avec focus roving et navigation clavier `←`/`→`, `↑`/`↓`, `Home` et `End`.
L’annulation reste une mutation de
participation; elle ne supprime ni l’action ni une présence terrain. Les modes
`public`, `invite_link` et `internal` sont distincts. Une collecte `internal`
est liée à une organisation et n'est accessible qu'aux membres actifs de son
périmètre; l'adhésion, le lien organisationnel et le scope site sont revérifiés
dans la mutation atomique à chaque inscription ou annulation. La révocation et
le détachement sont sérialisés avec ces mutations. Une modification explicite
de visibilité ne supprime jamais les inscriptions historiques. Les collectes
internes restent exclues des cartes, recherches, rapports et exports publics.
Le mode `invite_link` conserve son contrat d'invitation et n'est jamais
converti implicitement en mode interne.

## But

Permettre a un bénévole de rejoindre le formulaire visible d'une action publiée, sans creer une nouvelle action.

## Flux utilisateur

1. Un organisateur crée un formulaire de groupe depuis la déclaration d'action.
2. Le pré-formulaire conserve les données communes et les comptes à inviter dans `participantAccounts`, mais pas les champs de récolte finale.
3. L'action est publiée avec les contrôles de visibilité applicables.
4. Une pré-action `pending` ou `approved` peut apparaitre dans `Rejoindre une action` si elle est visible, publiée, future et ouverte aux inscriptions.
5. Le bénévole rejoint ce formulaire existant.
5 bis. Dans l'application mobile native, ce parcours passe par la frontière
HTTP bornée `/api/mobile/actions`. Le JWT de session Clerk est vérifié côté
serveur avant de réutiliser les contrats d'actions ; le client mobile ne parle
pas directement à `service_role` et ne déduit pas l'acceptation d'un Bearer de
la seule session `auth()` des routes web.
5 ter. La même application peut créer et reprendre une pré-action depuis la
fiche native en quatre sections. La création, l'édition, les invitations et la
publication réutilisent les routes et services Actions canoniques ; une mission
GPS reliée reste une mission à réconcilier et ne crée aucune présence finale.
6. Les membres ajoutés manuellement à l'action sont enregistrés dans `action_registrations` avec `registration_source = manual_add` et `registration_status = pending`, sans passer par la file publique. Ils ne sont pas confirmés silencieusement. Leur identité est conservée, même après retrait ou décision.
7. La demande future est enregistrée dans `action_registrations` avec `registration_status`, `registration_source` et `registered_at`. Un statut `confirmed` signifie uniquement que l'inscription a été acceptée ; il ne confirme pas une présence sur le terrain.
8. Après la publication effective, une invitation `manual_add` est émise dans `app_notifications` avec `type = action_event` et `payload.subtype = invitation`. La déduplication est faite par l'identité d'événement versionnée (`registrationId` + `invitationVersion`) ; une sauvegarde de brouillon ne l'émet pas. La livraison utilise l'identité Clerk et ne dépend pas de l'existence préalable d'une ligne `profiles`.
9. La cloche et le Dashboard affichent l'invitation comme décision « À traiter ». Les boutons acceptent ou refusent via la mutation authentifiée atomique ; le statut réel devient ensuite « Traitée », sans bouton résiduel. « Lu » reste distinct de « Traité ». La récupération des cartes décisionnelles est groupée par famille et paginée ; une recherche plafonnée signale une résolution incomplète au lieu de classer silencieusement la décision comme absente.
10. Une invitation `pending` ne réserve aucune place confirmée, ne donne pas l'accès de membre confirmé à la discussion et ne contribue ni aux présences terrain, ni aux statistiques, ni à l'XP ou aux badges. Une demande publique `group_form` reste une demande distincte.
11. Si le bénévole s'est trompé, il peut annuler une inscription en attente ou confirmée, tout en conservant la trace historique de l'inscription.
12. Une synchronisation du pré-formulaire est une opération atomique : une invitation en attente retirée par l'organisateur devient `cancelled` avec `registration_cancellation_reason = organizer_withdrawn`, une invitation acceptée reste `confirmed`, et une invitation refusée par son destinataire (`recipient_rejected`) ne peut pas être renvoyée par une sauvegarde ordinaire. Une réinvitation explicitement autorisée après retrait de l'organisateur réutilise la même ligne avec une nouvelle version d'événement.
13. Depuis `Actions passées`, un bénévole peut demander son rattachement à une action publique terminée. Le claim crée une ligne distincte dans `action_participants` avec `participation_source = post_action_claim` et `participation_status = pending`, puis passe par la review de l'organisateur ou d'un administrateur autorisé. Une inscription future existante reste intacte.
13 quater. Pour une présence déjà pointée par un organisateur, le membre peut transmettre uniquement l'UUID de la ligne qui lui a été communiqué. La route authentifiée et limitée en débit délègue à une RPC transactionnelle la vérification de l'action publique terminée, de la ligne active `present`, de l'unicité et de l'absence de rattachement concurrent. La demande reste `pending`; la confirmation par le workflow de review rattache le compte à cette même ligne présente et ajoute l'audit de lien dans la même transaction. Aucun endpoint de recherche ni registre nominatif n'est exposé au demandeur, et un UUID invalide retourne la même absence neutre.
13 quinquies. Dans les références publiques, le compteur « inscrits » vient uniquement des lignes `action_registrations.confirmed` d'une action future publique. Le titulaire peut gérer le consentement depuis sa carte d'inscription confirmée ou son action passée confirmée ; les profils ne sont exposés que si ce consentement facultatif propre à l'action est actif et que l'admissibilité d'âge serveur demeure vérifiée. Le consentement est désactivé par défaut et révocable par son titulaire, y compris après masquage de l'action ; la route de visibilité est `private, no-store`. Après l'action, la projection ne retient que les `action_participants.confirmed` avec consentement actif. Les entrées de registre, libellés libres, lignes absentes, demandes en attente, identifiants Clerk et actions privées restent hors de la projection.
13 bis. Une action `access_mode = invite_link` reste absente des cartes, recherches,
rapports, exports, références et projections publics, même après finalisation. Son
lien est une capacité privée révocable, valable trois mois calendaires à compter
de sa création ou de son renouvellement ; seul le hash du jeton est persisté.
Avant le début prévu, un compte Clerk authentifié peut utiliser ce lien pour créer
ou retrouver une inscription `action_registrations` immédiatement `confirmed`,
avec `registration_source = invite_link`. Si la date est passée mais que le
bilan n'est pas finalisé, le lien affiche « Action en attente de finalisation »
et n'ouvre aucune nouvelle inscription. Après `post_action_complete`, le même
lien réutilise le claim canonique et crée seulement une demande
`action_participants` `post_action_claim` `pending`, jamais une présence confirmée.
Pour cette branche privée, le service partagé exige le hash du lien et délègue
la vérification atomique du hash, de l'expiration, de la révocation, de l'action
et de l'unicité à `claim_private_action_participation` ; les routes publiques,
mobiles et SPOGOMI ne peuvent donc pas créer ce claim avec le seul `actionId`.
Un lien expiré, révoqué, remplacé ou associé à une action annulée, rejetée ou
non éligible est fermé sans réactivation silencieuse d'une décision refusée.
13 ter. Les informations pratiques exposent une checklist bénévole dérivée à la
volée : « À apporter », « Recommandé selon la météo » et « Fourni par
l'organisateur ». Chaque élément conserve sa provenance (préparation,
organisateur, catalogue Waste ou prévision météo). La dérivation ne modifie ni
la checklist interne `preparationChecklist`, ni les champs de préparation, et
les prévisions météo ne sont demandées qu'après l'action explicite
« Voir les recommandations selon la météo ». Avant cette demande, l'état reste
`idle`, aucun appel Open-Meteo n'est lancé et les conseils généraux restent
affichés. Un instantané existant n'est réutilisé que si sa date, son créneau et
ses coordonnées correspondent à l'action, s'il reste dans l'horizon de
prévision et s'il a été récupéré récemment ; sinon la météo est explicitement
indisponible et un nouvel essai reste explicite. L'absence de stock ou
d'effectif ne devient pas un manque artificiel.
La projection HTTP publique ou bénévole ne sérialise jamais le contexte météo
brut, `routeVersioning`, `routeCalibrationContext`, `plannerSnapshot` ni les
évaluations internes du planner ; elle ne conserve, pour le bouton explicite,
que les coordonnées et le créneau autorisés ainsi que l'état et les résultats
de recommandation effectivement affichables.
Le briefing `Jour J` suit la même projection bornée ; pour une action privée,
un compte Clerk doit être l'organisateur autorisé ou disposer d'une inscription
`action_registrations` réellement `confirmed`. Un `actionId` seul ou une demande
`pending` ne suffit pas et aucune ouverture du briefing ne crée une présence.
14. Une demande `group_form` `pending` génère un événement `action_event` dédupliqué pour le créateur, les organisateurs habilités et les rôles `admin`/`max`, à l'exclusion du demandeur. Elle est distinguée d'une invitation `manual_add` par `payload.subtype = registration_request`. Pour le créateur et les organisateurs, l'identité de livraison est leur `user_id` Clerk issu de la relation d'action : une ligne `profiles` n'est pas requise ; `profiles` reste utilisé uniquement pour résoudre les rôles `admin`/`max`.
15. La carte « Demande d'inscription » expose `✓ Accepter` et `× Refuser`. Chaque clic repasse par l'autorisation serveur et une transition conditionnelle depuis `pending`; une décision concurrente ou un droit révoqué rend la carte indisponible sans seconde mutation.
16. Une décision effective `confirmed` ou `cancelled` crée une notification `registration_decision` pour le demandeur Clerk avec un lien vers l'action, sans dépendre d'une présence préalable dans `profiles`. L'annulation de l'action retire la demande de la projection actionnable sans acceptation implicite ni refus fabriqué.
17. La file de review d'une action future ne contient que les inscriptions `registration_source = group_form` et `registration_status = pending`. Une invitation `manual_add` reste absente de cette file, même si son identifiant est connu ; son destinataire est le seul parcours normal d'acceptation ou de refus via `respond_to_action_invitation`.
18. Après une écriture réussie sur une action publiée future en pré-action, les changements notifiés sont la date, l'horaire, le point de rendez-vous, le parcours actif, le contenu public de sécurité ou du matériel à prévoir, ou l'annulation. Les notifications `action_event` ciblent le créateur, les organisateurs et les inscriptions `confirmed`, excluent l'auteur et les inscriptions `cancelled`, puis sont dédupliquées par une clé de révision.
19. Les modifications opérationnelles rapprochées sont regroupées dans une seule notification non lue par action. Son `changeEvents` conserve au plus 50 événements ; une notification déjà lue reste immuable afin de préserver la traçabilité. Les brouillons, descriptions, estimations et formalités internes ne déclenchent pas cette émission opérationnelle. Une action déjà publiée, future et visible dont `administrativeRequirements.status = pending` peut toutefois produire une unique notification informative regroupée par action et organisateur ; elle ne crée aucune obligation nouvelle.
20. Quand une action est publiée, approuvée et réellement passée en `post_action_complete`, une notification `action_event` `subtype = action_result` est créée une seule fois par action et inscrit confirmé qui ne possède pas encore de participation finale `confirmed`. Elle utilise uniquement `actionId` et propose « J'ai participé » ou « Je n'ai pas participé ».
21. « J'ai participé » crée ou retrouve exclusivement un claim `action_participants` `post_action_claim` `pending`; il ne confirme jamais une présence. « Je n'ai pas participé » traite la sollicitation dans la notification sans modifier le bilan collectif. Les claims pendants apparaissent aux organisateurs habilités et à `admin`/`max` dans une carte `post_action_claim`, puis la review existante produit une notification de résultat au demandeur.
22. Le centre de notifications reste la boîte unique : les projections `post-action-prompts` et `post-action-claims` relisent respectivement les notifications `action_result` et `post_action_claim` avec les états métier canoniques. Une décision lue, traitée, refusée ou rendue impossible n'est jamais reproposée comme décision ouverte. Les audiences de discussion réutilisent les relations Clerk canoniques et les seuls états `confirmed` ; l'existence d'un profil Supabase ne conditionne pas l'appartenance, et les inscriptions ou participations `pending` restent exclues.
23. Après confirmation effective d'une participation finale et publication du bilan validé, une notification informative `action_event` `subtype = action_result_impact` intitulée « Participation confirmée et résultats disponibles » renvoie vers `Rejoindre une action` en vue `past` avec le même `actionId`. Elle ne fige aucun montant : la vue relit `personalImpactAttribution` et donne accès à la progression courante canonique.
24. Les recalculs d'attribution ne produisent une notification supplémentaire que si la projection canonique de déchets ou de mégots change pour un participant déjà `action_participants.confirmed`. Une attribution individuelle de mégots peut contenir plusieurs lots indépendants ; le moteur partagé calcule chaque lot une fois, additionne les équivalents et distingue part comptée et part estimée. Cette attribution remplace seulement la quote-part du participant et ne s'ajoute jamais à `actions.cigarette_butts`. Une paire legacy nombre/masse reste une mesure unique. La notification porte une empreinte de projection versionnée ; avant persistance, la révision interne qui peut contenir les identités des participants est transformée en empreinte SHA-256 opaque et de taille fixe. Une réexécution identique est silencieuse, les anciennes clés historiques restent inchangées, et aucune identité d'un autre participant n'est exposée dans le payload. Une incohérence ou une mesure indisponible n'est jamais annoncée comme une attribution définitive.
25. Le registre unique `/api/cron/maintenance` exécute chaque jour le job `action-reminders`. À J-1 selon le fuseau IANA validé de chaque action, il crée au plus un rappel in-app par couple action/inscription confirmée, avec la date, l'horaire disponible, le point de rendez-vous et un lien vers l'action. Les inscriptions `pending` ou `cancelled`, les actions annulées/non publiées et les utilisateurs ayant désactivé les rappels sont exclus.
26. La clé d'événement du rappel est stable pour l'action et l'utilisateur : une relance du cron reste idempotente et une modification de date ne réémet pas un rappel déjà délivré. Une inscription confirmée plus tard le même J-1 peut encore recevoir son rappel unique.
27. Le centre de suivi réutilise `app_notifications` et sépare `À traiter` (projection de l'état métier encore pending, sans dépendre de `read_at`) de `Informations`. Les préférences persistées peuvent masquer les informations facultatives ou les rappels ; les décisions en attente et les alertes critiques restent visibles. Les canaux externes restent désactivés par défaut.
28. Une demande de partage d'action reste portée par `action_share_contact_requests` et son notification in-app. La carte indique l'expéditeur et l'action concernée, ouvre la messagerie avec le `requestId`, puis conserve l'état `pending`, `treated` ou `unavailable` après la décision. Une acceptation ou un refus produit au plus une information de résultat pour l'expéditeur ; les reprises de la même demande ne recréent pas de décision.
29. Depuis la gestion d'une action finalisée, le créateur ou un organisateur/coorganisateur de `action_organizers` peut rédiger un retour d'expérience unique dans `action_retrospectives`. Le brouillon reste privé ; la publication est disponible uniquement pour une action `post_action_complete`, `approved`, publiée, visible, publique et compatible avec la revue. Elle exige au moins un champ éditorial, ne modifie ni l'action, ni ses mesures, ni les participations, et notifie une seule fois les participants finaux `action_participants.confirmed` hors auteur. Ce retour est déclaratif : il ne contient ni note, ni réaction, ni badge, ni classement.
30. La présentation publique d'une action terminée relit le retour publié depuis la projection canonique 6D1 et peut afficher un remerciement ainsi que, lorsqu'ils sont prouvés, au plus trois prochaines actions futures. La dérivation est non persistée : elle reprend les actions publiques du registre, exclut la source et les états passés/privés/masqués/non autorisés, classe d'abord le territoire canonique identique puis les voisinages du référentiel connu, puis la date, l'heure et l'identifiant stable. Un territoire inconnu ou un voisinage non démontré ne produit aucune suggestion ; aucune présence, XP, attestation ou mesure n'est déduite. Le partage Chat conserve la référence publique existante et ajoute seulement un aperçu borné du retour publié ; un brouillon, un retrait ou une action devenue non publique ne fournit aucun extrait et aucun nouveau déclencheur de notification n'est créé.
31. Le covoiturage préparé par action utilise `action_rides` et `action_ride_requests` comme sources privées server-only. Le conducteur et le passager doivent être authentifiés et inscrits `confirmed` à une action `pre_action` future, publiée, visible, publique et compatible avec la revue. L'origine est une zone du référentiel territorial canonique, jamais une adresse ou une coordonnée. Les notes et messages sont bornés, filtrés côté serveur contre les coordonnées, adresses et contacts manifestes, et clairement présentés comme ne garantissant pas l'absence de toute donnée personnelle. La capacité disponible est dérivée par `action_ride_capacity` à partir des seules demandes `accepted`; elle n'est pas stockée, ne peut pas devenir négative et reste inaccessible aux projections publiques. Les routes privées `/api/actions/[actionId]/rides` et leurs sous-routes délèguent les mutations à `accept_action_ride_request`, `decline_action_ride_request`, `withdraw_action_ride_request`, `transition_action_ride` et `update_action_ride_details`. Le conducteur peut modifier un trajet uniquement tant qu'il est `open`, puis le fermer ou l'annuler ; `closed` et `cancelled` sont terminaux pour la modification. L'acceptation verrouille le trajet avant la demande, refuse le surbooking et ne publie qu'une notification d'annulation idempotente aux passagers acceptés. Après acceptation, le contact ouvre le DM Chat existant avec la projection minimale du destinataire ; aucun identifiant Clerk, contact ou champ libre privé n'est public.

## Placement dans le bloc Agir

- L'ordre canonique du bloc `Agir` est `Rejoindre → Créer → Signaler`.
- Le bloc Agir expose exactement ces trois entrées ; l'historique, les moteurs
  itinéraire/météo et les missions restent des routes de workflow ou de
  compatibilité hors navigation primaire.

## Points d'entree UI

- Bloc `Agir` — entrée `Rejoindre une action`
- Cartes d'accueil
- Historique des actions
- Bulles de carte
- Les liens profonds avec `actionId` doivent remonter l'action cible en tête de liste si elle est validee.

## Règles de comportement

Après confirmation d’une participation à une action finalisée, le titulaire peut
choisir une structure déclarée ou rester indépendant depuis sa carte personnelle.
Le choix versionné ne crée aucune adhésion, aucun mandat ni droit de gestion.
Il reste distinct de l’équipe de préparation et de la répartition de la collecte.

- Le flux doit eviter la double saisie.
- Le formulaire rejoint doit deja exister et etre visible selon le contrat de publication ; une approbation administrative n'est pas une condition suffisante ou nécessaire isolée.
- Le formulaire complet reste le seul parcours qui expose la récolte finale, la validation scientifique et les scores.
- Le flux normal d'inscription ne change pas selon le rôle: un admin qui clique sur le bouton habituel passe aussi en `pending` dans `action_registrations` avec la source `group_form`.
- Toute intervention admin hors flux normal doit passer par une commande explicite et être journalisée.
- Les inscriptions et les participations finales doivent rester traçables, y compris si leur statut change.
- La jonction ne cree pas de nouveau formulaire.
- Une seule inscription active est conservee par benevole et par action dans `action_registrations`; une inscription et une participation finale peuvent coexister pour le même utilisateur et la même action.
- Dans la reprise et le bilan organisateur, `participantAccounts` reste la projection éditable des ajouts `manual_add`; la lecture expose séparément toutes les lignes `action_registrations` avec leur `registration_status` et leur `registration_source`. Les inscriptions acceptées ou en attente ne sont jamais présentées comme des présences finales : celles-ci proviennent exclusivement des lignes `action_participants` `confirmed`, y compris pour le créateur lorsqu'il a suivi le claim explicite.
- L'organisateur peut fermer ou rouvrir les inscriptions apres publication.
- Le sélecteur « Inviter des membres » prépare des invitations, sans envoi pendant la saisie du brouillon. Les comptes déjà sélectionnés sont conservés jusqu'à la publication ou leur retrait explicite.
- L'inscription reste tracée dans `action_registrations`, mais la page bénévole permet d'annuler une demande en attente ou une inscription confirmée.
- Une inscription future suit `registration_status = pending | confirmed | cancelled`; `confirmed` signifie inscription acceptée, jamais présence terrain confirmée.
- Un claim post-action suit `participation_status = pending → confirmed | cancelled` dans `action_participants`; avec l'unicité `(action_id, user_id)`, un état `cancelled` reste terminal dans ce lot et n'est jamais reconverti silencieusement en `pending`.
- Créer, organiser ou finaliser une action ne constitue jamais une preuve de présence terrain. Le créateur et les organisateurs utilisent le même parcours explicite `post_action_claim` que les autres comptes ; la demande commence en `pending` et n'alimente les statistiques qu'après validation.
- Le contexte `wasRegisteredBeforeAction` peut être montré au validateur lorsqu'un claim correspond à une inscription antérieure. Il reste informatif: il n'accepte jamais le claim automatiquement et ne constitue pas une preuve de présence.
- Un claim ne reconstitue pas les effectifs terrain et ne modifie ni `volunteersCount`, ni `volunteerParticipation`, ni `effectiveVolunteerUnits`, ni les résultats collectifs tant qu'il n'est pas confirmé.
- Seules les lignes `action_participants` dont `participation_status = confirmed` contribuent aux statistiques personnelles, aux badges, à la progression, à la gamification et aux quotes-parts. Les inscriptions `action_registrations`, même confirmées, ainsi que les participations finales `pending` ou `cancelled`, sont exclues.
- Les notifications d'impact réutilisent exclusivement `loadActionParticipantImpactSnapshot`, `personalImpactAttribution` et `allocateActionParticipantImpact()`. Elles n'implémentent aucun calcul de quote-part et ne transforment jamais une valeur physique en XP.

## Données

### Frontière persistée entre inscription et participation

#### Registre nominatif privé de présence

`action_attendance_entries` porte l'identité stable des personnes attendues ou
pointées. Il complète sans les remplacer `action_registrations` (inscription
future) et `action_participants` (participation finale approuvée). Son accès
passe exclusivement par les routes serveur réservées au créateur, aux
organisateurs de `action_organizers` et aux rôles globaux `admin`/`max` ; les
lectures nominatives anonymes et les accès directs navigateur sont interdits.

- Chaque entrée a un UUID propre, un libellé NFC normalisé (espaces trimés et
  regroupés), une provenance, un état `unknown | present | absent`, une
  révision et un audit de création/modification/suppression logique. Le libellé
  n'est jamais une clé d'identité : plusieurs homonymes sont autorisés.
- `clerk_user_id` reste nul pour une saisie libre. Il n'est renseigné qu'à
  l'ajout ou au rattachement explicite d'un compte Clerk vérifié, avec une
  unicité partielle `(action_id, clerk_user_id)` limitée aux entrées actives.
- Un « Ajouter à la liste » explicite du même compte réactive sa ligne supprimée
  avec le même UUID, en `unknown`, sans `observed_at`, avec révision incrémentée
  et audit avant/après. Le trigger d'inscription confirmée ne recrée ni ne
  réactive jamais une identité supprimée ; un doublon actif reste refusé.
- Toute inscription réellement `confirmed` crée idempotemment une entrée liée
  en `unknown`. Une annulation d'inscription ne supprime pas l'entrée et ne
  transforme jamais une présence observée en absence. Une réinscription ne
  réinitialise pas le pointage.
- Ajout, renommage, rattachement, suppression logique et pointage passent par
  une RPC transactionnelle avec révision attendue et clé de requête idempotente.
  Un conflit de révision retourne HTTP 409 ; chaque mutation conserve les
  valeurs avant/après. Le pointage `present` ou `absent` est refusé avant
  `actions.event_start_at` lorsque le début effectif n'est pas atteint.
- Le registre ne crée aucune ligne `action_participants.confirmed`, aucune
  notification de résultat et aucun XP. Le contrôle `attendance_status` reste
  indépendant du statut d'inscription et de la participation finale.

Dans **Jour J**, les responsables voient une feuille d'appel privée avec filtre,
compteurs par état et mutations révisées. Une saisie libre commence en
`unknown` (« Ajouter à la liste ») ; « Ajouter comme présent » et un pointage
`present` ne sont disponibles qu'au début effectif de l'action. Un bénévole
qui consulte le briefing n'obtient pas la liste nominative. Celle-ci n'est
jamais ajoutée au texte du briefing partageable.

Dans **Bilan**, le nombre de présents identifiés est affiché séparément de
l'effectif total déclaré et des catégories adultes, retraités et enfants. Un
écart ne rapproche pas automatiquement des personnes anonymes et n'altère pas
les mesures collectives ni le formulaire de participation finale. Une entrée
du registre conservée au Jour J reste la même entrée au Bilan ; les corrections
et retraits restent audités par le serveur.

La source canonique dépend de la phase du cycle de vie :

```txt
PRE-ACTION / POST_ACTION_DRAFT
→ public.action_registrations
→ inscription planifiée
→ registration_status
→ registration_source

POST_ACTION_COMPLETE
→ public.action_participants
→ participation finale
→ participation_status
→ participation_source
```

Les libellés API et UI historiques du parcours « rejoindre » (`participationStatus`
et `participationSource`) restent compatibles, mais ils sont alimentés par
`action_registrations.registration_status` et
`action_registrations.registration_source` pour une action future. Ils ne font
pas de `action_participants` la source des demandes futures ni des ajouts
manuels de pré-action. Une inscription future confirmée et une participation
finale peuvent donc coexister pour un même compte et une même action.

Le passage à `post_action_complete`, la création de l'action et l'ajout ou la
modification d'un organisateur n'écrivent aucune participation finale. La
migration append-only qui neutralise les anciens callbacks conserve les
triggers, les RLS, la restauration et les lignes historiques, mais retire toute
insertion implicite `confirmed`. Une présence du créateur ou d'un organisateur
doit donc venir du parcours explicite `post_action_claim`, puis de sa validation.

- Source d'affichage: table `actions`, limitée aux pré-actions `pending` ou `approved` qui sont publiées, visibles, futures et ouvertes aux inscriptions selon le contrat de `Rejoindre une action`.
- Source d'inscription future: table `action_registrations` avec `registration_status`, `registration_source`, `registered_at` et `updated_at`.
- Source de participation finale: table `action_participants` avec `participation_status`, `participation_source`, `joined_at` et `updated_at`.
- Identité de création: `actions.created_by_clerk_id`; responsabilité organisationnelle et permissions: `action_organizers`; aucune de ces deux sources ne prouve une présence terrain.
- Origine d'inscription: `group_form` pour les demandes publiques futures, `manual_add` pour les invitations directes organisateur et `invite_link` pour l'inscription privée par lien. `invite_link` est `confirmed` avant le début prévu ; `manual_add` commence `pending` et passe à `confirmed` ou `cancelled` par la réponse canonique du destinataire. Une inscription déjà acceptée peut ensuite être annulée par son titulaire sans perdre son historique. `registration_cancellation_reason` distingue `recipient_rejected`, `organizer_withdrawn` et `accepted_cancelled`; aucune sauvegarde ordinaire ne transforme un refus destinataire en nouvelle invitation.
- Dans `Rejoindre une action`, une inscription future `group_form` `pending` est libellée « Demande d'inscription », tandis qu'une invitation `manual_add` `pending` est libellée « Invitation en attente de réponse » et renvoie à la carte de notification ; elle ne peut pas être annulée ou confirmée par la review organisateur.
- Origine de participation finale: `admin`, `admin_override`, `import` ou `post_action_claim` selon l'opération qui l'a créée.
- Source badge, progression et gamification: uniquement `action_participants` avec `participation_status = confirmed`. Un claim confirmé suit cette même source; une inscription future ne la remplace jamais.
- Source stats et quotes-parts: uniquement les participants finaux confirmés; le dénominateur exclut les inscriptions, les demandes `pending` et les lignes `cancelled`.
- Source fermeture: metadata de `actions.notes` via `groupJoinEnabled`.
- Source dérogation: les opérations admin sont journalisées séparément et ne modifient pas le parcours normal.
- Discussion d'action: le créateur, les organisateurs, les rôles actifs `admin`/`max` et les participants confirmés peuvent lire et écrire avant l'action; après `post_action_complete`, seuls les participants finaux `action_participants` `confirmed` conservent l'accès, avec le créateur, les organisateurs et les admins. Une demande `pending`, notamment un claim post-action, ne donne aucun accès d'écriture. Une action annulée conserve une lecture autorisée mais bloque les nouveaux messages.
- Audience des notifications de discussion: elle suit les mêmes sources de membres confirmés, exclut l'auteur et les exclusions actives, et produit une notification `action_discussion` idempotente dans `app_notifications` avec `actionId`, `commentId`/`messageId` et `actionPhase`. Une inscription future `pending`, y compris une invitation `manual_add`, n'est pas notifiée comme membre confirmé. L'appartenance Clerk issue de ces relations ne dépend pas de l'existence d'une ligne `profiles`.
- Architecture de livraison future: la notification métier `action_discussion` est d'abord créée dans `app_notifications`, puis pourra être évaluée par canal. Le canal in-app reste actif par défaut; le futur push mobile sera séparé, explicitement opt-in et piloté par `actionDiscussionPush = off | important_only | all`, sans fournisseur push choisi dans l'état courant.
- Importance des messages: le contrat futur distingue `normal` et `important`. Seule une marque explicite d'importance, réservée aux annonces organisateur réellement justifiées (lieu, horaire, itinéraire, annulation, sécurité/météo ou message épinglé), peut satisfaire `important_only`; un commentaire libre n'est jamais promu automatiquement.
- Notifications de changement opérationnel: la RPC `emit_action_update_notifications` est réservée à `service_role` et appelée après persistance par les routes d'édition, de version de parcours et d'annulation. La clé `action_update:<actionId>:<révision>:<types>` rend les reprises idempotentes ; l'absence temporaire de livraison ne fait pas échouer la mutation métier, et une nouvelle tentative réutilise cette même clé.
- Les cartes futures publiées exposent une projection pratique allowlistée : accessibilité, consignes de sécurité, matériel saisi par l'organisateur, équipements effectivement annoncés avec leur quantité déclarée, prestations de convivialité, message aux participants, catégories Waste attendues et recommandations dérivées du catalogue Waste. Le guide commun de préparation, Jour J et participation publique réutilise les slugs de catégories et leurs politiques de collecte ; ses règles générales restent visibles sur les actions historiques sans catégorie. Les notes privées, checklists, traces administratives, structures brutes d'inventaire et contexte du planner ne sortent jamais de `preparation_data`; l'absence reste explicite.
- Une modification publiée du contenu de sécurité, du matériel à prévoir, des équipements annoncés ou de la convivialité ne crée un `action_event` que si le contenu normalisé change réellement. La même RPC et la même clé de révision que les changements opérationnels sont réutilisées ; une reformulation de casse, ponctuation ou espaces ne sollicite pas le centre de notifications.

## Validation

### Responsabilités opérationnelles par action

`action_organizers` reste la relation canonique des organisateurs : le créateur
technique, l'organisateur principal et les coorganisateurs restent distincts.
Les responsabilités terrain sont une relation séparée, limitée à l'action :
`action_field_role_assignments` associe un bénévole confirmé à une ou plusieurs
valeurs du catalogue `action_field_role_catalog`. Une même responsabilité peut
être portée par plusieurs personnes et une personne peut en choisir plusieurs.

Cette relation ne donne jamais `canManageAction`, ne crée ni inscription ni
présence et n'est pas utilisée par les cartes, recherches, exports ou
projections publiques. Les bénévoles confirmés peuvent gérer leurs propres
responsabilités pendant la pré-action ; le créateur, les organisateurs autorisés
et les rôles globaux autorisés peuvent gérer celles des bénévoles confirmés.
Les mutations passent par les RPC serveur contrôlées par Clerk et les lignes
restent protégées par RLS/grants service-only.

Le primaire ne change jamais lors d'une sauvegarde ordinaire du formulaire. Un
transfert explicite crée une proposition dans
`action_field_role_transfer_proposals`. Le successeur peut l'accepter et le
primaire, le créateur ou un administrateur autorisé peut la refuser ; la
mutation met à jour atomiquement `action_organizers.is_primary` et écrit dans
`action_field_role_transfer_audit`. Les états `pending`, `accepted`, `rejected`,
`cancelled` et `expired` restent historisés. L'expiration est réconciliée sous
verrou d'action afin qu'elle ne bloque pas une nouvelle proposition, et une
action qui quitte la pré-action invalide toute proposition encore en attente.
Une action historique sans primaire reste sans primaire tant qu'aucune
désignation explicite n'a été effectuée.

### Attestation post-action des missions

L'affectation préalable, la participation finale et la mission attestée sont
trois preuves différentes : `action_field_role_assignments` décrit la mission
prévue, `action_participants` au statut `confirmed` décrit la présence réelle,
et `action_role_attestations` décrit la décision d'un reviewer habilité. Une
inscription `action_registrations`, même `confirmed`, ne suffit donc jamais.

Une attestation n'est possible que pour une action `approved`, publiée, visible
et `post_action_complete`, et pour une participation finale `confirmed`. Le
créateur et les organisateurs ne reçoivent aucune présence implicite. Le
parcours Bilan réutilise la liste canonique des participants finaux, expose les
rôles prévus et autorise la confirmation, le rejet ou la correction auditée par
un reviewer autorisé via `canManageAction`. Une mission non prévue peut être
attestée rétrospectivement, mais une justification est obligatoire.

Chaque décision conserve le reviewer Clerk, la date, un instantané de
provenance (affectation et relation `action_organizers` observée au moment de
la décision), une révision et une ligne dans
`action_role_attestation_audit`. Une auto-validation ordinaire ne devient pas
une confirmation : elle reste `pending` jusqu'à l'intervention d'un reviewer
indépendant ; `admin`/`max` peut traiter son propre cas selon la frontière
d'autorisation existante. La mission attestée ne donne aucune permission. Elle
peut alimenter, après réconciliation seulement, une sous-progression terrain
lorsqu'elle fait franchir un palier : `1`, `3`, `5`, `10`, `20`, puis chaque
dizaine. Les sept spécialisations sont rattachées aux familles `organisation`
ou `participation` et leurs montants sont versionnés dans le registre
gamification. Une sélection de rôle, une inscription, une présence non
confirmée ou une mesure déclarée ne produit aucun XP. Plusieurs rôles attestés
sur une même action conservent tous leurs badges, mais le bonus spécialisé de
cette action est plafonné au montant le plus élevé ; la récompense
d'organisation de base reste inchangée.

La mutation RPC verrouille l'action et la participation, est idempotente pour
un même état, et insère la notification `action_event` de décision dans la
même transaction. La clé de révision déduplique les messages. Un changement
ultérieur d'organisateur ne réécrit pas les instantanés historiques.

### Projection personnelle des preuves d'engagement (éco-citoyenneté et insertion)

Tout membre authentifié peut lire la projection server-only de ses engagements
bénévoles documentés via `GET /api/account/engagement-proofs`
(`apps/web/src/lib/actions/engagement-proof-projection.ts`), indépendamment de
Brigade Verte et de SPOGOMI, et exporter son dossier Markdown privé depuis
`/profil/engagement` (accessible principalement depuis `/profil/impact` et en
lien secondaire depuis `/reports`) via `POST /api/account/engagement-proofs/export`
et le modèle éditorial versionné `apps/web/src/lib/actions/engagement-dossier-template.md`.
La réponse et l'export sont strictement owner-scoped
(`requireActionRequestAccess`, refus `403` de tout `userId` tiers), servis en
`Cache-Control: private, no-store`, et ne persistent ni champs libres ni
dossiers générés.

Pour l'attestation associative papier/numérique à faire signer par chaque
organisme, `/profil/engagement` regroupe les participations sélectionnées par
structure documentée (les participations sans structure identifiée restent
explicitement non rattachées à un signataire) et met à disposition le modèle
officiel vierge versionné
`apps/web/public/documents/modele-attestation-benevolat-v2.pdf`
(`/documents/modele-attestation-benevolat-v2.pdf`, 1 page A4, AcroForm à 27
champs texte remplissables, imprimables et enregistrables, vierge de toute
signature ou validation CleanMyMap). Aucun service de signature électronique,
d'import de document signé, de stockage administratif ou de génération PDF
parallèle n'est activé. Le futur PDF narratif complet du dossier reste au statut
`PLAN` et réutilisera la projection du lot 1 ainsi que le contenu éditorial du
lot 2.

La projection est réévaluée à la volée à chaque lecture, sans compteur ni copie
concurrente des preuves :

- **Sources canoniques et déduplication** : la présence finale provient
  exclusivement de `action_participants.participation_status = confirmed`,
  dédupliquée par `action_id` sur les seules actions communicables finalisées
  (`status = approved`, `action_phase = post_action_complete`, `published_at`
  non nul, `cancelled_at` nul, `moderation_visibility != hidden`,
  `data_provenance != test`, `access_mode` public hors `invite_link`). Les
  missions attestées proviennent de
  `action_role_attestations.verification_status = confirmed` (avec concordance
  de l'instantané `targetOrganizer` pour `organizer_primary` et `coorganizer`)
  et, uniquement lorsque l'équivalence est démontrée sur la même action
  (`spogomi_events.state = certified` et `public_visibility = published`,
  `spogomi_participants.account_link_status = verified` et
  `attendance_status = present`, `spogomi_recognition_attestations.status = certified`
  avec `evidence_reference` non vide), des attestations SPOGOMI rattachées sans
  multiplier la présence.
- **Exclusions et distinctions explicites** : les inscriptions seules
  (`action_registrations`), rôles prévus (`action_field_role_assignments`),
  claims ou attestations `pending`/`rejected`, actions simulées, annulées,
  masquées ou privées sont exclues. Les missions d'accompagnement, de
  sensibilisation, de sécurité ou de logistique sont restituées lorsqu'elles
  sont attestées, sans attribution fictive de collecte
  (`collectionAttributed = false`) ni revendication de compétence certifiée
  (`skillsCertificationClaimed = false`). La réponse distingue explicitement
  présence confirmée, mission attestée, heures vérifiées (`status = unavailable`,
  `totalHours = null` — jamais déduites de `actions.duration_minutes`),
  déclarations personnelles et résultats collectifs. Chaque source
  (`action_participants`, `actions`, `action_role_attestations`, SPOGOMI) est
  lue par pagination déterministe (`order("id")`, `count = exact`, pages de 1 000)
  et lots bornés d'identifiants (200, plafond explicite de 10 000 lignes) ; toute
  troncature, incohérence de cardinalité, dépassement de borne ou erreur
  Supabase retourne un état `error` et HTTP `503` sans jamais présenter un
  historique partiel ou convertir une absence en zéro. Aucune donnée de statut
  migratoire, nationalité, situation administrative, motif de dossier ou
  identité d'autres participants/reviewers n'est collectée ni exposée.

- Verifier que le bouton de join est visible sur les surfaces ciblees.
- Verifier qu'une inscription future, même confirmée, ne remonte pas dans les statistiques ni la gamification.
- Verifier qu'une demande en attente peut etre annulée par son auteur.
- Verifier qu'une participation acceptée peut etre quittée par son auteur.
- Verifier qu'aucune action non validée n'affiche de CTA de jonction.
- Verifier qu'un lien profond `actionId` affiche bien l'action cible, meme hors du lot par défaut.
- Verifier qu'une action terminée publique peut recevoir un claim idempotent et qu'un claim refusé reste terminal.
- Verifier qu'un utilisateur inscrit avant l'action peut conserver son inscription et créer un claim final distinct.
- Verifier qu'un claim `pending` reste absent des statistiques et qu'un claim `confirmed` y contribue uniquement après décision.
- Verifier qu'une action finalisée publiquement ne notifie qu'une fois chaque inscrit confirmé sans participation finale confirmée, avec le même `actionId`.
- Verifier que « J'ai participé » reste `pending` jusqu'à review et que « Je n'ai pas participé » ne modifie ni les résultats ni les statistiques.
- Verifier qu'une décision concurrente, un droit de review révoqué ou une action devenue indisponible rend la carte non actionnable et conserve l'état métier observé.
- Vérifier que plusieurs rôles, plusieurs personnes pour un même rôle et les
  actions distinctes restent isolés.
- Vérifier qu'un bénévole pending, cancelled ou non inscrit ne peut pas recevoir
  une responsabilité et qu'un rôle opérationnel ne donne aucun droit de gestion.
- Vérifier que le retrait et l'acceptation d'un transfert primaire sont
  transactionnels, idempotents et refusent les propositions périmées ou
  concurrentes ; un changement de statut d'inscription révoque la
  responsabilité opérationnelle active sans supprimer son historique.

## Binômes privés d'une action future

Deux inscrits `confirmed` d'une même action future peuvent organiser un
binôme sans créer de participation finale. L'éligibilité exige une pré-action
publique, publiée, visible et non commencée selon le contrat temporel
le fuseau IANA validé de l'action ; une action privée, masquée, non publiée, refusée, annulée ou
déjà commencée ne permet pas de nouvelle demande ou disponibilité. Un compte
organisateur, administrateur ou inscrit `pending` ne reçoit aucun droit
implicite.

Le parcours persiste trois objets privés :

- `action_buddy_availability` indique que le mentor accepte d'être proposé
  pour l'action ; la ligne est propre au compte Clerk courant ;
- `action_buddy_requests` suit `open → matched` ou `open → cancelled` et
  conserve le mentor actif et `matched_at` quand le binôme est formé ;
- `action_buddy_proposals` suit `pending → accepted | declined | withdrawn`.

Le demandeur lit sa demande et ses propositions ; le mentor lit uniquement
les propositions qui lui sont adressées. Aucune liste publique de mentors n'est
exposée. Les contraintes SQL garantissent une seule demande active par
demandeur/action, une seule proposition `pending` par mentor/demande et un
seul appariement actif d'un mentor par action. L'acceptation passe par la RPC
serveur-only `accept_action_buddy_proposal`, qui verrouille et revalide les
deux inscriptions `action_registrations` dans une transaction. Elle n'utilise
jamais `action_participants`, qui reste réservé à la présence finale.

Une annulation retire les propositions encore `pending` sans effacer
l'historique. Un mentor peut retirer sa disponibilité ou une proposition selon
son ownership, y compris lorsque les nouvelles demandes sont fermées ; ces
opérations ne rouvrent jamais une demande et ne forment pas de binôme après le
début de l'action.

### Interface et contact privé

Dans le parcours `Rejoindre une action`, le panneau `Besoin d'un binôme ?`
reste privé et n'est rendu qu'après confirmation de l'inscription. Il affiche
les CTA correspondant au rôle et au statut courant : demande, annulation,
disponibilité, proposition, acceptation, refus, retrait et annulation du match.
Chaque mutation attend la réponse serveur puis relit l'état canonique ; les
états de chargement, vide, erreur et conflit sont explicites et aucun succès
optimiste fictif n'est affiché.

Les demandes ouvertes et propositions sont projetées sans identité de
demandeur ou de mentor. Après `matched`, les deux acteurs reçoivent seulement
le nom d'affichage et le handle de leur partenaire, sans email, téléphone ni
identifiant Clerk rendu dans l'interface. Le signal « première action connue »
réutilise, lorsqu'il est disponible, la présence finale `confirmed` de
`action_participants`; une absence d'historique est inconnue et ne bloque pas
un bénévole expérimenté.

Le bouton `Contacter mon binôme` réutilise le DM canonique et porte un
`buddyRequestId` technique. Le serveur vérifie à l'ouverture d'écriture que la
demande est toujours `matched` et que l'acteur est l'un des deux participants.
Il ne détourne pas `action_share_contact_requests`, ne crée pas de table de
consentement concurrente et n'envoie aucun message automatique avant match.
Les notifications de proposition, d'acceptation et d'annulation pertinente
restent dans `app_notifications`, de type `community`, avec déduplication par
événement et destinataire.

### Accueil et accompagnement fonctionnel

Les informations publiques de préparation restent déclaratives : état non évalué, conditions renseignées, obstacles identifiés ou à confirmer. Un itinéraire alternatif ne peut référencer qu'une version déjà présente dans l'historique du parcours. Les demandes individuelles sont conservées dans `action_accessibility_support_requests`, accessibles par les routes serveur après vérification de l'inscription finale confirmée ou du rôle d'organisateur canonique. Aucun diagnostic, commentaire libre, géolocalisation ni présence automatique n'est enregistré. Le suivi manuel (arrivée, point intermédiaire, départ) est possible uniquement avec consentement dédié; l'effacement automatique intervient au plus tard 90 jours après l'action.

Les rapports n'infèrent aucune certification, présence ou partenariat à partir d'une demande. Les personnes présentes, les ramasseurs, les mesures individuelles et leurs moyennes restent des notions distinctes; `effective-volunteer-units-v1` n'est pas modifié.

La composition démographique finale est stockée par catégorie dans
`children_count`, `adult_count` et `retired_count`. Chaque catégorie est
indépendamment inconnue (`NULL`) ou observée, y compris zéro. Toute catégorie
connue exige un total de participants ; la somme des catégories connues ne peut
pas le dépasser et, lorsque les trois sont connues, leur somme doit lui être
égale. Lorsque les nombres d'enfants et de retraités sont tous deux connus,
le nombre d'adultes peut être déterminé comme leur résiduel du total. Les
métadonnées historiques restent un fallback uniquement lorsque les trois
colonnes typées sont absentes ; une catégorie typée connue interdit le recours
à une composition historique divergente.

`collectors_count` reste distinct du total de personnes présentes. Sa
provenance (`participant_total_default` ou `user_confirmed`) est conservée
avec la mesure ; effacer le nombre efface aussi cette provenance. Les valeurs
nulles ne sont pas converties en zéro.

Dans le bilan de collecte, une quote-part effective exige un effectif confirmé
et autant de collecteurs identifiés avec le statut `collected`. Une mesure
individuelle positive associée à un statut absent ou `not_collected` rend les
quotes-parts indisponibles pour les deux métriques. Les mesures individuelles
restent lisibles selon les permissions existantes. Une mesure nulle ou absente
ne prouve pas une collecte supplémentaire. Les lectures historiques ordinaires
conservent leur contrat. La réponse agrégée et son affichage ne révèlent aucune
identité de collecteur et présentent les quotes-parts indisponibles comme `NA`.
