---
name: cleanmymap-documentation
description: "Use to update CleanMyMap canonical contracts, route guides, operational docs, or documentation governance without duplicating owners."
category: repository
risk: medium
source: local
tags: "[documentation]"
---

# Documentation canonique et fiches de pages

## Déclenchement

Activer quand un changement modifie durablement un contrat, une page, un comportement, une décision, la documentation ou un ADR.

## Sources

`documentation/AGENTS.md`, `documentation/README.md`, `documentation/development/DOCUMENTATION_POLICY.md`, `documentation/pages_site/README.md` et `INDEX.md`, puis le document propriétaire du domaine.

## Méthode

1. Localiser l'**owner canonique** et le statut `CURRENT`, `PLAN`, `AUDIT`, `HISTORY`, `LEGACY`, `SNAPSHOT`, `ADR` ou `GENERATED`. Un audit daté ne définit pas le runtime actuel ; ne pas modifier un statut sans preuve ni déduire un état de production d'une migration SQL, d'un fichier de configuration ou d'un test local.
2. Avant d'ajouter un document, rechercher une source appropriée ; maintenir une source canonique par contrat en liant les autres documents au lieu de recopier. Ne pas supprimer un document uniquement pour sa taille, son ancienneté ou l'absence de consommateur technique ; préserver décisions historiques, preuves, spécifications `PLAN` et contrats de compatibilité.
3. Décrire les conséquences durables : contrat, comportement, décision, limite, provenance, unités et hypothèses. Ne pas maintenir manuellement un inventaire entièrement dérivable du code.
4. Pour changement de page, mettre à jour seulement la fiche route-first `CURRENT` concernée. Structure et assets de `documentation/pages_site/routes/` restent protégés : pas de renommage, déplacement, nettoyage global ni régénération de captures hors autorisation explicite.
5. Si une fiche protégée devient fausse et ne peut être éditée selon le périmètre, signaler `DOCUMENTATION_DRIFT` avec chemin et contradiction.
6. Vérifier liens, statuts, références après tout déplacement et checks documentaires ciblés sans lancer une réorganisation cosmétique.

## Sortie

Diff limité, sources modifiées, références mises à jour et preuve des checks exécutés. Les documents fournis par l'utilisateur restent les candidats autoritatifs de leur chemin pour le lot.
