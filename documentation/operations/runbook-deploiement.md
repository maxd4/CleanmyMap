# Déploiement Web Vercel depuis un candidat publié

## Contrat

Le projet Vercel `web` (`apps/web`, Next.js, Node 24) est relié au dépôt
`maxd4/CleanmyMap`. Les déploiements Git automatiques restent désactivés dans
`apps/web/vercel.json`. Une publication Git ne déploie pas Production. Chaque
release utilise le SHA exact déjà publié sur `main`, puis une candidate
Vercel inspectée et testée avant promotion.

Le profil `DEPLOY` est indépendant de `FULL`. Il vérifie le scope Web du SHA
publié, les chemins, les secrets, le build Web, le préflight Vercel, les tests
comportementaux associés et les contrôles de migration nécessaires. Il ne lance
pas Mobile, Python, couverture globale, matrice Playwright exhaustive ni audits
architecturaux sans lien démontré. Un checkout canonique dirty est acceptable
uniquement si le candidat est matérialisé depuis son SHA Git immuable.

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

## Contrôler, promouvoir et confirmer la Production

Matérialiser le SHA publié avec le runner candidat dynamique et exécuter le
profil DEPLOY sur ce snapshot pour le build, le préflight Vercel, les contrôles
de sécurité, les tests ciblés et les migrations nécessaires. Créer d'abord une
candidate Preview depuis le SHA publié. Inspecter le SHA et le dépôt, puis
exécuter le smoke Preview avec un accès Vercel authentifié. Les déploiements
Preview protégés par SSO ne doivent pas être testés par un fetch anonyme.

Promouvoir seulement après ces contrôles. Vercel rebâtit une Preview promue avec
les variables d'environnement Production. Attendre le nouveau deployment
Production `READY`, puis vérifier sa provenance Git exacte avant de continuer.
Exécuter enfin DEPLOY sur le même snapshot et l'URL publique Production pour
attester le smoke final :

```powershell
node scripts/ci/run-dynamic-candidate-check.mjs `
  --ref=<sha-publie> --command=node --dependency-mode=isolated -- `
  scripts/ci/run_validation_mode.mjs --mode=DEPLOY `
  --candidate-scope=DYNAMIC_CANDIDATE `
  --deployment-id=<id-production-verifie> `
  --deployment-url=https://cleanmymap.fr
```

Le smoke accepte une URL HTTPS Preview `.vercel.app` ou le domaine public
Production; il échoue si l'URL manque ou est invalide. Le gate de release
exige les contrôles DEPLOY prévus et le smoke réussi. Vérifier aussi que
`cleanmymap.fr` et `www.cleanmymap.fr` pointent vers le deployment Production
final, puis contrôler `https://cleanmymap.fr/api/health`,
`https://cleanmymap.fr/api/uptime` et le parcours public touché par les
changements. Pour les évolutions d'authentification, contrôler également les
parcours Clerk concernés.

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
