# Intégrité de la progression locale Apprendre

Statut : CANDIDATE. Base : 5ed1d70d12dec2e77ce7887aa82ed88feacaf173. Chantier 01 de l'index fonctionnel. Décision : EXTEND_EXISTING.

Owner : `apps/web/src/lib/learning/learn-progress.ts`, consommé par LearnPageVisitTracker. Aucun nouveau stockage, API, permission ni dépendance. Le validateur acceptait les noms hérités du prototype comme identifiants legacy et pouvait produire des valeurs non conformes à LearnPageId. Une dernière page absente d'un historique non vide n'était pas réintégrée. Rejeter les identifiants inconnus, conserver les alias hub/ressources et la déduplication, garantir que la dernière page figure dans l'historique normalisé. La correction rétablit le contrat de type existant ; aucun changement de route ou d'interface.

Artefact : `01-learn-progress.patch`, applicable aux deux chemins exacts du manifeste. Ne pas remplacer des changements concurrents.

Preuves exécutées : reproduction sur le blob source exact ; git apply --check et application isolée avec comparaison des fichiers résultants ; Node 22.16.0 exécutant directement le TypeScript candidat avec le vrai module local-storage (alias résolu localement), 8/8 scénarios réussis : quatre identifiants invalides, migration/déduplication, historique incomplet/vide, persistance après corruption, conservation de l'historique legacy. Stockage navigateur simulé. Les tests Vitest sont fournis, mais non exécutés dans le checkout canonique. HOOK_NOT_AVAILABLE ; Vitest, typecheck, lint, contrôles globaux et CI NOT_RUN à la préparation. V8 NOT_MEASURED. Pas de preuve runtime navigateur. Aucune migration.

STOP CONDITION : relire main et vérifier les empreintes, appliquer le patch ou son adaptation minimale si les fichiers ont évolué, exécuter les tests Vitest affectés et les contrôles obligatoires du lot exact, confirmer la non-régression des consommateurs, mettre à jour la documentation canonique si nécessaire, publier normalement sur main et vérifier le SHA. Retirer le candidat une fois sa consommation démontrée.
