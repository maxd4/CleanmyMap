# Google Colab MCP et GPU L4 / G4 (R&D)

> **Statut : `PLAN / R&D` — hors chemin critique P0, aucun runtime de production.**
> Ce document fixe le cadrage d'usage futur de **Google Colab**, du serveur
> **MCP Google Colab** et du choix de GPU (**L4** / **G4**) pour CleanMyMap. Il
> ne crée aucun service actif, aucun appel modèle et aucune dépendance de
> déploiement.

## 1. Décision et périmètre

- **Ne pas activer dans le workflow quotidien P0** : le cœur actuel de
  CleanMyMap (Next.js / TypeScript / Clerk / Supabase, Expo mobile, PDF natifs,
  export Markdown IA local sans appel modèle) ne nécessite ni GPU ni serveur
  Python cloud.
- **Usage retenu (`PLAN / R&D`)** : sandbox éphémère piloté ponctuellement
  (via navigateur ou serveur MCP Colab) pour des benchmarks, prototypes ML et
  calculs Python lourds, **hors production**.
- **Profil matériel retenu** : **L4** et **G4** selon le chantier (voir §4).

## 2. Capacités et budget (référence Google AI Pro)

- **Serveur MCP Google Colab** : intégration officielle (`https://colaboratory.googleapis.com/mcp`
  ou pont open-source `colab-mcp`) permettant à un agent IA de créer/modifier
  des notebooks, provisionner un runtime CPU/GPU/TPU, exécuter du Python dans le
  cloud et lire les sorties avec les droits du compte Google lié.
- **Crédits inclus (`Google AI Pro`, sous réserve d'éligibilité régionale et
  hors offres promo excluantes)** : **200 unités de calcul (CCU) par mois**,
  validité glissante de **90 jours**.
- **Hygiène de consommation** :
  - vérifier le taux réel dans Colab via *Afficher les ressources* avant chaque
    run (tarification dynamique selon la demande et la RAM) ;
  - toujours exécuter **Déconnecter et supprimer l'environnement d'exécution**
    en fin de session pour éviter le drainage silencieux.

*Note : ces paramètres tarifaires et de disponibilité GPU sont indicatifs
(observés fin décembre 2026) et doivent être recontrôlés avant une campagne.*

## 3. Usages utiles pour CleanMyMap

| Chantier | Description | Carte cible | Lien repo |
| --- | --- | --- | --- |
| **Benchmark « Rédaction par IA » (`PLAN`)** | Évaluer la qualité, le respect JSON structuré et le coût de modèles open-weight face aux API documentées | **L4** (7B–14B) ou **G4** (32B–70B, contexte long) | [roadmap-priorisee.md](../product/roadmap-priorisee.md), [AI_API_PRICING.md](../product/AI_API_PRICING.md) |
| **Prédiction de pollution** | Remplacer ou backtester l'heuristique actuelle (mégots × week-end × météo) par des modèles spatio-temporels sur données agrégées | **CPU** / **L4** | [predictive_ai.py](../../maintenance/python/src/predictive_ai.py) |
| **Analyses géospatiales / data lourdes** | Déporter des traitements `pandas`, `osmnx`, `networkx`, `geopy` à l'échelle d'une ville | **CPU** (ou **L4** si vectorisation/ML) | [requirements.txt](../../maintenance/python/requirements.txt) |
| **Prototypage vision terrain (`PLAN`)** | Tester détection/comptage de déchets ou mégots sur photos publiques ou anonymisées | **L4** (ou **G4** si multimodal lourd) | hors runtime courant |
| **Ateliers pédagogiques (`PLAN`)** | Prototyper des supports visuels ou expériences pour les ateliers scolaires | **L4** / **G4** | [ateliers-sensibilisation/README.md](./ateliers-sensibilisation/README.md) |

## 4. Choix du matériel Colab (L4 vs G4)

| Accélérateur | VRAM | Conso. approx. | Autonomie / 200 CCU | Quand l'utiliser |
| --- | --- | --- | --- | --- |
| **CPU** *(High-RAM si besoin)* | — | minimale | très élevée | Préparation de données, `pandas`/`osmnx`/`networkx`, backtests tabulaires légers |
| **T4** | 16 Go | ~1,4 – 2 CCU/h | ~100 – 140 h | Prototypage simple si la L4 est indisponible |
| **L4** *(choix par défaut GPU)* | **24 Go** | ~2,1 – 4,8 CCU/h | ~40 – 95 h | Meilleur rapport puissance/coût : ML, vision légère, LLM 7B–14B, fine-tuning modeste |
| **G4** *(NVIDIA RTX PRO 6000 Blackwell)* | **96 Go** | ~6,4 – 11 CCU/h | ~18 – 31 h | Uniquement pour gros LLM open-weight (32B–70B), contexte long ou multimodal ne tenant pas dans 24 Go |
| **A100 / H100** | 40–80 Go | ~6,8 – 18+ CCU/h | ~11 – 29 h | Non retenues par défaut (G4 offre plus de VRAM que l'A100 à coût comparable ; H100 surdimensionnée) |

## 5. Conditions d'activation et garde-fous sécurité

Avant toute utilisation réelle sur un chantier CleanMyMap :

1. **Aucune donnée personnelle (PII) ni secret** (tokens Clerk, Supabase, clés
   API, `.env`) dans un notebook Colab ou transmis au serveur MCP : utiliser
   uniquement des jeux publics, synthétiques ou strictement anonymisés.
2. **Pas de couplage production** : Colab reste un outil d'expérimentation
   éphémère, jamais un backend d'inférence appelé par Vercel ou l'app mobile.
3. **Traçabilité des résultats** : tout benchmark ou modèle retenu doit être
   documenté avec versions, dataset (source/licence), paramètres, métriques et
   limites avant toute intégration dans le dépôt.
4. **Budget borné** : fixer un plafond d'heures/CCU avant de démarrer une
   session G4 et détruire le runtime dès la fin des mesures.
