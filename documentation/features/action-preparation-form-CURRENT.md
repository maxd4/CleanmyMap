# Formulaire de préparation d’une action — CURRENT

## Portée

Cette fiche décrit la composition de préparation de l’action et les composants
qui en portent les champs. Les besoins quantifiés sont projetés depuis le
formulaire vers un registre persistant; les engagements et réceptions ont des
contrats distincts.

## Présentation

- **Terrain** regroupe le type de zone, la difficulté et les déchets attendus.
  Les conseils de collecte restent calculés depuis les catégories sélectionnées.
  Les GPX importés sont lus localement avec une limite de 5 Mo et 50 000
  points bruts. Chaque segment reste indépendant; une simplification bornée
  conserve les extrémités, les jalons temporels valides ou de distance et les
  détours qui dépassent 1 m d’écart, avec au plus 2 % de perte de longueur.
  Les fichiers qui ne peuvent pas respecter ces bornes sous 400 points sont
  refusés. Les timestamps invalides ou incomplets n’influencent pas la
  géométrie; la provenance planned/unknown reste attachée au fichier et aux
  fingerprints de reprise.
- **Sécurité** conserve le guide complet et les consignes particulières de
  l’organisateur. Les recommandations liées aux déchets sont déterminées par
  `ActionSafetyGuide` et le référentiel existant.
- **Accessibilité** affiche d’abord son statut. Les précisions, sources, dates,
  itinéraires alternatifs et aménagements restent accessibles dans le panneau
  de détails, qui s’ouvre automatiquement lorsqu’une correction le nécessite.
- **Informations pratiques** distingue le message public aux participants des
  notes logistiques internes. Les notes restent repliées par défaut et ne sont
  pas incluses dans l’aperçu public.
- La météo reste consultable depuis son point d’entrée de préparation existant.
  L’aperçu avant publication affiche l’état ou les recommandations sans ajouter
  un second bouton de demande.
- Le résumé facultatif d’une séance distingue la durée totale déclarée (contrat
  existant `durationMinutes` avec `durationMinutesDeclared`), la distance totale
  déclarée en mètres, les pas déclarés et la provenance annoncée. Il reste
  séparé de la distance de trace calculée depuis un GPX et des distances cible
  ou réseau. Une provenance COROS/Strava est une déclaration, pas la preuve
  d’un import; aucun fichier FIT n’est stocké. Les valeurs sont visibles dans
  la relecture et la revue privées du formulaire, sans coordonnées GPS dans
  cette projection. Elles ne changent pas les calculs des indicateurs.
- Le formulaire permet d'énumérer les besoins matériels quantifiables du
  catalogue `ACTION_EQUIPMENT_INVENTORY` ou avec un libellé personnalisé. Chaque besoin
  conserve un identifiant stable, une quantité demandée et une projection
  publique limitée au libellé et à la quantité.
- Les engagements sont modifiables ou retirables par leur bénévole authentifié.
  Les organisateurs autorisés voient uniquement les agrégats, le restant à
  couvrir et la quantité réellement reçue. Les identités et engagements
  individuels restent privés. Les engagements ne valent jamais présence ni
  réception; l'annulation d'une action les retire.
- Le champ libre « Matériel conseillé supplémentaire » reste distinct des
  besoins quantifiés. L'inventaire historique détaillé et la checklist
  opérationnelle restent séparés de ces besoins.

## Coordination et participants

- La structure principale et les coorganisatrices sont réunies avec les partenaires et l’origine de
  l’initiative dans la section des structures. Un partenaire peut référencer
  une structure déjà déclarée sans la ressaisir; ce lien ne donne aucun droit
  d’organisation. Les origines descriptives des participants restent libres.
- Une fiche publique de l’annuaire peut être sélectionnée comme partenaire,
  même sans espace organisationnel. La case de participation à la collecte
  sélectionne les seuls bénéficiaires de la répartition égale. Les rôles de
  soutien seuls valent 0 %. Les fractions 1/N sont affichées en lecture seule.
  Après publication, la modification est explicite et auditée par une RPC
  autorisée. Les effectifs prévisionnels sont globaux.
- Les comptes organisateurs restent séparés des structures et des partenaires.
- La déclaration facultative de collaboration directe avec CleanMyMap est
  conservée dans le brouillon et le payload, mais ne publie aucun lien. Une
  confirmation distincte par la modération est nécessaire; l’approbation
  générale d’une action ne vaut pas confirmation. La déclaration est remise à
  `false` pour une action spontanée. Un changement d’organisateur ou une
  révocation invalide la confirmation; l’audit de transition reste privé.
- « Action spontanée » désigne le cadre global sans structure organisatrice.
  Ses participants sont individuels et le créateur conserve la gestion sans
  être inscrit par défaut. Après l’action, une réclamation confirmée permet
  au titulaire de choisir sa structure de participation. Dans une action organisée, les
  personnes individuelles restent une origine de participation, jamais une
  structure partenaire.
- Un seul nombre d’équipes est défini pour l’effectif total. L’aperçu répartit
  les personnes en entiers équilibrés, en alternant les origines de manière
  déterministe lorsque possible; zéro équipe laisse l’effectif sans affectation.
  La répartition globale reste une action confirmée et avertit avant de changer
  une composition existante.
