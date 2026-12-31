# Décisions produit et arbitrages en attente

**Statut : `PLAN` — les arbitrages résiduels fixent des garde-fous produit ; les décisions conditionnelles et les arbitrages de rôles scientifique et entreprise restent ouverts. Q5 est activé en `CURRENT` dans sa section dédiée.** Ce registre ne prouve aucune autre capacité `CURRENT`.

## Arbitrages retenus pour les sept points produit

Ces décisions cadrent les évolutions futures sans modifier les contrats runtime
`CURRENT`, créer de capacité ou transformer un objectif `PLAN / TARGET` en
engagement acquis.

1. **Proactivité de l’Itinéraire IA.** Les recommandations restent des
   suggestions explicables et contrôlées par l’utilisateur. La distinction
   `observed` / `predicted` est conservée ; aucune automatisation forte n’est
   retenue.
2. **Ouverture d’une API externe.** Aucune API générique ou publique n’est
   retenue sans consommateur et besoin établis. Toute future route partenaire
   suivra le [standard API CURRENT](../development/api-standard.md) : AuthN,
   AuthZ, quota et DTO propres à la route, sans rôle implicite.
3. **Proxys d’impact par territoire.** Les proxys actuels gardent leurs limites
   explicites. Aucun coefficient territorial ne sera ajouté sans données
   représentatives et protocole de calibration validé.
4. **Priorités DU.** L’ordre produit P0 / P1 / P2 de la
   [roadmap priorisée](./roadmap-priorisee.md) reste le cadre. L’ordre DU final
   sera fixé à partir des dates et dépendances réelles, pas d’un calendrier
   supposé.
5. **Profondeur du module data quality.** Le niveau retenu est un socle lisible
   couvrant provenance, complétude, période et couverture, incertitudes et
   limites. Aucun score global ni promesse de certification n’est retenu.
6. **PDF web pour validation académique.** Réutiliser le moteur et les thèmes
   `impact` et `scientific` existants ; ne pas créer de second moteur. Les
   exigences de PDF balisé, PDF/UA ou PDF/A-3 restent `PLAN` jusqu’à définition
   des critères par le destinataire académique.
7. **Seuils de qualité et performance.** Définir les critères par lot critique
   et les relier à une baseline comparable. Maintenir les invariants de
   sécurité, AuthZ et intégrité, sans seuil numérique global arbitraire.

## Comparaisons environnementales contextualisées (Q5) — CURRENT

Le besoin général est déjà couvert par les capacités `CURRENT` : l'analyse
détaillée de [`/reports?tab=analysis&detail=1`](../pages_site/routes/03-cartographie-impact/reports/reports-README.md)
réutilise le modèle d'analyse, ses périodes, filtres, scopes et comparaisons
secondaires ; le workspace Organisations compare déjà des périodes ou des
établissements selon ses scopes et filtres. Q5 n'autorise donc ni moteur ni vue
concurrents. Aucune persistance propre aux comparaisons n'est décidée.

La décision propriétaire active Q5 sur les comparaisons existantes. Le contrôle
pur partagé s'applique aux KPI de périodes de Rapports, aux périodes du
workspace Organisations et aux séries longitudinales, sans moteur, vue ni
persistance concurrents. Une comparaison n'est disponible que si l'identité de
l'indicateur, l'unité, la méthode/version, le statut de mesure, la durée et la
granularité de période, le scope, la catégorie et l'agrégation correspondent.
Les dénominateurs doivent être connus et positifs, la couverture complète et
les valeurs ainsi que leur provenance disponibles. Sinon, masquer les valeurs
comparées et afficher « Comparaison non disponible » avec chaque raison.
Toute comparaison disponible restitue ses valeurs, périmètres, échantillons,
couverture, provenance et limites d'interprétation.

Une pesée, une estimation, un comptage, une conversion et un proxy restent des
mesures distinctes. Aucun benchmark externe non sourcé, taux sans
dénominateur, classement ou lien causal implicite n'est admissible ; `NULL` et
`NA` restent inconnus et ne deviennent jamais zéro. Toute extension doit
préserver les contrôles d'accès, l'historique, les quotas et les KPI existants,
sans nouvelle persistance de comparaison.

## Identité et branding vérifiés des structures (STR-001, S1/S2) — CURRENT

La décision propriétaire active le branding vérifié sur Actions et Reports.
L'Annuaire reste l'identité canonique; Organisations conserve les adhésions et
mandats; Actions conserve ses relations d'organisateur; Reports conserve ses
scopes et snapshots. Une référence `organizerDirectoryId` ne prouve jamais à
elle seule un mandat, une adhésion ou une représentation autorisée.

