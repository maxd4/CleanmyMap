# Rapports d’impact : index documentaire

Ce dossier sépare les contrats observables (`CURRENT`), les évolutions encore proposées (`PLAN`) et les liens historiques (`COMPATIBILITY`). Le runtime et ses tests priment sur toute formulation documentaire.

La composition « Mon empreinte IA » est également accessible sur [`/estimateur-token-ia`](../estimateur-token-ia/estimateur-token-ia-README.md). Les deux entrées partagent le même composant et conservent l’accès historique `/reports?tab=empreinte-ia`. Un sélecteur commun propose les modes utilisation sans tokens, compteurs connus et fichier de consommation; les formulaires existants restent montés lors des transitions pour préserver les saisies. Les formulaires, importeurs et moteurs existants demeurent les owners des calculs et données. Le créateur reste distinct du fournisseur de déclaration et l'hébergement effectif; les modèles ne sont proposés en local que lorsque les poids ouverts sont explicitement établis. Une identité sélectionnable sans architecture ou référence EcoLogits exacte conserve le repli générique, sans estimation numérique présentée comme propre à ce modèle.

```capture-plan
{"sessionProfile":"benevole","sessionRequirement":"authenticated","views":[{"id":"generation","kind":"tab","query":{"tab":"generation"},"expectedRole":"benevole","dom":{"selector":"nav[aria-label=\"Onglets des rapports\"] a[aria-current=\"page\"]","attribute":{"attribute":"href","contains":"tab=generation"},"text":"Génération"}},{"id":"analysis-summary","kind":"tab","query":{"tab":"analysis"},"expectedRole":"benevole","dom":{"selector":"nav[aria-label=\"Onglets des rapports\"] a[aria-current=\"page\"]","attribute":{"attribute":"href","contains":"tab=analysis"},"text":"Analyse"}},{"id":"analysis-detail","kind":"detail-state","query":{"tab":"analysis","detail":"1"},"expectedRole":"benevole","dom":{"selector":"#reports-analysis-title","text":"Analyse des résultats"}},{"id":"my-files","kind":"section-state","query":{"tab":"files"},"sessionProfile":"benevole","expectedRole":"benevole","businessRequirements":["reportHistoryOwnerFixture"],"dom":{"selector":"summary a[aria-expanded=\"true\"]","text":"Mes fichiers"}},{"id":"public-library","kind":"section-state","query":{"tab":"library"},"sessionProfile":"anonymous","expectedRole":"anonymous","dom":{"selector":"summary a[aria-expanded=\"true\"]","text":"Tous les fichiers"}},{"id":"ai-footprint","kind":"tab","query":{"tab":"empreinte-ia"},"sessionProfile":"anonymous","expectedRole":"anonymous","dom":{"selector":"nav[aria-label=\"Onglets des rapports\"] a[aria-current=\"page\"]","attribute":{"attribute":"href","contains":"tab=empreinte-ia"},"text":"Mon empreinte IA"}},{"id":"service-quotas","kind":"tab","query":{"tab":"quotas"},"sessionProfile":"anonymous","expectedRole":"anonymous","dom":{"selector":"nav[aria-label=\"Onglets des rapports\"] a[aria-current=\"page\"]","attribute":{"attribute":"href","contains":"tab=quotas"},"text":"Quotas des services"}}]}
```

## `CURRENT`

- **Navigation `/reports` :** quatre onglets principaux : Génération, Analyse, Mon empreinte IA et Quotas des services. Dans Génération, `Mes fichiers` et `Tous les fichiers` sont deux sections indépendantes, fermées par défaut. `?tab=files` et `?tab=library` ouvrent respectivement ces sections ; l'historique personnel reste owner-scoped derrière AuthN/AuthZ, tandis que la bibliothèque publiée reste consultable anonymement via sa projection publique. Les chargements de section sont conditionnels. L'alias `pilotage` et les paramètres utiles `detail`, `actionId`, `resumeId` restent compatibles.
- **Empreinte IA :** `/reports?tab=empreinte-ia` réutilise les formulaires, estimateurs, importeurs, API et politiques existants. Pour les architectures publiques dont l'identité et l'édition correspondent exactement au référentiel installé, les paramètres sont résolus depuis EcoLogits; les modèles sans correspondance restent qualifiés selon le registre CMM, avec conservation des identités historiques. Les bornes et avertissements EcoLogits restent des estimations; le centre est par défaut le scénario générique indépendant. La simulation architecturale de `/methodologie` permet un opt-in `CMM_HYPOTHESIS`; les déclarations persistées et recalculs historiques ne chargent pas ces hypothèses. Les facteurs CMM RTE/LBNL, régions inconnues, mesures locales, imports et agrégats conservent leurs contrats. Le calcul demeure anonyme ; l'enregistrement et la confirmation d'import restent privés et authentifiés. `/learn/empreinte-ia` redirige de façon permanente vers cette vue. L'historique privé agrège les valeurs par mois UTC, méthode et facteurs; les budgets token et monétaire restent indépendants. Tout solde budgétaire reste `NA` pendant le chargement, en cas d'erreur, d'historique incomplet, de valeur inconnue ou de période mensuelle non attribuée. La suppression retire le plafond conservé et avance la révision CAS; une recréation doit utiliser cette révision. Les révisions scientifiques sont append-only et ne remplacent ni déclaration ni snapshot original. Les empreintes personnelle, technique CleanMyMap et terrain restent distinctes ; `NA` et les provenances sont préservés.

