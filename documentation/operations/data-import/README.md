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
- [Action Citizen Day L'Oréal 2026 — Parc de Belleville](./citizen-day-loreal-2026-belleville-candidate.json) : écriture Supabase relue, géométrie polygonale qualifiée de référence, déchets non renseignés conservés à `null`.
- [Candidate Citizen Day L'Oréal 2026 — 9 bis rue de l'Orillon](./citizen-day-loreal-2026-orillon-candidate.json) : candidate préparée, bloquée à l'import tant que l'adresse exacte n'est pas géocodée ; elle n'est pas un enregistrement Supabase.
- [Action Ellipse Montessori Academy — Champ-de-Mars](./ellipse-champ-de-mars-2026-candidate.json) : écriture Supabase relue, point d'arrivée qualifié de référence, routes conservées comme planifiées et zéros résiduels sourcés.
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

Le compte personnel `@maxence_deroome` est interdit aux agents. Résoudre
`@maxence_drm` par `public.profiles.handle` en lecture seule, vérifier qu'une
seule ligne correspond, puis rattacher l'action à cet identifiant de profil.
Dans `supabase_mcp`, `current_user = postgres`, `auth.uid() = null` et
`auth.role() = null` sont le fonctionnement normal du connecteur : ne jamais
bloquer ni demander une reconnexion pour ces valeurs et ne pas les présenter
comme l'identité applicative. Une recherche de handle absente ou ambiguë bloque
le rattachement.

Pour l'INSERT `public.actions` autorisé par cette exception, établir
`@maxence_drm` uniquement par le handle résolu ci-dessus, puis appliquer dans
la même transaction bornée les deux claims locaux requis par le trigger :
`set_config('request.jwt.claims', '{"role":"service_role"}', true)` et
`set_config('request.jwt.claim.role', 'service_role', true)`. Ce contexte sert
uniquement au contrôle `auth.role()` du trigger durant cette transaction; il ne
prouve pas l'identité humaine, ne remplace pas la résolution du handle et expire
au commit ou rollback. Ne pas employer ces claims pour d'autres écritures,
contourner RLS ou modifier des objets distants. Ne jamais stocker dans Git une
adresse e-mail personnelle, un mot de passe, une session ou un jeton.

Une somme arithmétique fermée autorise la déduction d'une catégorie résiduelle
omise à `0` lorsque le total fourni égale exactement la somme des catégories
renseignées. Tracer chaque valeur avec `derived_from_closed_sum` et son
équation (par exemple `65 - (40 + 5 + 20) = 0`). Préserver `null` pour une
mesure réellement absente lorsqu'aucun total cohérent ne permet de conclure;
ne jamais convertir implicitement `null` en zéro.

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

### État des imports préparés

| Candidate | État observé | Relecture et notes |
| --- | --- | --- |
| `citizen-day-loreal-2026-belleville-candidate.json` | Insérée et relue le `2026-12-31T00:20:21.873986+00:00`; ID `fc8b4bd1-cd4e-4634-89b0-1f4beadf01f5`; état `pending`. | Propriétaire `@maxence_drm`; 30 participants, 50 000 mégots, `waste_kg: null`; polygone complet avec `geometry_source: reference`; aucune action doublon observée au préflight. |
| `citizen-day-loreal-2026-orillon-candidate.json` | `readyForImport: false`. | Géocoder et vérifier exactement le numéro `9 bis`, puis enregistrer les coordonnées sourcées. Le résultat actuel est seulement au niveau de la rue; ne pas le promouvoir en point d'action. |
| `ellipse-champ-de-mars-2026-candidate.json` | Insérée et relue le `2026-12-31T00:21:24.170772+00:00`; ID `43dd37b3-0c0f-4e49-9ab2-a14126a9bff7`; état `pending`. | Propriétaire `@maxence_drm`; 60 participants, 65 kg, `wasteOtherKg: 0` et `retiredCount: 0` avec provenance `derived_from_closed_sum`; point d'arrivée `reference`; handles `eliott` et `maxence_drm` vérifiés sans créer de rôles actifs. |

Les fiches reflètent une écriture distante uniquement après relecture concluante
par ID, propriétaire, date, titre, mesures, géométrie et provenance. Les actions
importées restent en `pending`; cette insertion n'a ni approuvé ni publié leurs
résultats. Les claims `service_role` utilisés dans chaque transaction n'ont pas
persisté après le commit.

## Références historiques

- [Mode d'emploi Trash Spotter — PDF](./references/trash_spotter_mode_emploi.pdf).
- [Mode d'emploi Trash Spotter — texte](./references/trash_spotter_mode_emploi.txt).

Ces références n'établissent aucun accès en écriture dans le runtime.
