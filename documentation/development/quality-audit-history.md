# Réceptions historiques des audits qualité

Statut : `HISTORY`

Ce document conserve les repères et preuves datés. Ils ne décrivent pas l’état courant du dépôt.

## Réception QUALITY-03 du 20 décembre 2026

Le candidat audité est `bb93bfc70794e31739889ce2b55a826f6a218ae0`. Le profil
`changed` utilise `9362f072598a73a1a862d6fda9c6fd55bc646cc9`, état antérieur
aux changements de gouvernance des exports QUALITY-06. Les résultats décrivent
ce candidat, indépendamment du SHA de publication documentaire.

| Profil | Exécution | Complétude | Politique |
| --- | --- | --- | --- |
| code | PASS | PARTIAL | FAIL |
| architecture | FAIL | UNVERIFIED | inconnue |
| debt | FAIL | UNVERIFIED | inconnue |
| testing | PASS | PARTIAL | NOT_MEASURED |
| integrity | PASS | COMPLETE | FAIL |
| documentation | PASS | COMPLETE | PASS |
| ui | PASS | COMPLETE | FAIL |
| changed | PASS | PARTIAL | NOT_MEASURED |
| all | FAIL | UNVERIFIED | inconnue |

L’exécution indique le résultat de l’orchestration, distinct du code de sortie
et de la conformité. `code`, `integrity` et `ui` retournent un code non nul
pour leur politique. `testing` et `changed` retournent 0 avec des mesures
partielles. `all`, `architecture` et `debt` échouent avant la persistance du
rapport consolidé. Le diagnostic ciblé du producteur structure trouve 22
entrées dont le champ `files` est un objet. Le consolidateur tente de le
parcourir comme une liste et signale
`(finding.files ?? finding.paths ?? []) is not iterable`.

Les preuves de duplication attestées pour ce SHA sont absentes des profils
qui les réutilisent. `all` a demandé `--measure` pour la duplication.
La couverture est indisponible et les métriques de modules de tests sont
périmées. Aucune campagne globale supplémentaire de couverture ou mutation
n’a été lancée. Les rapports de testabilité dérivés de ces preuves restent
incomplets. Les exclusions de `changed` sont détaillées dans son rapport.

Le rapport code contient 3 799 findings, integrity 222, documentation 52,
ui 1 357, testing 4 et changed 30. Ces nombres incluent des signaux
informatifs et des recouvrements entre profils. Les priorités à examiner
comprennent les échecs de complexité et de taille, les frontières
d’architecture et les diagnostics de typage. Par exemple,
`apps/mobile/features/account/account.tsx:37` dépasse la cible de complexité
indiquée par le producteur. Les rapports conservent les détails et les sources.

L’évolution par domaine reste à établir avec un index antérieur compatible.
La consolidation défaillante empêche de produire une comparaison canonique
nouveaux/résolus/persistants/régressions pour l’ensemble du candidat. Le radar
généré sans les rapports des cinq gates marque les corrélations
`NOT_MEASURED` et ne remplace pas le dernier snapshot documenté disposant de
ces preuves. Le verdict de réception reste `PARTIEL`.

### Repère fourni avant le chantier Quality

Le propriétaire a fourni les compteurs suivants comme état de départ du
chantier Quality. Le SHA, le runId et l’archive source ne sont pas attachés à
cet extrait; il s’agit donc d’un repère documentaire, pas d’une mesure fraîche
rejouée ici. Les familles de producteur peuvent se recouvrir : « Priorisation
de dette » reprend les 608 findings de maintenabilité et ne s’ajoute pas à leur
total.

| Producteur | Findings | Part indiquée |
|---|---:|---:|
| Duplication | 2 573 | 37,2 % |
| Type-safety | 2 321 | 33,6 % |
| Complexité | 831 | 12,0 % |
| Maintenabilité | 608 | 8,8 % |
| Priorisation de dette | 608 | 8,8 % |
| Architecture | 133 | 1,9 % |
| Dead code | 128 | 1,9 % |
| Densité UI | 107 | 1,5 % |

| Famille | Findings exportés | Nature indiquée |
|---|---:|---|
| Tests identiques | 4 | Constats détectés |
| Maintenabilité documentaire | 6 | Constats détectés |
| Structure | 22 | Signaux structurels non bloquants |
| Intégrité des périmètres | 29 | Anomalies détectées |
| Références documentaires | 46 | Références signalées |
| Fichiers volumineux | 100 | Nouveaux dépassements et violations de ratchet |
| Densité UI | 107 | Constats détectés |
| Code mort | 128 | Total actuel indiqué, dont 119 nouveaux |
| Frontières architecturales | 133 | Violations détectées; historique à vérifier |
| Maintenabilité | 608 | Constats exportés |
| Complexité | 831 | Dont 804 `POLICY_VIOLATION` |
| Sûreté du typage | 2 321 | Diagnostics exportés |
| Duplication | 2 573 | Clones détectés, pas uniquement nouveaux |

Les neuf exports locaux se trouvent dans `artifacts/audit-exports/latest/`.
Leurs manifestes indiquent les limites, et les journaux des trois échecs
préservent le diagnostic. Les rapports persistés du candidat se trouvent dans
`artifacts/quality-audits/bb93bfc70794e31739889ce2b55a826f6a218ae0/`.
Ces artefacts locaux restent soumis aux règles de rétention et de provenance.
