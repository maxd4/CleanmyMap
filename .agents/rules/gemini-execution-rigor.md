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

## Règles d'exécution

1. **Lecture complète obligatoire** : lire intégralement les règles racine (`AGENTS.md`) et scoped applicables avant toute modification.
2. **Checklist et `STOP CONDITION`** : avant implémentation, établir une checklist explicite des exigences fonctionnelles et de la `STOP CONDITION`, en associant chaque exigence à une preuve attendue.
3. **Vérification des contrats et consommateurs** : vérifier types, contrats, owners, consommateurs directs et indirects (imports dynamiques, ré-exports, CI, scripts, registres de gouvernance, baselines, fixtures, tests, documentation) avant toute écriture ou suppression. L'absence d'import statique ne prouve pas un code mort; mettre à jour toute référence devenue obsolète.
4. **Raccordement effectif** : une fonctionnalité créée mais non raccordée à ses consommateurs est incomplète. Une interface dont les mutations ne respectent pas le contrat API est non fonctionnelle.
5. **Primauté des invariants et preuves réelles** : résoudre la cause réelle sans dupliquer de constantes, formules ou identifiants de version, sans créer de consommateurs/tests artificiels, sans déplacer de dette et sans affaiblir assertions, seuils ou exclusions. Tester les résultats métier exacts; les assertions triviales, mocks isolés et contrôles d'existence ne prouvent pas l'intégration.
6. **Relecture contradictoire et découpage progressif** : découper les chantiers transversaux volumineux en lots cohérents par responsabilité et risque avec validation progressive. Avant publication, relire contradictoirement le diff final et vérifier exigences, régressions, sécurité et documentation `CURRENT`.
7. **Validations par impact transitif et attribution causale** : calibrer les validations selon la surface d'impact transitive (gouvernance, contrats scientifiques, tests comportementaux, E2E) et invalider toute preuve touchée par une édition ultérieure. Comparer tout échec pertinent au parent ou à une référence compatible (régression du lot vs préexistant vs environnement/fixture vs cause indéterminée), sans déclarer un échec préexistant sans preuve comparative ni imputer automatiquement toute hausse E2E au dernier commit.
8. **Publication et vérification post-publication** : distinguer implémentation, commit, publication Git, validation locale, validation CI et déploiement; interdire toute déclaration de succès global tant que des validations nécessaires sont `FAIL`, `PENDING`, `BLOCKED` ou `NOT_RUN`. Après publication, consulter les résultats CI du SHA publié et corriger les régressions démontrées du lot.
9. **Achèvement strict et réception runtime** : ne jamais déclarer un macro-lot ou un lot runtime `TERMINE` / `réceptionné` si une exigence, une cible de couverture par fichier, une preuve discriminante ou `npm run check:reception` ([`testing-quality-coverage.md`](../../documentation/development/testing-quality-coverage.md)) manque ; maintenir `PARTIEL` même si la publication Git est acquise. Poursuivre les corrections jusqu'à satisfaction de la `STOP CONDITION`, sauf blocage réel documenté.
10. **Bilan traçable** : dans le bilan final, associer chaque objectif aux fichiers concernés, comportements démontrés et validations effectivement exécutées.
11. **Exhaustivité avant rapidité** : ne jamais optimiser la rapidité de réponse, le nombre d'appels outils ou la longueur du raisonnement au détriment de l'exhaustivité fonctionnelle et de la fiabilité.
12. **Phases séparées** : séparer obligatoirement l'exploration, l'implémentation, la revue contradictoire, la validation et la clôture.
13. **Revue contradictoire active** : chercher activement à invalider sa propre implémentation en relisant les exigences originales, les contrats sources, les consommateurs réels et le diff complet.
14. **Preuve d'absence d'oubli** : ne pas chercher à confirmer que le travail est terminé, mais à démontrer qu'aucune exigence n'a été oubliée.
15. **Profondeur d'exécution** : privilégier la profondeur d'exécution à la vitesse de livraison, sans étendre le périmètre demandé.
