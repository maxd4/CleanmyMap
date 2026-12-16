# Déploiement Web Vercel depuis un candidat publié

## Contrat

Le projet Vercel `web` (`apps/web`, Next.js, Node 24) est relié au dépôt
`maxd4/CleanmyMap`. Les déploiements Git automatiques restent désactivés dans
`apps/web/vercel.json`. Une publication Git ne déploie pas Production. Chaque
release utilise le SHA exact déjà publié sur `main`, puis une candidate
Vercel inspectée et testée avant promotion.

La réception utilise les preuves CI compatibles du SHA publié, les contrôles
de sécurité obligatoires et le build natif Vercel. Le profil local `DEPLOY`
n’est pas un prérequis. Ne pas matérialiser de candidat local ni réinstaller de
dépendances pour cette réception. Les protections du budget d’artefacts restent
applicables aux campagnes locales qui les utilisent.

## Publier le candidat

1. Publier les corrections par `npm run publish:main` et noter le SHA retourné.
2. Vérifier que `git ls-remote origin refs/heads/main` retourne exactement ce
   SHA. Le candidat doit être publié et correspondre à la pointe de `main`.
3. Créer une candidate Vercel depuis ce SHA, avec le dépôt Git connecté. Le
   projet doit être `web`, dépôt `maxd4/CleanmyMap`, racine `apps/web`, et
   runtime Node 24. Vérifier l'environnement Vercel et la compatibilité des
   migrations avant de continuer. Le déploiement Web n'applique aucune
   migration Supabase.
4. Attendre `READY`. Inspecter dans Vercel l'identifiant du projet, le dépôt,
   la branche `main`, le SHA exact, le commit source et le résultat du build.
   Ne pas attribuer une provenance à un ancien déploiement dont le SHA n'est
   pas attesté.

Au début de la release, noter `SESSION_START_SHA` et figer
`RELEASE_CANDIDATE_SHA` au commit publié et autorisé. Relire la pointe distante
avant la Preview et avant la promotion; ne jamais substituer automatiquement
une pointe `main` plus récente. Si `main` a avancé et que le candidat n'est plus
la pointe attendue par ce runbook, classer `RELEASE_CANDIDATE_STALE`, arrêter la
release et rapporter les deux SHA ainsi que la vérification de compatibilité
manquante. Une release distincte nécessite son propre périmètre et une
autorisation explicite. Ne pas répéter build, candidate Vercel ou promotion
uniquement en réaction à l'avance distante. Les budgets d'essais du lot
s'appliquent jusqu'à la clôture, y compris si une commande est relancée.

## Contrôler, promouvoir et confirmer la Production

Vérifier les preuves CI applicables au SHA et compléter uniquement les contrôles
obligatoires manquants. Pour une évolution de schéma, vérifier les preuves,
la sauvegarde et la compatibilité Web exigées par le workflow Supabase protégé.
Créer une Preview native depuis le dépôt Git connecté. Inspecter le SHA et
le dépôt, puis exécuter le smoke Preview avec un accès Vercel authentifié.
Les Preview protégées par SSO ne doivent pas être testées par un fetch anonyme.

Promouvoir après ces contrôles et l’autorisation du propriétaire. Attendre
Production `READY`, vérifier sa provenance Git exacte et les alias
`cleanmymap.fr` et `www.cleanmymap.fr`. Contrôler
`https://cleanmymap.fr/api/health`, `https://cleanmymap.fr/api/uptime` et
le parcours concerné. Consigner les identifiants Vercel et le SHA attesté.
Le workflow Supabase protégé assure les migrations. Vérifier `ALIGNED` et
zéro migration en attente. Conserver un rollback compatible avec le schéma
effectivement appliqué.

Le compte rendu de release sépare `SESSION_START_SHA`,
`RELEASE_CANDIDATE_SHA`, SHA vérifié par Vercel, SHA réellement déployé,
`origin/main` observé à la clôture, les preuves CI/compatibilité et tout
blocage. Une pointe Git plus récente ne devient jamais le SHA déployé sans
nouvelle autorisation.

Si le smoke ou les vérifications post-promotion échouent, restaurer le dernier
deployment `READY` précédemment vérifié via le rollback Vercel. Contrôler à
nouveau les alias et endpoints après rollback. Conserver les identifiants du
deployment précédent et du candidat, le SHA Git attesté, le résultat des
contrôles et la décision de rollback dans le compte rendu.

## Première référence lorsque Production n'a pas de SHA attesté

Le contrôle DEPLOY vérifie l'identité du projet `web`, du dépôt, de la racine,
de l'alias `cleanmymap.fr` et du deployment Production `READY`. Si cette
ancienne Production n'a pas de preuve SHA fiable, DEPLOY ne lui invente pas de
provenance et ne l'utilise pas comme base de diff. Il valide l'inventaire Web
du candidat publié, puis établit la nouvelle référence à partir de ce candidat
Git et du deployment vérifié. Les déploiements suivants comparent le SHA publié
au dernier SHA de release attesté.

## Source de vérité

Ce document est l'unique procédure de déploiement. `apps/web/vercel.json`
contrôle la configuration versionnée; la configuration effective Vercel et la
provenance Git du deployment sont relues à chaque release. Le push et le statut
`READY` ne prouvent pas à eux seuls que les domaines Production servent le bon
SHA.
