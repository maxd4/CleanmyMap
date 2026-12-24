# Actions manuelles restantes pour le SEO

Ce fichier liste ce qui ne peut pas être livré uniquement par du code dans ce dépôt.

## État Search Console

La propriété `https://cleanmymap.fr/` est ACTIVE et validée dans Google Search
Console. La homepage est indexée et Google reconnaît la canonical
`https://cleanmymap.fr/`.

La validation initiale de la propriété et son activation ne sont plus des
actions à réaliser dans ce lot documentaire. Search Console reste toutefois un
service externe : aucune de ses actions ne peut être déclarée exécutée par les
tests locaux ou par un déploiement.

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
   et les données de performance. L'API Search Analytics est la source à
   privilégier pour préserver les associations entre dimensions. Accorder
   uniquement le scope OAuth de lecture
   `https://www.googleapis.com/auth/webmasters.readonly` ; ne jamais enregistrer
   ni publier de jeton ou d'identifiant OAuth.
2. Interroger la propriété avec les dimensions conjointes `date`, `query`,
   `page`, `country` et `device`, et les métriques `clicks`, `impressions`,
   `ctr` et `position`. Conserver une ligne par combinaison retournée. Ne pas
   joindre des exports séparés par requête et par page comme s'ils décrivaient
   les mêmes impressions.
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
