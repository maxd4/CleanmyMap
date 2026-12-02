# Déploiement Vercel depuis un SHA publié

## Contrat

Le projet Vercel `web` (`apps/web`, Next.js, Node 24) est relié au dépôt
`maxd4/CleanmyMap`. Les déploiements Git automatiques restent désactivés dans
`apps/web/vercel.json` : publier sur `main` ne déploie pas Production. La
production est créée à la demande par le déploiement Git natif Vercel depuis un
SHA exact. Vercel récupère les sources et effectue l'unique build de production.

Ne pas lancer `checks:deploy`, `release:check --profile=deploy`, un candidat
dynamique, `npm ci`, un build Next local ou une campagne locale pour préparer ce
déploiement. Ces anciennes étapes ne sont plus des prérequis. Les preuves CI
liées au SHA publié sont réutilisées; les contrôles de sécurité restent ceux de
la CI et des protections Git. Ne pas lancer FULL.

## Prérequis ciblés

1. Récupérer le SHA final de `origin/main` et vérifier qu'il correspond au lot
   publié demandé.
2. Vérifier les contrôles CI requis pour ce SHA dans GitHub. Relancer seulement
   un contrôle absent ou en échec pertinent; ne pas rejouer une preuve verte.
3. Comparer les changements DB entre la Production active vérifiée et ce SHA.
   Exécuter le runbook Supabase uniquement si le déploiement dépend d'une
   évolution DB. Un déploiement Web seul n'applique aucune migration.
4. Relire le projet et les domaines dans Vercel : projet `web`, dépôt
   `maxd4/CleanmyMap`, racine `apps/web`, cible Production et déploiement Git
   automatique toujours désactivé.

## Créer le déploiement

Utiliser l'API Vercel officielle `POST /v13/deployments` ou l'outil Vercel
`create_deployment`, avec le dépôt Git connecté. Le corps minimal est :

```json
{
  "name": "web",
  "project": "web",
  "target": "production",
  "gitSource": {
    "type": "github",
    "org": "maxd4",
    "repo": "CleanmyMap",
    "ref": "main",
    "sha": "<sha-publie-exact>"
  }
}
```

Passer l'identifiant ou le slug de l'équipe Vercel `maxdperso` selon le client
API. Garder les réglages du projet existants, notamment `rootDirectory` et les
variables d'environnement Production; ne pas envoyer de fichiers locaux ni
remplacer les réglages du projet dans la requête. Le SHA doit être exactement
celui demandé et publié. Aucun déploiement n'est créé automatiquement par un
push.

## Vérifier et protéger Production

Suivre le déploiement retourné jusqu'à `READY`. Vérifier dans l'API Vercel :

- le projet et son identifiant correspondent à `web`;
- `target` vaut `production` et la racine reste `apps/web`;
- `gitSource` indique `maxd4/CleanmyMap`, `main` et le SHA demandé;
- les alias Production attendus incluent `cleanmymap.fr` et
  `www.cleanmymap.fr`.

Puis vérifier `https://cleanmymap.fr/api/health`,
`https://cleanmymap.fr/api/uptime` et le parcours public affecté par le lot.
Pour une modification d'authentification, vérifier aussi le chargement du
Frontend API Clerk et le rendu des parcours ciblés.

Si le déploiement ou le smoke échoue, remettre l'alias Production sur le
dernier deployment `READY` précédemment vérifié au moyen du rollback Vercel,
puis contrôler à nouveau l'alias et les endpoints. Garder l'identifiant des
deux deployments et les résultats du smoke dans le compte rendu du lot. Ne pas
attribuer au deployment un SHA différent de son `gitSource`.

## Source de vérité

Ce document est l'unique procédure de déploiement. `apps/web/vercel.json` reste
le contrôle versionné contre les déploiements automatiques; la configuration
distante Vercel est relue au moment de chaque déploiement, car le fichier seul
ne prouve pas l'état effectif du projet.
