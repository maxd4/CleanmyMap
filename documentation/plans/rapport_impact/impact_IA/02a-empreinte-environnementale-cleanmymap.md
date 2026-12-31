# Partie II — Empreinte environnementale et matérielle {#partie-ii-empreinte-environnementale-et-materielle}

Cette sous-partie estime l'**empreinte environnementale attribuable au développement de CleanMyMap**. Elle ne décrit pas l'impact mondial de l'intelligence artificielle : les mécanismes physiques généraux — data centers, électricité, eau, semi-conducteurs, matériaux, réseaux et fin de vie — sont traités séparément en [Partie II-B](./02b-ia-data-centers-materiel-acv.md).

L'objectif n'est pas de produire une précision artificielle. Le développement a mobilisé plusieurs comptes, plusieurs fournisseurs, plusieurs services cloud et des périodes dont la télémétrie n'est pas homogène. Le rapport distingue donc les données observées, les données déclarées, les dérivations, les hypothèses de scénario, les proxys environnementaux et les données indisponibles.

Le résultat principal de cette partie est un **ordre de grandeur**, pas une mesure instrumentée exhaustive.

Cette partie applique le cadre méthodologique aux postes d'impact les plus plausibles du projet : usage de l'IA, énergie, carbone, eau, matériel, services numériques et cycle de vie.

## Frontière d'attribution

La logique retenue est la suivante :

```text
II-A
→ quelle activité numérique peut raisonnablement être attribuée à CleanMyMap ?
→ quels ordres de grandeur environnementaux peut-on en dériver ?

II-B
→ quels mécanismes physiques transforment l'activité numérique
  en électricité, carbone, eau, matériel et déchets ?
```

Une statistique mondiale sur les data centers n'est donc jamais appliquée directement à CleanMyMap sans règle d'allocation. De même, un compteur d'usage d'un service ou un volume de tokens ne devient pas automatiquement une mesure en kWh, en CO₂e ou en eau.

## Statut des preuves

Cette partie reprend les six statuts définis en Partie I et détaillés en Annexe B.

| Statut | Définition |
| --- | --- |
| `OBSERVED` | Valeur directement observée dans une source technique ou une télémétrie disponible. |
| `DERIVED` | Valeur calculée à partir d'une observation ou d'une déclaration avec une formule explicite. |
| `DECLARED` | Valeur déclarée par le porteur du projet mais non reconstruite exhaustivement. |
| `ASSUMPTION` | Hypothèse de scénario utilisée pour raisonner. |
| `PROXY` | Facteur ou indicateur comparable utilisé faute de mesure physique directe. |
| `NA` | Donnée indisponible ou non attribuable proprement. |

Une valeur numérique n'est donc pas nécessairement une mesure physique. Inversement, une donnée absente n'est jamais transformée en zéro par défaut.

## Périodes et fenêtres de mesure

Le développement de CleanMyMap a commencé **à la mi-février 2026**. Le périmètre historique du projet retenu dans ce rapport est :

```text
PROJECT_PERIOD
mi-février 2026
→
septembre 2026
```

Un audit complémentaire des services externes a utilisé une fenêtre plus courte :

```text
SERVICE_AUDIT_WINDOW
18 mars 2026
→
18 septembre 2026
```

Cette fenêtre ne doit pas être étendue artificiellement au début du projet :

```text
PRE_18_MARCH_SERVICE_USAGE
UNKNOWN / NOT AUDITED
```

L'absence de données avant le 18 mars ne signifie donc ni absence d'usage ni consommation nulle.

D'autres sous-fenêtres existent à l'intérieur de ce périmètre. En particulier :

```text
CODEX_LOCAL_TELEMETRY
11 juillet 2026
→
18 septembre 2026

VERCEL_VISIBLE_DEPLOYMENT_WINDOW
10 septembre 2026
→
13 septembre 2026
```

Ces fenêtres servent à documenter ce qui est réellement visible. Elles ne doivent pas être extrapolées comme si elles couvraient uniformément toute la durée du projet.

### Couverture de la phase pré-Git

La [chronologie de la Partie I](./01-cadre-perimetre-methodologie.md) rapporte les expérimentations Python / Colab de mi-février, le prototype Streamlit et la transition web. Le témoignage du fondateur décrit plusieurs dizaines d'heures de développement assisté, principalement avec DeepSeek. Les traces Git accessibles commencent le 5 mars 2026 et documentent du code, sans mesurer les usages des services. Les consommations DeepSeek, Google Colab et Streamlit restent `NA` faute de télémétrie exploitable. Les heures déclarées de travail ne permettent pas de calculer des tokens ou une énergie. Cette phase élargit l'incertitude de couverture du bilan. Aucun volume n'est ajouté arbitrairement au scénario de 150 milliards de tokens, et aucun facteur d'extrapolation n'est appliqué.

## Inventaire des usages d'IA réellement mobilisés

### Outils principaux

