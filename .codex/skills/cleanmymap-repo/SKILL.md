---
name: cleanmymap-repo
description: "Socle de travail pour toute tâche visant le dépôt CleanMyMap. Active la lecture du main réel, des AGENTS scoped, des contrats concernés et des validations proportionnées, sans recopier la gouvernance du dépôt."
category: repository
risk: safe
source: local
tags: "[cleanmymap, repository, governance, scope, validation]"
---

# CleanMyMap — socle dépôt

## But

Orienter toute tâche CleanMyMap vers les **sources canoniques actuelles** sans transformer ce skill en seconde gouvernance.

## Utiliser quand

- une tâche touche le code, les tests, la documentation, les données ou l'infrastructure CleanMyMap ;
- une modification doit être intégrée, validée ou publiée ;
- plusieurs sources historiques ou anciennes conversations pourraient entrer en conflit.

## Sources canoniques à lire d'abord

1. état réel de `main` et du checkout ;
2. `AGENTS.md` racine ;
3. `AGENTS.md` scoped le plus proche des fichiers concernés ;
4. documentation canonique du domaine ;
5. code, callers, consommateurs et tests directement concernés.

Une ancienne conversation, un ancien SHA, un audit passé, QMD ou un snapshot ne remplace jamais l'état courant du dépôt.

## Règles de travail

- `AGENTS.md` racine est l'unique owner des règles universelles (R01–R12) ; ce
  skill et les instructions scoped ne les redéfinissent pas.

- Travailler en `MAIN-ONLY / MULTI-WRITER COORDONNÉ` selon la gouvernance
  actuelle : plusieurs writers peuvent agir sur des fichiers distincts, tandis
  que les fichiers partagés, l’index et les références Git sont réconciliés
  explicitement.
- Préserver tout changement local ou fichier utilisateur préexistant ; ne jamais le restaurer ou l'écraser par commodité.
- Stager uniquement le candidat du lot ; ne jamais utiliser `git add -A`, `reset`, `clean`, `stash` ou `force-push` pour masquer un conflit.
- Pour tout lot, exécuter les contrôles rapides et validations longues obligatoires sur un candidat immuable issu d'un index isolé avant commit. Après réussite, commiter exactement ce candidat et le pousser immédiatement ; seules les modifications touchées par un défaut obligatoire démontré et non résolu restent dirty. Un worktree sale, une absence V8, une divergence globale ou une attribution historique inconnue ne bloque pas un lot indépendant conforme.
- Traiter une **responsabilité cohérente** : ne pas créer de micro-lots par finding ou fichier quand les conséquences appartiennent au même contrat.
- Avant une nouvelle abstraction, table, helper, service, source de données ou document, rechercher l'owner existant et préférer la convergence.
- Les symboles sont privés par défaut ; un export, barrel ou alias doit correspondre à un consommateur ou contrat réel.
- La taille seule ne justifie jamais une modularisation.
- Une preuve ne justifie que ce qu'elle mesure : code présent ≠ test exécuté ≠ état distant ≠ preuve de production.

## Routage vers les skills spécialisés

N'activer un skill spécialisé que si son domaine est réellement concerné : sécurité, Supabase, UI/browser, formulaires, accessibilité, SEO, i18n, audits qualité, Next.js, React performance, TypeScript, diagnostic, TDD ou revue.

Éviter d'empiler plusieurs skills génériques qui donnent la même méthode de travail.

## Validation

Utiliser les commandes canoniques actuelles définies dans `scripts/AGENTS.md` et `documentation/development/TESTING.md`. Avant une clôture partielle, inventorier le dirty state, démontrer les dépendances des modifications conservées et publier tous les sous-ensembles indépendants conformes ; aucun compte rendu final ne laisse de changement conforme sans commit/push tenté et justification factuelle.
Pour les corrections reproductibles et évolutions critiques couvertes par
`TESTING.md`, définir les attentes métier avant le code et appliquer le cycle
test-first qui y est décrit ; cette source reste l'unique owner de la méthode.

Par défaut :

```text
validation ciblée utile
→ checks:fast si le blast radius le justifie
→ checks:full uniquement avant un déploiement Vercel ou dans un prompt dédié
```

Ne pas relancer une preuve déjà suffisante sur le même candidat sans raison.

## Clôture

Ne jamais annoncer un test, build, migration, push ou état distant comme validé sans preuve observée. Après publication, vérifier la convergence lorsque la gouvernance du lot le demande.
