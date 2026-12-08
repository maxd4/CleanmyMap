# Apprendre - Ordres de grandeur

```capture-plan
{"sessionProfile":"anonymous","sessionRequirement":"anonymous public access","views":[
{"id":"default","kind":"default","query":{},"expectedRole":"anonymous","dom":{"selector":"[data-testid=\"learn-comprendre-themes\"] [role=\"tab\"][aria-selected=\"true\"]","text":"Repères","panel":{"selector":"[data-testid=\"learn-comprendre-themes\"] [role=\"tabpanel\"]:not([hidden])","text":"Comment lire un chiffre environnemental"}}},
{"id":"ordres-de-grandeur","kind":"tab","query":{},"expectedRole":"anonymous","dom":{"selector":"[data-testid=\"learn-comprendre-themes\"] [role=\"tab\"][aria-selected=\"true\"]","text":"Ordres de grandeur","panel":{"selector":"[data-testid=\"learn-comprendre-themes\"] [role=\"tabpanel\"]:not([hidden])","text":"Comparer des ordres de grandeur"}},"actions":[{"type":"click","role":"tab","name":"Ordres de grandeur"}]},
{"id":"climat-planete","kind":"tab","query":{},"expectedRole":"anonymous","dom":{"selector":"[data-testid=\"learn-comprendre-themes\"] [role=\"tab\"][aria-selected=\"true\"]","text":"Climat et planète","panel":{"selector":"[data-testid=\"learn-comprendre-themes\"] [role=\"tabpanel\"]:not([hidden])","text":"Climat et limites planétaires"}},"actions":[{"type":"click","role":"tab","name":"Climat et planète"}]},
{"id":"odd","kind":"tab","query":{},"expectedRole":"anonymous","dom":{"selector":"[data-testid=\"learn-comprendre-themes\"] [role=\"tab\"][aria-selected=\"true\"]","text":"Objectifs mondiaux","panel":{"selector":"[data-testid=\"learn-comprendre-themes\"] [role=\"tabpanel\"]:not([hidden])","text":"objectifs de développement durable"}},"actions":[{"type":"click","role":"tab","name":"Objectifs mondiaux"}]},
{"id":"politiques","kind":"tab","query":{},"expectedRole":"anonymous","dom":{"selector":"[data-testid=\"learn-comprendre-themes\"] [role=\"tab\"][aria-selected=\"true\"]","text":"Politiques publiques","panel":{"selector":"[data-testid=\"learn-comprendre-themes\"] [role=\"tabpanel\"]:not([hidden])","text":"Couverture documentaire"}},"actions":[{"type":"click","role":"tab","name":"Politiques publiques"}]},
{"id":"art","kind":"tab","query":{},"expectedRole":"anonymous","dom":{"selector":"[data-testid=\"learn-comprendre-themes\"] [role=\"tab\"][aria-selected=\"true\"]","text":"Art et environnement","panel":{"selector":"[data-testid=\"learn-comprendre-themes\"] [role=\"tabpanel\"]:not([hidden])","text":"Art et environnement"}},"actions":[{"type":"click","role":"tab","name":"Art et environnement"}]}
]}
```

## Fiche canonique

