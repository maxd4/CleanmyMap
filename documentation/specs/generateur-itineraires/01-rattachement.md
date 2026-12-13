# 01 | Rattachement automatique (P0)

**Invariant produit** : une génération réussie dans un formulaire de pré-action sélectionne automatiquement le parcours prévu de ce même formulaire. Pas de redirection, pas de seconde action, pas de clic supplémentaire. Une alternative non acceptée ne remplace rien ; son acceptation met à jour le parcours. Pour une action publiée, utiliser la voie de refresh/version active et confirmation explicite.

Owners lus : `ActionBeforeDeclarationForm`, `ActionCreationShell` (sections et workflow), `useBeforeActionForm`, `preparation-hydration`, `route-operational`, `route-action-handoff`, `RouteSection`, `route-section.results`. Consommateurs : `/actions/new?panel=itineraire`, compatibilité `step=itineraire`, création/duplication/modification, espace organisation/entreprise en mode embedded, événement lié. `/sections/route` demeure une compatibilité de navigation. Ne pas introduire une table ni un deuxième formulaire.

Candidats : 01 conserve `plannerProof` avec le snapshot et rend observable l'échec du handoff ; 02 ajoute le callback direct et utilise les paramètres réellement soumis ; 03 place le callback chez le propriétaire du formulaire et appelle `updateFields`. `planner-form-attachment.ts` mappe les données canoniques ; `action-before-route-planner.tsx` fournit préremplissage, clé de contexte, retrait du parcours.

## Réception et corrections restantes

- Vérifier les types exacts, la compatibilité des mocks et du flow legacy, en particulier la reprise lorsque `submissionState=success` mais action pas encore publiée. Ne jamais monter deux owners concurrents. Le candidat ne garantit pas encore cette voie.
- Rendre la validation de rattachement atomique contre le contexte courant au moment du callback (identité du brouillon, action, utilisateur, organisation et version de formulaire). Ne pas se fier au seul `actionId=null`. Le serveur reste l'autorité sur les droits et la preuve signée ; pas de contournement de Clerk/RLS.
- Vérifier `normalizeClockTime`, champs de préparation, dates partielles, horaires au-delà de minuit, labels géocodés, coordonnées et correspondance origine/arrivée. Préserver les données indépendantes : composition bénévoles, horaires explicitement saisis, objectifs, organisateur, lieu si inchangé. Si un paramètre du planner entre en conflit avec le formulaire, permettre la correction claire dans l'owner canonique et le recalcul ; aucune perte silencieuse. Traiter les effectifs hors limites API explicitement.
- Utiliser `operationalRoute`, `routeCalibrationContext`, `plannerProof` et `geometryMethod=generator` en une mise à jour. La géométrie calculée reste prévue, distincte du GPS observé ou GPX de bilan. Vérifier les zones, réunions par groupe, topology, coordonnées et les versions actives.
- La suppression retire uniquement le parcours calculé et ses métadonnées dédiées, pas une trace ou une description indépendante. Tester si une géométrie manuelle antérieure doit être restaurée selon le contrat existant.
- Prouver que `updateFields` persiste dans le brouillon canonique, que rechargement, reprise, duplication, navigation legacy, changement de compte, site et entreprise ne mélangent rien. L'UI « rattaché » distingue en mémoire et réellement sauvegardé. Une erreur de sauvegarde utilise l'état d'erreur de l'owner, pas un succès fictif.
- L'expiration de preuve ne doit ni effacer un parcours déjà valablement persisté ni permettre d'enregistrer un nouveau snapshot expiré. Distinguer vérification historique et nouvelle soumission ; prévoir recalcul et message utile.

Tests : fixture réponse réelle signée en harness serveur, réponse vide/invalide, alternative, preuve expirée, brouillon existant/nouveau, entreprise, publication et permissions négatives. Voir matrice. Documentation : méthodologie et fiche `/actions/new`, fiches entreprise touchées.

STOP CONDITION : le parcours apparaît dans la carte de l'action en cours dès le résultat valide, est retrouvé après reprise et ne peut pas être attaché à un autre brouillon ; une action publiée n'est pas modifiée sans consentement et autorisation.
