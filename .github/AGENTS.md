# Gouvernance locale — `.github`

Héritage : gouvernance racine → ce périmètre GitHub. Ces règles concernent les
workflows, Dependabot et les autres contrôles versionnés sous `.github/`.

## Workflows et sécurité

- conserver des permissions GitHub Actions minimales, au niveau le plus étroit
  compatible avec l'étape concernée ;
- ne pas supprimer ni affaiblir un check de sécurité ou de gouvernance sans
  justification explicite et vérifiable ;
- conserver CodeQL, les checks CI et les règles de protection attendues ;
- maintenir une `concurrency` cohérente avec le workflow et un
  `cancel-in-progress` adapté à sa nature ;
- pour le workflow `ci`, garder le groupe `FULL` distinct de `DEVELOPMENT` ;
  annuler les exécutions ordinaires obsolètes et laisser finir `FULL`. Les
  campagnes SQL, migrations et opérations sensibles gardent leur propre
  concurrence non annulable ;
- conserver le cache npm basé sur le lockfile canonique `package-lock.json`.
- garder les contrats portables Node dans le workflow dédié
  `script-portability.yml`, avec des chemins ciblés et les runners Windows,
  Linux et macOS ; ils ne doivent pas dépendre du planificateur E2E.

Les workflows actuels appliquent notamment des permissions globales vides,
puis accordent les droits nécessaires au niveau du job. Toute évolution doit
préserver cette réduction de privilèges.

## Dependabot et secrets

- limiter Dependabot au bruit utile sans masquer les mises à jour de sécurité ;
- ne jamais ajouter d'ignore global ou de règle qui dissimule une security
  update sans justification explicite ;
- ne jamais mettre de secret, token ou valeur d'environnement réelle dans un
  workflow, une configuration YAML ou une documentation.

## Protocole des chantiers GitHub

Pour tout chantier portant sur l'hygiène GitHub, suivre cet ordre et s'arrêter
dès que les invariants demandés sont prouvés :

```text
REMOTE_BASELINE
→ PR/branches
→ ruleset/protection
→ Dependabot
→ CodeQL
→ Secret Scanning
→ corrections locales nécessaires
→ validation finale
→ relecture distante
```

Règles d'efficacité :

- lire l'état GitHub distant avant une exploration large du checkout ;
- privilégier l'état courant aux anciens commits pour l'hygiène GitHub actuelle ;
- remonter dans l'historique uniquement pour établir une cause ou une régression ;
- fermer une PR ou supprimer une branche uniquement avec l'autorisation explicite
  de l'utilisateur ;
- ne jamais dismiss une alerte sécurité pour obtenir zéro alerte : corriger la
  cause, sauf faux positif démontré et explicitement traité ;
- après une correction CodeQL, vérifier le run GitHub du SHA exact concerné ;
- utiliser des validations ciblées pendant l'itération ;
- exécuter le full/pre-push une seule fois sur le candidat final, sauf
  modification ultérieure invalidant la preuve.

Classes de chantier :

| Classe | Périmètre |
| --- | --- |
| `REMOTE_HYGIENE` | PR, branches, rulesets, protection et réglages GitHub courants |
| `DEPENDABOT_VERSION_UPDATE` | Mise à jour de version non liée à une alerte de sécurité |
| `DEPENDABOT_SECURITY_UPDATE` | Mise à jour ou correction demandée par Dependabot security |
| `CODEQL_FINDING` | Alerte CodeQL et preuve du run sur le SHA corrigé |
| `SECRET_SCANNING_FINDING` | Secret Scanning ou Push Protection, sans secret dans le dépôt |
| `CI_FAILURE` | Échec d'un workflow à classer par comparaison avec un run antérieur |
| `HOST_ENVIRONMENT` | Outil, runner, permission ou environnement local indisponible |

## Validation obligatoire

Tout changement sous `.github/` doit passer :

```bash
npm run check:github-actions
```

Ajouter les checks documentaires ou de sécurité directement concernés. Ne pas
valider un workflow uniquement par lecture si le garde-fou local est
disponible.

Les jobs `push` et `pull_request` restent en mode `DEVELOPMENT` avec des gates
filtrés par scope. Les tests comportementaux Web groupent sécurité et
régressions avec déduplication des fichiers. Pendant la suspension V8, le job
`web-coverage` est ignoré ; `web-tests` garde les tests comportementaux ciblés.
Quand l'enforcement V8 est actif, la comparaison dédiée reste disponible.
L'audit des dépendances se déclenche sur les manifests et fichiers de contrôle
pertinents ou sur son calendrier hebdomadaire ; ses tests de contrôleur ne
tournent que si le contrôleur ou son test change. Les contrôles documentaires
Node n'installent pas les dépendances ; le parseur YAML est installé seulement
pour les changements de workflow GitHub ou en `FULL`.
Les audits complémentaires d'hygiène dépôt et de gouvernance s'exécutent dans
la CI; leur résultat ne retarde pas le commit ou le push local d'un lot conforme.
L'exception canonique est
`mobile-validation`, qui conserve sécurité, typecheck, tests et lint mobiles,
mais n'exécute sa mesure de couverture que si le diff mobile est pertinent ou
si `validation_mode=FULL`. Les rapports Node et Python restent des jobs
distincts, déclenchés par leurs périmètres respectifs. Une exécution
`workflow_dispatch` avec `validation_mode=FULL` peut en plus demander les
suites Web complètes, comparaison globale et ratchets associés ; une preuve
ciblée ne vaut jamais preuve globale. Un contrôle non exécuté doit
rester explicitement `SKIPPED_BY_POLICY` ou `NOT_RUN`.

`workflow_dispatch` avec `validation_mode=MOBILE` sélectionne la lane
`mobile-validation` dédiée sur le SHA dispatché. Elle exécute sécurité,
typecheck, Vitest et lint Mobile ; la mesure V8 suit toujours la suspension
canonique et ne déclenche ni les jobs FULL ni une campagne Web globale.
Les sélecteurs `DEVELOPMENT` restent transitoires par dépendances et criticité
avec fallback conservateur. La lane SQL réutilise un artefact uniquement pour
le même SHA après validation de son run GitHub, de tous les stages, de l'arbre
complet des migrations et des cibles exactes; sinon elle rejoue normalement.
Cette réutilisation ne s'applique pas à `FULL`/`RELEASE` ni aux campagnes
planifiées. La restauration du cache et l'installation Node à cache froid,
ainsi que l'audit syntaxique, restent obligatoires même si le replay est réutilisé.
Appliquer les objectifs de durée de R09 dans `AGENTS.md` sans
modifier leurs obligations.
Le binaire `apps/mobile/vendor/image-size/bin/image-size.js` est suivi en mode
exécutable `100755`, conformément à sa déclaration npm `bin` et à son shebang.
`npm ci` conserve ainsi l'identité exacte du candidat sans mutation de mode.

CodeQL ignore les commits purement Markdown/documentation. La matrice de
portabilité Windows/Linux/macOS dépend des changements sous `scripts/` ; les
campagnes SQL, migrations et restauration conservent leur concurrence non
annulable. Le planificateur publie également `web_only` et `mobile_only`. Un diff limité
à `apps/mobile/` déclenche la lane mobile et évite la lane Web applicative ; un
diff limité à `apps/web/` fait l'inverse. Les changements de workflow,
manifestes, scripts de checks, contrats ou dépendances restent des changements
transversaux et conservent les lanes nécessaires. Cette optimisation ne change
ni les seuils, ni les ratchets, ni les producteurs Vitest indépendants.