- **Route** : `/learn/comprendre`
- **Fichier(s) source(s)** :
- `apps/web/src/app/learn/comprendre/page.tsx`
- `apps/web/src/app/learn/comprendre/client.tsx`
- `apps/web/src/components/learn/environmental-policy-explorer.tsx`
- `apps/web/src/components/learn/learn-comprendre-ssr-content.tsx`
- `apps/web/src/components/learn/presidential-environmental-archive.tsx`
- `apps/web/src/lib/learning/policies/environmental-policy-filtering.ts`
- `apps/web/src/lib/learning/policies/environmental-policy-registry.ts`
- `apps/web/src/lib/learning/policies/presidential-environmental-filtering.ts`
- `apps/web/src/lib/learning/policies/presidential-environmental-corpus.ts`
- **Type fonctionnel** : page éducative
- **Famille / bloc fonctionnel** : Apprendre (bloc)
- **Statut** : public
- **Contexte nécessaire** : Aucun
- **Objectif utilisateur principal** : Comprendre les notions environnementales et la méthodologie avant de passer à l'entraînement.
- **Action principale attendue** : Lire les cartes de vulgarisation, consulter la méthodologie et ouvrir le quiz.
- **Palette attendue** : famille Apprendre, surfaces jaune clair / orange doux, canvas neutre
- **Scope** : six onglets dans cet ordre : Repères, Ordres de grandeur, Climat et planète, Objectifs mondiaux, Politiques publiques, Art et environnement. Repères est initialement actif. Les panneaux restent montés pour conserver les saisies et filtres ; les panneaux masqués ne sont pas accessibles au clavier. Navigation par flèches, Home et End. Les calculateurs existants sont conservés ; les ressources restent différées. Les fiches politiques non validées restent privées, Monde prioritaire puis France, archives présidentielles inchangées. Les filtres ne sont proposés que si le périmètre contient des fiches publiques.
- **Performance** : wrapper serveur avec metadata de route et ISR à 24 h ; la sélection éditoriale des politiques est effectuée côté serveur et seules les fiches publiées sérialisables sont transmises au composant client ; les interactions lourdes restent chargées à l'approche de leur section via `next/dynamic` et `use-in-view-once`.
- **Réception LEARN-1** : six panneaux réellement interactifs ; flèches, Home/End et focus vérifiés ; les saisies des deux calculateurs, la sélection planétaire, les ODD et le filtre Monde/France survivent aux changements d'onglet. Les modules des graphiques, calculateurs et galerie restent différés tant que leur panneau n'est pas actif et proche de la fenêtre. Navigation vers la méthodologie et l'empreinte IA, puis retour navigateur, vérifiée. Preuve navigateur locale : `npx playwright test --project="local public" e2e/learn-vulgarisation-browser.spec.ts` (2/2 PASS) ; assertions de contraste calculées sur le texte et le fond réellement rendus en thèmes mixte/sombre et modes exhaustif/minimaliste/sobre ; aucune barre de défilement horizontale à 375/768/1440 px, FR/EN. Le comportement de six onglets est porté par `learn-comprendre-tabs.tsx`.
- **État éditorial** : le corpus politique initial non exhaustif reste `in_review` ; aucune fiche ni aucun engagement non validé n'est publié. L'état de réception LEARN-1 ne valide donc pas ce contenu éditorial.
- **Contrat de couleurs** : registre canonique `surface-palette.ts`, surfaces claires #FFF9D6 et #FFE5B6. Contraste des titres sur la surface familiale réellement calculé dans le test navigateur ci-dessus ; cette preuve de page ne clôt pas l'audit global des familles (lot 23 DS-FINAL).
- **Incohérences de couleurs** : Aucune incohérence de couleur détectée avec la règle actuelle.
- **Risque de conflit avec les couleurs existantes** : faible à moyen : le jaune doit rester lisible sans devenir pâle sur fond clair.
- **Organisation pédagogique** : schéma observation/calcul/interprétation ; chiffres dérivés des sources existantes, sans progression fictive ; distinction pollution potentielle / eau consommée ; rapports AR6 datés et sourcés ; neuf limites planétaires selon Planetary Health Check 2026 avec statuts catégoriels, non amplitudes physiques ; 17 ODD avec cibles et indicateurs ; galerie artistique avec sources. Les espaces de chargement ne conservent pas de hauteur minimale après chargement. Aucune nouvelle donnée métier, nouvelle règle de progression ou publication éditoriale automatique.
- La carte dépliable sur les mégots qualifie les études sur la toxicité aquatique, la nicotine dans les sols et les microplastiques de filtres. Elle expose leurs limites, sans coefficient général de toxicité ou de biodiversité, sans estimation d'eau réellement dépolluée et sans transfert de facteur aux sachets de nicotine. Le proxy hydrique demeure distinct de la consommation d'eau ACV.
- **Textes à conserver** :
- Titre de module
- résumés
- ressources
- CTA d'apprentissage
- **Textes à réduire ou supprimer** :
- Paragraphes introductifs trop longs
- double explication
- bulle d'orientation inutile
- **Bulles / cartes / contextes trop nombreux** : Le contenu pédagogique peut rapidement s'alourdir si l'on empile des encarts d'aide.
- **Composants UI concernés** :
- Cards pédagogiques
- chapitres
- ressources
- CTA
- navigation secondaire
- **Captures attendues** : desktop, mobile
- **Priorité de correction** : moyenne

## Politiques environnementales

