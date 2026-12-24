# Actions manuelles restantes pour le SEO

Ce fichier liste ce qui ne peut pas être livré uniquement par du code dans ce dépôt.

## Observations historiques Search Console

Des observations antérieures rapportent la propriété `https://cleanmymap.fr/`
validée dans Google Search Console, l'accueil indexée et la canonical reconnue.
Elles sont historiques; faute de date et de preuve de session conservée, elles
ne décrivent pas l'accès actuel ni l'état actuel de Google.

La validation initiale de la propriété et son activation ne sont pas des
objectifs de ce lot. Search Console reste toutefois un service externe : aucune
de ses actions ne peut être déclarée exécutée par les tests locaux ou par un
déploiement.

Un message « vous n'avez pas accès à cette propriété » établit le refus du
compte affiché, pas l'indisponibilité générale de Search Console ni l'état des
autres accès autorisés. Avant de signaler un blocage :

1. vérifier le compte Google actif et la propriété sélectionnée;
2. examiner les autres profils Chrome et sessions déjà autorisés pour la
   mission, puis la liste des propriétés accessible dans Search Console;
3. vérifier si une intégration API de lecture ou une CLI déjà configurée peut
   effectuer la même inspection;
4. si toutes ces voies pertinentes refusent l'accès, rapporter précisément
   `PROPERTY_ACCESS_UNAVAILABLE` pour les sessions/intégrations vérifiées et
   demander seulement l'accès minimal ou l'action interactive nécessaire.

Ne pas créer de credentials, ajouter de scope OAuth, modifier les permissions,
extraire des cookies ou traiter le refus d'une session comme preuve d'une panne
du service. En attendant l'intervention, poursuivre les contrôles SEO locaux et
publics indépendants. La mention historique ci-dessus ne prouve pas l'accès du
compte actuellement connecté.

## SEARCH_CONSOLE_MONTHLY

- [ ] Consulter Google Search Console pour `https://cleanmymap.fr/`.
- [ ] Vérifier `Pages / Indexation`.
- [ ] Comparer les pages découvertes, indexées et exclues.
- [ ] Examiner les motifs d'exclusion nouveaux.
- [ ] Vérifier les erreurs d'exploration.
- [ ] Vérifier `Sitemaps` et l'état de `sitemap.xml`.
- [ ] Inspecter les nouvelles pages publiques stratégiques publiées durant le mois.
- [ ] Demander manuellement une indexation uniquement lorsqu'un changement
      important le justifie, pas après chaque commit.
- [ ] Vérifier `Performances`.
- [ ] Relever les principales requêtes Google.
- [ ] Surveiller `CleanMyMap`, les requêtes métier et les éventuelles
      confusions avec `CleanMyMac`.
- [ ] Relever impressions, clics, CTR et positions sans en faire des objectifs
      artificiels.
- [ ] Vérifier Core Web Vitals.
- [ ] Examiner les backlinks et les pages d'origine lorsque pertinent.
- [ ] Consigner les anomalies nécessitant un chantier technique.
- [ ] Créer une fiche Google Business Profile uniquement si l'activité est éligible et si une adresse réelle est disponible.
- [ ] Configurer les redirections au niveau du domaine et de l'hébergement pour garantir une seule URL canonique.
- [ ] Vérifier que `https://cleanmymap.fr`, `https://www.cleanmymap.fr` et les variantes `http` redirigent bien vers l'URL canonique retenue.
- [ ] Obtenir des backlinks éditoriaux depuis des partenaires pertinents avec des ancres naturelles.
- [ ] Publier ou actualiser les mentions de marque sur les profils externes réellement utilisés.

## Export Search Analytics et relance de l'audit SEO

Relancer l'audit stratégique lorsque Search Console dispose d'un historique et
d'un volume d'impressions/clics suffisants pour comparer des groupes de requêtes
et des pages sans tirer de conclusions de quelques impressions isolées. Il n'y
a pas de seuil universel d'utilisateurs : le nombre d'utilisateurs du produit
ne garantit pas à lui seul un volume de recherche exploitable. Adapter les seuils
au volume observé et signaler les groupes trop petits au lieu de leur attribuer
une tendance.

### Export reproductible

