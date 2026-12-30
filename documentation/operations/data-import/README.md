# Import de données — point d'entrée

Ce dossier oriente vers le parcours historique d'import et ses contrats
runtime. Il ne remplace pas la gouvernance des données.

## Sources canoniques

- [Gouvernance des données](../../architecture/data-governance.md) : tables,
  provenance, responsabilités et séparation runtime/legacy.
- [Pipeline d'import et normalisation](./pipeline-import.md) : origines,
  mapping historique (non normatif), qualité, stockage et restitution.
- [Évaluation d'une source web et api-anything](./web-source-evaluation.md) :
  ordre d'accès, autorisation, apprentissage local-only et contrat de données
  avant toute intégration externe.
- [Import administrateur Google Sheet](./google-sheet-admin-import.md) :
  parcours d'exploitation et limites de synchronisation.
- [Évaluation MarkItDown / LangExtract](./markitdown-langextract-evaluation.md) :
  prototype local borné, provenance des observations et décisions d'adoption.
- [Candidate Citizen Day L'Oréal 2026 — Parc de Belleville](./citizen-day-loreal-2026-belleville-candidate.json) : candidate marquée prête, à créer par le parcours canonique après vérification de la persistance de sa géométrie de référence ; elle n'est pas un enregistrement Supabase.
- [Candidate Citizen Day L'Oréal 2026 — 9 bis rue de l'Orillon](./citizen-day-loreal-2026-orillon-candidate.json) : candidate préparée, bloquée à l'import tant que l'adresse exacte n'est pas géocodée ; elle n'est pas un enregistrement Supabase.
- [Candidate Ellipse Montessori Academy — Champ-de-Mars](./ellipse-champ-de-mars-2026-candidate.json) : candidate marquée prête, avec routes planifiées et point d'arrivée de référence ; elle n'est pas un enregistrement Supabase.
- [Pré-cutover dry-run](./pre-cutover-dry-run.md) : compte rendu historique
  daté ; ne prouve pas un déploiement ni une validation actuelle.
- [Archives publiques des cinq actions historiques](./reconciliation-actions/README.md) : fiches versionnées et procédure de projection depuis un snapshot Actions validé.

## Parcours de lecture

1. [Origines et statuts](./pipeline-import.md#origines-et-statuts-des-sources).
2. [Mapping historique](./pipeline-import.md#mapping-historique-des-colonnes-illustratif).
3. [Normalisation et qualité](./pipeline-import.md#normalisation-et-controle-qualite-avant-ecriture).
4. [Exécution, commandes et dépannage](./pipeline-import.md#sequence-dexecution-recommandee).
5. [Parcours d'import administrateur](./google-sheet-admin-import.md).

Les écritures `public.actions` et `public.trash_spotter_spots` passent par les
contrats applicatifs autorisés, sous réserve de l'exception d'import direct
`public.actions` ci-dessous. `public.spots` reste une archive legacy
**read-only** ; aucune nouvelle écriture, modération ou restitution runtime ne
la cible. Voir la [gouvernance des données](../../architecture/data-governance.md)
pour la définition complète de cette frontière.

## Décision d'import direct en production

L'autorisation explicite du propriétaire vaut pour toute candidate de ce dossier
qui porte `readyForImport: true`, ne présente aucun champ bloquant manquant et
ne correspond à aucune action existante après un contrôle anti-doublon récent.
Il n'est pas nécessaire de redemander une approbation par fiche. Cette règle
autorise l'import, mais ne remplace ni l'authentification applicative ni les
contrôles du contrat d'écriture.

Pour les candidates de ce dossier qui sont complètes et validées, le propriétaire
autorise explicitement l'insertion directe en production dans `public.actions`
via `supabase_mcp`. Cette exception est limitée aux imports décrits ici et ne
modifie pas R02 pour les autres mutations de production. Elle n'autorise ni
SQL depuis un poste, ni accès service-role local, ni mutation d'autres tables.
Le [runbook de convergence Supabase](../runbook-supabase-convergence.md) précise
la frontière entre diagnostic, import de données et migrations.

Le compte personnel `@maxence_deroome` est interdit aux agents. Pour les
rattachements d'identité, résoudre le handle public `@maxence_drm` par
`public.profiles.handle` en lecture seule et vérifier qu'une seule ligne
correspond avant d'utiliser son identifiant de profil. Dans `supabase_mcp`,
`current_user = postgres` et `auth.uid() = null` sont des valeurs normales du
contexte SQL : elles n'identifient pas l'acteur applicatif, mais ne justifient
pas non plus de bloquer sur une reconnexion MCP. Une recherche de handle absente
ou ambiguë bloque le rattachement. Ne jamais stocker dans Git une adresse
e-mail personnelle, un mot de passe, une session ou un jeton.

Ne jamais importer une projection partielle comme complète. Si le contrat de
stockage ne conserve pas un champ, sa valeur `null`, sa provenance ou le statut
de sa géométrie, laisser la candidate en attente jusqu'à résolution.

Avant chaque import, relire la fiche et vérifier en lecture seule `public.actions`
par date, lieu, organisateur et titre. Un résultat ambigu bloque l'écriture;
une action existante n'est jamais supprimée ni écrasée. Préserver les `null`,
les estimations et points de référence avec leur statut, les géométries et
provenances, ainsi que les rattachements de comptes explicitement vérifiés. Ne
pas créer de rôles ni d'inscriptions à partir de seuls agrégats de participants.
Après une création, relire l'action et ses relations en lecture seule; seulement
après concordance, mettre la fiche à jour avec `remoteWritePerformed: true`,
l'identifiant vérifié et la date réelle de l'écriture. Une tentative échouée ou
non vérifiée laisse ces champs inchangés.

### Candidates en attente d'information ou d'accès

| Candidate | État observé | Élément restant et action de déblocage |
| --- | --- | --- |
| `citizen-day-loreal-2026-belleville-candidate.json` | `readyForImport: true`; centroïde approximatif et emprise officielle explicitement qualifiés de référence; pas encore importée. | Vérifier que l'insertion directe et la relecture conservent le point et la géométrie avec `geometry_source: reference`. Ne pas transformer le centroïde en point observé. |
| `citizen-day-loreal-2026-orillon-candidate.json` | `readyForImport: false`. | Géocoder et vérifier exactement le numéro `9 bis`, puis enregistrer les coordonnées sourcées. Le résultat actuel est seulement au niveau de la rue; ne pas le promouvoir en point d'action. |
| `ellipse-champ-de-mars-2026-candidate.json` | `readyForImport: true`; routes qualifiées de prévues, arrivée qualifiée de point de référence; pas encore importée. | Établir la provenance de `wasteOtherKg: "0"` et `retiredCount: "0"`, puis vérifier les comptes référents par handle et la relecture des rattachements sans créer de rôles actifs. Tant que ces points ne sont pas établis, garder la candidate non écrite. |

Un refus ou l'absence de session applicative authentifiée est un blocage
opérationnel, pas une autorisation de contourner le parcours canonique. Les
fiches ne reflètent une écriture distante qu'après relecture concluante de la
ligne créée et de ses relations pertinentes.

## Références historiques

- [Mode d'emploi Trash Spotter — PDF](./references/trash_spotter_mode_emploi.pdf).
- [Mode d'emploi Trash Spotter — texte](./references/trash_spotter_mode_emploi.txt).

Ces références n'établissent aucun accès en écriture dans le runtime.