Le registre unique `environmental-policy-registry.ts` porte les corpus international et France entière, avec Paris conservé comme périmètre futur possible mais sans rubrique autonome. La vue Monde est prioritaire et ne contient que le corpus international ; la vue France est un filtre national du même registre et conserve les décisions françaises réellement rattachées à `FR`. Les décisions européennes applicables en France ne sont pas dupliquées. La publication passe par `ContentValidationRecord` et `assertPublishedContent` : les fiches `draft` ou `in_review` ne sont jamais rendues publiques. Les dates d’adoption, de publication, d’entrée en vigueur, d’application, d’objectif et de déploiement restent distinctes et conservent leur précision (`day`, `month`, `year`, `unknown`) lorsque la source ne permet pas davantage. Les états historiques et d’exécution sont séparés (`modifiée`, `suspendue`, `abrogée`, `exécution non documentée`) ; aucun objectif ou mécanisme ne devient un résultat environnemental observé sans preuve indépendante. La page affiche la couverture non exhaustive et la date de consultation des sources ; elle ne se présente pas comme une actualité en direct. Le BBNJ est limité aux États parties, tandis que l’Union européenne porte explicitement ses 27 États membres.

Le corpus initial comprend onze fiches internationales et cinq fiches françaises : AGEC, tri à la source des biodéchets, Climat et Résilience, accélération des énergies renouvelables et Industrie verte. Les sources officielles et les dates documentaires sont renseignées, mais une revue humaine éditoriale doit encore être enregistrée avant toute exposition publique des décisions. La page sélectionne les fiches publiables dans son wrapper serveur ; le composant client ne reçoit que cette liste sérialisable et importe uniquement les dérivations de filtrage sans registre de contenu. Le registre conserve l’historique des étapes par identifiant stable, version et source ; une publication exige des IDs de sources, versions et jalons non vides et uniques, des `versionId` existants et des `sourceIds` résolus. Un amendement signalé mais non contrôlé reste `needs_review` et n’est pas une nouvelle décision publiée. Le filtre d’année retient une fiche dès qu’un jalon daté correspond à l’année sélectionnée, quelle que soit sa catégorie ; les thèmes exposent une clé stable indépendante du libellé fr/en. Les échéances DPE sont limitées aux conditions documentées par les sources officielles et la disponibilité locale des solutions biodéchets n’est pas déduite de l’obligation nationale. Aucun résultat environnemental, classement, score politique, scraping, actualisation automatique ou comparateur électoral n’est ajouté.

La même page contient une archive présidentielle secondaire pour 2012, 2017 et 2022 : elle affiche le millésime, les candidatures officielles issues des listes institutionnelles et l’origine de la source. Les résultats officiels du second tour identifient François Hollande comme élu en 2012 et Emmanuel Macron comme élu en 2017 et 2022 ; les périodes 2012–2017 et 2017–2022 sont marquées comme terminées, tandis que 2022–2027 est marquée comme mandat en cours. L’élu est placé en première position avec un repère bleu et le libellé « Élu »/« Elected », sans appréciation sur ses engagements environnementaux. Les résultats et dates de second tour sont sourcés par les archives officielles du ministère de l’Intérieur. `secondRoundDate` conserve la date du scrutin, tandis que la date de publication de l’archive ministérielle reste `unknown` lorsqu’elle n’est pas démontrée. `resultProclamationDate` conserve séparément les décisions du Conseil constitutionnel des 10 mai 2012, 10 mai 2017 et 27 avril 2022 ; leurs publications au Journal officiel sont datées respectivement des 11 mai 2012, 11 mai 2017 et 28 avril 2022, avec les URL JORF consultables dans `resultProclamationSource`. Le wrapper serveur produit une projection publique sans champs de validation interne : les candidatures officielles et leurs métadonnées de liste sont transmises au client, tandis que les engagements passent par `getValidatedPresidentialCommitments` et seuls ceux réellement validés sont sérialisés. Toutes les candidatures restent visibles avec un état `not_collected` ou `draft` ; pour 2022, sept professions de foi CNCCEP sont structurées avec page et URL directe, tandis que cinq candidats restent non dépouillés. Le comparateur propose les mêmes engagements par thème ou par candidature, avec un filtre de niveau de documentation, des détails de version/date/limites et un suivi distinct du statut juridique ; il ne conclut jamais à une réalisation ou à un résultat d’impact sans preuve dédiée. Les engagements ne sont rendus publics qu'après validation éditoriale effective via `ContentValidationRecord` ; les entrées préparatoires et les sources seules secondaires, discours ou programmes non revus restent masqués. Le millésime 2027 est prêt à recevoir des sources mais reste vide : aucune candidature officielle, aucun vainqueur ni aucune politique n'est prérempli.