1. Utiliser la propriété `https://cleanmymap.fr/`, le type de recherche **Web**
   et les données de performance. Vérifier le compte/profil déjà ouvert et la
   propriété sélectionnée, puis les autres profils/sessions déjà autorisés et
   outils d'intégration réellement configurés. L'API Search Analytics n'est
   utilisable que si un client de lecture déjà autorisé possède le scope
   `https://www.googleapis.com/auth/webmasters.readonly`. Ne demander ni ajouter
   de scope ou permission pour ce relevé; sans API préautorisée, utiliser
   l'interface GSC autorisée ou noter `ACCESS_DENIED`/`NOT_AVAILABLE`. Ne jamais
   enregistrer ni publier jeton ou identifiant OAuth.
2. Interroger la propriété avec les dimensions conjointes `date`, `query`,
   `page`, `country` et `device`, et les métriques `clicks`, `impressions`,
   `ctr` et `position`. Conserver une ligne par combinaison retournée. Ne pas
   joindre des exports séparés par requête et par page comme s'ils décrivaient
   les mêmes impressions. Dans l'interface, pour chaque requête à documenter,
   appliquer son filtre, garder les mêmes dates, type de recherche, pays et
   appareil, puis relever l'onglet Pages; noter le libellé et les filtres
   réellement visibles. Une vue non filtrée ne prouve pas une association.
3. Demander jusqu'à 25 000 lignes par requête et avancer `startRow` par pages
   jusqu'à ce qu'une page soit vide ou plus petite que la limite demandée.
   Respecter les quotas. Si le volume ou les limites internes empêchent une
   extraction complète, découper la période en fenêtres disjointes, relancer
   chaque fenêtre et noter les bornes inclusives/exclusives afin d'éviter les
   trous et doublons. Ne pas prétendre que la pagination restitue les lignes
   que Search Console ne fournit pas.
4. Exporter aussi les totaux de contrôle par période, pays, appareil, page et
   requête. Enregistrer la date d'extraction, le fuseau/période rapportée, le
   type de recherche, les filtres, les dimensions, les métriques, le nombre de
   lignes par page API et les erreurs/limites rencontrées.
5. Garder les exports bruts dans un emplacement local privé à accès restreint.
   Ne pas les commiter dans Git, les joindre à un rapport public, ni inclure de
   données de compte ou de jetons. Dans le bilan, publier seulement les
   agrégats nécessaires et leurs périodes.

L'export CSV depuis l'interface GSC convient pour contrôler un rapport ou
consulter une dimension affichée. Comme les onglets requêtes et pages sont des
rapports distincts, cet export ne remplace pas l'extraction API conjointe
requête/page/pays/appareil. L'API peut omettre des requêtes anonymisées et ne
garantit pas la restitution de toutes les lignes; qualifier cette limite dans
les résultats. La période disponible dépend de l'historique réel de la
propriété; ne pas présenter une sélection d'interface de 16 mois comme preuve
que 16 mois de données ont été retournés.

### Objectifs et méthode d'analyse

Pour une relance suffisamment documentée :

- Classer les requêtes à partir de leur texte brut : marque (`cleanmymap` et
  variantes explicites), génériques, concurrentes (ex. `cleanmymac`) et
  `site:`. Garder `site:` comme contrôle de découverte distinct, jamais comme
  mesure de demande générique. Ne pas classer une requête à partir de la page
  qui lui est associée.
- Analyser les 90 et 28 derniers jours complets et les périodes précédentes de
  durée identique, avec les mêmes filtres; expliquer tout écart de disponibilité.
- Examiner jusqu'à 16 mois uniquement si la propriété possède cet historique,
  pour distinguer tendances durables et saisonnalité. Ne pas comparer des
  périodes partielles à des périodes complètes.
- Conserver les liens exacts requête ↔ URL et segmenter marque/générique,
  France/autres pays, appareils et intention (informationnelle, navigationnelle,
  actionnelle ou autre catégorie justifiée).
- Repérer les requêtes en positions 4–10 et 8–20, les CTR faibles relativement
  aux positions et appareils comparables, les questions et formulations longues,
  les requêtes émergentes, les pages en recul et les répartitions d'une même
  intention entre plusieurs URL. Ajuster les seuils à l'échantillon; un CTR ou
  une position isolés sur quelques impressions ne justifient pas une
  modification.
- Pour chaque piste retenue, vérifier le contenu complet et les composants de
  la page, les métadonnées, HTTP, canonical, robots, sitemap, indexabilité,
  JSON-LD visible et maillage interne. Lire la matrice canonique de routes et
  les tests avant toute proposition. Vérifier les résultats concurrents si cela
  répond à une intention observée, en séparant les faits des hypothèses.
