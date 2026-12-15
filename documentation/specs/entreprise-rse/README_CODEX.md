# Candidats actifs Entreprise / RSE

**Statut : lot 02 clôturé, réception navigateur différée.** Le parcours collectes du lot 02 est intégré dans Git. Le lot 03 reste ouvert. Les règles métier durables sont décrites dans le [contrat Entreprise CURRENT](../../features/enterprise-organizations-CURRENT.md). Les patches et fixtures fondatrices consommés ont été supprimés ; ne pas les recréer ni les réappliquer.

## Invariants à préserver

- Une action existante reste l'unique donnée. L'attachement, la duplication, les campagnes et le détachement n'en créent pas de copie.
- Le formulaire et l'inscription réutilisent les owners canoniques Actions. Les collectes internes ne sont pas accessibles par les parcours publics ; « Rejoindre » et l'annulation suivent l'API et les contrôleurs Actions autorisés.
- L'attachement initial est atomique avec la création canonique ; le détachement utilise le RPC audité. Les preuves PostgreSQL de mutation et d'audit restent séparées des preuves UI/E2E.
- Les migrations `20261128000006` et `20261128000007` sont enregistrées dans l'historique Supabase lié : ne pas les réappliquer. Le même principe s'applique aux migrations fondatrices déjà enregistrées.
- Aucun statut, rôle actif ou appartenance ne confère à lui seul des droits d'organisation ou de collecte.

## Réception des lots

- Lot 02 : les assertions roster 59, 62 et 66, les contrats SQL ciblés et les 40 tests comportementaux ont réussi. La preuve SQL du contrôle privé d’accès aux collectes a réussi sur `902d59f98bbe2b9817821802daf327aa2cdeebaf` (run `49659466423`). Le correctif du contrôleur d’annulation est publié au SHA `4027435124930e7e6af6a8be334ad177e2937c07` ; la CI principale a réussi (`49669380082`). Les migrations `20261226000020` et `20261226000021` sont enregistrées dans l’historique Supabase distant. Ne pas les réappliquer.
- La réception navigateur du lot 02 est différée. Le run `49662978726` a échoué sur une requête de périmètre invalide, puis `49665214426` sur une boucle d’hydratation React affectant date et lieu. Ces défauts ont été corrigés et couverts par des tests ciblés. Le run `49667292887` a échoué sur l’affichage après annulation publique et `49669406992` sur l’affichage de l’invitation en attente dans le roster. Ces échecs restent des preuves navigateur non réussies. Leur réception différée ne conditionne plus la clôture du lot 02.
- La convergence `49670222270` avait été bloquée par `WEB_COMPATIBILITY_NOT_DEPLOYED`. La convergence canonique `49671205968` a ensuite réussi. La convergence globale est suivie séparément.

- Le scénario ciblé `49667292887` a franchi la création et les saisies de date et de lieu, les contrôles d’accès, le rattachement et l’annulation interne. Il a échoué sur l’assertion globale d’absence d’inscription active après annulation publique. Un test comportemental reproduit séparément une inscription restée active dans l’interface lorsque l’action n’est plus dans la liste des collectes à venir. Le contrôleur met désormais aussi à jour l’historique dans ce cas. Le scénario vérifie la réponse d’annulation et l’état persistant de l’action ciblée. La cause exacte de l’échec navigateur précédent reste à confirmer par cette preuve ciblée.

- La migration `20261128000008_organization_private_report_history.sql` figure dans l'historique Supabase lié; ne pas la réappliquer. Les contrats SQL ciblés des rapports privés ont réussi, mais il reste à réceptionner le parcours navigateur authentifié privé (PDF/CSV et historique) avant d'affirmer la clôture du lot 03. Le candidat ZIP et son manifeste ont été consommés : leurs 54 cibles sont présentes dans le commit publié 57277c93b1b7e6b8bdc3d0d879c0d7505eda029d, puis ont évolué avec leurs owners. La réception navigateur reste ouverte.
- Préserver les cloisonnements public/interne, les autorisations serveur, les quotas et l'absence de partage/publication externe des bilans privés.

Les identifiants de runs et journaux de validations historiques restent dans Git et les artefacts, pas ici. Après réception complète du lot 03 et des preuves restantes, absorber uniquement les connaissances durables absentes du contrat canonique puis supprimer ce sous-dossier.
