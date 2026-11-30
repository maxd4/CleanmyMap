# Performance globale du cycle de contribution

## Objectif et état

Réduire d'au moins 50 % la durée des contributions ordinaires représentatives,
sans diminuer les contrôles de sécurité, d'intégrité, de comportement ou de
publication. L'objectif n'est pas encore démontré. Les mesures historiques
servent de référence et ne sont pas comparées à des campagnes différentes.

Le travail avance par lots cohérents. Les gains sont déclarés uniquement à
partir de candidats et protocoles comparables, en séparant durée murale, temps
des cas de test, attente, installation, initialisation, replay SQL et
publication.

## Matrice comportementale

| ID | Comportement attendu | Invariant | Scénario de validation | Preuve nécessaire |
|---|---|---|---|---|
| PERF-01 | Des preuves SQL provenant de campagnes distinctes sont réunies lorsque chacune est attestée et que les empreintes exactes concordent. | Chaque source passe provenance GitHub, stages, statut et intégrité; seuls les fichiers ayant l'empreinte attendue satisfont l'obligation. | Deux artefacts valides couvrent des preuves disjointes; source invalide, statut SKIPPED/FAIL, empreinte divergente ou fichier manquant bloque. | Tests unitaires du gate et préflight lié read-only avec les artefacts canoniques. |
| PERF-02 | Le préflight indique ensemble toutes les entrées de preuve manquantes. | Aucun manque ou échec n'est masqué; READY_TO_APPLY reste réservé à une couverture complète. | File sensible avec plusieurs migrations et tests requis absents. | Résultat précis du préflight et tests de contrat. |
| PERF-03 | Une modification locale ne déclenche que les validations dont les dépendances sont prouvées. | Graphe incomplet ou criticité indéterminée conserve le fallback complet; FULL et RELEASE restent inchangés. | Scopes documentation, Web, Mobile, Node, Python, SQL, E2E et script de CI représentatifs. | Tests des sélecteurs et exécutions sur candidats exacts. |
| PERF-04 | Une correction utilise le diagnostic et la cause racine avant toute relance longue. | Après deux échecs de même signature, une hypothèse causale distincte et un indice sont requis. | Résultats multiples d'une campagne, échec répété, changement pertinent et contrôle indépendant. | Tests du registre anti-relance et preuve des relances exécutées. |
| PERF-05 | Les cycles ordinaires diminuent leur durée murale mesurée d'au moins 50 %. | Protocoles, bases, environnements et exigences de preuve restent comparables. | Correction documentaire, petit lot Web, Mobile, script CI, SQL ciblé et publication concurrente compatible. | Mesures avant/après des six scénarios, avec durées et nombre d'étapes. |

## Référence mesurée disponible

Le run SQL `46519856326` sur `a3b9f9dc` a duré environ 237 secondes entre la
planification et la fin. La tâche de démarrage Supabase éphémère a pris 116 s,
le replay migrations/seed 41 s, et la preuve PostgreSQL/concurrence 5 s. Le
cache Node a été restauré et `npm ci` était SKIPPED. La durée du run ne peut
donc pas être attribuée aux assertions seules. Ce cas précis est une référence
SQL; il ne représente pas encore un gain après optimisation.

Le run `46521385903` a exécuté 66 obligations SQL/concurrence en 5 min 41 s sur
le même SHA. Son périmètre est différent et ne constitue pas un avant/après
comparable. Il atteste que la planification consolidée a couvert les entrées
sensibles requises sans FULL.

## Lots et réception

1. Réutiliser sans affaiblissement les artefacts SQL exacts déjà produits et
   présenter tous les manques en une fois.
2. Mesurer les owners de validation, sélection, hooks et publisher avant de
   toucher à leur orchestration.
3. Corriger les surcoûts démontrés par ordre de gain attendu, réutiliser les
   sélecteurs/registre existants et préserver les fallbacks.
4. Comparer les six scénarios représentatifs avec le même protocole.

Les objectifs de durée par taille restent indicatifs; la criticité et la
STOP CONDITION priment. Aucun lot ne réduit les assertions, seuils, protections
AuthN/AuthZ/RLS, contrôles FULL/RELEASE, ni les exigences de publication.
