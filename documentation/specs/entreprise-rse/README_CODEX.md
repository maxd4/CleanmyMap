# Candidats actifs Entreprise / RSE

**Statut : réception partielle.** Le parcours collectes du lot 02 est intégré. Les règles métier durables sont décrites dans le [contrat Entreprise CURRENT](../../features/enterprise-organizations-CURRENT.md). Les patches et fixtures fondatrices consommés ont été supprimés ; ne pas les recréer ni les réappliquer.

## Invariants à préserver

- Une action existante reste l'unique donnée. L'attachement, la duplication, les campagnes et le détachement n'en créent pas de copie.
- Le formulaire et l'inscription réutilisent les owners canoniques Actions. Les collectes internes ne sont pas accessibles par les parcours publics ; « Rejoindre » et l'annulation suivent l'API et les contrôleurs Actions autorisés.
- L'attachement initial est atomique avec la création canonique ; le détachement utilise le RPC audité. Les preuves PostgreSQL de mutation et d'audit restent séparées des preuves UI/E2E.
- Les migrations `20261128000006` et `20261128000007` sont enregistrées dans l'historique Supabase lié : ne pas les réappliquer. Le même principe s'applique aux migrations fondatrices déjà enregistrées.
- Aucun statut, rôle actif ou appartenance ne confère à lui seul des droits d'organisation ou de collecte.

## Réception encore ouverte

- Compléter les preuves manquantes du parcours intégré : scénario E2E authentifié réellement exécuté et assertions de roster en échec diagnostiquées. Ne pas relancer la campagne E2E globale pour cette vérification.
- Pour les bilans privés, reprendre uniquement le candidat lot 03 listé dans [`lot-03-private-reports.manifest.json`](candidates/lot-03-private-reports.manifest.json), après revalidation des sources contre le `main` courant. Sa migration `20261128000008_organization_private_report_history.sql` n'est pas appliquée ; aucune génération ou lecture privée n'est déclarée disponible avant preuve PostgreSQL/RLS, E2E et convergence liée.
- Préserver les cloisonnements public/interne, les autorisations serveur, les quotas et l'absence de partage/publication externe des bilans privés.

Les identifiants de runs et journaux de validations historiques restent dans Git et les artefacts, pas ici. Après réception complète du lot 03 et des preuves restantes, absorber uniquement les connaissances durables absentes du contrat canonique puis supprimer ce sous-dossier.
