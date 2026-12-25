---
name: cleanmymap-api-anything
description: "Evaluate authorized public web reads with api-anything and integrate external data through CleanMyMap's existing provenance, import, and projection owners."
category: repository
risk: high
source: local
tags: "[api-anything, external data, import]"
---

# Sources web publiques avec api-anything

## Déclenchement

Utiliser cette skill lorsque CleanMyMap doit évaluer une source web qui ne
propose pas de contrat d'API/export suffisamment documenté, ou lorsqu'un
connecteur `api-anything` est envisagé pour une lecture publique répétée.

## Sources canoniques

Lire d'abord la méthode [Évaluer une source web et api-anything](../../../documentation/operations/data-import/web-source-evaluation.md), la [gouvernance des données](../../../documentation/architecture/data-governance.md), le propriétaire d'import/projection concerné, et les consignes applicables à l'authentification, aux données et à la documentation. Vérifier ensuite le [README api-anything](https://github.com/goodnight000/api-anything) et sa documentation courante.

## Méthode

1. Chercher en priorité l'API officielle, le flux autorisé ou l'export ouvert. Relever le schéma, la licence, l'attribution, la couverture, la fréquence, les limites et les règles de visibilité. Une page accessible ou une licence de données ne prouve pas l'autorisation de les extraire par une autre voie.
2. N'envisager api-anything que pour une lecture nécessaire, stable, publiquement accessible, documentée dans l'interface et autorisée par les conditions du fournisseur. S'il faut un accord, garder l'intégration inactive jusqu'à preuve de cet accord.
3. Pour apprendre une lecture, partir d'une page publique hors session connectée, fournir un modèle et des valeurs d'exemple distinctes, puis relire l'opération apprise (`site`, `op`, paramètres, destination, forme des résultats, pagination et notes). Ne jamais apprendre ou appeler une opération d'écriture.
4. Exécuter les essais locaux avec `API_ANYTHING_LOCAL_ONLY=1`. Ce mode désactive les échanges du catalogue api-anything, y compris les recherches et le partage de spécifications, paramètres et résultats. Ne pas s'appuyer sur un réglage laissé à l'état par défaut.
5. Ne jamais transmettre de cookies, secrets, données de candidature ou données personnelles. Ne pas utiliser `login`, les cookies copiés depuis un navigateur, ni une session connectée. Un import de production doit fonctionner sans session utilisateur.
6. Après autorisation, brancher un connecteur éventuel sur les owners d'import et de projection déjà présents. Garder source, identifiant stable, dates source, licence/attribution, date de récupération, fraîcheur et état d'accès. Les valeurs inconnues restent inconnues.
7. Séparer les annonces externes des actions CleanMyMap, des inscriptions et des présences. Une annonce importée ne prouve pas qu'une action CleanMyMap existe, qu'une personne s'est inscrite ou qu'elle était présente.
8. Garder le wrapper api-anything optionnel. Ne l'ajouter aux dépendances runtime de CleanMyMap que si un besoin durable et une frontière technique propriétaire le justifient.

## Validation et limites

Rejouer les lectures avec des valeurs indépendantes, vérifier le schéma et les
cas d'échec, la pagination, les doublons, les champs inconnus, la fraîcheur et
la provenance. Vérifier qu'aucun appel fournisseur n'est déclenché par une
ouverture de page ou une requête utilisateur si le contrat exige un snapshot
ou un import de maintenance. Un échec d'accès, une évolution d'interface ou
une donnée périmée doit rester visible et ne doit pas être converti en succès.

`api-anything` apprend des requêtes déjà utilisées par le frontend et rejoue
des lectures; il ne confère aucun droit d'extraction et ne contourne ni
l'authentification, ni les conditions d'utilisation, ni les protections du
site. Si l'accès est ambigu, ne pas scraper : demander au fournisseur un
contrat ou une autorisation explicite.
