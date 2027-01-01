# CSP — contrat `CURRENT` en Report-Only

## Responsabilité

La source canonique de la policy est
[`apps/web/src/lib/security/csp.ts`](../../apps/web/src/lib/security/csp.ts).
`apps/web/next.config.ts` l'attache au mécanisme de headers existant sous le
nom `Content-Security-Policy-Report-Only`.

Ce lot n'active pas `Content-Security-Policy` en enforcement. Il n'introduit
ni nonce par requête, ni lecture de requête dans le layout, ni `force-dynamic`.
La policy reste donc calculée au build/configuration et ne dégrade pas le
cache par construction.

## Collecte réelle des violations

La policy contient aussi `report-uri` lorsque
`NEXT_PUBLIC_SENTRY_DSN` contient un DSN public valide. L'endpoint est dérivé
des composants publics du DSN vers le endpoint CSP-report officiel de Sentry,
de la forme `/api/<project>/csp-report/?sentry_key=<public-key>` ([référence
API Sentry](https://docs.sentry.io/api/organizations/list-an-organizations-client-keys/)).
Le navigateur envoie donc directement les rapports à Sentry ; aucun endpoint
CleanMyMap public n'est créé.

La dérivation refuse un DSN qui contient un mot de passe. Aucun `SENTRY_DSN`,
`SENTRY_AUTH_TOKEN`, secret Sentry ou token privé n'est lu pour cette collecte.
Le DSN public existant reste l'unique configuration nécessaire. Aucun
`report-sample` n'est ajouté.

## Contract actuel

La policy contient au minimum `default-src`, `script-src`, `style-src`,
`connect-src`, `img-src`, `font-src`, `frame-src`, `object-src 'none'`,
`base-uri 'self'`, `frame-ancestors 'none'` et `form-action 'self'`.
Les sources générales `https:`, `http:`, `wss:` et `*` sont interdites.

`script-src` n'autorise plus `'unsafe-inline'` : les deux initialiseurs inline
nécessaires au premier rendu (`display-mode` et `capture-mode`) sont autorisés
par des hashes SHA-256 calculés au build depuis les chaînes exactes exportées
par `apps/web/src/lib/ui/initializer-scripts.ts`. Les composants et la policy
importent la même source; les tests comparent les hashes aux octets rendus.
`style-src` conserve `'unsafe-inline'` à ce stade.

Le header reste `Content-Security-Policy-Report-Only`. Le passage en enforcement
est `BLOCKED` tant que les rapports Sentry couvrant au moins 14 jours
calendaires en Production et la revue des parcours principaux ne sont pas
accessibles et attestés. La réduction des tolérances de scripts ne remplace pas
cette condition d'observation.

## Origines justifiées par le runtime

L'inventaire a été réalisé à partir du code d'appel et des versions installées,
pas à partir d'une allowlist générique :

- Clerk : hôte du domaine/clé publishable configuré, proxy absolu éventuel,
  domaines de tenant Clerk et les origines de protection, télémetrie,
  Cloudflare et Stripe déclarées par `@clerk/nextjs` ;
- Supabase : `NEXT_PUBLIC_SUPABASE_URL`, avec l'origine `wss` correspondante
  pour Realtime et la même origine pour les images Storage ;
- Sentry : origine extraite de `NEXT_PUBLIC_SENTRY_DSN` ;
- PostHog : `NEXT_PUBLIC_POSTHOG_HOST` ou la région EU/US du contrat existant,
  plus l'hôte d'assets régional utilisé par `posthog-js` dans `connect-src` et
  `script-src`. Cet hôte n'est ajouté à `script-src` que pour l'API PostHog
  régionale officielle correspondante ; une API personnalisée n'ouvre pas les
  hôtes d'assets EU/US ;
- Vercel Analytics et Speed Insights : `https://va.vercel-scripts.com` pour
  les scripts ; leurs endpoints `/_vercel/...` restent same-origin ;
- Stripe : `js.stripe.com`/origines Stripe nécessaires aux composants Clerk,
  tandis que le checkout de financement est une redirection vers l'URL
  hébergée renvoyée par le serveur et ne constitue ni un formulaire externe ni
  un iframe dans l'application actuelle ;
- APIs consommées par le navigateur : GitHub, Open-Meteo, `geo.api.gouv.fr`,
  Photon, Nominatim pour les flux historiques hors autocomplétion, et routage
  OpenStreetMap ;
- images et cartes : hôtes configurés dans `next.config.ts`, images de contenu
  explicitement utilisées et tuiles OpenStreetMap/CARTO. Le rendu MapLibre de l'Annuaire consomme les mêmes tuiles CARTO par fetch ; leur hôte est aussi autorisé dans connect-src, sans ouverture générale de la policy.

Les URLs externes saisies ou persistées par les utilisateurs ne sont pas
ajoutées dynamiquement à la policy. Elles restent soumises à la validation et
aux contrats d'affichage de leur surface.

## Maintenance et limites de preuve

Toute nouvelle requête navigateur vers une origine externe doit d'abord être
ajoutée dans l'owner `csp.ts`, avec un test ciblé et une justification dans ce
document. Les tests prouvent la forme de la policy et ses dérivations
build-time ; ils ne prouvent pas à eux seuls l'absence de violation dans tous
les navigateurs ou toutes les configurations Vercel.

### Qualification des rapports Sentry

Pour examiner des violations, rechercher les issues CSP récentes du projet Web
et lire un événement représentatif de chaque groupe. Comparer sa disposition,
la directive effective, l'URI bloquée, l'URL de document, le navigateur,
l'environnement et la release à la policy réellement servie et au code de la
release concernée. Les compteurs de la recherche sont bornés par sa fenêtre ;
ils ne doivent pas être présentés comme des totaux historiques.

Une disposition `report` confirme un rapport sous la policy Report-Only, pas un
blocage du navigateur. Une source same-origin déjà couverte par `'self'`, un
script d'extension ou une source tierce non appelée par l'application ne
justifie pas à elle seule une ouverture CSP. En cas d'écart confirmé dans un
parcours voulu, ajouter l'origine exacte à son owner, écrire un test de policy
et documenter le consommateur. Ne pas ajouter `'unsafe-inline'`, `'unsafe-eval'`,
un wildcard ou une famille d'hôtes pour faire disparaître un groupe Sentry.

Cette qualification a confirmé que `posthog-js` peut charger son script de
surveys depuis l'hôte d'assets de sa région après consentement analytics.
L'origine était déjà présente dans `connect-src` mais absente de `script-src`;
le contrat et le test ciblé couvrent désormais les deux régions officielles.

## EXIT CONDITION — sortie du Report-Only

Le header ne doit pas être remplacé par `Content-Security-Policy` en dehors
d'un lot séparé. L'enforcement ne pourra être proposé qu'après les conditions
conjointes suivantes :

1. une période d'observation réelle en Production d'au moins 14 jours
   calendaires, avec les parcours principaux effectivement utilisés ;
2. une revue des rapports reçus dans Sentry sur cette période ;
3. l'absence de violation légitime bloquante sur les parcours principaux
   (accueil, Clerk, carte/actions, contact et documentation), ou la correction
   documentée de chaque violation avant la décision ;
4. un lot ultérieur séparé, relu comme changement de mode de sécurité, qui
   remplace explicitement `Content-Security-Policy-Report-Only` par
   `Content-Security-Policy` et conserve les tests de non-régression.

Une alerte ZAP ou une violation isolée ne doit pas être masquée par une
allowlist globale ou par la suppression d'une source CSP. Toute exception
restante doit être attribuée à une origine précise, justifiée dans l'owner
`csp.ts` et couverte par un test.
