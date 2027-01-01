# Index maître des pages

Registre fonctionnel route-first de `documentation/pages_site`.

L'exhaustivité doit être contrôlée par :

```bash
npm run audit:repository -- route-drift
```

Le mode strict est disponible avec :

```bash
npm run check:pages-site-drift
```

## Règles

- une route canonique = une fiche canonique ;
- une redirection ou un alias reste inventorié sans devenir une page autonome artificielle ;
- toute redirection HTTP 308 est déclarée dans `SEO_REDIRECT_TARGETS` et exécutée par `apps/web/src/proxy.ts` ;
- une route dynamique est documentée par son pattern ;
- les snapshots vivent dans le dossier `screenshots/desktop/` ou
  `screenshots/mobile/` de la page canonique concernée ;
- l'accès documenté doit correspondre au runtime réel ;
- la famille visuelle doit correspondre à `resolvePageFamily` ;
- une page ne peut pas être déclarée terminée si son contrat fonctionnel documenté est faux.

`INDEX.md` est l'inventaire maître : le contrôle de dérive vérifie la cohérence
structurelle entre les routes runtime, l'index et les fiches. Il ne valide pas à
lui seul la conformité sémantique du contenu des fiches.

## Taxonomie d'accès

| Valeur | Sens |
|---|---|
| `public-visible` | page ou section lisible sans compte |
| `auth-blur-gate` | aperçu ou gate flouté avant connexion |
| `auth-disabled-gate` | contenu verrouillé tant que le compte n'est pas connecté |
| `clerk-context` | contexte Clerk disponible sans hard gate de page ; les capacités sensibles gardent leur propre contrôle |
| `protected` | authentification imposée par le proxy ou la page |
| `admin-only` | rôle `admin` requis |
| `admin-like` | capability d'administration effective des profils `admin` ou `max` ; ne vaut pas pour `elu` par analogie |
| `max-only` | profil `max` requis |
| `auth-entry` | page de connexion, inscription ou onboarding |
| `legal-public` | page légale publique |
| `standalone` | outil ou page autonome |
| `dynamic` | route paramétrée |
| `redirect` | redirection ou alias technique |

## Contrat ACCESS / SEARCH / DISCOVERY / CANONICAL

La taxonomie d'accès ci-dessus décrit le rendu et le contrôle d'accès runtime.
Elle ne décide pas à elle seule de l'indexabilité. Le contrat SEO durable
distingue donc quatre axes indépendants :

| Axe | Valeurs | Question traitée |
| --- |---|---|
| ACCESS | `PUBLIC`, `HYBRID`, `PRIVATE`, `LOCAL_QA` | Qui peut lire la surface et quelles capacités restent protégées ? `LOCAL_QA` exige un lanceur local à opt-in explicite lié à loopback. |
| SEARCH | `INDEX`, `NOINDEX` | La page peut-elle être proposée dans les résultats de recherche ? |
| DISCOVERY | `SITEMAP`, `INTERNAL_ONLY`, `REDIRECT` | Comment la route doit-elle être découverte ? |
| CANONICAL | `SELF`, `TARGET`, `NONE` | Quelle URL porte le signal canonique ? |

`PUBLIC` signifie qu'aucune session n'est nécessaire pour lire la surface.
`HYBRID` signifie qu'une lecture ou une préparation publique coexiste avec des
mutations, des exports, des données personnelles ou des capacités soumises à
AuthN/AuthZ. `PRIVATE` désigne une surface personnelle, métier, partenaire,
administrative ou autrement protégée. Ces valeurs ne remplacent pas les
contrôles runtime : elles les décrivent avec le contrat de recherche.

Les lignes ci-dessous décrivent le contrat actuellement livré. Le code du
sitemap, des métadonnées et des redirects est aligné sur cette matrice ; les
tests runtime restent la preuve opérationnelle de cet alignement.

### Pages publiques et hybrides indexables

| Route | ACCESS | SEARCH | DISCOVERY | CANONICAL |
| --- |---|---|---|---|
| / | `PUBLIC` | `INDEX` | `SITEMAP` | `SELF` |
| /actions/map | `PUBLIC` | `INDEX` | `SITEMAP` | `SELF` |
| /actions/new | `HYBRID` | `INDEX` | `SITEMAP` | `SELF` |
| /signalement | `HYBRID` | `INDEX` | `SITEMAP` | `SELF` |
| /reports | `HYBRID` | `INDEX` | `SITEMAP` | `SELF` |
| /estimateur-token-ia | `HYBRID` | `INDEX` | `SITEMAP` | `SELF` |
| /spogomi | `PUBLIC` | `INDEX` | `SITEMAP` | `SELF` |
| /spogomi/reglements-documents | `PUBLIC` | `INDEX` | `SITEMAP` | `SELF` |
| /spogomi/[eventSlug] | `PUBLIC` | `INDEX` | `INTERNAL_ONLY` | `SELF` |
| /membres/[handle] | `PUBLIC` | `INDEX` | `INTERNAL_ONLY` | `SELF` |
| /methodologie | `PUBLIC` | `INDEX` | `SITEMAP` | `SELF` |
| /explorer | `PUBLIC` | `NOINDEX` | `INTERNAL_ONLY` | `NONE` |
| /learn/ateliers | `PUBLIC` | `INDEX` | `SITEMAP` | `SELF` |
| /learn/bonnes-pratiques | `PUBLIC` | `INDEX` | `SITEMAP` | `SELF` |
| /learn/comprendre | `PUBLIC` | `INDEX` | `SITEMAP` | `SELF` |
| /learn/ecole | `PUBLIC` | `INDEX` | `SITEMAP` | `SELF` |
| /learn/empreinte-ia | `REDIRECT` | `NOINDEX` | `NO_SITEMAP` | `/reports?tab=empreinte-ia` |
| /learn/sentrainer | `PUBLIC` | `INDEX` | `SITEMAP` | `SELF` |
| /sections/annuaire | `PUBLIC` | `INDEX` | `SITEMAP` | `SELF` |
| /sections/climate | `PUBLIC` | `INDEX` | `SITEMAP` | `SELF` |
| /sections/compost | `PUBLIC` | `INDEX` | `SITEMAP` | `SELF` |
| /sections/funding | `PUBLIC` | `INDEX` | `SITEMAP` | `SELF` |
| /sections/open-data | `PUBLIC` | `INDEX` | `SITEMAP` | `SELF` |
| /sections/recycling | `PUBLIC` | `INDEX` | `SITEMAP` | `SELF` |
| /sections/rejoindre-une-action | `HYBRID` | `INDEX` | `SITEMAP` | `SELF` |
| /conditions-generales-utilisation | `PUBLIC` | `INDEX` | `SITEMAP` | `SELF` |
| /mentions-legales | `PUBLIC` | `INDEX` | `SITEMAP` | `SELF` |
| /politique-confidentialite | `PUBLIC` | `INDEX` | `SITEMAP` | `SELF` |
| /politique-cookies | `PUBLIC` | `INDEX` | `SITEMAP` | `SELF` |
| /contact | `PUBLIC` | `INDEX` | `SITEMAP` | `SELF` |
| /signaler-contenu-illicite | `PUBLIC` | `INDEX` | `SITEMAP` | `SELF` |

