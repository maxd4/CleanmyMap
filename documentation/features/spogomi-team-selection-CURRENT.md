# Candidatures collectives SPOGOMI — CURRENT

## Contrats renforcés

La candidature World Cup est acceptée uniquement si l’édition est publiée, que son état serveur est `registration_open` et que le contrat d’inscription porte `directRegistrationOpen=true`. L’absence de configuration laisse le parcours désactivé. Les éditions Casual ne sont pas concernées. L’admission individuelle directe reste bloquée pour une division World Cup lorsque la sélection est activée; les demandes de rattachement à une équipe existante, les imports et les mutations administratives autorisées conservent leurs owners existants.

Chaque nouveau dossier capture la révision et le contenu du questionnaire au dépôt. Le cockpit affiche ce snapshot, jamais les questions de configuration courante à la place du formulaire historique. Les anciens dossiers dont le contenu historique ne peut être démontré sont marqués `legacy-unavailable` et présentent explicitement cette indisponibilité.

La sélection reste une décision humaine motivée, versionnée et sérialisée par verrou d’édition. Le trigger de configuration refuse une capacité inférieure au nombre de dossiers `selected` ou `converted`; les désistements passent à `withdrawn` et libèrent la capacité de sélection. La limite transactionnelle configurée de créations d’équipes World Cup est contrôlée séparément par le trigger de capacité sur les équipes réellement persistées.

La conversion réutilise les RPC canoniques de création d’équipe et de places, avec leur contrôle optimiste de `compositionRevision`. La correspondance privée entre chaque membre déclaré et son participant officiel est conservée dans `spogomi_team_application_roster_members`, y compris quand une place est ultérieurement retirée. Le cockpit réutilise la révision renvoyée par la conversion suivante.

Un retrait après conversion marque les trois participants officiels `withdrawn`, ce qui libère les places de participant tout en conservant l’équipe et l’historique de conversion. Les photos de défi sont stockées dans le bucket privé; `challenge_photo_delete_after` fixe une échéance de 24 mois. La RPC service-role `spogomi_delete_expired_team_application_photos` supprime les objets échus et consigne leur suppression. L’exploitation doit appeler cette RPC périodiquement; aucune tâche distante ni planification d’infrastructure n’est créée par la migration.

La projection de parcours affiche l’état de candidature authentifié et distinct des admissions individuelles. La liste publique donne un accès au parcours selon l’état de la division, sans exposer de dossiers ni de roster nominatif. Le formulaire public n’est proposé que pendant l’ouverture; l’API et PostgreSQL restent les contrôles d’autorité.

## Migration et preuves

La migration forward-only `20261202000009_spogomi_team_selection_hardening.sql` ajoute les snapshots, la correspondance des membres, les garde-fous d’ouverture et de capacité, le retrait post-conversion et la politique de conservation photo. Les anciennes candidatures n’ayant pas de preuve du questionnaire présenté reçoivent un snapshot vide signalé comme indisponible. Les correspondances historiques sont reconstruites seulement lorsqu’un participant officiel peut être résolu à partir du dossier privé.

Les tests Web ciblés et les assertions de contrat couvrent les états de parcours et les clauses SQL. Les contrats pgTAP ont été complétés, mais PostgreSQL ne s’est pas exécuté dans cette validation (`DB_SEMANTICS_NOT_EXECUTED`). La migration n’a pas été appliquée à une base distante.
