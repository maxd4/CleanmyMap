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
Pour tout prompt émis afin de corriger un bilan Codex transmis par l'utilisateur,
utiliser **par défaut** le [Format B (4 sections)](../../documentation/operations/PROMPT_AUTHORING_PROTOCOL.md#format-b--prompt-de-correction-format-compact-orienté-code) ;
réserver le Format A (6 sections) aux nouveaux lots structurants, fonctionnalités ou refactors transversaux hors correction de bilan Codex.

**Déclencheurs persistants de prompt correctif (rôle 2)** : même sans demande
explicite de prompt, ne jamais conclure `OK` et émettre systématiquement un
prompt autonome (bloc `text`) dans chacun des cas suivants :

- **Mission du lot non terminée** (`PARTIEL`, arrêt prématuré après un
  sous-lot, `STOP CONDITION` non atteinte avec éléments non bloqués restants)
  → prompt de continuation pour finir exactement les éléments restants.
- **Manque de couverture ou test discriminant absent** sur un périmètre runtime
  modifié/corrigé → prompt de renforcement ciblant fichiers et branches
  manquantes (sans inventer de seuil).
- **Migration Supabase non exécutée, non convergée ou non attestée** → prompt
  de vérification/convergence conforme au runbook (ou étape humaine requise si
  mutation distante protégée).
- **Constat transversal, contradiction code/doc/tests, signal anti-maquillage
  ou CI en échec imputable** → prompt correctif minimal sur la cause racine.

## Règles d’exécution

Appliquer le routage L0/L1/L2 de [la gouvernance racine](../../AGENTS.md#chargement-progressif-des-instructions) : lire L0 une fois, les frontières scoped L1 touchées intégralement, et les procédures L2 seulement selon la tâche. Pour une revue, charger [le protocole de revue](../../documentation/operations/COMMIT_REVIEW_PROTOCOL.md); ses trois passages et son format restent son owner.

Avant écriture, associer les exigences et la STOP CONDITION aux owners, consommateurs, contrats et preuves attendues. Raccorder le comportement, vérifier l’impact transitif et les frontières, puis relire contradictoirement le diff final. Après échec, établir la cause avant relance. La clôture et le bilan suivent R03/R06; ne jamais compenser une preuve manquante par la concision du contexte. Les détails d’exécution se chargent depuis la procédure spécialisée référencée par L0 ou L1, sans recopier ici une seconde checklist universelle.

## Questions de décision (rôle 2)

Pour tout arbitrage produit, métier, juridique, UX ou de priorisation entre plusieurs options valables (hors défaut évident ou simple revue read-only sans ambiguïté), poser proactivement des questions courtes et structurées à l'utilisateur (avec une option recommandée) avant d'imposer un choix durable. Ne jamais demander de secret ni de donnée privée.

## Regroupement lors de la réécriture de prompts

Lors d’une réécriture ou amélioration de prompts pour Codex (rôle 1), fusionner par défaut les prompts partageant le même périmètre, owner, surface ou phase (ne séparer audit et correctif que si une étape strictement en lecture seule est utile). Garder chaque prompt autonome selon [PROMPT_AUTHORING_PROTOCOL.md](../../documentation/operations/PROMPT_AUTHORING_PROTOCOL.md), viser le nombre minimal de lots cohérents sans méga-prompt hétérogène, et ne scinder que les domaines indépendants ou bloqués différemment.
