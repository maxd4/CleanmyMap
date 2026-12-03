---
name: cleanmymap-repo
description: "Socle de contribution au dépôt CleanMyMap : découverte ciblée, développement produit, validation proportionnée et protection du Git partagé."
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
- Préserver les fichiers dirty étrangers et leur staging; ils seuls ne bloquent
  pas un push indépendant. Garder les hooks de sécurité et d'intégrité actifs.
- L'attribution du lot est automatique : les fichiers créés, modifiés ou
  supprimés par l'agent lui appartiennent. Un fichier dirty préexistant non
  touché reste étranger; s'il est modifié, préserver ses changements et valider
  son contenu résultant complet. Git fournit la provenance des commits; aucune
  déclaration d'owner ou confirmation n'est requise. Publier les commits locaux
  en attente et synchroniser `origin/main` dès que possible.

## Validation

Choisir le test le plus ciblé qui couvre le comportement, puis élargir si le
risque ou un résultat l'exige. Ne pas répéter une preuve compatible. Rapporter
les statuts réels et les limites sans transformer une preuve partielle en
succès global. Selon `AGENTS.md`, une validation complémentaire indisponible ou
non lancée ne retarde pas le commit ou le push; indiquer son statut, sa cause,
ce qui a été vérifié et la preuve restante à obtenir.
