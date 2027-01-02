# Fiche de référence — « Maintenir un site web » (Entretien)

## 1. Résumé express (pitch 30–40 secondes)

> « Pour moi, maintenir un site web ne se limite pas à corriger des bugs quand quelque chose casse : c’est s’assurer qu’il reste **fiable, sécurisé, rapide, documenté et facile à faire évoluer** dans le temps.
> Concrètement, ça passe par la **surveillance et la correction d’incidents** (logs, cause racine, tests de non-régression), la **maintenance sécurité et dépendances** (mises à jour régulières, alertes statiques et vulnérabilités), la **fiabilité de livraison** (CI/CD, revues de code, déploiements réversibles), les **petites évolutions produit/performance**, et la **documentation** pour que le projet reste reprenable par toute l’équipe. »

---

## 2. Les 4 types officiels de maintenance (ISO/IEC 14764)

| Type | Objectif | Exemples concrets |
|---|---|---|
| **Corrective** | Corriger un défaut observé | Bug UI, erreur 500 sur une route API, régression après mise en prod |
| **Préventive** | Éviter un futur incident | Mises à jour de sécurité, tests automatisés, réduction de dette, documentation |
| **Adaptative** | Rester compatible avec l’environnement | Nouvelle version de Node/Next.js/React, changement d’API tierce, navigateurs, RGPD |
| **Perfective** | Améliorer sans changer le besoin de base | Temps de chargement (LCP), accessibilité, SEO, lisibilité du code, coûts cloud |

---

## 3. Le 5e pilier : la documentation technique

Une maintenance saine laisse toujours le projet **plus documenté et plus prévisible** après une intervention qu’avant.

- **Runbooks** : comment déployer, faire un rollback, diagnostiquer une panne, appliquer une migration de base de données.
- **README & onboarding** : lancer le projet localement, variables d’environnement requises (`.env.example`), commandes essentielles.
- **ADR (Architecture Decision Records)** : pourquoi un choix technique a été fait et quelles alternatives ont été écartées.
- **Contrats API & schéma de données** : routes actives, rôles/droits, règles de sécurité, source de vérité.
- **Post-mortems courts** : après un incident sérieux, consigner l’impact, la cause racine, la correction et la garde ajoutée.

---

## 4. Outils & rituels du quotidien

- **Observabilité & erreurs** : Sentry, logs serveur/hébergeur (Vercel, etc.), alertes de disponibilité (uptime).
- **Sécurité & dépendances** : Dependabot, `npm audit`, analyse statique (CodeQL, SonarQube), gestion des secrets et des droits (Auth/RLS).
- **Livraison fiable (CI/CD)** : GitHub Actions (lint, typecheck, tests unitaires/intégration), revues de code, déploiements réversibles.
- **Données** : migrations SQL versionnées, sauvegardes testées, vérification d’intégrité.
- **Performance & coûts** : Core Web Vitals, taille du bundle, requêtes N+1, quotas cloud et optimisation des images.

---

## 5. Indicateurs (KPI) à connaître

- **Disponibilité / taux d’erreurs** : uptime, erreurs `5xx` / exceptions en production.
- **MTTR (Mean Time To Recovery)** : temps moyen entre la détection d’un incident et le retour à la normale.
- **Vulnérabilités critiques / hautes ouvertes** : suivi régulier, objectif proche de `0`.
- **Performance** : Core Web Vitals (`LCP`, `INP`, `CLS`), temps de réponse API.
- **Fiabilité des déploiements** : part de mises en production qui passent sans rollback ni hotfix.

---

## 6. Exemple concret (méthode STAR) — CleanMyMap

- **Situation** : Apparition d’alertes de sécurité (Dependabot et CodeQL) et d’échecs sur la chaîne CI/SonarQube.
- **Tâche** : Remettre la sécurité et les vérifications automatiques au vert sans régression sur le web ni le mobile.
- **Action** : Priorisation des vulnérabilités hautes (`ws`, `js-yaml`, `minimatch`, `glob`), durcissement d’une route API (échappement HTML complet + en-tête `Content-Security-Policy`), correction d’un échec de tests lié à la locale implicite Linux (`Intl.DateTimeFormat`), et découpage en petits lots isolés, testés et documentés.
- **Résultat** : Alertes prioritaires traitées, CI stabilisée, et distinction claire entre ce qui est codé, testé, publié et déployé.

---

## 7. Réaction en cas de panne en production (ordre réflexe)

1. **Évaluer l’impact** (utilisateurs touchés, criticité) et **communiquer** brièvement.
2. **Observer** : consulter les logs, alertes et le dernier déploiement / changement de config.
3. **Stabiliser d’abord** : rollback si la régression vient clairement de la dernière livraison.
4. **Corriger la cause racine** (pas un simple patch aveugle) et ajouter un **test de non-régression**.
5. **Documenter** brièvement (post-mortem / runbook) pour éviter que le problème ne se répète.

---

## 8. Questions pièges & réponses courtes

- **« Tu préfères faire de la maintenance ou créer des nouvelles features ? »**
  > « J’aime l’équilibre : la maintenance m’oblige à comprendre un système en profondeur, à améliorer sa qualité et à travailler sur de vrais usages en production. »
- **« Comment éviter de passer 100 % du temps sur des bugs ? »**
  > « En automatisant les garde-fous (CI, tests, alertes), en corrigeant la cause racine plutôt qu’en empilant des patchs, et en livrant de petits lots documentés. »
- **« Que fais-tu quand tu reprends un projet existant mal documenté ? »**
  > « J’observe d’abord comment il tourne (logs, CI, routes principales, schéma de données), je sécurise les points critiques, et je documente au fil de l’eau chaque zone que je touche. »

---

## 9. Question intelligente à retourner au recruteur

> « Aujourd’hui, sur ce poste, la maintenance penche plutôt vers du support/correctif au quotidien, de la mise à niveau technique (sécurité, performance, dette), ou un mix avec de nouvelles fonctionnalités ? »
