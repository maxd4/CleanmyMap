# Prompts post-fondations et V2

Exécuter dans l’ordre des dépendances du manifeste ; R5, R8 et la partie financement de R11 sont conditionnels.

## R0 : Réception des anciennes spécifications et preuves Personal AI

**Réception documentaire / preuves ciblées**

```text
Après EcoLogits E1-E3 et solveur V2 S1-S5, reçois `documentation/specs/empreinte-ia/CANDIDAT_RECONCILIATION_POST_V2/` selon son README_CODEX et PROCEDURE_CODEX. ChatGPT a réécrit les textes et l'ordre des lots. Intègre les remplacements aux chemins historiques, applique les corrections ciblées de RECONCILIATION_SOURCES sans perdre les connaissances ni les changements locaux, requalifie E4 si nécessaire. Applique RECEPTION_PERSONAL_AI_SQL : ancien SQL incompatible à écarter, jamais à exécuter ; préserver les exigences R1. Qualifie les preuves ciblées des lots 1/2 (RLS, écritures server-only, import atomique/concurrence et E2E authentifié), réutilise celles compatibles et corrige seulement les défauts démontrés. Régénère le manifeste réel, retire uniquement les candidats consommés. STOP CONDITION : manifeste actualisé, anciens prompts réconciliés, SQL obsolète écarté, preuves 1/2 qualifiées. Valide, commit et push sur main avec le publisher canonique.
```

## R1 : Suivi et budgets

**Macro-lot**

```text
Exécute le lot R1 dans `SPECIFICATIONS_PLAN/06_LOT_3_SUIVI_BUDGET.md` révisé. Complète uniquement historique privé, agrégats mensuels UTC dédupliqués, conflits, budgets tokens/monétaires indépendants et révisions scientifiques non destructives. Réutilise personal_ai_declarations et ses RPC server-only, pas l'ancien SQL. Maintiens NA et couverture, aucune conversion prix/tokens/énergie. Étends la persistance seulement si nécessaire ; vérifie API, SQL owner A/B, concurrence et E2E ciblés. Actualise les owners. STOP CONDITION : historique et budgets fiables, révisions traçables sans fuite ni double comptage. Valide, commit et push sur main.
```

## R2 : Clôture navigation et passage à l’action

**Micro-lot résiduel**

```text
Reçois les restes R2 des specs révisées 07 et 09. Vérifie les preuves S5 et n'ajoute que les liens, détails et CTA d'engagement volontaire manquants dans Reports, Méthodologie, Apprendre et Mon espace. Aucune route parallèle ni contrainte hydrique V1. Réutilise les Actions existantes, ne persiste pas d'objectif et ne crée pas de récompense. Vérifie parcours public/privé, accessibilité et liens réels. STOP CONDITION : passage à l'action et navigation couverts ; si déjà reçus, clôture sur preuves compatibles sans réimplémentation. Actualise docs, valide, commit et push sur main si changement.
```

## R3 : Entraînement et impacts non compensables

**Macro-lot pédagogique**

```text
Exécute R3 selon la spec 12 révisée et les sources 13/E4 reçues. Étends le catalogue existant par preuves d'entraînement qualifiées, comparaisons énergie/énergie compatibles, allocation et amortissement hypothétiques, fiches et contenu « Au-delà de l'empreinte environnementale mesurable » déjà rédigé. Ne recalcule pas l'empreinte individuelle, le défi ou les XP. Aucun ratio de tokens assimilé à pollution. Tests calculs et navigation, NA et confidentialité. STOP CONDITION : volet pédagogique sourcé et distinct, aucune addition au bilan personnel. Actualise docs, valide, commit et push sur main.
```

## R4 : Apprendre et quiz

**Macro-lot pédagogique**

```text
Exécute R4 selon la spec 10 révisée. Réutilise les contenus reçus R3/V2, les pages Apprendre et la banque de quiz existante. Ajoute les questions et liens réellement manquants, avec sources et explications, sans doublon ni nouveau moteur. Préserve les distinctions recyclage, risque hydrique, énergie d'entraînement, limites sociales et données inconnues. Tests banque, accessibilité et navigation. STOP CONDITION : connaissances révisables dans les surfaces canoniques, aucune fausse équivalence. Actualise docs, valide, commit et push sur main.
```

## R5 : Comparateur d’offres IA

**Macro-lot conditionnel**

```text
Reçois R5 selon la spec 21 et PASSATION_CODEX_LOT21 révisées. Intègre les quatre fichiers du candidat existant, sans réécrire leur moteur. Vérifie les preuves de même tâche réussie, qualité/raisonnement, mode commercial, coûts, région et énergie ; prix +15 %, Pareto et choix utilisateur. Branche le recalcul non destructif sur EcoLogits et V2, conserve l'objectif mégots indépendant. Sans offre réelle défendable, démontre uniquement le comparateur synthétique explicite, aucun point ni classement fournisseur inventé. Tests Vitest, intégration et navigateur ciblés, aucune écriture ni appel payant. STOP CONDITION : comparaison fiable ou limites explicites, recalcul V2 validé, candidats consommés retirés. Actualise docs, valide, commit et push sur main.
```

