# Candidats actifs Entreprise / RSE

**Statut : réception partielle.** Le parcours collectes du lot 02 est intégré. Les règles métier durables sont décrites dans le [contrat Entreprise CURRENT](../../features/enterprise-organizations-CURRENT.md). Les patches et fixtures fondatrices consommés ont été supprimés ; ne pas les recréer ni les réappliquer.

## Invariants à préserver

- Une action existante reste l'unique donnée. L'attachement, la duplication, les campagnes et le détachement n'en créent pas de copie.
- Le formulaire et l'inscription réutilisent les owners canoniques Actions. Les collectes internes ne sont pas accessibles par les parcours publics ; « Rejoindre » et l'annulation suivent l'API et les contrôleurs Actions autorisés.
- L'attachement initial est atomique avec la création canonique ; le détachement utilise le RPC audité. Les preuves PostgreSQL de mutation et d'audit restent séparées des preuves UI/E2E.
- Les migrations `20261128000006` et `20261128000007` sont enregistrées dans l'historique Supabase lié : ne pas les réappliquer. Le même principe s'applique aux migrations fondatrices déjà enregistrées.
- Aucun statut, rôle actif ou appartenance ne confère à lui seul des droits d'organisation ou de collecte.

## Réception encore ouverte

- Les assertions roster 59, 62 et 66 ont été corrigées en gardant les identités, rôles et états attendus; la CI ciblée du correctif est verte. La réception navigateur authentifiée multi-compte et responsive reste à exécuter dans la lane Clerk Development avec PostgreSQL éphémère. Ne pas relancer une campagne E2E globale.
- La migration `20261128000008_organization_private_report_history.sql` figure dans l'historique Supabase lié; ne pas la réappliquer. Les contrats SQL ciblés des rapports privés ont réussi, mais il reste à réceptionner le parcours navigateur authentifié privé (PDF/CSV et historique) avant d'affirmer la clôture du lot 03. L'archive et le manifeste lot 03 restent historiques et ne sont pas une source d'implémentation actuelle; ne pas réappliquer leur patch. Le manifeste distingue maintenant l'activation de migration déjà appliquée de l'état de publication de cet ancien candidat.
- Préserver les cloisonnements public/interne, les autorisations serveur, les quotas et l'absence de partage/publication externe des bilans privés.

Les identifiants de runs et journaux de validations historiques restent dans Git et les artefacts, pas ici. Après réception complète du lot 03 et des preuves restantes, absorber uniquement les connaissances durables absentes du contrat canonique puis supprimer ce sous-dossier.
