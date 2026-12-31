# Gouvernance locale — API web

Héritage : gouvernance racine → `apps/web/AGENTS.md` → ce périmètre API.
Ce fichier ne remplace pas les invariants globaux de sécurité et de validation.

Pour les appels en aval, appliquer le [contrat de défaillance bornée](../../../../../documentation/operations/platform-cost-governance.md#défaillance-bornée-et-maîtrise-des-ressources). Une erreur métier permanente termine la reprise et conserve son statut HTTP approprié.

## Contrat d'une route

- vérifier l'AuthN et l'AuthZ dans le handler, même lorsqu'un proxy ou une
  protection de route existe ;
- valider explicitement les entrées avant l'appel métier ou la persistence ;
- préserver le contrat de réponse propre à chaque domaine et à chaque route ;
  ne pas imposer une enveloppe universelle de succès ;
- utiliser les helpers d'erreur existants lorsqu'ils conviennent, notamment
  `apps/web/src/lib/http/api-errors.ts` ;
- ne jamais exposer de secrets, stack traces, payloads bruts ou détails
  internes d'un fournisseur dans la réponse client.

Le contrat API détaillé est documenté dans
`documentation/development/api-standard.md`. Toute évolution doit vérifier
les consommateurs, les tests et les intégrations de la route concernée.
Concevoir les handlers sous les cibles de complexité et de longueur, avec
marge durable, selon la [règle qualité canonique](../../../../../documentation/development/quality-fix-rigor.md).

### Accès Supabase privilégié

`getSupabaseServerClient(true)`, `getSupabaseAdminClient()` et une RPC dont
l'exécution est réservée à `service_role` sont des mécanismes techniques
serveur. Ils ne définissent ni la catégorie d'accès HTTP ni une surface
admin-only. La qualification canonique est définie dans
`documentation/security/authz-authn-regles.md`.

Avant de créer ou d'utiliser un client privilégié depuis un handler, vérifier
dans cet ordre :

1. le contrat HTTP réel : public, authentifié, owner/scoped,
   admin/modérateur, service ou webhook ;
2. la projection réellement exposée : individuelle, inter-utilisateurs,
   sensible, agrégée ou explicitement publique ;
3. la capacité rendue possible : lecture interne, mutation métier,
   snapshot/cache, modification utilisateur ou opération administrative ;
4. les paramètres contrôlés par le client et leur validation serveur ;
5. le garde adapté : AuthN/AuthZ, ownership/scope, signature, idempotence,
   rate limiting, BotID ou autre contrôle requis par le contrat.

Ne jamais ajouter `requireAdminAccess()` uniquement parce qu'un accès
`service_role` est utilisé. Une façade publique peut employer ce moyen pour
produire une projection bornée ou écrire un cache/snapshot serveur ; cette
écriture technique ne devient pas une mutation administrative par défaut.
À l'inverse, toute capacité HTTP réellement réservée doit être autorisée côté
serveur avant la création ou l'utilisation du client privilégié.

Les tests de frontière doivent prouver à la fois le contrat d'accès, la
projection et l'absence d'accès privilégié sur les chemins refusés. Qualifier
les écarts avec les statuts `MISSING_AUTHZ`, `PUBLIC_SAFE`,
`INPUT_INTEGRITY`, `ABUSE_RESILIENCE`, `DATA_EXPOSURE` ou `NO_FINDING` ; ne
pas transformer automatiquement un usage technique privilégié en finding
d'AuthZ.

## Atomicité des mutations par lots

Toute route ou orchestration HTTP qui écrit plusieurs enregistrements ou
ressources doit déclarer le contrat `ATOMIC` ou `PARTIAL_ALLOWED`.

- `ATOMIC` : aucun sous-effet métier ne subsiste après un échec ; la
  transaction ou la RPC propriétaire doit porter cette garantie ;
- `PARTIAL_ALLOWED` : compter les éléments réellement écrits, identifier le
  point d'échec, définir la reprise, la déduplication ou l'idempotence et
  auditer l'état partiel ; le comportement ne doit jamais émerger d'une simple
  boucle.

Une route HTTP reste une frontière de transport : lecture, validation d'entrée,
AuthN/AuthZ, appel de l'orchestrateur et conversion en réponse. La
normalisation métier, les calculs, le dry-run/confirmation, l'orchestration de
mutations multiples, l'audit et la reprise ont un owner dédié lorsqu'ils
deviennent substantiels. Une modification de `route.ts` ne doit pas ajouter
silencieusement une de ces responsabilités durables. Toute correction
structurelle sur une route ou un service API préserve en outre l'ordre des
écritures et effets de bord, les transactions, l'idempotence, la concurrence,
les retries, les contrôles AuthN/AuthZ/RLS/ownership/validations serveur, les
contrats API et formats persistés, et proscrit conversions non démontrées,
assertions non-null injustifiées, `catch` silencieux et parallélisation
d'opérations dépendantes.

## Contrôles selon le contrat

- appliquer le rate limiting pour les surfaces qui le requièrent ;
- vérifier la signature et les restrictions propres aux webhooks ;
- vérifier l'authentification et l'idempotence propres aux crons/services ;
- ne jamais contourner l'AuthZ ou RLS pour atteindre directement la base ;
- auditer les opérations admin sensibles avant et après l'effet métier selon
  `apps/web/src/lib/admin/audit/operation-audit.ts`.

Un rôle privilégié ne doit pas modifier silencieusement le parcours normal :
une dérogation admin doit être explicite, autorisée côté serveur, motivée et
tracée. Un admin qui rejoint normalement l'action d'un tiers suit la file
normale. La règle détaillée est documentée dans
`documentation/security/authz-authn-regles.md`.

## Routes API modulaires dès la conception

Avant d'ajouter une responsabilité substantielle à une route, décider
`EXTEND_EXISTING`, `CREATE_MODULE` ou `RESTRUCTURE_FIRST` en examinant la taille
et la croissance du handler, ses responsabilités déjà présentes, ainsi que
les invariants, effets, consommateurs, reprise et tests propres à la nouvelle
logique. Une responsabilité métier autonome rejoint son service ou owner
canonique dès l'implémentation ; elle ne doit pas grossir `route.ts` parce que
celui-ci est le point d'entrée historique.

- `route.ts` reste prioritairement une frontière HTTP/Next et non le conteneur
  de tout le domaine ;
- une route simple peut rester dans un fichier ;
- lorsqu'une route combine plusieurs responsabilités durables parmi :
  - schema, parsing et validation ;
  - AuthN, AuthZ et contexte ;
  - accès DB ou provider ;
  - normalisation ou enrichissement ;
  - orchestration métier ;
  - pagination ;
  - plusieurs handlers `GET`, `POST`, `PATCH`, etc.,
  elle doit être structurée dès le premier développement ;
- utiliser des frontières locales telles que `route.shared.ts`,
  `route.data.ts`, `route.get.ts`, `route.post.ts` seulement lorsqu'elles
  reflètent les responsabilités réelles ;
- `route.ts` peut devenir une façade ou un réexport lorsque cela préserve
  clairement le contrat Next ;
- séparer autant que possible les fonctions pures des opérations Supabase ou
  provider ;
- ne pas construire une abstraction repository ou service générique sans besoin
  démontré ;
- préserver AuthN, AuthZ, RLS, codes HTTP, payloads, ordre des effets et
  contrats publics ;
- les tests de route continuent à couvrir le contrat HTTP public même si
  l'implémentation devient modulaire.

Après l'implémentation, vérifier les tailles avant/après, les handlers et
fonctions touchés, les imports et consommateurs, la séparation transport /
AuthN-AuthZ / validation / métier / effets, et l'absence de logique métier
autonome oubliée ou de monolithe simplement déplacé dans un helper.

## Tests de frontière

Lorsqu'une route API est ajoutée ou supprimée, mettre à jour dans le même lot
le contrat d'autorisation consommé par `api-boundary.test.ts` et justifier
toute évolution de `scripts/vercel-api-routes-baseline.json`, vérifiée par
`vercel-regression-gates.test.ts`. Exécuter ces deux tests ciblés avant
`npm run publish:main`. Si une migration SQL change le sens d'une colonne ou
d'une RPC, aligner ses consommateurs TypeScript dans le même lot ou le lot
immédiatement suivant.

Maintenir les tests AuthZ, de validation, d'erreur, de rate limiting et de
frontière API lorsqu'une route évolue. Les invariants transversaux sont
notamment couverts par :

```txt
apps/web/src/app/api/api-auth.test.ts
apps/web/src/app/api/api-boundary.test.ts
```

Validation ciblée :

```bash
npm run test -w apps/web -- src/app/api
```

Ajouter le test de la route modifiée lorsque le contrat ou la protection
change ; ne pas remplacer les tests AuthZ par une vérification UI.

## Déduplication et visibilité des frontières de sécurité

Une déduplication ne doit jamais déplacer ou abstraire une preuve AuthN/AuthZ
de façon à la rendre invisible au contrat `api-boundary`, ni rendre moins
visible pour ce guard la preuve attendue. Pour toute méthode dont le
`API_AUTHORIZATION_CONTRACT` déclare `requireAdminAccess`,
`requireAuthenticatedAccess`, ownership, scope, authentification cron,
signature, rate limiting, idempotence ou un contrôle équivalent, la preuve
attendue doit rester visible dans la source inspectée par `api-boundary`.

Ne pas introduire, uniquement pour satisfaire jscpd, une forme telle que :

```ts
export async function GET(request: Request) {
  return prepareRequest(request);
}
```

si elle dissimule dans `prepareRequest` un `requireAdminAccess` ou une autre
décision d’accès. La forme préférée reste :

```text
handler HTTP → garde AuthN/AuthZ explicite → validation de frontière
→ helper partagé/orchestration métier → réponse
```

Le parsing, la logique métier, le chargement des données, le formatage, les
helpers d’erreur et les projections peuvent être partagés sous le garde. La
décision d’accès doit rester explicitement auditable à la frontière ; répéter
quelques lignes de garde peut donc être `KEEP_INTENTIONAL`.

Ne jamais modifier `API_AUTHORIZATION_CONTRACT`, `evidence`, `evidenceScope`,
`delegatesTo` ou `api-boundary.test.ts` uniquement pour rendre une abstraction
acceptable à jscpd. Une délégation canonique existante peut rester si le
contrat la reconnaît et si sa preuve demeure vérifiable. Si `api-boundary`
échoue à cause d’une déduplication, corriger l’architecture et non le garde.
Une frontière explicitement lisible, ou une duplication intentionnelle
nécessaire à son auditabilité, est préférable à une abstraction motivée
uniquement par jscpd. Ne jamais rendre `api-boundary` plus permissif pour
accepter une abstraction moins auditable.

## Invariants des domaines Actions et Chat

- les routes Actions réutilisent les propriétaires de
  `apps/web/src/lib/actions` pour les contrats de données, permissions,
  stockage, validation, participation, modération et géométrie ; elles ne
  dupliquent pas cette sémantique dans les handlers ;
- préserver les flux Actions publics et l'ordre des effets associés aux
  participants, organisateurs, audits de modération, métadonnées et
  persistance, avec leurs scopes, validations et réponses HTTP propres ;
- les routes Chat conservent l'AuthN/AuthZ par canal et conversation pour les
  lectures, écritures, recherches, inbox et votes, sans élargir la visibilité
  par défaut ;
- préserver les contrats Chat de pagination, recherche, sondages, pièces
  jointes, notifications, curseurs, déduplication, filtres et ciblage, en
  réutilisant les propriétaires canoniques de `apps/web/src/lib/chat`.

## Skills applicables

Charger selon le domaine sous `.agents/skills/` : `zod-validation` (schémas stricts Zod v4 aux frontières HTTP), `cleanmymap-authz-roles`, `cleanmymap-security`, `cleanmymap-forms-validation`, et `cleanmymap-reports` / `pdf` pour `/api/reports/*`.