Un owner d'organisation active peut transmettre une version de logo JPEG, PNG
ou WebP (128 Kio maximum), site HTTPS, réseaux facultatifs et contact public
uniquement après consentement explicite. Le fichier est validé par signature
et décodage réel, conservé dans le bucket privé `organization-branding` et
n'est jamais récupéré depuis une URL externe. L'admin CleanMyMap valide une
version ou révoque une version active depuis `/admin/organizations`; les
versions restent historisées.

La projection Actions/Reports exige le branding actif non révoqué et un lien
de mandat canonique : organisateur principal avec adhésion owner active, ou
coorganisation créée par le parcours Organisations autorisé. Une référence
libre seule produit l'état `referenced` sans logo. Les rapports multi-actions
n'affichent que les structures communes à toutes les actions sélectionnées.
Les nouveaux snapshots PDF/HTML/Markdown capturent cette projection; une
révocation bloque les nouvelles générations et ne réécrit pas les snapshots
déjà générés. Aucun KPI n'est recalculé par le branding.

## Contributions démontrées dans l'Annuaire (Q4) — PLAN / NOT_PROVEN

Le besoin d'afficher dans une fiche associative des collectes CleanMyMap
individuelles comme contributions de cette structure reste `PLAN` et
`NOT_PROVEN`. Les capacités `CURRENT` ne ferment pas le gate de publication :
Organisations possède des liens d'action et des coorganisations vérifiés ainsi
que des bilans privés; Reports possède des contributions et des publications
de bilans avec leurs propres droits. Ces relations ne prouvent pas le
consentement à publier l'historique d'actions sur la fiche publique de
l'Annuaire.

Dans Actions, `action_organizations` porte la relation à l'organisation et
peut établir une coorganisation selon son contrat. Le résolveur
[`collection-directory.server.ts`](../../apps/web/src/lib/actions/participation/collection-directory.server.ts)
réutilise le lien Annuaire accepté pour résoudre une identité; cette
projection ne restitue ni actions ni leurs mesures. La projection publique
[`public-entity-projection.ts`](../../apps/web/src/lib/partners/public-entity-projection.ts)
utilise les IDs explicites et les propriétaires publics existants, sans
projection canonique des actions attribuées à une fiche.

Le consentement public décrit dans le contrat Organisations concerne les
contributions à un bilan et les agrégats admissibles. La table
`environmental_contributions` porte des contributions de bilan personnel ou
organisationnel; elle ne constitue pas un lien de contribution d'action vers
une fiche associative. Le consentement du site dans l'onboarding Annuaire ne
vaut pas consentement à publier des collectes. Aucun contrat CURRENT consulté
ne démontre ensemble, pour chaque action, un lien organisateur ou
coorganisateur canonique vérifié, l'admissibilité publique de l'action, le
consentement spécifique du titulaire et le droit de restituer ces détails
dans l'Annuaire. Le gate complet est donc `NOT_PROVEN`; aucune projection
d'action n'est activée.

Si une décision d'activation est prise ultérieurement et si le gate est prouvé
par les owners compétents, le rendu devra réutiliser les projections Actions
et l'identité Annuaire existantes. Il affichera un bloc distinct de
`pastActions` et `impactHistory`, avec une seule ligne par action, sa date, un
territoire admissible, le rôle vérifié, les mesures effectivement disponibles
et leur provenance/statut. Les actions privées, quantités personnelles et
historiques IA resteront exclus. Aucun partenariat, affiliation,
certification, classement ou résultat RSE ne sera déduit. Pagination,
couverture, retrait, révocation et déduplication devront conserver les
contrats actuels; le retrait ou la révocation devra bloquer les nouvelles
restitutions sans altérer les snapshots historiques.

## Arbitrages territoriaux (`PLAN`)

Un pilote borné ne sera cadré qu’après confirmation d’un territoire et
d’acteurs volontaires, en tenant compte des preuves P0. Il faudra alors décider
le périmètre et le calendrier, les responsabilités opérationnelles, les
consignes, les soutiens matériels, le cadre conventionnel, la charge acceptable
et les critères de validation terrain. Les conditions d’un éventuel essaimage
seront décidées à partir de ces résultats. Cela ne remet pas en cause
l’ambition stratégique décrite dans l’[ambition territoriale de référence](./ambition-territoriale-paris.md).

Aucun partenaire, mandat, convention, rôle applicatif `brigadier` ou permission
territoriale n’est acquis ni créé par cet arbitrage.

Le nombre cible de référents et le positionnement de Paris comme territoire
d'expérimentation sont des éléments de stratégie `PLAN / TARGET`, non des
arbitrages ouverts ni des engagements acquis. Aucun rôle applicatif ni
permission territoriale n'est décidé ici.

