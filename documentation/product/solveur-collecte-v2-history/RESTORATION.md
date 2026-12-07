# Références historiques du solveur de collecte V2

Ces instantanés ont été retrouvés dans le candidat fourni par l’utilisateur à
`cleanmymap-solveur-collecte-v2-candidat/documentation/specs/empreinte-ia/CANDIDAT_SOLVEUR_COLLECTE_V2` et copiés sans modification le 2026-12-07.

- `HYPOTHESES_ET_SOURCES.md` conserve son statut source **PLAN / CANDIDATE**.
  Provenance déclarée dans l’original : hypothèses élaborées par GPT-6.2 Sol,
  raisonnement élevé, 2026-12-04; cette attribution concerne les hypothèses,
  pas les facteurs ADEME ni les observations citées.
  SHA-256 : `529d1e6a9825802aa84723cb1f96110df438054f383c1d5238ba7bdfc7b5cf8c`.
- `REFERENCE_NUMERIQUE.json` est le snapshot historique des résultats, non un
  registre runtime ni une observation terrain. SHA-256 :
  `6fb250b5086e487d100907c31db07312d9fc181d09f8dc3b7a2fd9f3965014f2`.

Leur présence ne valide pas les hypothèses et ne les promeut pas en `CURRENT`.
Le test de non-régression lit directement le JSON original et rejoue les
scénarios via `illustrativeInput`, `scenarioVariations` et le solveur V2.