La classification environnementale, lorsqu’elle sera publiée après revue, s’inspire des principes de lecture transversale du Budget vert français sans reproduire sa cotation officielle ni produire un score. Elle distingue l’intention du programme, l’effet attendu et l’effet observé ; elle conserve une classification globale (`favorable`, `unfavorable`, `mixed`, `neutral` ou `undetermined`) et une analyse séparée pour le climat, la biodiversité, l’eau, la pollution, les ressources et les déchets. Chaque domaine doit fournir une source primaire vérifiée, une justification, un mécanisme, des hypothèses, des limites, des incertitudes, un niveau de preuve et une date/relecture humaine. Une ambiguïté reste `undetermined`, une mesure à effets divergents reste `mixed`, et une clé de dédoublonnage empêche de compter deux fois une même mesure reformulée. La classification globale doit rester cohérente avec les six domaines : une preuve insuffisante impose `undetermined`, des effets divergents imposent `mixed` et une justification globale est conservée ; les dates de revue sont vérifiées comme dates civiles valides. Les engagements actuellement préparatoires n’ont aucune classification publiée.

Le bilan de mandat est facultatif pour une fiche validée et ne conditionne pas la publication d’un engagement, notamment pour un candidat non élu. Lorsqu’il est publié, il sépare l’objectif annoncé (quantité et échéance), la décision juridique ou budgétaire, la mise en œuvre administrative et financière, puis le résultat observé (unité, période et source). Les statuts de réalisation, modification ou abandon nécessitent une preuve primaire adaptée ; une décision documentée peut être publiée sans résultat d’impact observé. Un texte adopté ne vaut pas objectif atteint. L’écart n’est renseigné que si un résultat observé vérifié existe et que les indicateurs sont comparables ; sinon il reste non déterminé. Un mandat officiellement en cours ne peut produire qu’un suivi provisoire, jamais un bilan définitif. Les rapprochements vers `environmental-policy-registry.ts` exigent un identifiant de politique existant et une identité confirmée ; sinon ils restent non confirmés. Les mandats 2012–2017 et 2017–2022 peuvent recevoir un bilan documenté, tandis que 2022–2027 ne peut afficher qu’un suivi provisoire daté. Les fiches actuelles ne comportent encore aucun bilan publié.

La vue `Graphiques` réutilise exclusivement les engagements et classifications validés. Elle affiche, par élection et par candidat, les comptes favorables et défavorables, avec les comptes mixtes, neutres et non déterminés séparés ; elle ne produit aucun classement global. Les montants annoncés sont regroupés seulement lorsque devise, année des prix, horizon, périmètre, cadence, statut et provenance directe/estimation sont identiques. Chaque montant conserve son instrument (`investment`, `spending_reduction`, `tax_revenue`, `other`), son statut (`announced`, `voted`, `executed`), sa source, son périmètre et son identité économique (`aggregationKey`). Les enveloppes identifiées comme exclusives restent séparées et une même identité économique n’est comptée qu’une fois, même avec plusieurs IDs locaux ou plusieurs engagements. Les références concordantes sont distinguées des références qui déclarent un montant divergent : ces dernières restent traçables, avec leurs propres bornes, mais ne corroborent pas l’enveloppe affichée et ne sont jamais additionnées. Une estimation doit exposer explicitement formule, variables, unités, hypothèses, références, exclusions et incertitude, porter le libellé `Estimation CleanMyMap` et rendre sa méthode consultable. Une réduction négative exige une base budgétaire explicite ; une borne supérieure inconnue reste affichée comme telle ; l’absence, le doublon ou l’incompatibilité d’une donnée est compté dans la couverture, jamais converti en zéro. Les valeurs textuelles et catégories sont rendues accessibles sans dépendre du rôle graphique.




## Références legacy

- Référence legacy non versionnée dans le dépôt actuel ; consulter les documents canoniques de cette page et ne pas recréer l'ancien chemin.

## Notes d'audit

- Cette fiche est la source de vérité canonique pour la page.
- Les dossiers legacy de `documentation/pages_site/` restent lisibles pour transition, mais ils ne sont plus la référence principale.

## Accès contextuel

La carte « Ordres de grandeur » fournit un accès à Climat et planète (/sections/climate).
