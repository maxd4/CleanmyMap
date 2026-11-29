# Specs temporaires — registre des chantiers actifs

**Statut : PLAN.** Cet index suit uniquement les candidats encore nécessaires à des chantiers ouverts. Il ne constitue pas une source `CURRENT`. Les contrats et connaissances durables appartiennent aux documents canoniques de leurs domaines.

## Cycle de vie

Consulter les règles canoniques dans [AGENTS.md](../AGENTS.md) et la [politique documentaire](../development/DOCUMENTATION_POLICY.md). Les dossiers consommés sont supprimés après vérification des owners et consommateurs. Les preuves historiques restent dans Git et les artefacts de validation, pas dans un journal permanent sous `specs/`.

## Programme initial des 23 lots

| Lot | Statut courant | Suivi actif |
|---|---|---|
| 01 SEC | Réceptionné | Contrats sécurité existants |
| 02 SYNC-A | Runtime intégré ; réception des preuves SQL à confirmer | `documentation/plans/synchronisation-actions-externes.md` |
| 03 DS-BASE / DS-FINAL | I1/I2 reçus ; I3 reste ouvert | [design-system-premium](./design-system-premium/README_CODEX.md) |
| 04–06 ANN | Réceptionnés ; candidats supprimés | Fiches canoniques Annuaire |
| 07 DATA | Réceptionné ; candidat supprimé | Fiches canoniques Open Data |
| 08 FUND | Réceptionné ; candidat supprimé | Fiches canoniques financement |
| 09 REPORTS-BASE | Réceptionné ; candidat supprimé | Fiches canoniques Rapports |
| 10 PIL / 11 DASH / 12 ACC | Intégrés et réceptionnés selon les preuves existantes | Fiches canoniques des pages |
| 13 MAP | Runtime intégré ; réception à établir | Source cartographique canonique |
| 14 GAME | Intégré ; réception transversale incomplète | Sources canoniques Gamification |
| 15 LEARN-1 | Réceptionné | Fiche canonique Apprendre |
| 16 LEARN-2 | Runtime publié (`1d81caeaa`), candidat consommé ; sélection E2E LEARN ciblée push/PR vérifiée ; gate V8 exact PASS pour `5824558ef120d3c3ed85d56d3d05136fae0ea1cc` depuis `873287ce1cb5165ae28cb0c994b7e868662ff68f` (21 fichiers runtime, tous conformes) | Tests et fiches canoniques Apprendre |
| 17 LEARN-3 | Actif | [bonnes-pratiques-ui](./bonnes-pratiques-ui/README_CODEX.md) |
| 18 LEARN-4 | Actif, dépendance LEARN-2 | [ecole-ui](./ecole-ui/README_CODEX.md) |
| 19 METHOD | Actif | [methodologie-ui](./methodologie-ui/README_CODEX.md) et [transfert formulaire](./methodologie-formulaire-actions-transfert.md) |
| 20 REPORTS-HUB | Actif, séquencement multi-surfaces | Plan dans le document fourni du programme |
| 21 CHAT | Actif ; preuve SQL distincte | [messagerie-ui](./messagerie-ui/README_CODEX.md) |
| 22 AI-PROOF | Actif, preuves à compléter | [empreinte-ia](./empreinte-ia/README_CODEX.md) |
| 23 DS-FINAL | Actif ; clôture après réception des consommateurs | [design-system-premium](./design-system-premium/README_CODEX.md) |

## Chantiers complémentaires actifs

| Dossier | État | Portée conservée |
|---|---|---|
| `ai-discovery-p0`, `ai-discovery-p1-p2` | Réceptionnés ; supprimés | Sources canoniques enrichies, aucune candidature restante |
| `annuaire-ui` | Réceptionné ; supprimé | Owners route-first Annuaire |
| `bonnes-pratiques-ui` | Candidat actif | Patch et manifeste LEARN-3 |
| `design-system-premium` | Réception partielle | Garder uniquement la clôture I3 ; les patches I1/I2 consommés sont retirés |
| `ecole-ui` | Candidat actif | LEARN-4 |
| `empreinte-ia` | Partiellement reçu, plusieurs travaux conditionnels | Candidats et décisions nécessaires aux preuves et lots encore autorisés |
| `entreprise-rse` | Lot 02 intégré ; compléments et réception encore ouverts | Candidats lot 03 et preuves manquantes ; migrations déjà enregistrées non réappliquées |
| `formalites-territoriales` | Intégré partiellement ; réception non complète | Complétude territoriale, Mobile et preuves encore manquantes |
| `funding-ui`, `open-data-sciences`, `reports-ui` | Réceptionnés ; supprimés | Owners canoniques financement, Open Data et Rapports |
| `gamification-engine-refactor` | Candidat actif, réception requise | Refactor du moteur |
| `gamification-expansion` | PLAN / CONDITIONAL | Après réception du moteur et décisions produit |
| `github-release-proof` | Candidat actif | Défaut de preuve de release référencé par l'audit GitHub |
| `messagerie-ui` | Candidat actif | UI et isolation SQL, séparément réceptionnées |
| `methodologie-ui` | Candidat actif | Refonte de la page Méthodologie |
| `suppression-charte-dark` | Historique sans chantier autorisé ; supprimé | Contrat du design system canonique |

Les plans fournis à la racine de ce dossier restent des instructions de programme en cours. Les tâches closes ne doivent pas être réappliquées. Une fois tous les lots reçus, cet index sera remplacé par un README court décrivant seulement le rôle temporaire et le cycle de vie de `specs/`.