La méthode CleanMyMap propose le niveau « Données par requête » avant les relevés agrégés. Elle n'accepte une inférence physique qu'avec un identifiant explicite; sessions, tours et réponses avec outils restent agrégés s'ils ne démontrent pas ce niveau. L'export est local et expurgé. Les relevés ccusage sont épinglés à `20.1.3` et demeurent des agrégats partiels; aucun cumul automatique avec les relevés fournisseur n'est fait. Voir le protocole scientifique pour les couvertures et limites.

Pour les agrégats sans contexte mesuré, l'utilisateur active explicitement les hypothèses agentiques CleanMyMap (32k/128k/256k, batch 4/16/64, PUE 1,10/1,20/1,40, KV 8/16 bits); aucun contexte n'est imputé automatiquement aux usages conversationnels. Les contextes hors limite ou les références propriétaires non résolues restent `NA`. Les sensibilités contextuelles et infrastructurelles sont séparées des bornes architecturales, dont le centre est la moyenne géométrique des énergies, sans signification de médiane observée. Le panneau donne la répartition des compteurs, l'énergie GPU/IT/site, les facteurs régionaux compatibles, les contributions complémentaires et les limites; EcoLogits et les traces historiques restent inchangés.

**Volet pédagogique R3 — entraînement et impacts non compensables :** `training-impact.ts` porte seul les références et preuves par phase; `model-catalog.ts` porte les identités stables. Chaque métrique garde provenance, frontière, date/version de source et couverture; PUE, carbone location-based/market-based, eau consommée/prélevée, sémantique des tokens, filiation et benchmarks sont distincts, et les données non publiées restent `NA`. GPU-heures × puissance de pointe reste une estimation dérivée; lorsque Meta indique un ajustement PUE sans publier son ratio, aucun PUE supplémentaire n'est ajouté. Le panneau expose BLOOM pré-entraînement et inférence expérimentale séparément, Llama 3/3.1 avec HumanEval et émissions sans inférer de coût incrémental, Llama 3.2/QLoRA, Gemini Apps mai 2025 et DeepSeek-R1-Distill-Qwen-7B sans énergie inventée. Les ratios exigent identité/version, phase et frontières qualifiées et compatibles. Les allocations et amortissements personnalisables restent fictifs, éphémères et hors bilan; économies par tâche et effet rebond sont séparés. Rien n'est ajouté à l'empreinte individuelle, aux quotas, objectifs, historiques ou XP, et les tokens ne représentent pas des ratios de pollution. Le panneau restitue neuf dimensions bilingues avec dates et limites de sources, sans score ni attribution personnelle.

Le calcul rapide présente une référence hydrique OpenAI par interaction déclarée, séparée du bilan personnel. Les scénarios par tokens présentent, si l'eau directe du scénario bas cloud manque et l'énergie IT est connue, une référence directe fondée sur le rapport des moyennes OpenAI. Les facteurs, limites et versions relèvent du protocole scientifique; aucune persistance ni compensation n'est introduite.

Depuis la vue Empreinte IA, le panneau V2 mène à la méthodologie et aux ressources `/learn/comprendre`, puis propose les parcours existants `/sections/rejoindre-une-action` (lecture publique, inscription protégée), `/actions/map` (carte publique) et `/actions/new` (proposition volontaire). Ces liens n'enregistrent ni l'estimation ni un objectif ; l'inscription et la confirmation relèvent des Actions. La page Comprendre renvoie au calculateur via `/reports?tab=empreinte-ia`. Le Dashboard privé complète le circuit par ses liens Apprendre et Méthodologie.

### Contributions climatiques et comparaison cloud

Le profil central sélectionné ou l'estimation directe alimente un panneau
commun avec `/methodologie`: émissions opérationnelles France/USA à énergie
site constante, montant indicatif de contribution, retrait ou projet à
financer, distance automobile pédagogique et liens d'engagement. Le panneau
est limité au cloud et ne modifie aucun snapshot; les prix et les offres sont
datés et sourcés. La visualisation de recyclage suit la composition et les
fractions du solveur V2, et affiche la masse illustrative actuelle et France
pour les seuls bénéfices connus; les inconnues restent visibles. Voir le
protocole scientifique pour les périmètres et limites.

### Scénario de collecte V2

Le registre de traitement annexe distingue ordures résiduelles additionnelles, autres flux non recyclés, refus potentiels avant traitement et pertes après traitement. Les scénarios Paris/France, émissions induites, valorisation énergétique et suivi avant/après des déchets sont indépendants du bénéfice BNR et du bilan net contre abandon (NA). Voir le protocole scientifique.