- Après le premier enregistrement du brouillon, le registre privé réutilisé
  donne accès aux personnes prévisionnelles et à l’éditeur d’équipes. Toutes
  les équipes apparaissent simultanément en cartes et une zone « Sans équipe »
  reste disponible. Les origines ont une couleur et un libellé cohérents dans
  les structures, la légende et les personnes. Un dépôt sur une personne d’une
  autre équipe échange les affectations atomiquement; un dépôt sur une équipe
  ou dans « Sans équipe » déplace une seule personne. Les commandes de
  sélection et d’affectation fournissent le même usage au clavier et au tactile.
  Ajouter une personne met à jour son effectif, son emplacement prévisionnel et
  son affectation dans une mutation; renseigner un emplacement existant ne
  change pas le total. Les identités, présences, catégories explicites, chefs
  et historiques restent conservés; prévoir un effectif ne marque jamais une
  présence.
- L’écran de confirmation du brouillon expose le même registre dès que l’action
  possède un identifiant persistant.

## Localisation et structures

- Le lieu de rendez-vous est recherché via Photon et, pour la France, IGN
  Géoplateforme. Les noms de parcs, monuments, établissements, gares et autres
  points d’intérêt précèdent leur adresse lorsqu’elle est fournie.
- La proximité navigateur est facultative et déclenchée explicitement par la
  personne qui remplit le formulaire. Le point est arrondi à trois décimales,
  conservé uniquement en mémoire pour la recherche active et jamais intégré au
  brouillon. Photon reçoit `lat`/`lon`, Géoplateforme `lonlat`; le classement
  combine la correspondance textuelle et la proximité sans supprimer les lieux
  éloignés pertinents. Un refus laisse la recherche et la saisie libre
  disponibles.
- Une suggestion géocodée conserve ses coordonnées pendant la résolution du
  fuseau horaire et dans le brouillon. Une réponse de fuseau devenue obsolète
  n’altère pas une localisation sélectionnée ensuite. Une adresse saisie
  librement reste marquée sans coordonnées.
- Le type « Action spontanée » est disponible hors organisation imposée et ne
  fabrique pas d’organisateur structurel. Le créateur n’est pas inscrit comme
  participant sans action explicite. La structure principale et les
  coorganisatrices utilisent une grille commune; le bouton d’ajout est visible
  et adapté au tactile.

## Données et responsabilités conservées

Les champs `placeType`, `estimatedDifficulty`, `wasteCategories`,
`safetyInstructions`, les champs `accessibility*`, `participantMessage` et
`logisticsNotes` conservent leurs identifiants, valeurs et conversions. Les
équipes, inscriptions, invitations, inventaire historique et checklist gardent
leurs contrats distincts. La migration forward-only
`20261202000011_action_equipment_needs_and_commitments.sql` ajoute le registre
des besoins, engagements et réceptions, avec synchronisation atomique du JSON
de préparation et RPC serveur privées.
La migration forward-only `20261204000002_action_equipment_transactional_authorization.sql`
réévalue sous verrous la visibilité, l'inscription, l'appartenance à
l'organisation et les droits de gestion au moment des engagements et réceptions.
La migration forward-only
`20261204000003_action_attendance_team_composition.sql` ajoute la répartition
globale des équipes, leur affichage simultané et l’ajout cohérent d’une personne
liée à un emplacement prévisionnel dans le registre privé.

## Composants concernés

- `preparation-planning-fields.tsx`
- `preparation-security-fields.tsx`
- `preparation-accessibility-fields.tsx`
- `preparation-and-safety-section.tsx`
- `team-logistics-section.tsx` (composition des champs de préparation partagés)
- `preparation-equipment-needs-fields.tsx` (besoins quantifiés au brouillon)
- `action-address-autocomplete.tsx` et `api/geo/address-suggestions` (suggestions
  nommées, coordonnées et biais de proximité)
- `action-organizing-structures-section.tsx` (organisateur principal,
  coorganisateurs et effectifs prévisionnels)
- `action-attendance-teams-editor.tsx` (cartes d’équipes, échanges, déplacements
  et registre des personnes prévisionnelles)
- `action-equipment-needs-panel.tsx` (engagements bénévoles et suivi organisateur)
- `group-participation-public-projection.ts` (seule projection publique des quantités)
- `action-before-verification-section.tsx` (aperçu météo sans second point d’entrée)
- `essential-action-section.tsx` (point d’entrée coordination dans la définition)
- `form-status-views.tsx` (registre disponible après le premier enregistrement)

## Responsabilités dans les équipes

Le registre expose trois contrôles par entrée : catégorie démographique,
responsabilités terrain à sélection multiple et menu `⋮` de gestion. Les
responsabilités opérationnelles utilisent `ACTION_FIELD_ROLE_OPTIONS` et les
affectations privées de `action_field_role_assignments`, désormais rattachées
à l’entrée canonique du registre même lorsqu’elle est anonyme. Leur mutation
est révisionnée et auditée dans `action_attendance_entry_audit`.

Le chef reste la relation `action_attendance_teams.leader_entry_id` et passe
par `leader_set`. Les badges organisateur et coorganisateur sont lus depuis
`action_organizers`; ils ne peuvent pas être modifiés comme mission terrain.
Le panneau d’affectations en double est retiré du registre. Le transfert
d’organisation et le parcours d’attestation restent séparés.