- Limiter la restitution à 15 opportunités maximum. Pour chacune, fournir les
  requêtes et URL liées, la période, clics, impressions, CTR, position,
  intention, diagnostic, priorité et incertitude. Donner le texte complet avant
  et après, son emplacement, les fichiers concernés, les risques et les
  critères de validation; classer les trois meilleures selon bénéfice/effort.
- Ne modifier aucun code avant validation explicite du plan. Après validation,
  changer uniquement les pages approuvées, réutiliser les owners existants,
  ajouter les tests discriminants de metadata/canonical/indexabilité/contenu et
  actualiser la documentation canonique.
- Garder la référence de départ par page et groupe de requêtes. Préparer les
  comparaisons à 4–6 semaines puis 12 semaines avec les mêmes filtres et
  métriques. Examiner clics, impressions, CTR, positions et conversions si
  disponibles; tenir compte de la saisonnalité et des changements Google sans
  attribuer automatiquement l'évolution au correctif.

La sortie de l'audit doit distinguer les données directement observées, les
limites de restitution, les hypothèses, le code éventuellement publié et le
comportement effectivement observé en production. Une validation de plan
n'autorise que les modifications qu'elle approuve.

La revue manuelle de routine est mensuelle. Google recrawl normalement les
pages automatiquement ; les changements mineurs ne nécessitent pas de demande
manuelle d'indexation. Une inspection ad hoc reste pertinente après une
nouvelle page stratégique, une canonical, une migration, une correction
d'indexabilité, une modification majeure de contenu ou un changement
d'identité SEO.

## Ce que le code couvre déjà

- Métadonnées globales et par page.
- `robots.ts` et `sitemap.ts`.
- Données structurées JSON-LD.
- Génération des canonicales dans les métadonnées ; leur cohérence avec les
  redirects et l'alignement runtime restent à vérifier opérationnellement.

Le contrat cible des routes et de leurs axes `ACCESS / SEARCH / DISCOVERY /
CANONICAL` est documenté dans
[`documentation/pages_site/INDEX.md`](../pages_site/INDEX.md). L'alignement
du runtime reste un chantier technique séparé ; cette page ne simule pas son
déploiement.

## Architecture des preuves et matrice des contrôles

Cette page est la source canonique des procédures GSC, du rapport SEO manuel,
des hypothèses et des critères de décision. Les sources route-first, les tests
et le lanceur d'exports restent leurs owners techniques. Aucun collecteur
Search Analytics ni client API/CLI GSC n'est actuellement présent dans le
dépôt. L'export GSC reste une collecte manuelle/API autorisée, distincte des
rapports locaux.