Le panneau commun distingue les statistiques de recyclage et de captage territoriales, sans les appliquer automatiquement aux matières de rue. Le flux résiduel additionnel et sa destination sont éditables; le graphique relit la composition totale V2, sans crédit BNR pour l’incinération ni bilan net inventé. Voir le protocole scientifique.

Le panneau de décision V2 reçoit au choix l'estimation courante non enregistrée
ou un seul snapshot `ACTIVE` appartenant à l'utilisateur. Il ne somme pas les
déclarations, n'associe pas une estimation au scénario méthodologique d'un
million de tokens et n'écrit pas dans l'historique. Une réimportation réussie
rafraîchit la liste depuis l'API owner-scoped.

Les objectifs carbone comparatif, eau nette ACV et nombre entier de mégots
restent indépendants. Une eau ACV sans facteur comparable vaut `NA`; 500
L/mégot décrit seulement un risque hydrique conventionnel. Le panneau permet
de déclarer les parts de masse des neuf catégories canoniques, puis de régler
par matériau les fractions orientées vers une destination, traitées et
incorporées. Le reliquat de composition reste inconnu; les restitutions
distinguent les masses collectées, orientées, traitées et réincorporées, ainsi
que contributions connues, couverture caractérisée et bilan complet `NA` si
incomplet. Les 19 catégories terrain restent reliées au catalogue existant.
Une catégorie observée ne prouve ni collecte ni composition ni recyclabilité;
les flux dangereux ne sont pas calculés par la filière ordinaire. Le verre
caractérisé requiert une confirmation de collecte sûre. Les résultats restent
pédagogiques, ne créent aucune déclaration ni contribution de gamification et
ne revendiquent aucune compensation.
- **Quotas des services :** `/reports?tab=quotas` utilise les projections publiques et la présentation existante. Sa consultation ne déclenche pas de capture fournisseur. Méthodologie conserve les sources, explications et l'ancre historique `#quota-services`, avec accès à la vue interactive.

- `POST /api/reports/ai-export` sert les configurations `single_action` et
  `multi_action` avec le même contrat strict, la même sélection canonique et
  les mêmes builders que la génération de rapport. Il produit un unique
  Markdown téléchargeable sans renderer PDF, historique ni appel IA. Les rôles
  serveur `admin` et `max` disposent d'un quota Markdown indépendant de 10
  exports par jour civil `Europe/Paris`; les autres rôles gardent le rate limit
  existant sans quota journalier Markdown. `Générer les consignes IA` ouvre un popover de confirmation et
  le bouton `Générer` appelle uniquement cet endpoint. Sur ordinateur le fichier
  s'ouvre dans un nouvel onglet avec un lien de téléchargement de secours; sur
  téléphone le téléchargement utilise le nom fourni par la route. Le limit API
  de 5 demandes par 60 secondes reste appliqué.
  `Générer le rapport PDF` est utilisable par les rôles serveur `admin` et
  `max`, avec un quota quotidien indépendant de 10. Les autres rôles le voient
  verrouillé; l'action `Générer` y est désactivée. Le quota PDF reste d'un
  export quotidien pour les autres rôles. Routes et renderer restent dans le
  code.
  Les deux fenêtres affichent une page type synthétique identique pour tous et
  une estimation indicative du nombre de pages; pour Markdown, elle concerne
  le PDF associé. Le téléchargement Markdown reprend la configuration courante
  et reste disponible après consommation du quota PDF.
  `/actions/history` expose aussi son export IA confirmé et le bouton PDF sous
  la même admissibilité mono-action. La projection exclut
  les lignes libres et les identifiants directs. Son JSON v2 porte une
  projection structurée allowlistée issue des builders : contexte enuméré,
  déroulement agrégé, participation, mesures, analyses, KPI stables, unités,
  statuts, provenances, couverture et facteurs/version lorsqu'ils sont
  disponibles. Les valeurs nulles restent `UNKNOWN`, distinctes de zéro.
  La route renvoie `private, no-store` ; un dépassement de taille est refusé
  sans troncature.