## R6 : Défi privé et parts personnelles

**Lot XL**

```text
Exécute seulement R6 de la spec 11 révisée. Réutilise les déclarations, V2 et la projection Actions des parts personnelles. Crée/complète uniquement le défi privé versionné et la preuve de révision effective durable nécessaire, sans GET mutatif ni copie des quantités. Mesure individuelle/quote-part estimée distinctes, conservation du reliquat, arrondi, correction, retrait présence, annulation et backfill qualifié. Aucun transfert, XP ou badge nouveau ; NON_GAMIFIED maintenu. Valide SQL/transaction/RLS A-B, concurrence, invariance des KPI et E2E. STOP CONDITION : défi privé et parts traçables, sans récompense ni compensation. Actualise docs, valide, commit et push sur main.
```

## R7 : Bénéfices terrain multidimensionnels

**Macro-lot**

```text
Exécute seulement R7 de la spec 18 révisée. Branche les observations Actions et parts R6 sur les vues distinctes empreinte IA, bénéfices terrain et engagement. Réutilise V2 pour les scénarios, jamais pour attester une filière réelle. Ajoute uniquement le contrat minimal d'attestation de filière manquant chez Actions si nécessaire, avec source/version/droits. Pas de bilan carbone total, eau sauvée, durée personnelle ou santé inventés ; catégories dangereuses = consignes. Tests filières, quantités, corrections, scope et non-addition, preuve SQL si mutation. STOP CONDITION : faits et hypothèses séparés, couverture et NA visibles. Actualise docs, valide, commit et push sur main.
```

## R8 : Récompenses quantitatives conditionnelles

**Lot conditionnel**

```text
Applique R8 de la spec 11 uniquement si la dérogation à NON_GAMIFIED est explicitement décidée et les preuves R6/R7 et anti-farming sont établies. Sinon conserve le PLAN sans activation ni code dormant et poursuis les lots indépendants. Si ouvert, utilise uniquement GAMIFICATION_REGISTRY et le ledger existant pour les huit paliers personnels bornés et réconciliables ; aucune XP par quantité brute/IA, aucun badge « tokens compensés ». Vérifie corrections, retraits, idempotence, paliers, invariance des autres progressions et sécurité. STOP CONDITION : dérogation prouvée et validée ou PLAN conditionnel conservé. Actualise docs, valide, commit et push sur main pour les changements conformes.
```

## R9 : Attestations et partage

**Macro-lot**

```text
Exécute R9 selon la spec 14 révisée, après R6/R7, indépendamment de R8. Étends la preuve d'engagement et l'attestation existantes avec les révisions personnelles, partage minimal choisi, droits, expiration/révocation et PDF distinct de la signature officielle. Réutilise Reports privé uniquement si compatible, sans ouvrir les partages publics. Aucun token, coût IA ou donnée de tiers ; partage ≠ transfert. Tests A/B, PDF, scope, révocation pendant livraison, corrections et SQL si persistance. STOP CONDITION : preuve partageable et accès maîtrisé sans fuite ni attribution implicite. Actualise docs, valide, commit et push sur main.
```

## R10 : Affectation structure et RSE

**Lot XL**

```text
Exécute R10 selon la spec 15 révisée. Réutilise Organizations, mandats, sites, campagnes et bilans RSE CURRENT ; ne recrée aucune fondation entreprise. Ajoute seulement l'affectation personnelle à bénéficiaire effectif unique, atomique et révisable, et sa projection autorisée. Sépare mobilisation, attribution et total physique Actions/coorganisation, aucun accès aux usages IA. Préserve KPI, parts, progression et scopes ; tests de transfert concurrent, corrections, A/B multi-structure, rôle/site/révocation et PostgreSQL ciblé. STOP CONDITION : attribution unique traçable, chiffres RSE distincts sans double comptage. Actualise docs, valide, commit et push sur main.
```

## R11 : Rapports professionnels et financement

**Lot XL conditionnel pour financement**

```text
Exécute R11 selon les specs 16 et 18B révisées. Réutilise Reports, snapshots privés, PDF/CSV, historique et scopes Organizations existants. Complète les rubriques d'attribution et de bénéfices multidimensionnels prouvés ; ne recrée pas le renderer ni n'ouvre les routes publiques. Le dossier financement n'est ouvert que si pilote et cadre qualifiés ; sinon conserver PLAN dans owner durable. Aucun claim de neutralité, conformité légale ou éligibilité fiscale. Tests réconciliation, PDF, révocation pendant livraison, confidentialité, multi-structure et preuve SQL/E2E pertinente. Absorbe les connaissances durables restantes et retire les candidats consommés. STOP CONDITION : rapports traçables, financement qualifié ou PLAN explicite, aucun doublon. Actualise docs, valide, commit et push sur main ; vérifie SHA publié.
```