Le développement n'a pas reposé sur un seul modèle ni sur un seul compte.

| Outil ou famille d'outils | Usage retenu dans l'inventaire | Statut |
| --- | --- | --- |
| DeepSeek — phase expérimentale | assistant principal selon le témoignage du fondateur, volume non quantifié | `DECLARED` pour l'usage, `NA` pour le volume |
| Codex — compte principal | développement, audits, refactorisations, tests, documentation | `DECLARED` |
| Codex — compte secondaire | complément de capacité et sessions de développement | `DECLARED` |
| Google / Antigravity | essais et développement pendant une période limitée | `DECLARED` |
| Windsurf | essais temporaires de plateforme de développement assisté | `DECLARED` |
| Cursor | essais temporaires de plateforme de développement assisté | `DECLARED` |
| Claude Sonnet via AWS | essais et développement pendant quelques semaines | `DECLARED` |
| ChatGPT hors télémétrie Codex | réflexion, rédaction, analyse ponctuelle | `NA` comme volume distinct |
| Génération d'images | environ 130 générations ou modifications | `DECLARED` |
| Modèles exécutés localement | non retenus comme poste significatif du développement | non utilisé comme poste quantifié |

Les versions exactes de modèles utilisées au fil des essais ne sont pas nécessaires au calcul central lorsque la télémétrie ne permet pas de leur attribuer un facteur environnemental spécifique. Le rapport conserve donc la famille ou la plateforme plutôt qu'un numéro de version fragile.

### Pas de clé API comme poste central de développement

Le développement courant de CleanMyMap a principalement utilisé des abonnements, quotas inclus ou outils de développement intégrés. Aucun volume d'API payée n'est utilisé comme base du calcul central de cette partie.

Une dépense financière, un quota ou un compteur de tokens constitue une information d'activité, pas une mesure énergétique.

## Reconstruction de l'activité IA

### Scénario de clôture 2027 — projection au 31 décembre 2026

Le développement effectif couvre environ huit mois. Le scénario historique antérieur retient **150 Md de tokens**. Le scénario actualisé ajoute 10 % au volume Gemini, soit **152 Md de tokens** au total ; la clôture est projetée au 31 décembre 2026. Ces volumes de scénario ne constituent pas une mesure exhaustive par requête.

#### Scénario historique — 150 Md (HISTORY)

| Modèle | Md | Cache lu | Entrée hors cache | Sortie |
| --- | ---: | ---: | ---: | ---: |
| Codex GPT-6 Luna Medium | 100 | 97 % | 2,5 % | 0,5 % |
| Codex GPT-5.4 Mini High | 20 | 96,5 % | 2,5 % | 1 % |
| Antigravity Gemini 3.8 Flash | 20 | 90 % | 9 % | 1 % |
| ChatGPT GPT-6 Sol High | 8 | 70 % | 25 % | 5 % |
| Claude Sonnet 5.5 | 2 | 95 % | 4 % | 1 % |
| **Total** | **150** | **141,8 Md** | **6,88 Md** | **1,32 Md** |

#### Scénario actualisé — GPT-6 Luna High et Gemini Helium Moyen

| Modèle | Md | Cache lu | Entrée hors cache | Sortie | Qualification |
| --- | ---: | ---: | ---: | ---: | --- |
| Codex GPT-6 Luna High | 100 | 96 % | 2,5 % | 1,5 % | `DECLARED` ; raisonnement inclus dans la sortie estimée |
| Codex GPT-5.4 Mini High | 20 | 96,5 % | 2,5 % | 1 % | `DECLARED` |
| Gemini Helium Moyen | 22 | 90 % | 9 % | 1 % | `DECLARED` ; volume +10 % ; calcul indépendant `ASSUMPTION/PROXY` (voir hypothèses dédiées) |
| ChatGPT GPT-6 Sol High | 8 | 70 % | 25 % | 5 % | `ASSUMPTION` |
| Claude Sonnet 5.5 | 2 | 95 % | 4 % | 1 % | `ASSUMPTION` |
| **Total** | **152** | **142,6 Md** | **7,06 Md** | **2,34 Md** | `DERIVED` |

Les volumes ChatGPT (8 Md) et Claude (2 Md) restent hypothétiques. Les autres volumes et toutes les répartitions sont des déclarations de scénario, sans preuve par requête. La part de sortie GPT-6 Luna passe de 0,5 % à 1,5 % pour représenter le raisonnement élevé ; ce ratio est une `ASSUMPTION`, pas une mesure par requête. Le raisonnement inclus dans les sorties n'est pas ajouté une seconde fois. Les 100 EUR d'API ne permettent aucune déduction de tokens.

Dans ce tableau, `DECLARED` décrit les volumes communiqués pour le scénario, `ASSUMPTION` une hypothèse non mesurée, `PROXY` une référence indirecte, `DERIVED` un résultat calculé et `NA` une donnée inconnue. `ASSUMPTION/PROXY` correspond à `HYPOTHESIS/PROXY` dans la convention de cette partie. La confiance du volet cloud est faible ; les bornes testent la sensibilité aux durées de runs, à la puissance et aux consommations mensuelles estimées.

