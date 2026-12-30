# Gamification — index des contrats

> Statut documentaire : `CURRENT` pour les contrats effectivement exposés par
> le runtime ; les compatibilités historiques sont explicitement marquées
> `LEGACY` ou `COMPATIBILITY` dans le moteur.

Cette fiche oriente vers les propriétaires réels de la gamification. Elle ne
recopie ni les seuils de progression ni les familles de badges.

## Contrats CURRENT

- L'extension `engagement-expansion-v2` ajoute neuf collections privées et
  neuf jalons au registre/réconciliateur existants. Les preuves viennent des
  owners action, participation, géométrie, zone, apprentissage, parrainage et
  feedback ; aucune preuve d'interface n'est générée. La projection expose les
  compteurs et paliers, jamais les références de preuve.
- Participation et exploration poursuivent leurs paliers tous les dix faits
  confirmés après leurs derniers paliers historiques. Zones propres poursuit
  des badges tous les dix faits après 40, sans XP de palier supplémentaire.
  L'extension XP apprentissage reste `PLAN` tant que la preuve serveur
  individuelle anti-rejeu n'est pas établie.

- Le moteur de progression est détenu par `apps/web/src/lib/gamification/`.
  `GAMIFICATION_REGISTRY` dans `progression/gamification-registry.ts` est le catalogue de
  décision des mécaniques.
- Les dix progressions infinies sont `participation`, `organisation`,
  `exploration`, `clean_zones`, `regularity`, `versatility`, `learning`,
  `moderation`, `cartography` et `product_feedback`.
- Les sept spécialisations terrain sont des sous-progressions de
  `participation` ou `organisation` dans ce même registre : elles utilisent
  les attestations post-action confirmées et le même ledger
  `progression_events`, sans créer une nouvelle famille globale.
- Les faits métier restent dans leurs sources. `progression_events` est le
  ledger XP CURRENT et `progression_profiles` sa projection persistante.
- Ces deux tables sont des surfaces `server-only` au niveau des privilèges
  SQL : `PUBLIC`, `anon` et `authenticated` n'ont aucun privilège direct,
  y compris `TRUNCATE`. Les routes, jobs et RPC serveur utilisent
  `service_role` ; la RLS service-only reste une défense complémentaire et ne
  remplace pas cette révocation explicite.
- Les identités et collections de badges sont détenues par
  `badge-catalog.ts`. Les exemplaires répétables SPOGOMI sont une collection
  séparée et ne sont pas ajoutés à `badgeTotal`.

Les frontières du code (catalogue, calcul, lecture des faits et persistance) sont indexées dans le [README du moteur](../../../apps/web/src/lib/gamification/README.md). La refonte de la page ne constitue pas une seconde source de règles.

## Réconciliation et surfaces

`gamification-reconstruction.ts` calcule l’état attendu sans mutation, après chargement des preuves nécessaires. Les erreurs des sources strictes interrompent cette reconstruction. Le [moteur technique](./GAMIFICATION_ENGINE.md) décrit la complétude et les paliers. `gamification-reconciliation.ts` applique un plan idempotent aux événements
CURRENT qu’il possède. Les réconciliations administratives passent par le
script serveur dédié et produisent le reçu utilisateur existant lorsqu’un
changement visible est réel.

La surface utilisateur est `/api/gamification/me` et les interfaces
administratives sont protégées par leurs contrôles AuthN/AuthZ, notamment
`/admin/gamification/xp-audit`. Les composants lisent les contrats exposés ;
ils ne recalculent pas les niveaux, badges ou seuils.

La reconstruction requiert des inventaires de preuves complets : les lecteurs
stricts raccordés distinguent une absence de fait d'une lecture incomplète.
Le détail des sources raccordées, des bornes et des limites de concurrence
est détenu par le [contrat moteur](./GAMIFICATION_ENGINE.md).

### Réception navigateur et preuves

La réception du lot 14 vérifie les cinq vues depuis la réponse authentifiée
`/api/gamification/me`, les lectures communautaires différées à leur vue, la
collection SPOGOMI et les spécialisations terrain. Les comptes sans contribution
et les états limites de progression restent couverts par les tests à fixtures ;
ces fixtures ne prouvent aucune écriture persistée.

La campagne Playwright `gamification clerk acceptance` a été exécutée sur le
compte Clerk Development privilégié autorisé et sur Supabase éphémère. Elle
vérifie l'identité Clerk côté client et `/api/gamification/me` côté serveur,
l'accès positif Administration et Partenaires, les vues FR/EN, thèmes et modes
d'affichage, clavier, réduction des animations, liens profonds et isolation des
lectures privées. Son second scénario écrit puis relit un reçu de réconciliation
et l'acquittement de migration des règles dans la base éphémère ; aucun progrès
n'est fabriqué et aucune donnée de production n'est modifiée. Le compte Clerk
persistant n'est ni élevé automatiquement ni supprimé.

## SPOGOMI et compatibilités

SPOGOMI réutilise les propriétaires CURRENT et ajoute les distinctions
répétables ainsi que le jalon `spogomi_first_referee`. Les résultats sportifs,
les mesures environnementales et l’XP restent des domaines séparés. Les
anciennes tables, événements et labels conservés pour compatibilité ne sont
pas une seconde source de vérité.

## Documents complémentaires

- [Moteur technique](./GAMIFICATION_ENGINE.md)
- [Quête d'enquête — Easter eggs (PLAN, version publique tronquée)](./easter-eggs.md) : cadre produit, sécurité serveur-only, 10 pièces cibles, page d'explication gamification et protection anti-push de la documentation privée locale.
- [Calibration de l'économie XP et des badges (PLAN)](./calibration-economie-xp.md) : étude comparative versionnée, scénarios synthétiques et arbitrages avant toute évolution économique.
- [Spécification fonctionnelle canonique](../../pages_site/routes/03-cartographie-impact/gamification/gamification-SPEC_CANONIQUE.md)
- [Gamification non compétitive](../../product/gamification-non-competitive.md)
- [Inventaire gamification](../../product/gamification-inventory.md)
- [Contrat SPOGOMI](../spogomi.md)
