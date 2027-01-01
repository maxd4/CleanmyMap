# Profil public facultatif

- **Route** : `/membres/[handle]`
- **Accès runtime** : `public-visible` uniquement lorsqu'une page personnelle est activée et que l'éligibilité facultative est vérifiée côté serveur.
- **Famille documentaire** : Réseau & Discussions (`04-reseau-discussions`)
- **Source** : `apps/web/src/app/membres/[handle]/page.tsx`
- **Projection serveur** : `read_public_member_profile`, appelée avec le rôle serveur ; les réglages restent dans `profile_publication_preferences`, inaccessible aux rôles navigateur.

## Contrat

La page est désactivée par défaut. Les réglages de `/reglages` permettent de
publier une biographie de 500 caractères au maximum, la progression validée,
l'activité confirmée ou un territoire limité à la ville de Paris. Ces choix
sont indépendants du consentement de classement. Le contrôle d'éligibilité
repose sur les métadonnées privées Clerk existantes ; une éligibilité absente
ou impossible à vérifier ferme la page. Aucun parcours parental n'est créé ici.

La page utilise l'identité et l'avatar du read model public existant. L'ancien
pseudonyme n'est rendu que si la projection de cycle de vie le considère encore
actif. Les affiliations ne sont pas projetées faute de source publique
autorisée. Le texte de la biographie est rendu comme texte React, sans HTML.
Les métadonnées sont dynamiques et la route n'est pas ajoutée au sitemap ; une
route sans profil publiable reste `noindex`. Le lien « Modifier mon profil »
n'apparaît que lorsque la session Clerk correspond à l'identité canonique du
profil, et renvoie vers `/reglages`.

## Sources de données admises

- `public_profiles` pour le nom, le handle, l'ancien handle actif et l'avatar ;
- `progression_profiles` seulement pour le niveau et l'XP validée ;
- actions confirmées, visibles, publiées et terminées, avec consentement de
  visibilité actif et âge admissible ;
- `profiles.paris_arrondissement` réduit à l'étiquette `Paris` lorsque le
  choix territoire est activé.

La page n'accède pas à `profiles.metadata`, à l'XP en attente, aux inscriptions
non confirmées ni aux appartenances d'organisation privées.