| Contrôle | Source | Commande ou procédure | Périmètre | Automatisation | Preuve attendue | Rapport | Critère de décision |
|---|---|---|---|---|---|---|---|
| Contrat routes et maillage | `pages_site/INDEX.md`, owners de routes et générateur product-surface | `npm run audit:product -- surface --json` | Routes, découverte, liens entrants et incohérences du snapshot Git | Automatique, snapshot Git | JSON avec `executionStatus`, `policyStatus`, `completeness`, portée et findings | Export canonique `artifacts/audit-exports/latest/product-surface.zip`; ne prouve ni HTTP production, ni metadata rendue, ni indexation Google | Corriger seulement une incohérence confirmée dans son owner; rapport incomplet = preuve partielle |
| Indexabilité, robots, sitemap et metadata | `indexability.ts`, `sitemap.ts`, `robots.ts`, layouts/pages et tests SEO Web | `npm run test -w apps/web -- --run src/lib/seo/indexability.test.ts src/app/sitemap.test.ts src/app/robots.test.ts src/lib/metadata-brand.test.tsx` | Contrats du candidat Git | Tests automatisés | Résultat Vitest exact et candidat testé | Sortie de commande; conserver avec les preuves de validation existantes | Un test réussi prouve le contrat local, pas le HTML déployé ni l'indexation |
| Réponse publique et HTML rendu | Routes canoniques de `pages_site/INDEX.md`, serveur public et navigateur | Pour chaque URL, relever GET, redirections et HTML rendu; examiner aussi `/robots.txt` et `/sitemap.xml` | Production, page par page | GET reproductible; inspection du rendu manuelle | Statuts, URL finale, `title`, description, H1, canonical, robots, JSON-LD parseable, liens et présence sitemap | Rapport du run; conserver headers/captures dans l'espace privé restreint | Écart concret au contrat ou à la page publiée; le sitemap seul ne prouve pas l'indexation |
| Indexation et canonical choisie | Search Console, Inspection d'URL | Inspecter séparément `/`, `/learn/comprendre`, `/methodologie`, `/actions/map` et `/reports`; conserver la date, l'URL inspectée et l'état affiché | Production vue par Google | Manuelle, aucune API active dans le dépôt | Indexation, canonical déclarée/choisie, découverte, exploration, dernière exploration et motif éventuel | Résumé de run; export brut privé, sans compte ni credentials | Anomalie technique démontrée; distinguer accès refusé de non-indexation |
| Performance et associations requête–URL | Search Console, Performances/Search Analytics | Export API conjoint décrit ci-dessous; interface possible avec chaque requête filtrée puis onglet Pages | Propriété, période, pays, appareil, requête et page | Manuelle via interface ou API de lecture déjà autorisée | Lignes conjointes et contrôles d'agrégats; noter filtres, dimensions, métriques, période exacte et omissions | Données brutes privées; agrégats et associations vérifiées dans le rapport | Aucune jointure d'exports indépendants; aucune conclusion de demande ou causalité sur quelques impressions |
| Core Web Vitals | GSC et source de mesure effectivement consultée | Noter le rapport, l'origine/périmètre, la période et la classe d'appareil disponibles | Origine ou URL selon la source | Dépend de la source | Valeurs, fenêtre et population réellement affichées | Rapport de run | `NOT_AVAILABLE` si aucune mesure pertinente; ne pas transformer une mesure de labo en métrique terrain |

Pour chaque URL publique, conserver les en-têtes et le HTML GET hors Git dans le
dossier privé du run :

```powershell
curl.exe -sS -L --max-redirs 10 -D headers.txt -o rendered.html `
  -w "%{http_code}`t%{url_effective}`t%{num_redirects}`t%{content_type}`n" `
  "<URL>"
```

La sortie relève le statut final, l'URL effective, les redirections et le type
de contenu. Relire les blocs de réponse dans `headers.txt` pour distinguer
chaque étape de la chaîne. Le HTML de réponse serveur et le DOM du navigateur
sont deux observations distinctes; noter celle qui a été utilisée.

### Format stable d'un rapport de run

Chaque run est autonome et possède un identifiant unique. Ne jamais écraser
l'observation précédente : conserver les résumés datés dans l'espace privé
restreint de l'audit et relier le nouveau run à `previousRunId`. Les archives
canoniques `audit:*` restent celles du lanceur partagé; leur nom `latest` ne
remplace pas l'historique manuel GSC.

Le résumé sérialisable conserve au minimum :

- `runId`, `previousRunId`, `observedAt`, `property`, `searchType`, `source` et
  le périmètre exact;
- pour chaque mesure : `periodStart`, `periodEnd`, filtres, dimensions,
  métriques, appareil, pays, valeur, unité, `status` (`OBSERVED`, `DERIVED`,
  `NOT_AVAILABLE`, `ACCESS_DENIED` ou `NOT_RUN`) et provenance;
- chaque association requête–URL comme une ligne obtenue avec ces deux
  dimensions conjointes ou directement par un filtre GSC, avec les métriques
  et filtres de la même sélection;
- les résultats page par page d'Inspection d'URL, et séparément les résultats
  HTTP/HTML de production, le contrat Git et les tests locaux;
- erreurs, limites, lignes omises, petites tailles d'échantillon et décisions
  prises, sans jeton, identifiant OAuth, adresse de compte ou cookie.

Une absence d'accès ou de données porte son statut et sa cause; elle ne devient
pas une ligne vide ni un résultat `PASS`. Les exports bruts GSC restent privés
et hors Git. Les rapports successifs conservent les observations antérieures;
une nouvelle extraction ne les réécrit pas.

## Registre des hypothèses SEO

Ces observations sont des points de départ, pas des corrections validées. Une
nouvelle revue relie chaque donnée à sa période, ses filtres et sa preuve. Un
accès GSC refusé ne clôt aucune hypothèse.

