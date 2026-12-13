# 02 | Fiabilité des états, requêtes et brouillons (P0)

Défaut observé : modifier des options ou un mode laisse une recommandation issue d'une ancienne soumission. Le handoff utilisait les options courantes ; la réponse tardive pouvait être affichée. Stockage global `cleanmymap.route-draft` limité aux options, mode guidé non restauré.

Candidats 00 et 01 : clone du snapshot, signal AbortController, invalidation, identifiants de requête uniques par module, association de la soumission au résultat, opt-out du draft global dans un formulaire, writer booléen et validation du handoff. Le comportement complet SWR reste à prouver.

## Contrat et reste à faire

- Contrôler que chaque réponse appartient à la génération active, y compris primary/alternative, changement de mode/origin, groupe, ouverture de panneau et démontage. Associer la soumission exacte à une alternative acceptée, pas seulement la requête primaire. Ignorer et annuler les requêtes obsolètes, même si le serveur ne respecte pas AbortSignal. Ne pas mettre en cache une réponse ancienne sous la clé d'une nouvelle session ; vérifier StrictMode, `keepPreviousData`, revalidation et fermeture. Bloquer CTA/export/rattachement si résultat invalide ; une route déjà persistée reste consultable avec statut exact.
- Tester les callbacks rapides et updates batched ; ne pas perdre de champ. Réinitialiser sélection groupe/arrêt/calque si l'identifiant n'existe plus, sans perdre les choix valides.
- Étendre l'owner de brouillon canonique pour conserver mode, secteurs, waypoints, groupes, contraintes, options et sélection ; versionner/migrer le format et garder la lecture des anciens brouillons. Le candidat empêche le partage global dans le formulaire mais ne persiste pas encore tous ces champs. Pas de stockage global pour données de comptes ou organisations différents. Nettoyer lors de l'abandon selon le contrat existant.
- Vérifier cohérence UI/API des limites, date et coords, origine navigateur, GPS refusé, mode planifié. Erreurs 400/401/403/422/429/5xx : messages localisés, pas de fuite des détails internes. Aucun retry agressif ou nouvel appel automatique à chaque saisie ; utiliser les limites serveur existantes.
- Vérifier invalidation de `plannerProof` et handoff sans stockage disponible. Réutiliser le contrat serveur ; pas de duplication du HMAC.

STOP CONDITION : tests hook avec promesses différées et tests de persistance/identité démontrent qu'aucune recommandation obsolète ou étrangère ne devient active. Restauration complète du brouillon, CTA et export cohérents.
