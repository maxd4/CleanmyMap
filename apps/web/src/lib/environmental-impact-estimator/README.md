# Estimateur d'empreinte environnementale (`apps/web/src/lib/environmental-impact-estimator/`)

Statut : `CURRENT` — orientation des calculs de signaux projet et d'empreinte.

## Propriétaires et points d'entrée

- **Chargement et calculs** : `project-signals-loader.ts`, `project-signals.calculations.ts`.
- **Tests repères** : `project-signals.test.ts`.
- **Contrat scientifique** : `documentation/architecture/data-governance.md` et `documentation/features/` (aucune invention de coefficient ou de précision).

## Référentiel d'empreinte IA — CURRENT

Les calculs texte qualifiés utilisent le DAG officiel `@ecologits/ecologits.js@3.0.0` (MPL-2.0; source empaquetée `c739e8d61f6a12a85864adb698ab85623fe70f3c`). Le verrou de dépendance fixe la version et l'intégrité. `ecologits-model-reference.ts` ne résout que les identités explicitement enregistrées dans `model-catalog.ts`; les cinq architectures publiques concordantes sont lues depuis le référentiel installé et alimentent les paramètres du DAG. Les identifiants, éditeurs, licences produit et hébergeurs CMM restent la source de vérité produit. Les versions absentes du référentiel gardent leur qualification historique.

Les entrées propriétaires disponibles par famille dans EcoLogits exposent des plages accompagnées d'avertissements. Elles sont restituées comme estimations avec leurs avertissements, jamais moyennées, jamais promues en paramètres observés et jamais utilisées comme scalaires du solveur. Les facteurs CMM versionnés restent inchangés : le mix EcoLogits FRA/USA et son WUE n'ont pas une équivalence démontrée avec le facteur direct RTE ni avec la composante hydrique indirecte LBNL. `UNKNOWN`, les mesures locales, imports (tokens/factures), scénarios agrégés, composantes hydriques et capacités supplémentaires restent gouvernés par leurs owners existants.

Pour une mise à jour, vérifier le paquet et son intégrité dans le lockfile, ses exports/types, notices MPL-2.0 et métadonnées source; comparer les changements de modèles, facteurs, frontières et avertissements; relancer les vecteurs officiels, tests d'adaptation et parcours consommateurs. Conserver les snapshots et leurs versions historiques. Le paquet installé reste utilisable sans accès au service amont; aucun vendoring, fork ou second moteur n'est activé par défaut. La matrice exacte des identités et la vérification des plages sont couvertes par les tests du resolver, pas par un second catalogue documentaire.