| Identifiant | Hypothèse | Observation initiale | Preuves nécessaires | Condition de réévaluation | Correction envisagée | Statut |
|---|---|---|---|---|---|---|
| SEO-01 | La navigation de marque peut orienter les impressions vers une page secondaire plutôt que l'accueil. | Relevé GSC antérieur fourni pour `cleanmymap` : 77 impressions, 0 clic, position moyenne 37,4; `/learn/comprendre` 59, `/methodologie` 14, `/actions/map` 2, `/reports` 2. Le graphique disponible allait du 23 septembre au 22 décembre 2026; cela ne démontre ni demande générique, ni cause du CTR, ni saisonnalité. | Nouveau filtre exact `cleanmymap` puis Pages, variantes de marque filtrées de la même façon, accueil incluse, appareils et dates exactes; Inspection d'URL des pages. | Données supplémentaires réellement disponibles et comparables; périodes trop faibles restent non concluantes. | Aucune avant preuve. Corriger d'abord seulement une canonical, indexabilité, identité ou navigation contradictoire démontrée. | `CONDITIONNEL` |
| SEO-02 | Une anomalie technique peut limiter la découverte ou l'indexation d'une URL. | Le document historique dit que l'accueil était indexée avec canonical reconnue, mais aucune Inspection d'URL actuelle n'a été obtenue dans ce run. Les contrats du dépôt ne prouvent pas l'état Google. | Inspection GSC pour les cinq URLs, HTML/HTTP de production, redirections, robots, sitemap et canonical déclarée/sélectionnée. | Une divergence concrète ou un motif d'exclusion est visible et attribuable. | Conserver les mécanismes actuels; correction minimale si le défaut est reproduit et indépendant du volume. | `CONDITIONNEL` |
| SEO-03 | Un positionnement éditorial plus clair de l'accueil pourrait aider les recherches génériques. | Proposition non testée — titre : `Carte citoyenne de cleanwalks et de dépollution`; description : `CleanMyMap est une plateforme citoyenne pour cartographier les actions de dépollution, organiser des cleanwalks et suivre les résultats.` Le layout peut déjà ajouter le suffixe de marque. | Requêtes génériques jointes à l'accueil, volumes/périodes comparables, texte réellement rendu, titre final après template et contenu visible. | Un signal générique suffisant et une incohérence éditoriale réelle concordent. | Garder ces textes comme hypothèses; ne pas ajouter le suffixe si le template le compose déjà. | `CONDITIONNEL` |
| SEO-04 | Un lien pédagogique contextuel depuis le volet pédagogique de l'accueil vers `/learn/comprendre` pourrait clarifier le parcours. | Piste éditoriale; aucune demande générique ni perte d'accès aux ateliers scolaires n'est établie par les impressions de marque. | Inspection du parcours et du contenu rendu, liens entrants/sortants, associations de requêtes pédagogiques et tests de navigation accessibles. | L'intention pédagogique et l'utilité du lien sont démontrées sans remplacer l'accès aux ateliers. | Ajouter un lien seulement s'il correspond au contenu visible, sans supprimer ni masquer le CTA ateliers scolaires. | `CONDITIONNEL` |

## Point d'attention

Ne pas simuler dans le code des actions qui dépendent d'un tiers, d'un accès DNS ou d'une validation humaine. Ces tâches doivent rester dans la gouvernance opérationnelle du site.

## Cadences et gestion des alertes

| Signal | Contrôle | Suite |
|---|---|---|
| Page stratégique absente, 5xx, canonical erronée | HTTP, Search Console, redirects et sitemap | Incident prioritaire si reproduit |
| Baisse durable impressions, clics, positions | Périodes comparables, saisonnalité, contenu modifié | Chantier si cause établie |
| 404, liens brisés, metadata manquante ou duplication | Source de la route, index maître, tests | Correctif ciblé |
| Dégradation Core Web Vitals / UX mobile | Mesures comparables appareil/page | Aucune promesse de gain sans résultat |

**Hebdomadaire facultatif :** test des pages stratégiques lors d'incidents. **Trimestriel :** backlinks, données structurées correspondant au contenu visible, mots-clés, redirects. **Annuel :** revue stratégie, metadata, robots, sitemap et qualité mobile. Une cadence n'est pas une preuve d'exécution.

Outils externes : [Search Console](https://search.google.com/search-console), [Rich Results Test](https://search.google.com/test/rich-results), [Schema.org](https://schema.org). Lint, typecheck et build sont des validations Git et non des preuves d'indexation.
