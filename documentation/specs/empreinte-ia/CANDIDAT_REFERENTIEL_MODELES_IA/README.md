# Référentiel candidat des modèles IA pour CleanMyMap

**Statut : CANDIDAT partiellement consommé; relevé et recherches non reçus conservés.**<br>
**Date : 2026-12-07.**<br>
**Référence CleanMyMap initiale :** `494e85287c37065c0ba03eb09d277e5427a19a23`; intégration partielle réconciliée après R0, sans promotion du classeur entier.<br>
**Référentiel EcoLogits examiné :** référentiel de modèles `0.11.2`; paquet JavaScript physique installé `@ecologits/ecologits.js@3.0.0` (versions distinctes; le lockfile et les tests du resolver identifient l'artefact runtime).

La réception partielle est décrite dans [`SCIENTIFIC_PROTOCOL.md`](../../../product/SCIENTIFIC_PROTOCOL.md) et les owners runtime. Les identités et références exactes admises ont été rapprochées; les recherches de tailles, ancres, classements, volumes et contrôles non reçus restent ici avec leur provenance. Ce dossier et son manifeste ne sont pas un catalogue runtime concurrent.

## 1. Périmètre et sélection

La matrice contient 85 modèles distincts : 68 modèles évalués dans la vue Intelligence Index v5 reproduite par Benchmark Almanac, snapshot du 29 novembre 2026, et 17 modèles du catalogue CleanMyMap actuel, sans leur attribuer un score incomparable. Le rang de performance est un indicateur de sélection et non un indicateur d'énergie. Aucun top mondial d'utilisation n'est revendiqué. La donnée OpenRouter relevée pour GPT-6 Luna est une observation de cette plateforme, pas une part de marché mondiale. Les autres volumes restent vides.

Les 124 cas d'architecture et 147 entrées de contrôle de raisonnement sont séparés de la matrice. Une ligne de raisonnement ne signifie pas une simulation physique effectuée, et un niveau d'effort ne fournit pas un budget de tokens. Le classeur contient également les profils d'usage indépendants, les axes de sensibilité, le calcul générique et 27 entrées de sources.

## 2. Lecture des statuts

| Méthode cible proposée (inventaire candidat du 7 décembre, non statut courant de réception) | Nombre | Sens |
|---|---:|---|
| `EXACT_CMM` | 5 | Scalaire CMM et amont concordants; DAG actuel si conditions satisfaites. |
| `DOCUMENTE_CMM_EXISTANT` | 4 | Scalaire déjà intégré; source primaire non réauditée ici. |
| `PLAGE_ECOLOGITS_A_INTEGRER` | 18 | Plage estimée amont, à recevoir comme hypothèses, sans substitution scalaire automatique. |
| `SCALAIRE_A_INTEGRER` | 1 | Scalaire identifié en amont; intégration locale à qualifier. |
| `DOCUMENTE_EXTERNE_A_VALIDER` | 5 | Architecture publiée hors référentiel amont; vérifier version, conventions et domaine du DAG. |
| `REFERENCE_A_QUALIFIER` | 5 | Avertissement ou identité à résoudre. |
| `ARBITRER_CONFLIT puis DAG` | 1 | Référentiels divergents; arbitrage documenté nécessaire. |
| `ANCRE_A_VALIDER; GENERIQUE_EN_ATTENTE` | 14 | Ancre d'étude, équivalence non prouvée; ne pas activer. |
| `REPLI_GENERIQUE; ARCHITECTURE_A_RECHERCHER` | 32 | Pas de couple actif/total qualifié; repli actuel uniquement. |

Ces nombres décrivent l'extraction candidate initiale. Ils ne mesurent pas la
réception courante et ne sont pas recalculés à partir de la sélection runtime.

### Réconciliation partielle au 11 décembre 2026

- Intégrés dans leurs owners canoniques : résolution par `ecologits-model-reference.ts`
  depuis `@ecologits/ecologits.js@3.0.0` (référentiel amont `0.11.2`), distinction
  scalaire exact / plage estimée / avertissement, scénarios explicites
  `CMM_HYPOTHESIS`, architectures externes versionnées admises, contrôles natifs
  vérifiés et conditions du DAG unique. Les contrôles natifs pour V4-Pro-0813
  et V4.1 Flash exposent low/high/max selon leurs sources API. Les tests de catalogue et de résultat
  physique référencent maintenant les identités V4-Flash-0731, V4.1-Flash-1017
  et V4-Pro-0813 séparément.
- Correction active : les paramètres Terra obtenus uniquement en multipliant
  Luna par le ratio de prix 10 sont exclus du runtime. La piste reste ici comme
  hypothèse non validée; Terra utilise le repli générique sans justification
  architecturale indépendante.
- Les matrices de 85 modèles, 124 cas d'architecture et 147 contrôles de
  raisonnement restent un relevé de recherche, pas une liste validée. Les
  classements, volumes observés hors plateforme, comparables, ancres, identités
  sans preuve, avertissements non résolus et autres scénarios non reçus sont
  conservés à leur statut candidat. Ce dossier n'est donc pas supprimé et ne
  constitue pas une source produit/runtime concurrente.


## 3. Contrat scientifique proposé

### 3.1 Architecture

L'architecture concerne les paramètres actifs et totaux, leur convention de comptage, la version du modèle, la quantification et le domaine de validité de l'estimation. Une valeur exprimée en B correspond à un milliard de paramètres. Un modèle dense impose actifs = totaux. Un modèle MoE impose 0 < actifs <= totaux. Les dimensions actives et totales doivent rester cohérentes dans chaque cas. Ne pas traiter les poids d'un encodeur de vision ou la taille des fichiers comme des paramètres actifs du décodeur texte.

Conserver les bornes EcoLogits telles quelles, accompagnées des avertissements. Une borne est un scénario de sensibilité, non un intervalle de confiance statistique. Le calcul courant garde la référence générique indépendante comme valeur centrale par défaut. Un milieu arithmétique EcoLogits est possible uniquement dans la simulation architecturale choisie explicitement et porte `CMM_HYPOTHESIS`; il ne se présente jamais comme médiane statistique, ni comme valeur fournisseur. Les centres des plages et les hypothèses CMM ne sont pas injectés dans déclarations persistées ou recalculs historiques. Les sources contradictoires ne sont pas moyennées. La performance AA, le prix et la position dans une gamme commerciale ne prouvent pas la taille du modèle.

Une ancre est un modèle réel dont les paramètres peuvent être étudiés en sensibilité. Elle ne constitue pas un modèle équivalent approuvé. Les ancres proposées sont hors calcul actif tant que la comparabilité de l'architecture et du déploiement n'est pas démontrée.

### 3.2 Raisonnement et volume de travail

Conserver la nomenclature native (medium/high/xhigh/max, low/high/max, thinking enabled/adaptive/disabled, etc.) ainsi que le modèle exact et la date. Les niveaux absents ou non vérifiés ne sont pas ajoutés. Un effort observé dans un benchmark ne prouve pas sa disponibilité API générale.

Le raisonnement inclus dans la sortie ne s'ajoute pas une deuxième fois. Le cache d'entrée est un sous-ensemble des tokens d'entrée. Ne pas ajouter de multiplicateur énergétique à un niveau d'effort arbitraire. Les profils U1 à U3 sont des charges synthétiques de sensibilité, non des budgets de raisonnement mesurés. Pour identifier l'influence d'une variable, faire varier une seule dimension à la fois.

### 3.3 Granularité et infrastructure

Le DAG officiel est aujourd'hui appelé sous les conditions du code actuel, notamment une architecture documentée et des tokens de sortie qualifiés par requête. Pour une agrégation, calculer la somme des impacts des requêtes réellement observées, ou simuler explicitement une distribution d'appels et de sorties; ne jamais convertir l'agrégat en une requête unique.

L'éditeur du modèle ne détermine pas l'hébergeur, la région, le PUE, le WUE, le matériel ni la quantification. Les paramètres d'infrastructure restent indépendants. Préserver la priorité des mesures énergétiques qualifiées et la couverture multimodale réellement disponible. Ne pas inventer d'eau directe ou d'impact de fabrication.

## 4. Exemple GPT-6 Luna

L'entrée amont `openai/gpt-6-luna` indique un total estimé de 38 B et une plage active de 3,8 à 11 B, avec deux avertissements. L'architecture réelle n'est pas prouvée. La réception runtime garde ces bornes; elle utilise par défaut le scénario générique pour le centre. La simulation architecturale facultative peut calculer explicitement 7,4 B comme hypothèse arithmétique CleanMyMap, jamais comme médiane.

L'ancienne piste Terra obtenue en multipliant les paramètres de Luna par un ratio tarifaire 10 reste une hypothèse non validée. Elle n'est pas présente dans le calcul actif; sans justification indépendante, GPT-6.1 Terra conserve le repli générique. Les lignes d'ancres GPT-5.6 Terra de cette matrice restent des comparables exploratoires et ne caractérisent pas GPT-6.1 Terra.

DeepSeek distingue l'identité historique d'un modèle, l'alias API mutable et la version servie : l'alias `deepseek-flash` sert V4.1-Flash-1017; les anciens noms `deepseek-v4-flash` et `deepseek-v4-flash-vision-exp` sont reroutés vers cette version depuis le changement fournisseur. L'alias `deepseek-v4-pro` sert V4-Pro-0813. Les paramètres V4.1 Flash (8 B actifs entrée, 16 B sortie, 552 B totaux) s'appliquent uniquement à cette version. Les déclarations historiques non versionnées conservent leur identité et le fallback si l'instance effectivement servie ne peut pas être établie; elles ne sont pas réécrites rétroactivement.

Les niveaux natifs `none`, `low`, `medium`, `high`, `xhigh`, `max` sont documentés. Pour une déclaration de 15 milliards de tokens totaux non ventilés, les paramètres d'architecture ne suffisent pas à déterminer un résultat EcoLogits spécifique : il manque la ventilation et la distribution des appels.

Le repli générique actuel emploie les coefficients 0,06 / 0,30 / 0,60 kWh IT par million de tokens. Pour un PUE hypothétique de 1,15, il donne 1 035 / 5 175 / 10 350 kWh site. Le scénario haut n'est pas une traduction de l'effort high. Le classeur contient un exemple calculé avec des facteurs américains illustratifs, pas une attribution de région au modèle. Aucune exécution du DAG n'a été effectuée dans ce chantier.

## 5. Intégration dans CleanMyMap

1. Vérifier le paquet npm réellement installé et son référentiel, identifier chaque modèle et version, comparer les warnings et les conventions. Respecter les identifiants historiques.
2. Recevoir les seules données admissibles dans les owners actuels (`model-catalog.ts`, `ecologits-model-reference.ts`, `scientific-registry.ts`), éviter un référentiel runtime concurrent. Conserver les ancres non validées et les recherches manquantes comme données candidates.
3. Étendre l'estimateur existant pour traiter explicitement les hypothèses EcoLogits et leurs bornes, sans les qualifier de `DOCUMENTED_MODEL`. Ne pas réintroduire un moteur physique parallèle. Conserver le repli générique en dernier recours.
4. Utiliser les paramètres personnalisés de l'adaptateur existant après validation du domaine. Vérifier la répartition des tokens et la granularité. Ajouter des tests de non-régression et de sensibilité avec assertions physiques; vérifier les agrégats, les imports, les mesures et les consommateurs.
5. Afficher la provenance, le niveau de preuve, les paramètres et les scénarios, sans confondre l'effort natif, le scénario de charge et la sensibilité d'architecture. Recevoir la documentation dans les owners canoniques selon leur gouvernance.

STOP CONDITION : aucun modèle supposé présenté comme documenté, aucune équivalence activée sans preuve, aucune confusion entre tokens d'entrée et de sortie, un moteur EcoLogits unique, fallback existant conservé, validation du paquet et des consommateurs démontrée. Le dossier candidat n'est pas un remplacement automatique du catalogue.

## 6. Fichiers et limites

- `model_reference_matrix.csv` : matrice principale, 38 colonnes, identifiants de colonnes stables, séparateur point-virgule, UTF-8 BOM.
- `architecture_cases.csv` : entrées physiques et ancres de sensibilité.
- `reasoning_controls.csv` : modes natifs et observés, non proposés et non vérifiés.
- `usage_profiles.csv` : charges synthétiques indépendantes du modèle et du mode.
- `sources.csv` : registre des sources et limites.
- Classeur XLSX : vues filtrables, guide, sensibilité et simulation du repli.

Les cellules vides signifient donnée non disponible dans ce relevé, et non zéro. Les modèles sans correspondance identifiée en amont ne sont pas nécessairement absents de toute version EcoLogits : aucune identité exacte n'a été validée. Les modèles récents non couverts par ce snapshot peuvent être ajoutés selon le même contrat. L'inventaire est un point de départ structuré, pas un recensement exhaustif de l'utilisation mondiale. Aucun code, fichier du dépôt, paquet installé ni état de production n'a été modifié.