Les capacités d'envoi, de modification, d'export et de consultation des
données personnelles restent protégées sur les pages `HYBRID`. Une page
hybride indexable ne rend donc pas ses données privées anonymement accessibles.

### Pages accessibles sans session ou en environnement QA local, volontairement non indexées

| Route ou motif | ACCESS | SEARCH | DISCOVERY | CANONICAL |
| --- |---|---|---|---|
| /sections/feedback | `PUBLIC` | `NOINDEX` | `INTERNAL_ONLY` | `NONE` |
| /sections/leaderboard | `PUBLIC` | `NOINDEX` | `INTERNAL_ONLY` | `NONE` |
| /sign-in | `PUBLIC` | `NOINDEX` | `INTERNAL_ONLY` | `NONE` |
| /sign-up | `PUBLIC` | `NOINDEX` | `INTERNAL_ONLY` | `NONE` |
| /error/429 | `PUBLIC` | `NOINDEX` | `INTERNAL_ONLY` | `NONE` |
| /preview/actions/new | `LOCAL_QA` | `NOINDEX` | `INTERNAL_ONLY` | `NONE` |
| /spogomi/demonstration/cachan | `PUBLIC` | `NOINDEX` | `INTERNAL_ONLY` | `SELF` |
| /spogomi/assistance | `HYBRID` | `NOINDEX` | `INTERNAL_ONLY` | `NONE` |
| /docs/* | `PUBLIC` | `NOINDEX` | `INTERNAL_ONLY` | `NONE` |

Ces routes peuvent être atteintes par un lien direct ou un workflow interne,
mais ne constituent pas des pages de recherche autonomes.

### Surfaces privées

| Route ou motif | ACCESS | SEARCH | DISCOVERY | CANONICAL |
| --- |---|---|---|---|
| /dashboard | `PRIVATE` | `NOINDEX` | `INTERNAL_ONLY` | `NONE` |
| /compte/evolution | `PRIVATE` | `NOINDEX` | `INTERNAL_ONLY` | `NONE` |
| /parcours et /parcours/* | `PRIVATE` | `NOINDEX` | `INTERNAL_ONLY` | `NONE` |
| /profil et /profil/* | `PRIVATE` | `NOINDEX` | `INTERNAL_ONLY` | `NONE` |
| /actions/history | `PRIVATE` | `NOINDEX` | `INTERNAL_ONLY` | `NONE` |
| /actions/invite/[token] | `PRIVATE` | `NOINDEX` | `INTERNAL_ONLY` | `NONE` |
| /missions/* | `PRIVATE` | `NOINDEX` | `INTERNAL_ONLY` | `NONE` |
| /onboarding | `PRIVATE` | `NOINDEX` | `INTERNAL_ONLY` | `NONE` |
| /reglages | `PRIVATE` | `NOINDEX` | `INTERNAL_ONLY` | `NONE` |
| /admin et /admin/* | `PRIVATE` | `NOINDEX` | `INTERNAL_ONLY` | `NONE` |
| /pilotage | `PRIVATE` | `NOINDEX` | `INTERNAL_ONLY` | `NONE` |
| /sponsor-portal | `PRIVATE` | `NOINDEX` | `INTERNAL_ONLY` | `NONE` |
| /spogomi/mes-evenements et /spogomi/nouveau | `PRIVATE` | `NOINDEX` | `INTERNAL_ONLY` | `NONE` |
| /spogomi/[eventSlug]/espace et /spogomi/[eventSlug]/gestion | `PRIVATE` | `NOINDEX` | `INTERNAL_ONLY` | `NONE` |
| /spogomi/[eventSlug]/equipe | `PRIVATE` | `NOINDEX` | `PARTNER_SESSION` | `NONE` |
| /partners/dashboard et /partners/onboarding | `PRIVATE` | `NOINDEX` | `INTERNAL_ONLY` | `NONE` |
| /prints/report | `PRIVATE` | `NOINDEX` | `INTERNAL_ONLY` | `NONE` |
| /prints/brigade-verte | `PRIVATE` | `NOINDEX` | `INTERNAL_ONLY` | `NONE` |
| /sections/elus | `PRIVATE` | `NOINDEX` | `INTERNAL_ONLY` | `NONE` |
| /sections/gamification | `PRIVATE` | `NOINDEX` | `INTERNAL_ONLY` | `NONE` |
| /sections/messagerie | `PRIVATE` | `NOINDEX` | `INTERNAL_ONLY` | `NONE` |

### Cas provisoire : Trash Spotter

`/sections/trash-spotter` reste provisoirement `HYBRID`, `NOINDEX`,
`INTERNAL_ONLY`, `NONE`. L'aperçu et l'exposition actuelle ne sont pas modifiés
par ce lot. La dette explicite est
`PUBLICATION_RIGHTS_DECISION_REQUIRED` : une décision produit doit confirmer
les droits de publication avant toute ouverture SEO ou modification de données.

### `CURRENT_SURFACE` et `COMPATIBILITY_REDIRECT`

`CURRENT_SURFACE` désigne une page ou une rubrique réellement rendue par son
contrat runtime courant et pouvant appartenir au registre des rubriques
disponibles. `COMPATIBILITY_REDIRECT` désigne une URL conservée pour les liens
existants : elle n'est pas une rubrique CURRENT et redirige vers la surface
canonique. Les aliases de compatibilité restent documentés ici, mais ne doivent
pas être ajoutés au registre ni à la navigation visible.

La navigation CURRENT possède un seul modèle de regroupement : les blocs
`NavigationBlockId` définis par `apps/web/src/lib/navigation.ts`. Le terme
produit général « espace » ne constitue pas une seconde taxonomie du registry ;
les routes de compatibilité restent uniquement des `COMPATIBILITY_REDIRECT`.

Le catalogue `SEO_REDIRECT_TARGETS` dans
`apps/web/src/lib/seo/indexability.ts` est l'owner des cibles de ces
compatibilités. `SEO_REDIRECT_POLICIES` y porte leur classe et leur date de
revue. Le proxy exécute toutes les 308 via `buildSeoRedirectTarget`, y compris
la transition d'inscription `/onboarding/localisation`, qui assainit `next` et
conserve `ref`. Aucune page ne doit ajouter un `permanentRedirect` concurrent.

### Redirects et alias

Les routes suivantes sont des compatibilités techniques, pas des pages SEO
autonomes. Leur canonical est la cible réelle et leur découverte relève de la
redirection :

Les fiches détaillées de ces compatibilités sont classées hors des packages
`CURRENT` : [Où agir](./compatibility/02-agir/ou-agir/ou-agir-README.md) et
[Météo](./compatibility/02-agir/weather/weather-README.md).

| Route | Cible | ACCESS | SEARCH | DISCOVERY | CANONICAL |
| --- |---|---|---|---|---|
| /en | `/` | `PUBLIC` | `NOINDEX` | `REDIRECT` | `TARGET` |
| /conditions-utilisation | `/conditions-generales-utilisation` | `PUBLIC` | `NOINDEX` | `REDIRECT` | `TARGET` |
| /community | `/sections/rejoindre-une-action` | `PUBLIC` | `NOINDEX` | `REDIRECT` | `TARGET` |
| /sections/community | `/sections/rejoindre-une-action` | `PUBLIC` | `NOINDEX` | `REDIRECT` | `TARGET` |
| /open-data | `/sections/open-data` | `PUBLIC` | `NOINDEX` | `REDIRECT` | `TARGET` |
| /messagerie | `/sections/messagerie` | `PRIVATE` | `NOINDEX` | `REDIRECT` | `TARGET` |
| /gamification | `/sections/gamification` | `PRIVATE` | `NOINDEX` | `REDIRECT` | `TARGET` |
| /sections/dm | `/sections/messagerie?tab=dm` | `PRIVATE` | `NOINDEX` | `REDIRECT` | `TARGET` |
| /sections/guide | `/actions/new?panel=meteo` | `HYBRID` | `NOINDEX` | `REDIRECT` | `TARGET` |
| /sections/route | `/actions/new?panel=itineraire` | `HYBRID` | `NOINDEX` | `REDIRECT` | `TARGET` |
| /sections/weather | `/actions/new?panel=meteo` | `HYBRID` | `NOINDEX` | `REDIRECT` | `TARGET` |
| /sections/rejoindre-un-formulaire | `/sections/rejoindre-une-action` | `HYBRID` | `NOINDEX` | `REDIRECT` | `TARGET` |
| /sections/actors | `/sections/annuaire?tab=map` | `PUBLIC` | `NOINDEX` | `REDIRECT` | `TARGET` |
| /partners/network | `/sections/annuaire` | `PUBLIC` | `NOINDEX` | `REDIRECT` | `TARGET` |
| /partners/network/pepite | `/sections/annuaire` | `PUBLIC` | `NOINDEX` | `REDIRECT` | `TARGET` |
| /admin/godmode | `/admin/console` | `PRIVATE` | `NOINDEX` | `REDIRECT` | `TARGET` |
| /learn/sentrainer | `/learn/s-entrainer` | `PUBLIC` | `NOINDEX` | `REDIRECT` | `TARGET` |
| /learn/empreinte-ia | `/reports?tab=empreinte-ia` | `PUBLIC` | `NOINDEX` | `REDIRECT` | `TARGET` |
| /prints/report | `/impressions/rapport` | `PRIVATE` | `NOINDEX` | `REDIRECT` | `TARGET` |
| /prints/brigade-verte | `/impressions/brigade-verte` | `PRIVATE` | `NOINDEX` | `REDIRECT` | `TARGET` |
| /onboarding/localisation | `/onboarding` | `PRIVATE` | `NOINDEX` | `REDIRECT` | `TARGET` |

Toute nouvelle 308 doit répondre à un besoin utilisateur démontré et cibler
directement une route canonique finale. Ne pas ajouter de redirection à une
route privée ou non indexable sans justification explicite. Chaque
`private_transition` porte une raison et une échéance de revue dans
`SEO_REDIRECT_POLICIES`; la retirer lorsque les références internes et le
trafic résiduel sont tous deux vérifiés nuls. Une absence de référence dans le
code ne prouve pas l'absence de trafic et ne suffit pas à supprimer l'alias.

Les anciennes références A23 ci-dessous ne sont pas des routes actives et ne
doivent pas être réintroduites comme pages ou redirections :

| Référence historique | Statut courant | Surface de remplacement |
| --- | --- | --- |
| `/declaration-simple` | Route retirée | `/actions/new`, formulaire canonique de déclaration |
| `/form-comparison` | Outil interne retiré, sans route produit publique | Aucune surface publique de remplacement |

`/en` n'est pas une version anglaise : aucune page anglaise autonome n'existe
actuellement et cette route ne doit pas être annoncée comme une version
`hreflang` `en-US`.

Il n'existe actuellement aucune page canonique `/learn`. Les pages
`/learn/*` portent chacune leur canonical propre.

## Homepage

| Route | Fiche | Accès | Famille | Source |
|---|---|---|---|---|
| `/` | [Homepage](./routes/00-homepage/homepage/homepage-README.md) | `public-visible` | Homepage | `apps/web/src/app/page.tsx` |

La section « L'union fait la force » mène à la plateforme `/actions/map` et aux ateliers `/learn/ecole`. Les autres destinations visibles de la homepage et leurs rubans d'accès sont détaillés dans la [fiche canonique de présentation](./routes/00-homepage/homepage/homepage-presentation-detaillee.md).

## Accueil & Pilotage

| Route | Fiche | Accès | Palette runtime | Source |
|---|---|---|---|---|
| `/dashboard` | [Dashboard](./routes/01-accueil-pilotage/dashboard/dashboard-README.md) | `protected` | amber / pilotage | `apps/web/src/app/(app)/dashboard/page.tsx` |
| `/dashboard/spogomi` | — | `redirect` vers `/spogomi/mes-evenements` | agir | `apps/web/src/app/(app)/dashboard/spogomi/page.tsx` |
| `/compte/evolution` | [Évolution du compte](./routes/01-accueil-pilotage/compte-evolution/compte-evolution-README.md) | `protected` | accueil-pilotage | `apps/web/src/app/(app)/compte/evolution/page.tsx` |
| `/explorer` | [Sommaire](./routes/01-accueil-pilotage/explorer/explorer-README.md) | `public-visible` | yellow, exception nommée | `apps/web/src/app/(app)/explorer/page.tsx` |
| `/parcours` | [Parcours](./routes/01-accueil-pilotage/parcours/parcours-README.md) | `protected` | accueil-pilotage | `apps/web/src/app/(app)/parcours/page.tsx` |
| `/parcours/[profile]` | [Parcours par profil](./routes/01-accueil-pilotage/parcours-profile/parcours-profile-README.md) | `protected` | accueil-pilotage | `apps/web/src/app/(app)/parcours/[profile]/page.tsx` |
| `/pilotage` | [Pilotage](./routes/01-accueil-pilotage/pilotage/pilotage-README.md) | `auth-disabled-gate` ; `clerk-context` ; accès métier `coordinateur` scoped aux actions organisées | pilotage | `apps/web/src/app/(app)/pilotage/page.tsx` |
| `/profil` | [Profil (COMPATIBILITY_RENDER de Dashboard)](./routes/01-accueil-pilotage/profil/profil-README.md) | `protected` | accueil-pilotage | `apps/web/src/app/(app)/profil/page.tsx` |
| `/profil/[profile]` | [Profil détaillé](./routes/01-accueil-pilotage/profil-profile/profil-profile-README.md) | `protected` | accueil-pilotage | `apps/web/src/app/(app)/profil/[profile]/page.tsx` |
| `/profil/impact` | [Profil impact](./routes/01-accueil-pilotage/profil-impact/profil-impact-README.md) | `protected` | accueil-pilotage | `apps/web/src/app/(app)/profil/impact/page.tsx` |
| `/profil/engagement` | [Profil engagement](./routes/01-accueil-pilotage/profil-engagement/profil-engagement-README.md) | `protected` | accueil-pilotage | `apps/web/src/app/(app)/profil/engagement/page.tsx` |
| `/reglages` | [Réglages](./routes/08-systeme-utilitaires/reglages/reglages-README.md) | `protected` | systeme (famille runtime) | `apps/web/src/app/reglages/page.tsx` |
| `/sponsor-portal` | [Portail décideur](./routes/01-accueil-pilotage/sponsor-portal/sponsor-portal-README.md) | `protected` | pilotage | `apps/web/src/app/(app)/sponsor-portal/page.tsx` |
| `/sections/elus` | [Gouvernance](./routes/01-accueil-pilotage/gouvernance/gouvernance-README.md) | `auth-disabled-gate` | accueil-pilotage | `apps/web/src/app/(app)/sections/[sectionId]/page.tsx` |

## Agir

| `/spogomi` | [Découverte SPOGOMI](./routes/02-agir/spogomi/spogomi-README.md) | `public-visible` ; événements explicitement publiés | agir | `apps/web/src/app/(app)/spogomi/page.tsx` |
| `/spogomi/reglements-documents` | [Règlements et documents SPOGOMI](./routes/02-agir/spogomi-reglements-documents/spogomi-reglements-documents-README.md) | `public-visible` ; bibliothèque de référence indexable, progression personnelle adaptée à la session | agir | `apps/web/src/app/(app)/spogomi/reglements-documents/page.tsx` |
| `/spogomi/demonstration/cachan` | [Démonstration SPOGOMI Cachan](./routes/02-agir/spogomi-demonstration/spogomi-demonstration-README.md) | `public-visible` ; fixture synthétique en lecture seule, non officielle | agir | `apps/web/src/app/(app)/spogomi/demonstration/cachan/page.tsx` |
| `/spogomi/[eventSlug]` | [Événement SPOGOMI](./routes/02-agir/spogomi-event/spogomi-event-README.md) | `public-visible` ; projection publiée bornée | agir | `apps/web/src/app/(app)/spogomi/[eventSlug]/page.tsx` |
| `/spogomi/mes-evenements` | [Mes événements SPOGOMI](./routes/02-agir/spogomi-events/spogomi-events-README.md) | `protected` ; événements filtrés par les relations événementielles vérifiées et un parcours strictement validé | agir | `apps/web/src/app/(app)/spogomi/mes-evenements/page.tsx` |
| `/spogomi/nouveau` | [Nouvelle compétition SPOGOMI](./routes/02-agir/spogomi-new/spogomi-new-README.md) | `protected` ; création privée | agir | `apps/web/src/app/(app)/spogomi/nouveau/page.tsx` |
| `/spogomi/[eventSlug]/espace` | [Gestion SPOGOMI](./routes/02-agir/spogomi-gestion/spogomi-gestion-README.md) | `protected` ; organisateur habilité pour l'événement | agir | `apps/web/src/app/(app)/spogomi/[eventSlug]/espace/page.tsx` |
| `/spogomi/[eventSlug]/gestion` | — | `redirect` vers `/spogomi/[eventSlug]/espace` | agir | `apps/web/src/app/(app)/spogomi/[eventSlug]/gestion/page.tsx` |
| `/spogomi/[eventSlug]/equipe` | [Saisie équipe SPOGOMI](./routes/02-agir/spogomi-team/spogomi-team-README.md) | `partner-session` ; session d'équipe limitée et révocable | agir | `apps/web/src/app/(app)/spogomi/[eventSlug]/equipe/page.tsx` |
| `/spogomi/assistance` | [Assistance de rattachement SPOGOMI](./routes/02-agir/spogomi-assistance/spogomi-assistance-README.md) | `clerk-context` ; explication générale publique ; transmission avec session authentifiée et invitation valide | agir | `apps/web/src/app/(app)/spogomi/assistance/page.tsx` |

### Entrées visibles du bloc

Le bloc Agir expose exactement les trois entrées utilisateur suivantes, dans
cet ordre :

1. [Rejoindre une action](/sections/rejoindre-une-action)
2. [Créer une action](/actions/new)
3. [Signaler un déchet](/signalement)

Un sondage ou une action de terrain sert d'aide à l'arbitrage ; son résultat ne
constitue pas une décision officielle.

Le tableau ci-dessous inventorie aussi les routes de workflow et de compatibilité
pour conserver les liens existants. Seules les trois routes marquées comme
entrées visibles appartiennent à la navigation primaire Agir.

| Route | Fiche | Accès | Palette runtime | Source |
|---|---|---|---|---|
| `/actions/history` | [Historique terrain](./routes/02-agir/actions-history/actions-history-README.md) | `protected` ; workflow secondaire protégé hors navigation primaire | agir | `apps/web/src/app/(app)/actions/history/page.tsx` |
| `/actions/new` | [Créer une action](./routes/02-agir/actions-new/actions-new-README.md) | `clerk-context` ; **entrée visible** ; préparation accessible sans compte ; identité requise pour créer, compléter ou envoyer | agir | `apps/web/src/app/(app)/actions/new/page.tsx` |
| `/actions/invite/[token]` | [Accès privé par invitation](./routes/02-agir/actions-invite/actions-invite-README.md) | `clerk-context` ; projection minimale via lien privé ; compte requis pour rejoindre ou demander un rattachement | agir, deep-link privé | `apps/web/src/app/(app)/actions/invite/[token]/page.tsx` |
| `/sections/rejoindre-une-action` | [Rejoindre une action](./routes/02-agir/rejoindre-une-action/rejoindre-une-action-README.md) | `public-visible` ; **entrée visible** ; compte requis pour rejoindre | agir, exception nommée | `apps/web/src/app/(app)/sections/[sectionId]/page.tsx` |
| `/missions/[id]` | [Missions](./routes/02-agir/missions/missions-README.md) | `protected` ; workflow/deep-link hors navigation primaire | agir | `apps/web/src/app/(app)/missions/[id]/page.tsx` |
| `/signalement` | [Signalement déchets](./routes/02-agir/signalement/signalement-README.md) | `clerk-context` ; **entrée visible** ; formulaire accessible sans compte ; identité requise pour transmettre, gérer les preuves et consulter ses observations | agir | `apps/web/src/app/(app)/signalement/page.tsx` |
| `/sections/trash-spotter` | [Suivi Trash Spotter](./routes/02-agir/trash-spotter/trash-spotter-README.md) | `auth-blur-gate` ; consultation/monitoring secondaire, sans formulaire de création | agir | `apps/web/src/app/(app)/sections/[sectionId]/page.tsx` |

Le Sommaire inclut aussi Classement public (Analyse & Contexte) et Mode École
(Guide & Outils). Ce sont des entrées de catégories, hors ruban principal.

`/missions/[id]` reste une route dynamique : `[id]` est un segment paramétré
de l'App Router. Cette propriété décrit la forme de la route et ne remplace
pas son contrôle d'accès, qui est `protected`. Cette route sert au workflow et
aux deep-links ; elle ne devient pas une rubrique primaire.

La route `/actions/history` reste documentée et accessible comme workflow
secondaire protégé hors navigation primaire. Les routes `/sections/route` et
`/sections/weather` restent documentées et accessibles comme
`COMPATIBILITY_REDIRECT` ; elles redirigent vers les panneaux itinéraire et
météo de la `CURRENT_SURFACE` `/actions/new` et restent hors navigation
primaire du bloc Agir.

### Alias et redirections Agir

| Route | Cible | Statut |
|---|---|---|
| `/sections/guide` | `/actions/new?panel=meteo` | `COMPATIBILITY_REDIRECT` ; redirection avec paramètres conservés |
| `/sections/route` | `/actions/new?panel=itineraire` | `COMPATIBILITY_REDIRECT` ; redirection avec paramètres conservés |
| `/sections/weather` | `/actions/new?panel=meteo` | `COMPATIBILITY_REDIRECT` ; redirection avec paramètres conservés |

## Cartographie & Impact

| Route | Fiche | Accès | Palette runtime | Source |
|---|---|---|---|---|
| `/actions/map` | [Carte des actions](./routes/03-cartographie-impact/actions-map/actions-map-README.md) | `public-visible` | sky | `apps/web/src/app/(app)/actions/map/page.tsx` |
| `/methodologie` | [Méthodologie](./routes/03-cartographie-impact/methodologie/methodologie-README.md) | `public-visible` | red, exception `methodologie-impact` | `apps/web/src/app/(app)/methodologie/page.tsx` |
| `/sections/gamification` | [Progression & badges](./routes/03-cartographie-impact/gamification/gamification-README.md) | `auth-disabled-gate` | red, exception `reports-impact` | `apps/web/src/app/(app)/sections/[sectionId]/page.tsx` |
| `/sections/leaderboard` | [Classement public](./routes/03-cartographie-impact/leaderboard/leaderboard-README.md) | `public-visible` ; noindex ; consultation sans compte | red, exception `reports-impact` | `apps/web/src/app/(app)/sections/[sectionId]/page.tsx` |
| `/reports` | [Rapports d'impact](./routes/03-cartographie-impact/reports/reports-README.md) | synthèse publique ; génération/historique compte connecté ; export détaillé tout compte connecté, quota 1/jour | red | `apps/web/src/app/(app)/reports/page.tsx` |
| `/estimateur-token-ia` | [Estimateur token IA](./routes/03-cartographie-impact/estimateur-token-ia/estimateur-token-ia-README.md) | estimation publique ; sauvegarde, imports et historique selon les protections existantes | red, exception `reports-impact` | `apps/web/src/app/(app)/estimateur-token-ia/page.tsx` |
| `/bilans-environnementaux-publics` | [Bilans environnementaux publics](./routes/03-cartographie-impact/bilans-environnementaux-publics/bilans-environnementaux-publics-README.md) | `public-visible` ; consultation publique ; engagement authentifié | secours (fallback explicite) | `apps/web/src/app/bilans-environnementaux-publics/page.tsx` |

### Alias Cartographie & Impact

| Route | Cible | Statut |
|---|---|---|
| `/gamification` | `/sections/gamification` | `redirect` |

## Réseau & Discussions

Le bloc de navigation primaire contient exactement quatre entrées, dans cet
ordre. Feedback reste une destination directe du site et du menu déroulant
Feedback, mais ne fait pas partie de ce bloc.

| Route | Fiche | Accès | Palette runtime | Source |
|---|---|---|---|---|
| `/sections/messagerie` | [Groupes de discussion](./routes/04-reseau-discussions/messagerie/messagerie-README.md) | `auth-blur-gate` | pink | `apps/web/src/app/(app)/sections/[sectionId]/page.tsx` |
| `/sections/annuaire` | [Annuaire des acteurs](./routes/04-reseau-discussions/annuaire/annuaire-README.md) | `public-visible` ; consultation publique ; référencement via un parcours séparé | violet | `apps/web/src/app/(app)/sections/[sectionId]/page.tsx` |
| `/sections/open-data` | [Données publiques](./routes/04-reseau-discussions/open-data/open-data-README.md) | `public-visible` | violet | `apps/web/src/app/(app)/sections/[sectionId]/page.tsx` |
| `/sections/funding` | [Soutenir CleanMyMap](./routes/04-reseau-discussions/funding/funding-README.md) | `public-visible` | réseau-discussions | `apps/web/src/app/(app)/sections/[sectionId]/page.tsx` |
| `/membres/[handle]` | [Profil public facultatif](./routes/04-reseau-discussions/membres-publics/membres-publics-README.md) | `public-visible` ; page accessible uniquement après activation explicite et éligibilité vérifiée | réseau-discussions | `apps/web/src/app/membres/[handle]/page.tsx` |

### Destinations directes conservées hors du bloc

| Route | Fiche | Accès | Palette runtime | Source |
|---|---|---|---|---|
| `/sections/feedback` | [Idées et problèmes](./routes/04-reseau-discussions/feedback/feedback-README.md) | `public-visible` | pink | `apps/web/src/app/(app)/sections/[sectionId]/page.tsx` |
| `/partners/onboarding` | [Onboarding partenaire](./routes/04-reseau-discussions/partners-onboarding/partners-onboarding-README.md) | `protected` | partenaires / réseau | `apps/web/src/app/(app)/partners/onboarding/page.tsx` |

### Alias et redirections Réseau

| Route | Cible | Statut |
|---|---|---|
| `/community` | `/sections/rejoindre-une-action` | `redirect` |
| `/sections/community` | `/sections/rejoindre-une-action` | `redirect` |
| `/messagerie` | `/sections/messagerie` | `redirect` |
| `/open-data` | `/sections/open-data` | `redirect` |
| `/sections/actors` | `/sections/annuaire?tab=map` | `redirect` |
| `/partners/network` | `/sections/annuaire` | `redirect` |
| `/partners/network/pepite` | `/sections/annuaire` | `redirect` |
| `/sections/dm` | `/sections/messagerie?tab=dm` | `redirect` gérée dans la route dynamique |

## Apprendre

| Route | Fiche | Accès | Palette runtime | Source |
|---|---|---|---|---|
| `/learn/ateliers` | [Mode Ateliers](./routes/05-apprendre/learn-ateliers/learn-ateliers-README.md) | `public-visible` | apprendre | `apps/web/src/app/learn/ateliers/page.tsx` |
| `/learn/bonnes-pratiques` | [Bonnes pratiques](./routes/05-apprendre/learn-bonnes-pratiques/learn-bonnes-pratiques-README.md) | `public-visible` | apprendre | `apps/web/src/app/learn/bonnes-pratiques/page.tsx` |
| `/learn/comprendre` | [Ordres de grandeur](./routes/05-apprendre/learn-comprendre/learn-comprendre-README.md) | `public-visible` | apprendre | `apps/web/src/app/learn/comprendre/page.tsx` |
| `/learn/sentrainer` | [S'entraîner](./routes/05-apprendre/learn-sentrainer/learn-sentrainer-README.md) | `public-visible` | apprendre | `apps/web/src/app/learn/sentrainer/page.tsx` |
| `/learn/ecole` | [École et ateliers pédagogiques](./routes/05-apprendre/learn-ecole/learn-ecole-README.md) | `public-visible` | apprendre | `apps/web/src/app/learn/ecole/page.tsx` |
| `/learn/empreinte-ia` | [Mon empreinte IA](./routes/05-apprendre/learn-empreinte-ia/learn-empreinte-ia-README.md) | `permanent redirect` | Rapports | `apps/web/src/app/learn/empreinte-ia/page.tsx` |

Note : aucune page canonique `/learn` n'est documentée dans l'état actuel. Le sitemap ne doit pas l'inventer.

## Auth & Onboarding

| Route | Fiche | Accès | Source |
|---|---|---|---|
| `/onboarding` | [Onboarding](./routes/06-auth-onboarding/onboarding/onboarding-README.md) | `auth-entry` | `apps/web/src/app/onboarding/page.tsx` |
| `/sign-in` | [Connexion](./routes/06-auth-onboarding/sign-in/sign-in-README.md) | `auth-entry` | `apps/web/src/app/sign-in/[[...sign-in]]/page.tsx` |
| `/sign-up` | [Inscription](./routes/06-auth-onboarding/sign-up/sign-up-README.md) | `auth-entry` | `apps/web/src/app/sign-up/[[...sign-up]]/page.tsx` |

### Alias Auth

| Route | Cible | Statut |
|---|---|---|
| `/onboarding/localisation` | `/onboarding` | `redirect` |

## Institutionnel & Légal

| Route | Fiche | Accès | Source |
|---|---|---|---|
| `/conditions-generales-utilisation` | [CGU](./routes/07-legal/conditions-generales-utilisation/conditions-generales-utilisation-README.md) | `legal-public` | `apps/web/src/app/conditions-generales-utilisation/page.tsx` |
| `/contact` | [Contact](./routes/07-legal/contact/contact-README.md) | `legal-public` | `apps/web/src/app/contact/page.tsx` |
| `/mentions-legales` | [Mentions légales](./routes/07-legal/mentions-legales/mentions-legales-README.md) | `legal-public` | `apps/web/src/app/mentions-legales/page.tsx` |
| `/politique-confidentialite` | [Politique de confidentialité](./routes/07-legal/politique-confidentialite/politique-confidentialite-README.md) | `legal-public` | `apps/web/src/app/politique-confidentialite/page.tsx` |
| `/politique-cookies` | [Politique cookies](./routes/07-legal/politique-cookies/politique-cookies-README.md) | `legal-public` | `apps/web/src/app/politique-cookies/page.tsx` |
| `/signaler-contenu-illicite` | [Notification de contenu illicite](./routes/07-legal/signaler-contenu-illicite/signaler-contenu-illicite-README.md) | `legal-public` | `apps/web/src/app/signaler-contenu-illicite/page.tsx` |

### Alias légaux

| Route | Cible | Statut |
|---|---|---|
| `/conditions-utilisation` | `/conditions-generales-utilisation` | `redirect` |
| `/en` | `/` | `redirect` |

## Système & Utilitaires

| Route | Fiche | Accès | Source |
|---|---|---|---|
| `/error/429` | [Erreur 429](./routes/08-systeme-utilitaires/error-429/error-429-README.md) | `public-visible` | `apps/web/src/app/error/429/page.tsx` |
| `/preview/actions/new` | [Prévisualisation QA du formulaire canonique](./routes/08-systeme-utilitaires/preview-actions-new/preview-actions-new-README.md) | `standalone local-qa-only` | `apps/web/src/app/preview/actions/new/page.tsx` |
| `/sections/[sectionId]` | pattern dynamique partagé — pas une page autonome | `dynamic` | `apps/web/src/app/(app)/sections/[sectionId]/page.tsx` |

Le pattern `/sections/[sectionId]` est un mécanisme de rendu partagé. Les
sections concrètes `CURRENT_SURFACE` sont inventoriées par leurs routes runtime
ci-dessus et dans le registre des sections ; les `COMPATIBILITY_REDIRECT` n'y
figurent pas et le pattern ne possède donc pas de fiche de page propre.

## Admin & Super-admin

| Route | Fiche | Accès | Source |
|---|---|---|---|
| `/admin` | [Administration](./routes/09-admin-superadmin/admin/admin-README.md) | `admin-like` ; rôle actif admin ou max | `apps/web/src/app/(app)/admin/page.tsx` |
| `/admin/forms` | [Administration des formulaires](./routes/09-admin-superadmin/admin-forms/admin-forms-README.md) | `admin-like` ; capacité `canAccessAdminPage` | `apps/web/src/app/(app)/admin/forms/page.tsx` |
| `/admin/gamification/xp-audit` | [XP Audit](./routes/09-admin-superadmin/admin-gamification-xp-audit/admin-gamification-xp-audit-README.md) | `admin-like` ; `checkAdminAccess()` | `apps/web/src/app/admin/gamification/xp-audit/page.tsx` |
| `/admin/godmode` | [Administration avancée](./routes/09-admin-superadmin/admin-godmode/admin-godmode-README.md) | `max-only` | `apps/web/src/app/(app)/admin/godmode/page.tsx` |
| `/admin/quiz-bank` | [Banque de quiz](./routes/09-admin-superadmin/admin-quiz-bank/admin-quiz-bank-README.md) | `admin-like` | `apps/web/src/app/(app)/admin/quiz-bank/page.tsx` |
| `/admin/services` | [Administration des services](./routes/09-admin-superadmin/admin-services/admin-services-README.md) | `protected` + permissions internes | `apps/web/src/app/(app)/admin/services/page.tsx` |
| `/admin/organizations` | [Mandats des organisations](./routes/09-admin-superadmin/admin-organizations/admin-organizations-README.md) | `admin-like` ; capacité canAccessAdminPage | `apps/web/src/app/admin/organizations/page.tsx` |
| `/admin/relations-institutionnelles` | [Relations institutionnelles](./routes/09-admin-superadmin/admin-relations-institutionnelles/admin-relations-institutionnelles-README.md) | `admin-like` ; capacité canAccessAdminPage | `apps/web/src/app/admin/relations-institutionnelles/page.tsx` |
| `/partners/dashboard` | [Revue des partenaires](./routes/09-admin-superadmin/partners-dashboard/partners-dashboard-README.md) | `admin-like` ; `requireAdminAccess()` | `apps/web/src/app/(app)/partners/dashboard/page.tsx` |
| `/admin/brigade-verte` | [Administration Brigade Verte](./routes/09-admin-superadmin/admin-brigade-verte/admin-brigade-verte-README.md) | `max-only` ; checkCreatorAccess | `apps/web/src/app/admin/brigade-verte/page.tsx` |
| `/admin/brigade-verte/[actionId]` | [Décision de qualification Brigade Verte](./routes/09-admin-superadmin/admin-brigade-verte-action/admin-brigade-verte-action-README.md) | `max-only` ; checkCreatorAccess | `apps/web/src/app/admin/brigade-verte/[actionId]/page.tsx` |

## Print & Export

| Route | Fiche | Accès | Source |
|---|---|---|---|
| `/prints/report` | [Rapport imprimable](./routes/10-print-export/prints-report/prints-report-README.md) | `protected` | `apps/web/src/app/(app)/prints/report/page.tsx` |
| `/prints/brigade-verte` | [Relevé imprimable Brigade Verte](./routes/10-print-export/prints-brigade-verte/prints-brigade-verte-README.md) | `protected` ; deux preuves vérifiées requises | `apps/web/src/app/(app)/prints/brigade-verte/page.tsx` |

## Sections réelles classées par famille visuelle

Ces trois surfaces disposent d'une fiche canonique. Le classement visuel suit les arbitrages produit publiés et reste distinct de la navigation.

| Route | Fiche | Accès | Famille | Source |
|---|---|---|---|---|
| `/sections/recycling` | [Guide du tri](./routes/05-apprendre/sections-recycling/sections-recycling-README.md) | `public-visible` ; détail privé authentifié | `apprendre` | `apps/web/src/app/(app)/sections/[sectionId]/page.tsx` |
| `/sections/compost` | [Compostage](./routes/05-apprendre/sections-compost/sections-compost-README.md) | `public-visible` | `apprendre` | `apps/web/src/app/(app)/sections/[sectionId]/page.tsx` |
| `/sections/climate` | [Impact climat et biodiversité](./routes/03-cartographie-impact/sections-climate/sections-climate-README.md) | `public-visible` | `cartographie-impact` | `apps/web/src/app/(app)/sections/[sectionId]/page.tsx` |

## Routes runtime à raccorder à une fiche

Ces routes sont des pages runtime directes observées sans fiche canonique
actuellement rattachée. Elles restent inventoriées pour que leur présence ne
soit pas confondue avec un alias ou une redirection. Leur statut fonctionnel
existant prime jusqu'à la création de leur fiche.

| Route | Fiche | Accès runtime | Famille | Source |
|---|---|---|---|---|
| `/a-propos` | À rattacher | `public-visible` ; famille à arbitrer | — | `apps/web/src/app/a-propos/page.tsx` |
| `/admin/console` | À rattacher | `protected` ; famille à arbitrer | — | `apps/web/src/app/(app)/admin/console/page.tsx` |
| `/impressions/brigade-verte` | À rattacher | `protected` ; famille à arbitrer | — | `apps/web/src/app/(app)/impressions/brigade-verte/page.tsx` |
| `/impressions/rapport` | À rattacher | `protected` ; famille à arbitrer | — | `apps/web/src/app/(app)/impressions/rapport/page.tsx` |
| `/learn/s-entrainer` | À rattacher | `public-visible` ; famille à arbitrer | — | `apps/web/src/app/learn/s-entrainer/page.tsx` |

## Sources techniques de référence

```txt
apps/web/src/app/**/page.tsx
apps/web/src/lib/sections-registry/config.ts
apps/web/src/proxy.ts
apps/web/src/lib/seo/indexability.ts
apps/web/src/lib/ui/page-families/resolve-page-family.ts
apps/web/src/lib/ui/page-families/exceptions.ts
```

## Maintenance

Après ajout, suppression ou déplacement d'une route :

```bash
npm run audit:repository -- route-drift
```

Le script doit signaler :

- route code absente de l'index ;
- section runtime absente de l'index ;
- route d'index sans runtime ;
- fiche canonique manquante ;
- noyau documentaire incomplet.
