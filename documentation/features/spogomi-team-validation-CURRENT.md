# Validation World Cup SPOGOMI — CURRENT

## Sources de preuve

Une candidature collective convertie conserve son défi Team déjà soumis dans `spogomi_team_applications` et sa décision humaine dans `spogomi_team_application_decisions`. La conversion crée seulement un lien de soumission dans `spogomi_team_challenge_submissions`, référencé à la décision d’origine. La photo reste dans son bucket privé d’origine; aucune copie de fichier ou seconde décision n’est créée. Le contrat de soumission individuelle refuse un nouveau défi quand une candidature convertie approuvée est déjà rattachée à cette équipe.

La composition, les identités, les quiz et l’arbitre sont vérifiés séparément. La projection exige exactement trois places actives et trois comptes liés vérifiés avec des identifiants Clerk distincts. Elle vérifie ensuite pour chacun le quiz participant courant, dans la version de division et la révision du contrat d’inscription actuelles. L’arbitre reste évalué par le contrat canonique d’habilitation et d’attribution d’équipe.

Pour les défis déposés directement après la conversion, la décision humaine compare les identifiants des preuves de quiz courantes à ceux qui ont fondé la décision. Les défis réutilisés depuis une candidature restent associés à la décision administrative d’origine; les identités et quiz courants sont vérifiés au moment de la projection sans être confondus avec le dossier de motivation.

## Projection et statuts

La signature de composition d’une équipe dépend de ses participants actifs réels, pas de la révision globale de l’édition. Une modification dans une autre équipe ne rend donc pas caduque une preuve inchangée. Un changement des places de l’équipe concernée produit un statut de preuve obsolète.

La RPC de division renvoie une entrée par équipe persistée. Une équipe incomplète, sans identité vérifiée, sans quiz courant, sans défi ou en attente de décision reçoit son propre état et ses motifs; elle ne rend pas indisponible le résultat des autres équipes. Une division sans équipe renvoie `[]`. Les agrégats SQL vides sont normalisés en tableaux vides, pas en `NULL`.

Les filtres organisateur utilisent ces projections persistées. « Validées » exige toutes les preuves courantes et une attribution d’arbitre active. « À valider » désigne seulement un défi effectivement soumis qui attend une décision. Les états Casual restent informatifs et sans nouveau blocage.

## Validation

La migration forward-only est `20261202000010_spogomi_team_challenge_application_reuse.sql`. Le contrat SQL pgTAP construit une division avec une équipe valide, une incomplète, une en attente, une équipe issue d’une candidature collective et une équipe complète sans quiz courant. Il vérifie la projection, la non-duplication de la décision et la réutilisation du bucket photo.

Le contrat pgTAP a été exécuté sur PostgreSQL éphémère avec succès : 13/13 assertions pour `spogomi-team-challenge-validation.pgtap.sql`, workflow `supabase-sql-proof-ephemeral` run `46958012149`, candidat `50b9e5e366f99cfb9a89ccb31e0ca97b6abf5968`. Le replay applique les migrations et le seed dans une base jetable; aucune migration distante ni donnée de production n’est utilisée.
