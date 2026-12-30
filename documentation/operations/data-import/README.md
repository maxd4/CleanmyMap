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

Les écritures `public.actions` et `public.trash_spotter_spots` passent exclusivement par les
contrats applicatifs autorisés. `public.spots` reste une archive legacy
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

L'import se fait par le parcours serveur canonique qui accepte et persiste les
champs de la candidate, sous une identité authentifiée et autorisée. Une
insertion SQL directe, un accès service-role depuis un poste ou une écriture via
le MCP Supabase ne sont pas des parcours d'import autorisés. Le MCP sert aux
lectures de diagnostic; voir le [runbook de convergence Supabase](../runbook-supabase-convergence.md).
Si le contrat disponible ne préserve pas un champ ou sa provenance, ne pas
écrire une projection partielle en la présentant comme complète : conserver la
candidate en attente et documenter le champ et le raccordement nécessaires.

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
| `citizen-day-loreal-2026-belleville-candidate.json` | `readyForImport: true`; centroïde approximatif et emprise officielle explicitement qualifiés de référence. | Vérifier qu'un parcours canonique persiste le point et la géométrie avec `geometry_source: reference`. Si ce contrat ne le permet pas, adapter le parcours avant toute écriture; ne pas transformer le centroïde en point observé. |
| `citizen-day-loreal-2026-orillon-candidate.json` | `readyForImport: false`. | Géocoder et vérifier exactement le numéro `9 bis`, puis enregistrer les coordonnées sourcées. Le résultat actuel est seulement au niveau de la rue; ne pas le promouvoir en point d'action. |
| `ellipse-champ-de-mars-2026-candidate.json` | `readyForImport: true`; routes qualifiées de prévues, arrivée qualifiée de point de référence. | Qualifier la provenance des valeurs `wasteOtherKg: "0"` et `retiredCount: "0"`, et confirmer un chemin applicatif qui conserve les références de comptes sans créer de rôles actifs. Tant que ces contrats ne sont pas établis, préserver les valeurs sans les interpréter et garder la candidate non écrite. |

Un refus ou l'absence de session applicative authentifiée est un blocage
opérationnel, pas une autorisation de contourner le parcours canonique. Les
fiches ne reflètent une écriture distante qu'après relecture concluante de la
ligne créée et de ses relations pertinentes.

## Références historiques

- [Mode d'emploi Trash Spotter — PDF](./references/trash_spotter_mode_emploi.pdf).
- [Mode d'emploi Trash Spotter — texte](./references/trash_spotter_mode_emploi.txt).

Ces références n'établissent aucun accès en écriture dans le runtime.
