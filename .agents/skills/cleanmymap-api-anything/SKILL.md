---
name: cleanmymap-api-anything
description: "Evaluate authorized public web reads with api-anything and integrate external data through CleanMyMap's existing provenance, import, and projection owners."
category: repository
risk: high
source: local
tags: "[api-anything, external data, import]"
---

# Sources web publiques avec api-anything

Lire d'abord [web-source-evaluation.md](../../../documentation/operations/data-import/web-source-evaluation.md), la [gouvernance des données](../../../documentation/architecture/data-governance.md), l'owner d'import/projection concerné et la doc `api-anything`.

## Méthode et garde-fous

1. Chercher d'abord l'API officielle, le flux autorisé ou l'export ouvert (schéma, licence, attribution, limites). Une page accessible ne prouve pas le droit d'extraction.
2. N'utiliser `api-anything` que pour une lecture publique, stable, nécessaire et autorisée ; aucune opération d'écriture, aucun contournement AuthN/ToS/protections.
3. Apprendre hors session connectée ; **zéro cookie, secret, `login` ou donnée personnelle**. Essais locaux avec `API_ANYTHING_LOCAL_ONLY=1`.
4. Brancher sur les owners d'import/projection existants avec provenance, ID stable, dates, licence/attribution, date de récupération et fraîcheur. Inconnu reste inconnu.
5. Séparer annonces externes des actions, inscriptions et présences CleanMyMap. Garder le wrapper optionnel hors dépendances runtime sauf frontière justifiée.
6. Valider avec des valeurs indépendantes (schéma, pagination, doublons, erreurs, données périmées) et sans appel fournisseur déclenché par une visite utilisateur si un snapshot est requis.
