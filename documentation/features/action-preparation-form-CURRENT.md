# Formulaire de préparation d’une action — CURRENT

## Portée

Cette fiche décrit la composition de préparation de l’action et les composants
qui en portent les champs. Elle ne modifie aucun contrat serveur : les valeurs
restent dans `FormState` et suivent les conversions et validations existantes.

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

## Coordination et participants

- Organisateurs, coorganisateurs, partenaires, comptes participants et options
  d’invitation sont saisis avec les informations de base dans **Définir
  l’action** et restent sous leurs contrats actuels.
- Après le premier enregistrement, le registre privé réutilisé donne accès aux
  personnes inscrites et à l’éditeur d’équipes. Ses mutations gardent leurs
  permissions et ne marquent personne comme présent par défaut.
- L’écran de confirmation du brouillon expose le même registre dès que l’action
  possède un identifiant persistant.

## Données et responsabilités conservées

Les champs `placeType`, `estimatedDifficulty`, `wasteCategories`,
`safetyInstructions`, les champs `accessibility*`, `participantMessage` et
`logisticsNotes` conservent leurs identifiants, valeurs et conversions. Les
équipes, inscriptions, invitations, matériel et checklist gardent leurs
contrats distincts ; seule leur présentation ou leur point d’entrée est déplacé.

## Composants concernés

- `preparation-planning-fields.tsx`
- `preparation-security-fields.tsx`
- `preparation-accessibility-fields.tsx`
- `preparation-and-safety-section.tsx`
- `team-logistics-section.tsx` (composition des champs de préparation partagés)
- `action-before-verification-section.tsx` (aperçu météo sans second point d’entrée)
- `essential-action-section.tsx` (point d’entrée coordination dans la définition)
- `form-status-views.tsx` (registre disponible après le premier enregistrement)