| Résultat IA actualisé | Bas | Central | Haut |
| --- | ---: | ---: | ---: |
| Électricité du site, MWh | 6,16 | 10,33 | 17,10 |
| CO₂e modèle/proxy, t | 2,14 | 3,54 | 5,84 |
| CO₂e avec mix France proxy, kg | 123,11 | 206,68 | 342,06 |
| Eau indirecte US des modèles référencés, m³ | 27,5 | 45,2 | 74,3 |

Le calcul reproduit le modèle analytique et les bornes EcoLogits pour les modèles référencés. Gemini Helium utilise une branche distincte, fondée sur les repères Google et les équivalents de prompts hypothétiques décrits ci-dessous. Les fourchettes sont des scénarios, pas des intervalles de confiance. Les tarifs illustratifs actualisés sont de **18 147,50 USD** avec lecture de cache et **66 870 USD** sans cache. Ils ne représentent ni abonnements ni dépense API réelle.

#### Sensibilité GPT-6 Luna High et Medium

La sortie est fixée à **1,5 %** pour High et **0,5 %** pour Medium, avec les parts de cache et d'entrée hors cache inchangées. Le delta est calculé ainsi : `(Medium - High) / High × 100`. Une valeur négative signifie que la variante Medium a une empreinte modélisée plus basse.

| Borne | Delta énergie, kWh | Delta énergie, % | Delta CO₂e, kg | Delta CO₂e, % |
| --- | ---: | ---: | ---: | ---: |
| Basse | -682,71 | -11,09 % | -238,95 | -11,14 % |
| Centrale | -851,02 | -8,24 % | -297,86 | -8,41 % |
| Haute | -939,58 | -5,49 % | -328,85 | -5,63 % |

#### Gemini Helium Moyen — hypothèse dédiée `ASSUMPTION/PROXY`

Le volume de **22 Md** inclut les anciens essais négligeables de Gemini 3.8 Flash et Gemini 3.1 Pro. Ces essais ne sont pas chiffrés séparément et ne s'ajoutent pas une seconde fois au volume. Le calcul actuel n'utilise pas EcoLogits pour `gemini-helium`.

Google indique pour un prompt texte médian Gemini Apps (analyse ponctuelle de mai 2025) **0,24 Wh full-stack**, **0,10 Wh** dans la méthode plus étroite limitée aux puces actives, et **0,03 gCO₂e full-stack** (0,02 g pour la méthode puces actives). Ces valeurs mesurées chez Google ne sont pas une mesure de Gemini Helium ou d'Antigravity et ne décrivent pas chaque prompt. Elles servent seulement de références de calcul, conformément au [billet Google Cloud](https://cloud.google.com/blog/products/infrastructure/measuring-the-environmental-impact-of-ai-inference).

