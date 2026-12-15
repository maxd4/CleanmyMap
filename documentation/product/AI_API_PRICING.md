# Équivalent financier API

L’équivalent API compare une consommation déclarée à un tarif public documenté. Il reste indépendant des moteurs environnementaux et du solveur de collecte. Il ne représente ni une facture ni une économie réalisée.

## Référentiel et couverture

Le catalogue versionné est dans `apps/web/src/lib/environmental-impact-estimator/ai-api-pricing-catalog.ts`. Les identifiants sont ceux du catalogue canonique des modèles. La version, la date de vérification, l’opérateur, la région, la devise, les unités et les sources sont conservés avec les tarifs. Les identités sans tarif compatible restent indisponibles. La couverture actuelle est partielle et ne couvre pas encore les 50 modèles du panel. Les prix de référence sont exprimés par million de tokens, et le stockage par million de tokens-heures.

Les sources consultables comprennent [OpenAI](https://developers.openai.com/api/docs/pricing), [Claude](https://platform.claude.com/docs/en/about-claude/pricing), [Gemini](https://ai.google.dev/gemini-api/docs/pricing), [Mistral](https://docs.mistral.ai/inference/pricing), [DeepSeek](https://api-docs.deepseek.com/quick_start/pricing/) et [Alibaba](https://www.alibabacloud.com/help/en/model-studio/model-pricing). Les conditions particulières sont liées depuis chaque entrée concernée.

## Calcul et qualifications

Le calcul utilise des entiers à échelle fixe et conserve les montants décimaux jusqu’à leur affichage. Les entrées non cachées, lectures, écritures, stockage et sorties sont séparés. Le raisonnement inclus dans les sorties n’est pas ajouté une seconde fois. Les seuils de contexte s’appliquent aux requêtes individuelles. Un agrégat peut nécessiter une hypothèse de contexte court ou rester indisponible. Un total seul utilise un scénario hypothétique 80/20 sans cache. Les ventilations hypothétiques restent qualifiées.

Le tarif public à la date de référence est distinct du tarif applicable à une période d’usage. Aucune valeur historique antérieure à la première vérification n’est inventée. Une période traversant un changement tarifaire doit être scindée. Les modes, régions, créneaux et conventions de cache non documentés restent indisponibles. Les devises restent séparées, sans conversion implicite. Les montants déclarés payés, les montants rapportés par un outil et les équivalents recalculés restent distincts. Les prix d’abonnement sont déclarés pour la même période, avec leur qualification fiscale.

Les modalités sans tarif compatible demeurent partielles. Les adaptateurs financiers des imports et du scénario hebdomadaire sont préparés sans réactiver ces modes dans l’interface. Les projections hebdomadaires portent sur le texte visible et ne couvrent pas le contexte interne ou les appels agentiques. Les imports restent locaux selon les règles existantes.

Les déclarations enregistrables transmettent les paramètres tarifaires au serveur, qui recalcule et conserve le résultat et sa version dans le snapshot. Les anciens snapshots restent lisibles. Les simulations ne déclenchent aucun enregistrement automatique.

## Veille et mise à jour

Exécuter `node scripts/ai-api-pricing-watch.mjs` pour comparer les empreintes des sources officielles à la référence. La veille existante du catalogue IA exécute ce contrôle. Un changement signale une revue humaine, y compris si le texte modifié ne concerne pas un tarif. Vérifier les unités, périmètres, dates et conditions auprès de la source avant de modifier le catalogue. Conserver les anciennes périodes établies et incrémenter la version. Après revue, enregistrer les empreintes avec `node scripts/ai-api-pricing-watch.mjs --record`, puis relancer le contrôle et les tests tarifaires. Aucune requête vers les fournisseurs n’est effectuée au chargement de l’interface.