- [Contrat de l'export Markdown IA](../../../../features/reports/ai-markdown-export.md) : structure effective, paramètres et limites `CURRENT`, avec le pipeline de rédaction par modèle explicitement `PLAN`.
- **Formats distincts :** le bouton IA télécharge un brief Markdown sans appel de modèle ; le PDF natif utilise le renderer officiel. Dans l'historique, JSON/CSV relisent le snapshot immuable et ne recalculent pas les actions. Aucun de ces formats ne rend l'export IA CURRENT comme une génération de rapport ou une rédaction par IA.

- [Master Pack](../../../../features/reports/master-pack.md) : **repère de chapitres**, borné aux constantes et à leurs consommateurs vérifiés. Il n'est pas la preuve que le PDF produit par `/reports` contient exactement ces chapitres.
- [Présentation détaillée](./reports-presentation-detaillee.md) : parcours, surfaces et limites fonctionnelles de la page.
- Cette fiche est la référence canonique de `/reports` : accès, onglets, modules réellement exposés, quota, historique et états.
- **Analyse à la demande CURRENT :** l'ouverture de `/reports?tab=analysis` affiche d'abord la synthèse publique légère issue de `loadReportsPublicSummary`. Elle ne charge pas `loadReportsAnalysisData`, ses séries mensuelles, ses comparaisons secondaires ni ses sources avancées. Le bouton « Afficher les analyses détaillées » navigue vers `/reports?tab=analysis&detail=1` avec le prefetch désactivé ; cet état explicite charge alors le modèle d'analyse canonique, ses périodes, filtres, scopes, avertissements et valeurs inconnues existants. Un lien direct vers `detail=1` reste pris en charge côté serveur.
- **Modèle et calculs :** `apps/web/src/lib/reports/report-model/` et `apps/web/src/lib/reports/master-pack/`, selon les consommateurs réels.
- **Effectifs et collecte CURRENT :** les rapports distinguent les personnes présentes (`volunteers_count`), les ramasseurs déclarés (`collectors_count`) et les unités de participation pondérées existantes. La disponibilité des décomptes de ramasseurs accompagne leur somme : un total partiel n'est pas présenté comme complet, `NULL` reste inconnu et zéro reste une valeur connue. Les ratios de masse ou de mégots par ramasseur sont des moyennes calculées depuis des mesures collectives divisées par les seuls décomptes positifs connus ; les mesures individuelles des participants ne sont pas agrégées dans ces rapports.
- **Inclusion CURRENT :** les rapports comptent les aménagements `DECLARED` et les attestations `OBSERVED` séparément. Une observation n'est comptée que si son identité stable et l'empreinte de définition correspondent encore à la mesure préparée ; une mesure modifiée, supprimée ou associée à une autre version d'itinéraire ne conserve pas son ancienne attestation. La date observée ne peut pas être future. Les rapports ne lisent pas les demandes privées d'accompagnement et ne présentent ni déclaration comme observation, ni attestation comme preuve de présence ou certification d'accessibilité.
- **Génération et historique `/reports` :** `apps/web/src/components/reports/reports-web-document.tsx`, `apps/web/src/lib/pdf-export/`, `apps/web/src/app/api/reports/generations/` et tests associés. Les frontières client/serveur comptent pour la confiance accordée aux résultats.
- **Mes fichiers CURRENT :** l'onglet voisin `Mes fichiers` remplace l'historique embarqué dans le générateur. Il liste toutes les générations owner-scoped via `GET /api/reports/generations`, avec pagination serveur, recherche de titre, filtre de période, filtre de thème (`Impact`, `Scientifique` ou `Non enregistré` pour les anciennes lignes), tri chronologique et métadonnées de génération. `Voir`, `Télécharger PDF`, `Imprimer`, `Exporter JSON`, `Exporter CSV` et la reprise de configuration relisent le snapshot historique ; ces lectures et téléchargements ne consomment pas le quota. Le propriétaire dispose aussi des commandes explicites `Publier dans Tous les fichiers` et `Retirer de la bibliothèque`.
- **Fraîcheur des listes filtrées CURRENT :** `Mes fichiers` annule une lecture précédente lorsqu'une nouvelle soumission de filtres ou de pagination démarre et n'applique qu'une réponse correspondant à la dernière demande. L'état de chargement et l'erreur restent explicites ; une réponse obsolète ne remplace pas la page courante.
- **Tous les fichiers CURRENT :** cette bibliothèque affiche uniquement les PDF volontairement publiés, via une projection serveur sûre et paginée (`GET /api/reports/library`). Les rapports privés, révoqués, leurs snapshots et leurs métadonnées non projetables restent invisibles. La consultation et le téléchargement passent par le serveur, qui vérifie la publication active et l'artefact exact du bucket privé ; aucun accès Storage direct ni quota de génération n'est exposé. Le titre, la période, le périmètre autorisé, le thème et la date de publication sont affichés ; l'auteur reste absent tant qu'un affichage public explicite n'est pas autorisé. Une révocation empêche les nouveaux accès CleanMyMap, sans prétendre annuler des octets déjà téléchargés.
- La bibliothèque publique applique la même discipline de fraîcheur que l'historique : une nouvelle recherche, un filtre ou une pagination annule la lecture précédente, et seule la réponse de la dernière demande peut remplacer la page affichée.
- **Reprise de configuration CURRENT :** `Reprendre la configuration` charge côté serveur une génération owner-scoped puis alimente les states et validations du générateur existant avec les paramètres réellement conservés : scope, valeur, période, bornes personnalisées, niveau, modules, filtres avancés et thème lorsqu'il est historisé. Une période relative affiche les bornes absolues du snapshot mais renverra la période relative courante lors d'une nouvelle génération ; une période personnalisée conserve exactement ses deux bornes civiles. Les champs absents d'un snapshot legacy restent explicitement inconnus et ne sont pas remplacés par une provenance historique inventée. Un scope ou une action devenu inaccessible est signalé et bloque la génération jusqu'à une nouvelle sélection admissible. La nouvelle génération repasse par `POST /api/reports/generations`, ses validations, ses sources canoniques et son quota quotidien ; elle crée une ligne indépendante et ne modifie jamais le snapshot source.
- **Génération multi-actions CURRENT :** `POST /api/reports/generations` reçoit une entrée `multi_action` typée avec période, scope, filtres avancés et composition. Après l'AuthN, le rate limiting et la validation structurelle, la disponibilité du quota quotidien est consultée avant la résolution coûteuse des sources ; ce précontrôle est indicatif et la réservation atomique finale reste obligatoire pour protéger les générations concurrentes. Le corpus public exige `approved`, `visible`, publié et `post_action_complete`, est chargé par pages stables dans le budget configuré, et toute projection indispensable absente ou page en erreur provoque un refus fail-closed. La couverture communautaire distingue une source indisponible d'un corpus partiel ; une limite atteinte est signalée et ne produit pas de KPI présentés comme exhaustifs. Les événements, filtres et KPI sont résolus et calculés côté serveur depuis les sources canoniques ; les KPI ou snapshots envoyés par le navigateur sont rejetés.
- **Filtres avancés CURRENT :** le panneau est fermé par défaut et couvre la qualité/provenance, les bornes de masse et de mégots, les catégories structurées fiables, la géométrie et la preuve photographique finalisée. Les seuils sont inclusifs et `null` ne satisfait jamais un seuil. Le filtre photo agrège exclusivement `public.action_media` avec `upload_state = ready` dans une projection serveur limitée aux identifiants, après contrôle du propriétaire lisible ; une preuve d'un tiers rend la source indisponible. Aucun objet privé, chemin Storage ou URL signée n'est envoyé au navigateur. Une indisponibilité de cette source refuse explicitement une génération qui demanderait le filtre photo. Les familles organisations, campagnes, liens GPS-action, scores avant/après, surface et fidélisation restent `PLAN`.
- **Périmètre et couverture CURRENT :** la période puis le scope sont résolus avant les filtres avancés ; aucune combinaison ne peut élargir le scope. Le résumé, l'aperçu, la génération serveur et le snapshot partagent le même ensemble filtré. Le résumé affiche le nombre d'actions admissibles et la plage réellement disponible ; `isTruncated` conserve une couverture partielle explicite.
- **Rendu livré :** le HTML officiel reste l'unique source de composition. `Voir` ouvre ce HTML depuis le snapshot validé ; `Télécharger PDF` appelle `GET /api/reports/generations/[id]/pdf`, convertit ce même HTML en véritable PDF A4 par Chromium Node et renvoie `application/pdf` en pièce jointe. Le binaire est conservé dans le bucket privé `reports` sous une clé déterministe par génération, thème et version effective du renderer ; une contrainte unique évite les rendus concurrents et les écrasements. Une réservation `rendering` expirée est récupérable atomiquement via le lease `updated_at`, tandis qu'une réservation active reste en attente. Une ligne `ready` n'est réparée qu'après une absence Storage confirmée ; une panne temporaire n'est pas assimilée à une suppression. `upsert: false` réconcilie un objet déjà présent sans l'écraser. `Imprimer` reste le parcours HTML d'impression. Si le moteur, Storage ou le snapshot est indisponible, l'interface affiche un échec explicite et ne substitue pas un PDF simplifié.
- **Partage externe CURRENT :** depuis l'historique, le propriétaire peut ouvrir « Créer un lien de partage », vérifier la fiche du rapport, le périmètre, la période, le thème et la version effective du renderer, puis choisir une expiration bornée (1 heure à 30 jours). La création est refusée si la variante PDF n'est pas déjà `ready` et confirmée dans Storage ; elle ne rend pas le rapport public par défaut et ne consomme pas le quota de génération. Le jeton bearer est imprévisible, stocké uniquement sous forme de hash, lié à `generationId`, à l'artefact, au thème et au renderer. `GET /api/reports/shared/[token]` revérifie à chaque accès l'existence, l'expiration, la révocation, la correspondance de variante et le fichier privé, avec rate limiting, `no-store`, `noindex` et sans URL Storage signée exposée. Le lien sert uniquement le PDF communiqué, sans JSON/CSV ni nouvelle lecture métier ; le propriétaire peut le révoquer et une révocation bloque les nouveaux accès. Le token brut n'est affiché qu'une fois et ne doit pas être copié dans un espace public.
- **Périodes CURRENT :** `thirty_days`, `three_months`, `six_months`, `twelve_months`, `current_year`, `full_history` et `custom_range`, ainsi que leurs choix civils versionnés `*_v2`. L'identifiant historique `six_months` désigne six mois calendaires glissants en UTC jusqu'à l'instant de génération ; `first_half_year_v2` désigne le 1er janvier au 30 juin de l'année civile courante en `Europe/Paris`. Une période personnalisée porte des bornes civiles inclusives `YYYY-MM-DD`, interprétées en UTC sur la date métier `dates.observedAt`.
- **Scopes CURRENT :** `global`, `account`, `association` et `arrondissement`. Un scope est accepté seulement s'il existe dans le corpus public résolu côté serveur. Un nom d'association n'établit aucune appartenance organisationnelle ni permission privée ; faute de relation canonique dans `community_events`, les indicateurs d'événements d'un scope association restent explicitement non attribuables (`n/a`).
- **Compatibilité des niveaux de détail :** les snapshots et consommateurs PDF historiques conservent `concis`, `default` et `exhaustif`. Sur le parcours actif Markdown, ces valeurs ne sont plus proposées : `concis` correspond au mode `Une page`, tandis que `default` et `exhaustif` correspondent à `Par défaut`, sans réécriture du snapshot.
- **Hiérarchie PDF CURRENT :** le renderer officiel reprend, lorsque les données sont disponibles, la séquence synthèse exécutive, résultats terrain, périmètre/identification, impacts et proxys qualifiés, qualité/couverture, méthode et limites, puis participation et mobilisation agrégées ou annexes pertinentes ; cartographie, contexte, communauté et tendance mensuelle détaillée s'insèrent selon leurs modules. La composition est produite par `buildPdfData()` et non par les constantes Master Pack. Un module désactivé est absent ; les calendriers prévisionnels sont exclus de ce document et les annexes sans ligne utile sont omises. Les recommandations opérationnelles génériques ne sont pas présentées comme des décisions validées.
- **Sémantique et partage CURRENT :** les valeurs calculées, les proxys et les données indisponibles sont distingués dans les libellés et les limites. CO2e, eau, voirie et surface sont des proxys et ne sont pas présentés comme des mesures physiques directes. Une valeur RSVP « oui » décrit une réponse déclarée, pas une présence constatée. Les noms du leaderboard et les identifiants privés ne sont pas exportés dans le document partageable. Depuis l'historique, **Copier la référence**, **Exporter JSON** et **Exporter CSV** relisent le même snapshot owner-scoped ; JSON et CSV n'ajoutent ni lecture d'action ni quota. Un partage externe ne crée pas de nouvelle projection scientifique : il délivre seulement la variante PDF explicitement prévisualisée et partagée par son propriétaire.
- **Entrée mono-action :** depuis `/actions/history`, une action `action` terminée, approuvée, publiée et visible ouvre ce même générateur avec un scope typé `single_action`. Le serveur résout l'action depuis `public.actions`, rejette un changement de statut/visibilité ou une fraude d'identifiant, et réserve le quota une seule fois avant la persistance du snapshot. L'en-tête de `/reports` expose également un lien secondaire vers `/profil/engagement` (« Valoriser mon engagement ») pour l'export bénévole personnel.
- **Partage communication entreprise :** pour une collecte terminée, l'onglet Communication peut demander ce même rapport mono-action par `POST /api/reports/generations`. Les filtres, admissibilité, données et quota restent ceux du générateur officiel ; une collecte privée non admissible est refusée par la résolution serveur, même si elle apparaît dans un workspace entreprise autorisé. Aucun résultat n'est fabriqué par l'interface.
- **Relecture :** la première page affichée est un aperçu partiel, distinct du PDF complet. « Voir », « Télécharger PDF » et « Imprimer » relisent le snapshot serveur ; le premier téléchargement crée l'artefact PDF puis les suivants récupèrent le même fichier, y compris après une interruption réconciliable du rendu ou une disparition Storage confirmée. La relecture ne recalcule pas les données actuelles, ne crée pas de ligne de génération et ne consomme pas de quota de génération. Sur mobile, le bouton de téléchargement partage le fichier avec l'API native lorsqu'elle accepte les fichiers, sinon il télécharge le PDF.
- **Snapshots CURRENT :** toute nouvelle génération est un snapshot JSON `snapshotSchemaVersion: 2` complet et cohérent. `snapshotMetadata` conserve `generationId`, `sourceGenerationId` (`null` pour une génération directe), le template `reports-template-v1`, le renderer HTML officiel `official-report-html-v1`, `filtersVersion`, `generatedAt`, la période et ses bornes UTC, le scope résolu, le niveau, les modules, la provenance canonique, les versions proxy/règles qualité réellement produites et la disponibilité des sources. Les snapshots legacy sans version, v1 et les anciens v2 incomplets restent lisibles en compatibilité ; ils ne sont pas silencieusement mis à niveau et un snapshot incomplet ne peut pas être dérivé.
- **Générations directe et dérivée CURRENT :** « Créer une nouvelle version » vérifie l'appartenance du créateur, la compatibilité du snapshot et le quota avant de créer une nouvelle ligne immutable. La dérivation copie le snapshot source, ses unités, valeurs inconnues et sa provenance, ne recalcule pas l'action courante et relie la nouvelle ligne par `sourceGenerationId`. Un renderer ou un contrat historique incompatible produit un refus explicite ; l'original n'est jamais écrasé. Pour les deux parcours, la réservation du quota, la persistance et l'audit de succès sont des phases distinctes : le quota n'est libéré qu'après confirmation de l'absence de persistance. Une insertion confirmée après une réponse de persistance perdue est réconciliée par relecture owner-scoped ; une insertion confirmée suivie d'un échec d'audit conserve le quota, renvoie `persisted: true`, signale explicitement que la génération est enregistrée et tente de tracer l'anomalie sans seconde insertion. Si la relecture reste incertaine, le quota est conservé, la réponse porte `persisted: "unknown"` et le `generationId`, et une relance aveugle est interdite.
- **Reproductibilité :** le snapshot garantit la reproductibilité sémantique des données et libellés ; la ligne d'historique et l'artefact PDF historisent séparément le thème de présentation choisi pour les nouvelles générations et `chromium-official-report-pdf-v1`. Une ligne legacy sans thème reste explicitement `Non enregistré` : aucun thème n'est inventé comme provenance historique. Un binaire `ready` est récupéré à l'identique depuis le bucket privé ; en son absence, le renderer officiel compatible reconstruit un PDF depuis le snapshot, sans recalcul métier ni promesse d'octets originaux. Les versions méthodologiques et scientifiques sont celles exposées par leurs owners runtime (`proxyVersion` et `qualityRulesVersion`) ; aucun facteur n'est dupliqué dans le snapshot comme nouvelle source de vérité.
- [Paramètres de génération](../../../../features/reports/reports-generation-parameters.md) : contrat CURRENT de filtrage des rapports multi-actions ; les familles avancées non livrées restent explicitement PLAN dans ce document.
- [Thèmes PDF historiques et réutilisation scientifique](../../../../features/reports/report-pdf-themes-and-reuse.md) : les historiques PDF conservent les thèmes `impact` et `scientific`, leur métadonnée et les contrats de renderer. Sur le parcours Markdown actif, ils correspondent aux styles `Coloré` et `Noir et blanc, sobre`; ces choix ne modifient aucune donnée, méthode ou limite. Le style n'est pas ajouté au snapshot. « Voir », « Télécharger PDF », « Imprimer », « Exporter JSON » et « Exporter CSV » relisent le même snapshot historique, sans recalcul ni quota ; le partage externe exige une action volontaire du propriétaire, une variante livrée, une expiration et une révocation serveur. Les capacités PDF balisé, PDF/UA et PDF/A restent non revendiquées.

## `PLAN`

- **Bilans RSE organisationnels — implémentation intégrée, réception du LOT 03 en cours :** le scope privé organisation/site/campagne/période utilise le générateur, quota, snapshot et renderer PDF Reports canoniques. L'historique partagé selon les droits actuels propose les PDF et CSV du snapshot; les routes publiques refusent ce scope. La migration `20261129000001_reports_organization_metadata_strict.sql` est confirmée dans l'historique Supabase lié et ne doit pas être rejouée. Les tests unitaires ciblés du panneau et de la route PDF passent 37/37; les preuves PostgreSQL enrichies et E2E authentifiées du candidat courant restent `PENDING` jusqu'à leur exécution ciblée.
- [Objectifs et progression](../../../../features/reports/impact-goals-and-progression.md) : **autre responsabilité métier**, objectifs persistants, progression collective et surface UX restant à arbitrer.
- [Roadmap priorisée](../../../../product/roadmap-priorisee.md) : ordre et conditions de clôture des chantiers.

## `COMPATIBILITY`

- [Paramètres et objectifs historiques](../../../../features/reports/reports-parameters-and-objectives.md) : ancien index maintenu comme compatibilité, sans seconde source de vérité.

## Frontières non négociables

- Une fonction présente dans le code ne suffit pas à prouver qu'elle est appelée par la page `/reports`.
- Le snapshot de données historiques et l'identité d'un artefact PDF sont deux garanties différentes ; le binaire demandé est réutilisable par sa clé génération/thème/renderer, sans promesse d'identité entre versions de renderer.
- Le scope `single_action` exige une résolution canonique côté serveur et reste verrouillé sur l'action choisie ; les chiffres fournis par le client ne prouvent pas une action réelle.
- Une fenêtre tronquée ou une source optionnelle indisponible reste signalée dans le snapshot ; la source canonique des actions doit être disponible et une fenêtre sans action admissible est refusée avant quota.
- Le corpus multi-actions n'est pas substitué par une projection legacy : si `moderation_visibility`, `published_at` ou `action_phase` ne sont pas vérifiables, aucune génération exhaustive n'est produite.
- Ni les cibles d'objectifs, ni les campagnes ni les nouvelles migrations proposées ne sont requises pour le premier rapport mono-action.

- **Présentation Génération et Analyse :** la sélection (périmètre, période, filtres), la composition, la vérification et l’export sont distingués. Sur `/reports`, le bouton PDF intégré est visible mais indisponible par choix produit; le moteur reste disponible pour ses autres usages. Le parcours actif télécharge un brief Markdown sans appel à une IA. « Par défaut » demande les parties sélectionnées pertinentes; « Une page » demande une synthèse seule et compacte, sans garantir une pagination A4 exacte. Le style et la langue ne changent pas la sélection métier. Le résumé n’assimile ni corpus vide, ni chargement incomplet, ni échec à une couverture intégrale. Analyse détaillée : activité terrain et couverture de chaque mesure, tendances mensuelles puis équivalences et qualité ; les masses/effectifs inconnus ne produisent pas de zéro affiché, les ratios sans dénominateur sont indisponibles, les séries laissent des lacunes quand aucune observation ne les soutient. Les comparaisons environnementales de périodes n’affichent valeurs et variation que si indicateur, unité, méthode, statut de mesure, durée, périmètre, catégorie, agrégation, couverture et provenance sont compatibles; sinon la raison exacte est affichée sans valeur comparée. Les participations cumulées ne sont pas des personnes uniques. Les événements et sources indisponibles sont signalés. Le référentiel KPI reste consultable. Les quotas restent indépendants par format pour `admin`/`max` et le rôle est résolu côté serveur. Voir [synthèse imprimable](../../10-print-export/prints-report/prints-report-README.md), distincte du PDF officiel.

## Accès contextuels

Le bandeau de /reports ouvre le Rapport imprimable (/impressions/rapport) et Impact Climat & Biodiversité (/sections/climate).

## Concision progressive

Les sous-titres génériques répétés par les onglets et sections sont retirés.
Les limites des proxys, les données manquantes et les couvertures restent
visibles avec les indicateurs. Le référentiel KPI est consultable dans un
disclosure natif : ouvert par défaut en mode exhaustif, replié en minimaliste
et sobre.

## Scénarios de collecte théoriques

L'estimation EcoLogits personnelle peut alimenter le solveur V2 depuis une
estimation courante ou un seul snapshot actif owner-scoped. Les imports,
factures, historiques, API, périodes, provenances et règles de déduplication
gardent leurs owners et restent inchangés. Quatre modes réutilisent les moteurs
intégrés : minimiser l'effort, maximiser le bénéfice carbone sous plafond
horaire, prioriser les catégories locales selon les règles de sécurité, ou
personnaliser la répartition mégots/autres déchets. Aucun score de toxicité ni
persistance n'est ajouté; une meilleure position signifie le meilleur résultat
parmi les 101 positions explorées, jamais un optimum global démontré. Les
objectifs théoriques, bénéfices de recyclage conditionnels et collectes
réalisées restent distincts de l'empreinte IA. Les impacts humains, sociaux,
géopolitiques et territoriaux non commensurables sont accessibles dans
`/learn/comprendre`.
# Composition UX « Mon empreinte IA »

Reports réutilise `PersonalAiFootprintContent` avec
[la route de l’estimateur](../estimateur-token-ia/estimateur-token-ia-README.md).
Les deux onglets principaux conservent la saisie. Seul le formulaire tokens
est monté. Les modes hebdomadaire et facture restent visibles et désactivés.
Leur code et leurs données historiques sont conservés.

Le schéma actualisé automatiquement distingue EcoLogits en vert, CleanMyMap en
bleu et la comparaison de collecte V2 en rouge. Les mesures directes et
provenances mixtes restent neutres. Les données inconnues restent NA.
Les paramètres avancés et les traces sont repliés. L’enregistrement privé
reste volontaire et soumis aux permissions habituelles.

### Passage à l’action et rattachement IA

La composition commune propose un plan compact après calcul, avec financement
indicatif, Cleanwalk préremplie depuis la projection V2 et conseils du catalogue.
La comparaison ne constitue pas une compensation. Les objectifs restent
prévisionnels et leur publication exige un partage explicite dans le formulaire
d’action. Aucun résultat de collecte ou récompense n’est créé à ce stade.

L’enregistrement volontaire demande une période si nécessaire. Après connexion,
l’utilisateur choisit son espace personnel, une entreprise autorisée, ou les
deux. Un bilan canonique porte les rattachements privés, contrôlés à chaque
lecture et écriture. Le serveur vérifie la concordance du snapshot affiché.
Les bilans d’entreprise sont accessibles dans la section dédiée des rapports
pour les responsables autorisés. Voir le protocole scientifique pour les
qualifications et les limites.

La composition commune affiche également la carte « Équivalent API », avec ses détails et paramètres tarifaires avancés repliés. Le calcul et les snapshots suivent le [protocole tarifaire](../../../../product/AI_API_PRICING.md).

### Convergence méthodologique

Le formulaire partagé privilégie EcoLogits lorsque les données et l’architecture
le permettent. « Affiner l’estimation » propose l’extension physique cache-aware
CleanMyMap avec les consentements nécessaires. Ouvrir les détails ou renseigner
le prix API ne change pas la méthode. Désactiver l’extension rétablit la référence.
Les incompatibilités et les sensibilités restent qualifiées. Les résultats
environnementaux, la collecte V2, le plan d’action et l’enregistrement utilisent
la même estimation. Voir [le protocole scientifique](../../../../product/SCIENTIFIC_PROTOCOL.md).