## Chantier futur — rôles scientifique et entreprise

**Statut : `PLAN / ARBITRAGE OUVERT` — non implémenté.**

Le runtime actuel utilise principalement `scientifique` et `entreprise` comme
parcours UX personnalisés. Cette solution est acceptable à court terme, mais
ne tranche pas encore si ces rôles doivent recevoir une personnalisation plus
profonde, des surfaces dédiées, des projections adaptées ou des capacités
serveur spécifiques. Le choix inverse — les maintenir comme parcours UX sans
privilège particulier — reste également ouvert.

La décision doit rester séparée entre `GRANTED_ROLE`, `ACTIVE_ROLE`, la
structure éventuellement représentée et le parcours UX. Une navigation, un
CTA, un libellé ou une page proposée à un parcours ne crée aucun droit serveur.
Les capacités potentielles sont à étudier dans
[`authorization-capabilities.md`](../security/authorization-capabilities.md),
qui reste une source `PLAN / TARGET`, et non dans le contrat runtime courant.

### Personnalisation future de `ACTIVE_ROLE=scientifique`

**Décision produit :** conserver `ACTIVE_ROLE=scientifique` comme parcours UX
de navigation et de présentation des surfaces existantes. L’accès prioritaire
à Rapports, Open Data et Méthodologie, les thèmes PDF `impact` / `scientific`
et les exports JSON/CSV restent soumis aux contrats propres à ces surfaces ;
le choix du parcours ne crée aucun droit d’accès supplémentaire. Cet arbitrage
retient l’option UX sans privilège pour le scientifique ; l’arbitrage global
reste ouvert pour le parcours entreprise.

Aucune permission serveur, capability `EffectiveAccess` ou privilège
scientifique global n’est ajouté. Les capacités potentielles suivantes restent
`PLAN / TARGET` et ne sont pas activées :

```txt
analytics.view_sanitized
analytics.export_sanitized
```

Une future proposition de capacité devra définir un cas d’usage précis, la
donnée admissible, la finalité, le niveau d’agrégation, le scope et toute
relation canonique requise, contrôlés côté serveur. Elle devra justifier la
minimisation et analyser le risque de réidentification. Par défaut, aucun accès
aux emails, identifiants Clerk bruts, messages privés, localisations
personnelles inutiles, fonctions de modération ou mutations des contributions
d’autrui n’est accordé. Avant toute activation, les tests devront couvrir les
refus, le scope et la projection des données.

### Personnalisation future de `ACTIVE_ROLE=entreprise`

Question produit :

```txt
Que doit apporter concrètement ACTIVE_ROLE=entreprise
à un représentant d’entreprise ou partenaire ?
```

L'[étude du persona Entreprise et RSE](./persona-entreprise-rse.md) documente les usages, prix de marché et entretiens à mener. Elle ne tranche pas cet arbitrage et ne crée pas de permission ni de priorité de développement.

Axes d’étude pour l’expérience utilisateur :

- accueil orienté partenariat, mécénat et impact ;
- suivi des actions soutenues ;
- synthèse d’impact adaptée ;
- portail partenaire réellement contextualisé ;
- actions ou campagnes liées à l’organisation ;
- rapports ESG/impact pertinents ;
- identification des opportunités de soutien ;
- relations avec associations et territoires.

Le rôle `entreprise` ne prouve jamais à lui seul l’appartenance à une
organisation et ne donne aucun accès aux ressources privées d’une société. Toute
future capacité privée devra reposer sur une relation canonique vérifiée :

```txt
user
+
organization_membership vérifiée
+
capacité
+
scope organization
→ accès
```

L’arbitrage devra préciser la donnée, la finalité, le niveau de projection, la
minimisation, le scope et le contrôle serveur correspondants. En l’absence de
relation organisationnelle persistée, aucune capacité privée, pouvoir sur une
autre organisation ou visibilité propre à un « réseau » ne doit être déduit du
parcours.

## Réception entreprise et RSE (27 novembre 2026)

**Statut : PLAN / CANDIDATE.** Le développement du parcours entreprise a été autorisé. La cible retenue étend le portail existant avec des organisations vérifiées, établissements, adhésions, campagnes, rattachement explicite des actions et bilans privés, sans privilège associé au seul rôle actif. Le socle livré est documenté dans le [contrat Organisations entreprise CURRENT](../features/enterprise-organizations-CURRENT.md) (le dossier temporaire `documentation/specs/entreprise-rse/` ayant été retiré après réception). L'étude persona reste la source des besoins ; aucun contrat CURRENT, besoin commercial prouvé ni déploiement ne découle de cette décision. Les challenges spécifiques, paiements, abonnements et intégrations ESG restent conditionnels.
