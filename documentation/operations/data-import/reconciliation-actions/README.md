# Réconciliation historique Actions 2026

Statut : `HISTORY / SNAPSHOT` pour les sources et valeurs historiques ; `CURRENT OBSERVED` pour l'état Supabase lu en lecture seule le 01/12/2026. Les migrations `20261129160000`, `20261129170000` et `20261201000002` sont appliquées. La réconciliation des cinq actions est observée : une seule ligne `[cmm-meta]` par action, association `association-brigade-verte-paris`, et `collectors_count` de 15, 10, 20, 10 et 10. Ces effectifs sont des valeurs par défaut historiques acceptées (`historical_default_accepted`), pas des décomptes observés de personnes. Les effectifs participants et autres mesures historiques restent distincts de cette hypothèse.

L'inventaire Supabase read-only retourne 558 migrations sans divergence et inclut `20261201000002`. Une requête de contrôle sur les cinq UUID confirme les dates, participants, durées, masses, mégots, états de publication, association, provenance inconnue des actions et versions statistiques attendus ; les cinq états correspondent aux instantanés documentés. Les deux fonctions privées de normalisation et réconciliation sont refusées à `anon`, `authenticated` et `service_role`.

Les fiches sont des instantanés de preuve, pas des données runtime concurrentes. Les sauvegardes intégrales (identités, relations, médias, conversations et données privées) doivent rester dans le stockage privé autorisé. Les fiches ne couvrent que les données publiques ou agrégées utiles. Préférer une archive privée pour l'ensemble ; ne publier sur GitHub que les projections explicitement publiques après revue. Supabase reste canonique pour l'état courant. Ne jamais restaurer automatiquement un instantané Markdown par-dessus une action plus récente.

Le mécanisme de backup existant `npm run backup:actions -w apps/web` (format v2) et son restore sont les propriétaires de la restauration technique, sous réserve de vérifier exhaustivité, pagination, couverture média et intégrité. Markdown est un complément lisible et versionnable, généré/actualisé après validation de données, pas un dump de récupération intégrale.

## Emplacement dans le dépôt

Les fiches versionnées sont des projections publiques contrôlées, sous `fiches/`. `PROMPTS_CODEX.md` n'est pas présent dans l'arbre suivi de ce checkout ; aucune copie locale n'a été supprimée ou restaurée. Les archives techniques complètes et données privées restent dans un stockage privé autorisé.

## Index
- [2026-02-14 — b1f71234-21e2-4954-8526-f45f238249ae](./fiches/2026-02-14-b1f71234-21e2-4954-8526-f45f238249ae.md)
- [2026-03-06 — 15ee0be8-3747-48c8-9de0-c12b40e79eb9](./fiches/2026-03-06-15ee0be8-3747-48c8-9de0-c12b40e79eb9.md)
- [2026-03-21 — e168fb7a-034c-4b22-9b5f-b138188bf1e2](./fiches/2026-03-21-e168fb7a-034c-4b22-9b5f-b138188bf1e2.md)
- [2026-04-11 — da367653-530f-4554-9e9b-164519336f52](./fiches/2026-04-11-da367653-530f-4554-9e9b-164519336f52.md)
- [2026-04-22 — f92499c2-aa14-4a51-8b56-c835a7d436f6](./fiches/2026-04-22-f92499c2-aa14-4a51-8b56-c835a7d436f6.md)

Lecture Supabase du 01/12/2026 : les cinq actions ont chacune un seul marqueur canonique, la relation d'organisateur vers `association-brigade-verte-paris`, et la provenance `historical_default_accepted` pour `collectors_count`. La colonne `data_provenance` des actions reste `unknown` : elle n'est pas requalifiée par l'acceptation d'une hypothèse de collecteurs.

Preuve PostgreSQL : run [46704747480](https://github.com/maxd4/CleanmyMap/actions/runs/46704747480), `PASS` sur le SHA `07faa342e399abfe495fd3ffc28ce918cc6bbbeb`. L'artefact SHA-lié atteste 94 enregistrements réussis, dont les 28 assertions de `brigade-verte-historical-reconciliation.pgtap.sql`. Elles couvrent notamment les valeurs des collecteurs, l'unicité et la fusion des métadonnées, l'idempotence, l'absence de mutation sur conflit, la conservation des notes, relations d'organisateur, mesures sources et versions statistiques historiques, ainsi que l'absence d'EXECUTE sur les helpers pour `anon`, `authenticated` et `service_role`. Le test utilise des fixtures synthétiques isolées ; la lecture Supabase séparée atteste les cinq enregistrements réels. Aucune mutation n'a été effectuée pendant cette réception.

Le générateur `apps/web/scripts/action-public-fiches.mjs` projette une liste blanche depuis le même objet Actions v2 validé et l'éligibilité de publication canonique, trie par UUID/date et fusionne une section balisée en préservant l'historique éditorial. Il n'effectue aucune lecture Supabase propre. Commande explicite de génération : `npm run backup:actions -w apps/web -- --public-fiches`. Pour produire aussi l'archive technique dans la même exécution : ajouter `--private-out=<chemin absolu hors dépôt>` ; le chemin doit résoudre vers un répertoire extérieur au dépôt contenant `.cmm-private-backup-destination`. Cette attestation ne remplace pas la vérification effective du stockage privé. Les archives sont créées avec des permissions restreintes et sans écrasement. Aucun chemin `artifacts/` n'est accepté par défaut. Voir [procédure de sauvegarde et restauration](../../supabase-backup-restore.md).
