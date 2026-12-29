---
trigger: always_on
---

# Règles d'exécution Gemini — Rigueur, Stop Conditions, Preuves et Documentation

Ces obligations s'appliquent à l'agent principal et à tous les sous-agents lancés sur ce dépôt.

## Déclenchement obligatoire de la revue

Lire et appliquer [COMMIT_REVIEW_PROTOCOL.md](../../documentation/operations/COMMIT_REVIEW_PROTOCOL.md)
dans chacun des cas suivants

- Un bilan d'exécution, un résumé d'implémentation ou un diff produit par Codex
  est fourni, même seul, partiel ou sans question explicite. Vérifier les
  commits et preuves annoncés contre le dépôt courant.
- L'utilisateur demande « vérifie en détail les commits depuis [X] inclus »
  ou une formulation équivalente. Résoudre `X`, récupérer le journal et les
  diffs de toute la plage inclusive selon le protocole.

La revue reste en lecture seule. Les trois passages, les limites de preuve et
le format de sortie sont définis par le protocole canonique. Une demande
d'implémentation ou de publication explicite suit la gouvernance de contribution.
Pour les réponses de revue, appliquer le [format de sortie strict](../../documentation/operations/COMMIT_REVIEW_PROTOCOL.md#sortie).

## Règles d’exécution

Appliquer le routage L0/L1/L2 de [la gouvernance racine](../../AGENTS.md#chargement-progressif-des-instructions) : lire L0 une fois, les frontières scoped L1 touchées intégralement, et les procédures L2 seulement selon la tâche. Pour une revue, charger [le protocole de revue](../../documentation/operations/COMMIT_REVIEW_PROTOCOL.md); ses trois passages et son format restent son owner.

Avant écriture, associer les exigences et la STOP CONDITION aux owners, consommateurs, contrats et preuves attendues. Raccorder le comportement, vérifier l’impact transitif et les frontières, puis relire contradictoirement le diff final. Après échec, établir la cause avant relance. La clôture et le bilan suivent R03/R06; ne jamais compenser une preuve manquante par la concision du contexte. Les détails d’exécution se chargent depuis la procédure spécialisée référencée par L0 ou L1, sans recopier ici une seconde checklist universelle.
