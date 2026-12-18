# Estimateur d'empreinte environnementale (`apps/web/src/lib/environmental-impact-estimator/`)

Statut : `CURRENT` — orientation des calculs de signaux projet et d'empreinte.

## Propriétaires et points d'entrée

- **Chargement et calculs** : `project-signals-loader.ts`, `project-signals.calculations.ts`.
- **Tests repères** : `project-signals.test.ts`.
- **Contrat scientifique** : `documentation/architecture/data-governance.md` et `documentation/features/` (aucune invention de coefficient ou de précision).

## Référentiel d'empreinte IA — CURRENT

La mise à jour exige `--approved-bundle=<chemin-relatif>` avec un fichier JSON
local relu contenant `receipt`, `spec` et `report`. Le script compare le reçu et
la spécification à la release récupérée avant installation, puis vérifie le
rapport de compatibilité avant son archivage. Les données écrites proviennent
du fichier relu. La commande complète utilise aussi `--version=X.Y.Z`.

Les calculs texte qualifiés utilisent le DAG officiel `@ecologits/ecologits.js` (MPL-2.0). La réception, les sources et versions des vecteurs sont centralisées dans `ecologits-reception.json`; `npm run ecologits:check` contrôle les versions publiées, le SHA/spec, le référentiel, les facteurs, avertissements, architectures et résultats. `npm run ecologits:update -- --version=X.Y.Z` prépare la dépendance exacte, les vecteurs provenant du tag correspondant et un rapport de compatibilité, sans push ni modification des snapshots historiques. `ecologits-model-reference.ts` ne résout que les identités explicitement enregistrées dans `model-catalog.ts`; les architectures publiques exactes lues depuis le référentiel installé alimentent les paramètres du DAG. Les identifiants, éditeurs, licences produit et hébergeurs CMM restent la source de vérité produit. Les versions absentes du référentiel gardent leur qualification historique et le repli CMM explicite.

Les entrées propriétaires disponibles par famille dans EcoLogits exposent des plages accompagnées d'avertissements. Elles sont restituées comme bornes estimées, jamais comme paramètres observés. Par défaut, le centre reste le scénario générique indépendant; le simulateur Méthodologie offre une option explicite pour tester le milieu arithmétique `CMM_HYPOTHESIS`, sans le qualifier de médiane statistique. Les hypothèses CMM documentées sont elles aussi limitées à cette simulation choisie. Déclarations persistées et recalculs historiques utilisent le mode par défaut. Les facteurs CMM versionnés restent inchangés : le mix EcoLogits FRA/USA et son WUE n'ont pas une équivalence démontrée avec le facteur direct RTE ni avec la composante hydrique indirecte LBNL. `UNKNOWN`, les mesures locales, imports (tokens/factures), scénarios agrégés, composantes hydriques et capacités supplémentaires restent gouvernés par leurs owners existants.

Les alias API DeepSeek sont distincts des identités et versions servies. L'alias courant `deepseek-v4-pro` pointe vers V4-Pro-0813; `deepseek-flash` et les anciens alias Flash acceptés pointent vers V4.1-Flash-1017. Les identifiants non versionnés de déclarations historiques gardent le repli générique lorsque la version réellement servie ne peut être établie; ils ne sont pas remappés aux architectures actuelles. La trace conserve la version effectivement sélectionnée et les sources associées.

Pour une mise à jour, vérifier le paquet et son intégrité dans le lockfile, ses exports/types, notices MPL-2.0 et métadonnées source; comparer les changements de modèles, facteurs, frontières et avertissements; relancer les vecteurs officiels, tests d'adaptation et parcours consommateurs. Conserver les snapshots et leurs versions historiques. Le paquet installé reste utilisable sans accès au service amont; aucun vendoring, fork ou second moteur n'est activé par défaut. La matrice exacte des identités et la vérification des plages sont couvertes par les tests du resolver, pas par un second catalogue documentaire.