Google documente pour `gemini-helium` une fenêtre de **1 048 576 tokens combinés**, une sortie standard maximale de **65 536 tokens** par requête (jusqu'à **1 048 576** avec long decode), et une architecture propriétaire non publiée dans les spécifications. L'API a cinq niveaux (`MINIMAL`, `LOW`, `MEDIUM`, `HIGH`, `XHIGH`), mais `MINIMAL` n'est pas proposé dans Antigravity, qui expose quatre niveaux. La référence est le [guide Gemini Helium](https://docs.cloud.google.com/gemini/platform/models/guides/gemini-helium) et l'annonce [Gemini Helium dans Antigravity](https://antigravity.google/blog/gemini-helium-in-google-antigravity).

Faute de nombre observé de requêtes, le script transforme 22 Md de tokens en **équivalents de prompts** sous une hypothèse uniforme de 32 000 / 16 000 / 8 000 tokens par prompt (bas / central / haut). Il applique respectivement 0,10 / 0,24 / 0,24 Wh et 0,02 / 0,03 / 0,03 gCO₂e par équivalent. Les bornes combinent cette sensibilité de longueur avec la différence entre la méthode « puces actives » et la mesure full-stack ; elles ne sont ni des mesures Helium ni des intervalles statistiques.

| Gemini Helium Moyen | Bas | Central | Haut |
| --- | ---: | ---: | ---: |
| Équivalents de prompts, `DERIVED` | 687 500 | 1 375 000 | 2 750 000 |
| Tokens supposés par prompt, `ASSUMPTION` | 32 000 | 16 000 | 8 000 |
| Énergie, kWh | 68,75 | 330 | 660 |
| CO₂e Google proxy, kg | 13,75 | 41,25 | 82,5 |

| Résultat de scénario | Bas | Central | Haut |
| --- | ---: | ---: | ---: |
| Électricité du site, MWh | 11,83 | 19,25 | 31,33 |
| Carbone US, tCO₂e | 4,14 | 6,74 | 10,96 |
| Carbone FR, kgCO₂e | 237 | 385 | 627 |
| Eau indirecte US, m³ | 53,5 | 87,0 | 141,6 |

Ces valeurs historiques 150 Md sont des PROXY issus d'une simulation. Les scénarios bas et haut utilisent les bornes de paramètres actifs des références EcoLogits ; le centre est la moyenne géométrique des deux résultats agrégés. Ce ne sont pas des intervalles de confiance. Voir [Annexe B](./annexes/B-methodologie-calcul-incertitudes.md) pour les hypothèses, limites et sensibilités.

L'équivalent tarifaire standard du scénario 2026 est de **17 312,50 USD** avec lecture de cache et **64 910 USD** sans cache, soit **47 597,50 USD** d'économie théorique. Les abonnements et la dépense API réelle restent distincts. Les coûts d'écriture, de stockage et d'outils ne sont pas inclus faute de données.

### Télémétrie historique locale

Du 11 juillet au 18 septembre 2026, 39 sessions ont été identifiées, dont 33 avec compteurs exploitables (84,62 %). La reconstruction tous projets confondus compte 1 867 497 074 entrées, dont 1 818 120 704 lectures de cache et 49 376 370 entrées hors cache, ainsi que 7 303 361 sorties, soit 1 874 800 435 tokens. Les 2 387 146 tokens de raisonnement sont inclus dans les sorties. Le taux de cache des entrées est de 97,36 %. Les répétitions, resets et diminutions ont été traités lors de la reconstruction. L'attribution exacte à CleanMyMap et le taux sur toute la période restent NA. Ces observations ne sont pas ajoutées au scénario.

### Bilans antérieurs — HISTORY

Les bilans de 15, 20 et 35 Md sont conservés comme scénarios historiques. Le cas illustratif de décembre associait 15 Md Codex déclarés à 5 Md ChatGPT supposés, soit 20 Md consolidés. Voir le [protocole scientifique](../../../product/SCIENTIFIC_PROTOCOL.md) pour ce cas et ses limites. Le scénario 35 Md de septembre associait 25 Md Codex attribués par hypothèse (50 % de 50 Md déclarés sur deux comptes) et 10 Md de token-équivalents pour les autres plateformes. Il utilisait 0,30 kWh par million au centre, soit 10,5 MWh. Les anciens résultats restent consultables dans l'historique Git et les sections historiques de l'annexe B. Ils ne s'ajoutent pas au scénario de 150 Md.

### Calcul reproductible et qualification

Le moteur `cleanmymap-cache-energy` applique le modèle analytique de Vartziotis et al. aux lectures de cache, au préremplissage et à la génération. Le moteur régional applique le PUE de 1,20 à l'énergie IT (GPU et serveur). Le scénario suppose des séquences de 16 000 tokens, un batch de 4 et un KV de 16 bits sur GH200. Le nombre de requêtes est estimé par plafond du nombre total de tokens divisé par 16 000, par modèle. La géométrie GQA dérivée par `deriveHybridArchitecture` est une forme de référence hypothétique.

Les plages actives en milliards de paramètres sont respectivement 3,8–11 ; 56–158 ; 75–200 ; 38–112 ; 29–88. Les paramètres totaux retenus sont 38 ; 56–158 ; 750 ; 375 ; 293 Md. Ces nombres proviennent des estimations EcoLogits installées, avec avertissements sur les architectures propriétaires. Pour le scénario historique, la référence Gemini 3.8 Flash d'EcoLogits cite des pages Gemini 3.6 Flash. Le scénario actuel Gemini Helium n'utilise pas ces paramètres ni cette référence EcoLogits ; son architecture propriétaire reste `NA` et sa branche dédiée utilise les repères de prompts Google comme `ASSUMPTION/PROXY`. Aucune géométrie GQA réelle n'est établie pour ces modèles.

Reproduction depuis la racine avec `node scripts/reports/cleanmymap-impact-2027.mjs` et contrôle par `node --test scripts/reports/cleanmymap-impact-2027.test.mjs`. Le script vérifie les plages contre la version installée d'EcoLogits et signale une dérive. Les facteurs génériques et les snapshots du runtime restent inchangés.

Le carbone est calculé avec 0,35 kgCO₂e/kWh (proxy US) ou 0,020 kgCO₂e/kWh (RTE France 2025). L'eau indirecte US utilise 4,52 L/kWh de site. L'eau directe et la localisation réelle restent NA. Aucune WUE OpenAI n'est appliquée aux autres fournisseurs. Une ACV complète, incluant la fabrication, ne peut être établie à partir de ces seules données.

### Travaux sur le cache

- [Harvard Systems Group](https://systems.seas.harvard.edu/blog/agentic-traces-freeinference/) décrit 209 Md de tokens d'entrée et 12 000 sessions de production ; 97,4 % des entrées des requêtes renseignant le cache sont des lectures. Le périmètre diffère de CleanMyMap.
- [Nixon et al., arXiv:2612.11778](https://arxiv.org/abs/2612.11778) étudient la réutilisation des préfixes et la rétention du KV ; 15 minutes capturent une grande part de la réutilisation pratique de leur trace.
- [Vartziotis et al., arXiv:2611.20873](https://arxiv.org/abs/2611.20873) observent 94,8 % de lectures de cache sur les tokens rapportés dans leur étude. Leur modèle énergétique reste analytique et non validé sur les longs contextes cachés.
- [Yang et al., arXiv:2611.22238](https://arxiv.org/abs/2611.22238) montrent que retirer du contexte peut augmenter le coût avec remise de cache et modifier le nombre d'étapes. Les prix et les boucles agentiques influencent les résultats.

Ces études motivent une sensibilité au cache et au contexte. Elles ne mesurent aucun taux propre à CleanMyMap.

## Génération d'images

Environ **130 générations ou modifications d'images** sont déclarées sur la période de travail.

```text
IMAGE_COUNT = 130 — DECLARED
IMAGE_ENVIRONMENTAL_FACTOR = NA
```

Le rapport ne convertit donc pas ces images en kWh ou en CO₂e avec un coefficient inventé. Leur impact n'est pas nul ; il reste non quantifié dans le total central.

## Services numériques hors IA

L'audit complémentaire permet désormais de remplacer une simple preuve de présence par une **preuve d'usage partielle** pour plusieurs services. Cette amélioration ne permet cependant toujours pas de convertir proprement ces usages en énergie, en carbone ou en eau.

### Vercel

L'audit expose **120 déploiements visibles**, mais uniquement sur la fenêtre disponible du **10 au 13 septembre 2026**.

Il montre également :

- runtime observé : `cdg1` ;
- un build observé : `sfo1`.

Statut :

```text
DEPLOYMENTS_VISIBLE = 120 — OBSERVED
VERCEL_VISIBLE_WINDOW = 2026-09-10 → 2026-09-13 — OBSERVED
RUNTIME_REGION = cdg1 — OBSERVED
OBSERVED_BUILD_REGION = sfo1 — OBSERVED
VERCEL_COMPUTE = NA
VERCEL_BANDWIDTH = NA
VERCEL_ENERGY = NA
VERCEL_CO2E = NA
VERCEL_WATER = NA
```

Les 120 déploiements ne doivent pas être extrapolés à toute la période de six mois. L'API accessible dans cet audit ne fournit pas ici une quantité de compute ou de bande passante permettant une conversion physique défendable.

### Supabase

L'audit confirme un usage applicatif réel, notamment :

```text
FUNNEL_EVENTS = 1 437 — OBSERVED
STORAGE_BUCKETS = 4 — OBSERVED
```

Ces éléments prouvent l'activité du service, mais ils ne donnent pas la consommation physique correspondante :

```text
SUPABASE_COMPUTE = NA
DATABASE_SIZE_AUDITED = NA
EGRESS_AUDITED = NA
SUPABASE_ENERGY = NA
SUPABASE_CO2E = NA
SUPABASE_WATER = NA
```

Le nombre de buckets ne constitue pas un volume de stockage. De même, le nombre d'événements n'est pas une unité énergétique.

### GitHub et GitHub Actions

Sur la fenêtre d'audit **18 mars → 18 septembre 2026**, l'audit compte :

```text
GITHUB_ACTIONS_RUNS_TOTAL = 2 340 — OBSERVED
CI_RUNS = 1 052 — OBSERVED
CODEQL_RUNS = 1 072 — OBSERVED
DEPENDABOT_RUNS = 216 — DERIVED
```

La dernière valeur est obtenue par différence :

\[
2\,340 - 1\,052 - 1\,072 = 216
\]

Ces compteurs décrivent une activité CI réelle et importante. Ils ne fournissent cependant pas une consommation électrique.

Le champ :

```text
billable.total_ms = 0
```

ne signifie **pas** que les runs ont consommé zéro énergie. Il s'agit d'un champ de facturation dans le contexte observé, pas d'un wattmètre ni d'une mesure de calcul physique.

Ainsi :

```text
GITHUB_ACTIONS_PHYSICAL_ENERGY = NA
GITHUB_ACTIONS_CO2E = NA
GITHUB_ACTIONS_WATER = NA
```

### Clerk

L'audit expose :

```text
VISIBLE_USERS = 4 — OBSERVED
```

Ce snapshot prouve un usage du service d'identité, mais ne fournit pas l'historique complet des sessions, des requêtes API ou de la consommation d'infrastructure :

```text
CLERK_SESSION_HISTORY = NA
CLERK_API_USAGE_HISTORY = NA
CLERK_ENERGY = NA
CLERK_CO2E = NA
CLERK_WATER = NA
```

### LWS

L'audit confirme LWS comme opérateur DNS du projet.

```text
LWS_DNS_ROLE = OBSERVED
LWS_WEB_HOSTING = NOT_DEMONSTRATED
```

Il ne faut donc pas présenter LWS comme hébergeur web de CleanMyMap sur la seule base du domaine.

L'impact quantitatif attribuable reste :

```text
LWS_ENERGY = NA
LWS_CO2E = NA
LWS_WATER = NA
```

### Synthèse des services audités

| Service | Preuve d'usage disponible | Fenêtre / portée | Impact physique attribuable |
| --- | --- | --- | --- |
| Vercel | 120 déploiements ; runtime `cdg1` ; un build `sfo1` | 10–13 septembre pour les déploiements visibles | `NA` |
| Supabase | 1 437 événements funnel ; 4 buckets Storage | audit ponctuel dans la fenêtre de service | `NA` |
| GitHub Actions | 2 340 runs : 1 052 CI, 1 072 CodeQL, 216 Dependabot dérivés | 18 mars–18 septembre | `NA` |
| Clerk | 4 utilisateurs visibles | snapshot disponible | `NA` |
| LWS | rôle DNS confirmé | état observé | `NA` ; hébergement web non démontré |

Ces métriques ne sont pas incluses dans le scénario IA historique à 19,25 MWh. Le volet cloud distinct ci-dessous utilise des conversions explicitement hypothétiques et ne constitue pas une mesure fournisseur.

### Volet cloud de développement — scénario séparé

CleanMyMap reste en contexte de développement avec quasi aucun utilisateur public. Le calcul qui suit est un scénario de sensibilité séparé des audits historiques et du poste IA. Il ne prétend pas mesurer la consommation facturée par les fournisseurs.

| Service | Donnée observée ou déclarée | Conversion utilisée | Bas / central / haut mensuel |
| --- | --- | --- | ---: |
| GitHub Actions | 2 340 runs sur six mois (`OBSERVED`, audit précédent) | 30 / 39 / 50 heures runner par mois (`ASSUMPTION`), 25 / 42,5 / 60 W (`ASSUMPTION`), mix Azure 0,30 / 0,375 / 0,45 kgCO₂e/kWh (`PROXY`) | 0,75 / 1,6575 / 3 kWh ; 0,225 / 0,62156 / 1,35 kgCO₂e |
| Supabase | Région `eu-west-3` et quasi-absence de trafic public (`DECLARED`) | 10 / 11,5 / 13 kWh/mois (`ASSUMPTION/PROXY`), mix France 0,020 kgCO₂e/kWh | 10 / 11,5 / 13 kWh ; 0,20 / 0,23 / 0,26 kgCO₂e |
| Vercel | Un déploiement mensuel et quasi aucun trafic (`ASSUMPTION`) ; l'audit historique des 120 déploiements reste limité à sa fenêtre | 1 déploiement/mois ; 0,02 / 0,05 / 0,09 kWh (`ASSUMPTION`) ; mix régional 0,020 kgCO₂e/kWh, région réelle non établie | 0,02 / 0,05 / 0,09 kWh ; 0,0004 / 0,001 / 0,0018 kgCO₂e |
| **Total cloud** | `DERIVED` des hypothèses ci-dessus | Projet modélisé sur huit mois (`ASSUMPTION`) | **10,77 / 13,2075 / 16,09 kWh/mois** ; **86,16 / 105,66 / 128,72 kWh projet** |

Le CO₂e cloud correspondant est de **0,4254 / 0,8525625 / 1,6118 kg/mois** et **3,4032 / 6,8205 / 12,8944 kg sur huit mois** (`DERIVED`). Pour GitHub Actions, le point central de 39 h/mois vient de 2 340 runs ÷ six mois × six minutes estimées par run ; les bornes 30–50 h et la durée moyenne sont des hypothèses. Ce calcul ne transforme pas `billable.total_ms=0` en zéro énergie. L'hypothèse Vercel d'un déploiement mensuel n'extrapole pas les 120 déploiements observés sur quatre jours. Les métriques CI/CD authentifiées sur une fenêtre récente n'ont pas été obtenues pendant la mise à jour précédente ; aucune donnée récente n'est présentée comme observée. La procédure de collecte reste [`npm run metrics:cicd`](../../../operations/ci-cd-metrics-report.md).

| Périmètre cumulé, scénario central | Bas | Central | Haut |
| --- | ---: | ---: | ---: |
| IA actualisée, électricité | 6 155,28 kWh | 10 334 kWh | 17 102,87 kWh |
| Cloud projet huit mois, électricité | 86,16 kWh | 105,66 kWh | 128,72 kWh |
| **IA + cloud, électricité** | **6 241,44 kWh** | **10 439,66 kWh** | **17 231,59 kWh** |
| IA + cloud, CO₂e cumulé | 2 147,44 kg | 3 549,47 kg | 5 850,40 kg |

Le CO₂e cumulé additionne les estimations IA au proxy Azure et aux proxies France/région du tableau ; il ne localise pas les émissions de chaque service. L'eau physique attribuable à Supabase, Vercel et GitHub Actions reste `NA`. Le calcul cloud est entièrement `ASSUMPTION/PROXY`, sauf le nombre historique de runs et déploiements (`OBSERVED`) ; il doit être remplacé si les durées réelles de jobs, ressources Supabase ou données de compute/bande passante Vercel deviennent disponibles.

La règle est :

```text
SERVICE_USAGE_OBSERVED
+
PHYSICAL_CONVERSION_UNAVAILABLE
=
OBSERVED + NA
```

et jamais :

```text
NO_PHYSICAL_METRIC
=
ZERO_IMPACT
```

## Matériel personnel

### Aucun achat induit par CleanMyMap

Aucun ordinateur ou téléphone n'a été acheté spécifiquement pour CleanMyMap.

La source de ce point est déclarative :

```text
NO_PROJECT_INDUCED_PURCHASE = 0 — DECLARED
```

Dans une lecture conséquentielle incrémentale :

```text
INCREMENTAL_EMBODIED_CARBON_FROM_PURCHASE = 0 — DERIVED
```

Cette dérivation signifie seulement qu'**aucune fabrication supplémentaire n'a été déclenchée par un achat attribuable au projet**. Elle ne signifie pas que le matériel utilisé possède une empreinte physique nulle.

L'allocation de l'ACV des équipements déjà existants reste :

```text
ATTRIBUTIONAL_EXISTING_HARDWARE_LCA = NA
```

### Électricité locale

L'électricité réellement consommée par le PC pendant les sessions de développement n'a pas été mesurée par wattmètre et la durée CleanMyMap n'est pas isolable avec suffisamment de précision.

```text
LOCAL_DEVICE_ELECTRICITY = NA
```

Aucune puissance nominale ou durée d'écran n'est utilisée pour reconstruire artificiellement ce poste.

## Impression, encre et déplacements

Ces zéros proviennent d'une déclaration du porteur du projet. Ils ne sont donc pas `OBSERVED`.

```text
PRINTING = 0 — DECLARED
INK = 0 — DECLARED
TRAVEL_FOR_DIGITAL_DEVELOPMENT = 0 — DECLARED
```

Si une impression, une consommation d'encre ou un déplacement attribuable est réalisé ultérieurement, le poste devra être ajouté à partir des données réellement disponibles.

Les déplacements liés aux cleanwalks, rencontres de partenaires ou autres activités terrain appartiennent à leur propre périmètre et ne sont ni ajoutés arbitrairement à l'empreinte numérique ni utilisés pour la compenser.

## Synthèse quantitative

**Clôture prévisionnelle 2027** — le scénario historique de 150 Md reste à 11,83 / 19,25 / 31,33 MWh et 4,14 / 6,74 / 10,96 tCO₂e US. Le scénario IA actualisé à 152 Md donne 6,16 / 10,33 / 17,10 MWh ; le CO₂e modèle/proxy est 2,14 / 3,54 / 5,84 t. Le cloud de développement ajoute séparément 86,16 / 105,66 / 128,72 kWh sur huit mois. Le cumul IA + cloud atteint 6 241,44 / 10 439,66 / 17 231,59 kWh et 2,15 / 3,55 / 5,85 tCO₂e ; eau cloud et mesure fournisseur restent `NA`.

### Postes complémentaires

| Poste | Information disponible | Traitement |
| --- | --- | --- |
| Images | Environ 130 générations ou modifications déclarées historiquement | Facteur et impact NA, hors total textuel |
| PDF | Nombre, pages et traitement dédiés NA | Impact NA ; distinguer tokens déjà inclus |
| ZIP | Taille et traitements dédiés NA | Impact NA |
| Recherches | Nombre de requêtes externes NA | Impact et coût séparés NA |
| Outils | Nombre d'appels NA | Impact NA ; ne pas recompter les tokens des échanges |
| Traitements informatiques externes | Temps machine et consommation NA | Impact NA |
| API | 100 EUR déclarés | Dépense seule, aucun volume déduit |

Les audits historiques des services restent limités à leurs fenêtres documentées. Leurs impacts physiques attribuables sont NA. Les bénéfices des actions de terrain ne sont pas soustraits à l'empreinte numérique.

### Principales incertitudes

Les paramètres actifs, la géométrie GQA, le contexte, le batch et la localisation sont hypothétiques. Les taux de cache sont des hypothèses par modèle. La couverture des services et des postes complémentaires reste partielle. L'eau directe et l'ACV complète restent NA.

## Risques de double comptage

Les règles suivantes sont obligatoires pour les révisions futures :

1. ne pas additionner une estimation par temps et une estimation par tokens lorsqu'elles représentent la même activité IA ;
2. ne pas ajouter la télémétrie locale de 1,87 milliard aux compteurs déclarés si elle en constitue une sous-partie ;
3. ne pas additionner un facteur « par requête » et un facteur « par token » pour le même appel ;
4. ne pas reconstruire des kWh en divisant un CO₂e proxy par un facteur carbone ;
5. ne pas additionner eau directe et eau indirecte si une source les agrège déjà ;
6. ne pas compter deux fois une allocation de fabrication dans plusieurs postes ACV ;
7. ne pas convertir un compteur SaaS en énergie sans facteur d'allocation défendable ;
8. ne pas interpréter `billable.total_ms=0` comme une consommation énergétique nulle ;
9. ne pas extrapoler les 120 déploiements Vercel au-delà de leur fenêtre visible ;
10. ne pas convertir une période non auditée en zéro ;
11. ne pas considérer un quota gratuit comme un impact nul ;
12. ne pas soustraire les bénéfices terrain de l'empreinte numérique comme s'il s'agissait d'une compensation physique.

## Ce qui est explicitement exclu du total central

Le total central quantifié ne comprend pas :

- une part arbitraire de l'entraînement des modèles ;
- l'allocation exacte de la fabrication des accélérateurs cloud ;
- une ACV complète des centres de données ;
- l'impact exact des générations d'images ;
- l'électricité locale du poste de travail ;
- les impacts physiques non mesurés de Vercel, Supabase, GitHub Actions, Clerk et LWS ;
- l'usage des services avant le 18 mars lorsqu'il n'est pas audité ;
- les déplacements terrain ;
- les bénéfices environnementaux des cleanwalks.

Ces exclusions évitent de transformer une estimation partielle en fausse ACV exhaustive.

## Implications pour la sobriété

L'ordre de grandeur obtenu est suffisamment élevé pour justifier une stratégie de réduction, même si son incertitude reste importante.

Les leviers prioritaires sont ceux qui réduisent réellement le calcul ou l'infrastructure sans dégrader la qualité du projet :

- utiliser le modèle le plus léger capable de réussir correctement la tâche ;
- conserver des instructions courtes, précises et bornées ;
- éviter les audits globaux répétés sans nouveau signal ;
- limiter le nombre d'agents parallèles ;
- réutiliser les résultats déjà validés ;
- réduire les contextes et fichiers transmis sans nécessité ;
- arrêter un chantier dès que sa condition de clôture est atteinte ;
- préférer une règle déterministe, une requête SQL ou une fonction classique à un appel de modèle lorsqu'elles suffisent ;
- limiter les builds et runs CI inutiles ;
- suivre les métriques SaaS réellement disponibles sans leur attribuer artificiellement un impact physique ;
- conserver `NA` lorsque l'allocation n'est pas défendable.

Les risques techniques liés aux agents, aux secrets, aux prompt injections, au code généré et aux permissions sont traités en Partie V. Les choix de souveraineté et de dépendance fournisseurs sont traités en Partie IV. Le plan d'action opérationnel de réduction est détaillé en Partie IX.

## Relation avec l'impact terrain

CleanMyMap poursuit une finalité environnementale réelle : faciliter des actions de dépollution, organiser des bénévoles, cartographier des besoins et produire des données exploitables.

Cette utilité ne constitue toutefois **pas une compensation carbone automatique**.

```text
UTILITÉ TERRAIN
→ déchets retirés
→ actions réalisées
→ bénévoles mobilisés
→ zones documentées
→ rapports utilisés

EMPREINTE NUMÉRIQUE
→ énergie
→ CO₂e
→ eau
→ matériel
→ stockage et transferts
→ services numériques
```

Les deux familles peuvent être rapprochées pour discuter de l'utilité du projet, mais elles ne doivent pas être soustraites l'une de l'autre sans relation causale démontrée.

## Bilan de la Partie II-A

Le [plan volontaire 2027](./09-plan-reduction-impacts.md#engagement-volontaire-2027--collecte-et-contribution-climatique) conserve sa cible illustrative historique de 6,74 tCO₂e et ses bornes 4,14–10,96 t, calculées sur 150 Md. Les projections de collecte et la contribution envisagée restent séparées de l'empreinte IA.


**Clôture prévisionnelle 2027** — le scénario historique de 150 Md reste à 11,83 / 19,25 / 31,33 MWh et 4,14 / 6,74 / 10,96 tCO₂e US. Le scénario IA actualisé à 152 Md donne 6,16 / 10,33 / 17,10 MWh ; le CO₂e modèle/proxy est 2,14 / 3,54 / 5,84 t. Le cloud de développement ajoute séparément 86,16 / 105,66 / 128,72 kWh sur huit mois. Le cumul IA + cloud atteint 6 241,44 / 10 439,66 / 17 231,59 kWh et 2,15 / 3,55 / 5,85 tCO₂e ; eau cloud et mesure fournisseur restent `NA`.

Les résultats sont reproductibles avec le script indiqué en Annexe B. Les audits historiques des services restent valables dans leurs seules fenêtres observées.
