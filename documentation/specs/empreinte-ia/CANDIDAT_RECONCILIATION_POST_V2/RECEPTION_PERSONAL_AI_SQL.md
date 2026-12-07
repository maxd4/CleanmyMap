# R0 : réception Personal AI et disposition du SQL historique

**Statut : AUDIT / PLAN**, inspection statique à `82e2d434deb26091507fc0f6d303c4100329139c`. Pas d'accès ni mutation de la base distante, pas de preuve SQL exécutée ici.

## Faits établis sur les sources publiées

- `apps/web/supabase/migrations/20261121000002_personal_ai_declarations.sql` crée `personal_ai_declarations`, avec snapshots et versions méthodologie/facteurs. Les migrations `20261122000001`, `20261122000002`, `20261122000003`, `20261122000008` complètent imports, identité, scénario rapide et intégrité.
- `20261127000002_personal_ai_authoritative_writes.sql` révoque les écritures client directes INSERT/UPDATE, conserve SELECT/DELETE owner-scoped selon contrat, et réserve `save_personal_ai_declaration_for_owner`, `set_personal_ai_declaration_status_for_owner`, `confirm_personal_ai_import_for_owner` à service_role. Les APIs dérivent le propriétaire de la session ; préserver cette frontière.
- Le candidat `SQL_CANDIDATE_NOT_APPLIED/20261120000003_personal_ai_usage_owner_scoped.sql` définit une autre table `personal_ai_usage_records`, `personal_ai_monthly_token_budgets` et `personal_ai_estimate_revisions`, avec FK vers usage_records et grants SELECT/INSERT/UPDATE/DELETE à authenticated sur usage_records/budgets. Il est incompatible en l'état avec l'owner courant et sa frontière d'écriture. La recherche GitHub de ces trois noms n'a trouvé que ce candidat et son smoke ; absence de table distante non prouvée. Le test `personal_ai_rls_smoke.sql` porte l'ancien schéma, pas un oracle de la base courante.

## Décision de réception

**Ne pas déplacer ni appliquer ces deux fichiers SQL.** Conserver les exigences uniques budgets et historique de révisions dans R1. Les anciennes règles owner A/B et service-only doivent être traduites en tests de l'owner réel, pas en un deuxième schéma. Après requalification du contrat, suppression des candidats obsolètes (historique Git disponible). Vérifier que les fichiers locaux n'ont pas de modifications utilisateur uniques avant suppression ; absorber celles-ci si nécessaires, aucune perte. Aucune migration à appliquer sur Supabase lié dans R0.

## Preuves R0

Consulter les preuves déjà disponibles et les lier au SHA/arbre, scope et assertions effectivement exécutées ; réutiliser celles compatibles. Les preuves de novembre notées dans l'ancien README ne couvrent pas la cible SQL/CRUD/import authentifié. État de réception actuel non prouvé ici. Cibles existantes : `apps/web/supabase/tests/personal-ai-declarations-rls.pgtap.sql`, `e2e/personal-ai-authenticated.test.ts`, `e2e/personal-ai-public.test.ts`, `e2e/personal-ai-write-concurrency.mjs` ; API declarations collection/item et imports, tests de normalisation et formulaires. Utiliser les sélecteurs CI canoniques et la lane PostgreSQL éphémère, jamais Supabase local/Docker ou base liée pour les mutations de test. Vérifier le plan sélectionné et les assertions effectivement exécutées ; pas de preuve par simple présence de fichier ou succès hors scope.

Contrats : A ne lit/modifie/supprime que ses déclarations, B et anonyme refusés, pas de direct write authenticated sur snapshots; propriétaire dérivé serveur, confirmation import atomique/idempotente, identités/stats de conflit, concurrence, no-store, absence de fuite par rapports publics et projet, conservation de version et données exclues. Tester le chemin rapide sans tokens et la déduplication d'agrégats sans double comptage. Si preuve nécessaire manquante, statut exact BLOCKED/PENDING/NOT_RUN et raison, pas de PASS inventé. Corriger les défauts démontrés du périmètre, pas de refonte. Les extensions R1 de persistance exigent les preuves propres à leur contrat; les preuves historiques ne les remplacent pas.

**STOP CONDITION** : SQL ancien écarté de l'exécution, exigences uniques préservées, preuves de réception qualifiées, défauts de 1/2 pertinents corrigés, ou limites concrètes explicites sans régression de sécurité. Publication Git et application DB distinctes.
