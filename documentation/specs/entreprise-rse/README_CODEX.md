# Candidats actifs Entreprise / RSE

**Statut : réception partielle.** Le parcours collectes du lot 02 est intégré dans Git. Les règles métier durables sont décrites dans le [contrat Entreprise CURRENT](../../features/enterprise-organizations-CURRENT.md). Les patches et fixtures fondatrices consommés ont été supprimés ; ne pas les recréer ni les réappliquer.

## Invariants à préserver

- Une action existante reste l'unique donnée. L'attachement, la duplication, les campagnes et le détachement n'en créent pas de copie.
- Le formulaire et l'inscription réutilisent les owners canoniques Actions. Les collectes internes ne sont pas accessibles par les parcours publics ; « Rejoindre » et l'annulation suivent l'API et les contrôleurs Actions autorisés.
- L'attachement initial est atomique avec la création canonique ; le détachement utilise le RPC audité. Les preuves PostgreSQL de mutation et d'audit restent séparées des preuves UI/E2E.
- Les migrations `20261128000006` et `20261128000007` sont enregistrées dans l'historique Supabase lié : ne pas les réappliquer. Le même principe s'applique aux migrations fondatrices déjà enregistrées.
- Aucun statut, rôle actif ou appartenance ne confère à lui seul des droits d'organisation ou de collecte.

## Réception encore ouverte

- Le scénario ciblé `49667292887` a franchi la création et les saisies de date et de lieu, les contrôles d’accès, le rattachement et l’annulation interne. Il a échoué sur l’assertion globale d’absence d’inscription active après annulation publique. Un test comportemental reproduit séparément une inscription restée active dans l’interface lorsque l’action n’est plus dans la liste des collectes à venir. Le contrôleur met désormais aussi à jour l’historique dans ce cas. Le scénario vérifie la réponse d’annulation et l’état persistant de l’action ciblée. La cause exacte de l’échec navigateur précédent reste à confirmer par cette preuve ciblée.

- Lot 02 : les assertions roster 59, 62 et 66 et les contrats SQL ciblés ont réussi. La preuve SQL du contrôle privé d'accès aux collectes a réussi sur `902d59f98bbe2b9817821802daf327aa2cdeebaf` (run `49659466423`). Le scénario `49662978726` a échoué sur une requête combinant un périmètre organisation et des identifiants d'actions, combinaison refusée par l'API. Le scénario `49665214426` a ensuite révélé une boucle d'hydratation React qui perdait les saisies de date et de lieu. Des tests ciblés reproduisent ces défauts et vérifient les corrections. La réception navigateur reste ouverte jusqu'à une preuve réussie. Les migrations `20261226000020` et `20261226000021` sont absentes de l'historique lié lors de la dernière lecture ; leur application dépend de la convergence canonique de la file. Ne pas les appliquer isolément ni relancer une campagne globale.
- La migration `20261128000008_organization_private_report_history.sql` figure dans l'historique Supabase lié; ne pas la réappliquer. Les contrats SQL ciblés des rapports privés ont réussi, mais il reste à réceptionner le parcours navigateur authentifié privé (PDF/CSV et historique) avant d'affirmer la clôture du lot 03. Le candidat ZIP et son manifeste ont été consommés : leurs 54 cibles sont présentes dans le commit publié 57277c93b1b7e6b8bdc3d0d879c0d7505eda029d, puis ont évolué avec leurs owners. La réception navigateur reste ouverte.
- Préserver les cloisonnements public/interne, les autorisations serveur, les quotas et l'absence de partage/publication externe des bilans privés.

Les identifiants de runs et journaux de validations historiques restent dans Git et les artefacts, pas ici. Après réception complète du lot 03 et des preuves restantes, absorber uniquement les connaissances durables absentes du contrat canonique puis supprimer ce sous-dossier.
