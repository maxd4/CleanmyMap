---
name: cleanmymap-repo
description: "Use as the CleanMyMap contribution baseline for scoped discovery, product changes, validation, shared Git, and canonical publication."
category: repository
risk: safe
source: local
tags: "[cleanmymap, repository, governance, validation]"
---

# CleanMyMap — dépôt

## Utiliser quand

Toute tâche touche au code, aux tests, à la documentation ou aux données du
dépôt.

## Sources

Commencer par l'état Git et les instructions de la zone. Lire le comportement,
ses consommateurs directs, ses tests et le contrat canonique concernés. QMD
facilite la découverte; les fichiers réels et le checkout font foi.

## Séquence d'exécution (5 étapes)

Appliquer `AGENTS.md` (`R01`–`R06`) et
[`documentation/development/validation-execution-guardrails.md`](../../../documentation/development/validation-execution-guardrails.md)
en cinq étapes :

1. **CONCEPTION** : identifier l'owner, les invariants, les consommateurs
   directs/indirects, les contrats impactés, les critères d'acceptation et la
   `STOP CONDITION` avant toute écriture substantielle.
2. **IMPLEMENTATION** : livrer le lot complet (consommateurs, registres, AuthZ,
   tests et documentation `CURRENT` concernés). En SQL, vérifier signatures,
   types, contraintes, grants et fixtures avant modification
   (`apps/web/supabase/AGENTS.md`).
3. **VALIDATION** : exécuter les tests discriminants du domaine et de ses
   frontières sur le candidat exact ; distinguer statique, comportemental et
   intégration ; corriger les régressions du lot.
4. **PUBLICATION** : publier via `npm run publish:main` sans attendre les
   preuves complémentaires non impératives ; vérifier les commits attribués sur
   `origin/main` et consulter les résultats CI du SHA.
5. **CLOTURE** : séparer `implémenté`, `committé`, `publié`, `validé`, `migré`,
   `déployé` et `réceptionné` ; une preuve suspendue (`SUSPENDED / NOT_RUN`) ne
   bloque jamais une clôture `DEVELOPMENT` ; pour un lot runtime ou tests, maintenir `PARTIEL`
   tant que les cibles par fichier, la maîtrise de la duplication et preuves de réception
   ([`testing-quality-coverage.md`](../../../documentation/development/testing-quality-coverage.md),
   `npm run check:reception`, `npm run audit:quality -- coverage-duplication`) ne sont pas atteintes.

## Conduite

- `AGENTS.md` est l'unique owner des règles universelles. Les règles scoped
  décrivent leurs contraintes de domaine sans recréer un workflow global.
- Le produit est l'objectif principal; sécurité, autorisation, confidentialité
  et intégrité des données sont impératives.
- `DEVELOPMENT` est le mode par défaut. Choisir les validations ciblées selon
  le changement et réutiliser toute preuve dont les entrées pertinentes sont
  identiques. `FULL` est réservé aux audits globaux explicitement demandés.
- Mettre à jour `CURRENT` seulement quand le contrat concerné change. Les
  audits, refontes et dettes sans lien restent des chantiers séparés.
- Préserver les fichiers, hunks, index et changements non suivis étrangers.
  Rester sur `main`, synchroniser les commits conservés avant push et clôture,
  et ne stager que le périmètre attribué.
- Chaque lot fonctionnel terminé et conforme est commité et poussé immédiatement
  sur `main`. Reprendre aussi les commits publiables en attente,
  indépendamment de leur auteur. La publication Git ne dépend ni de `FULL`, ni
  d'une release, ni d'une couverture exhaustive.
- Avant toute écriture Git, relever la base locale et distante, la branche,
  l'arbre d'index et les changements staged, unstaged et untracked. Les
  changements préexistants sont étrangers jusqu'à attribution au niveau des
  hunks; modifier un fichier dirty ne transfère pas ses autres hunks.
- Préserver les fichiers, hunks, index staged et fichiers untracked étrangers;
  ils seuls ne bloquent pas un push indépendant. Construire chaque candidat
  dans un `GIT_INDEX_FILE` isolé depuis `HEAD` avec le patch exact attribué,
  incluant les opérations binaires et les deux chemins d'un renommage. Garder
  les hooks de sécurité et d'intégrité actifs.
- Chaque nouveau commit exige une intention préalable vérifiable. Publier les
  commits conformes en attente avec `npm run publish:main`, qui synchronise
  `origin/main` et vérifie les intentions de tous les commits. Ne jamais pousser
  directement ni forcer l'historique; vérifier le SHA publié sur `origin/main`.

## Validation

Choisir le test le plus ciblé qui couvre le comportement, puis élargir si le
risque ou un résultat l'exige. Ne pas répéter une preuve compatible. Rapporter
les statuts réels et les limites sans transformer une preuve partielle en
succès global. Selon `AGENTS.md`, une validation complémentaire indisponible ou
non lancée ne retarde pas le commit ou le push; indiquer son statut, sa cause,
ce qui a été vérifié et la preuve restante à obtenir.
