# Formulaire de préparation d’une action — CURRENT

## Portée

Cette fiche décrit la composition de préparation de l’action et les composants
qui en portent les champs. Les besoins quantifiés sont projetés depuis le
formulaire vers un registre persistant; les engagements et réceptions ont des
contrats distincts.

## Présentation

- **Terrain** regroupe le type de zone, la difficulté et les déchets attendus.
  Les conseils de collecte restent calculés depuis les catégories sélectionnées.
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

- Organisateurs, coorganisateurs, partenaires, comptes participants et options
  d’invitation sont saisis avec les informations de base dans **Définir
  l’action** et restent sous leurs contrats actuels.
- Après le premier enregistrement, le registre privé réutilisé donne accès aux
  personnes inscrites et à l’éditeur d’équipes. Ses mutations gardent leurs
  permissions et ne marquent personne comme présent par défaut.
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
- Le type « Action spontanée » reste disponible hors organisation imposée et
  conserve le compte personnel comme organisateur principal. La structure
  principale et les coorganisateurs utilisent les mêmes colonnes; l’ajout d’un
  coorganisateur est présenté par un bouton visible et adapté au tactile.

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
- `action-equipment-needs-panel.tsx` (engagements bénévoles et suivi organisateur)
- `group-participation-public-projection.ts` (seule projection publique des quantités)
- `action-before-verification-section.tsx` (aperçu météo sans second point d’entrée)
- `essential-action-section.tsx` (point d’entrée coordination dans la définition)
- `form-status-views.tsx` (registre disponible après le premier enregistrement)
