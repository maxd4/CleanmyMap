# Évaluer une source web et api-anything

> **Type :** méthode `CURRENT` pour examiner une source web avant une
> intégration de données externes.
> **Portée :** décision d'accès et méthode de lecture; ce document n'autorise
> aucun connecteur fournisseur ni aucune extraction par lui-même.

## Ordre de préférence et autorisation

1. Utiliser l'API officielle, le flux autorisé ou l'export ouvert du fournisseur
   lorsqu'ils répondent au besoin. Vérifier la documentation actuelle, les
   conditions de réutilisation, le schéma, les limites, la couverture, la
   cadence, l'attribution et les réglages de visibilité.
2. Envisager [api-anything](https://github.com/goodnight000/api-anything)
   seulement pour une lecture répétée que le frontend du fournisseur effectue
   déjà et que ses règles rendent accessible et réutilisable. Le projet apprend
   des lectures existantes du frontend puis peut les appeler sans recharger la
   page complète. Cette capacité technique ne confère aucun droit d'extraction
   et ne contourne ni authentification, ni conditions d'utilisation, ni
   protection anti-automatisation.
3. Si l'accès ou le droit est soumis à autorisation, laisser le connecteur
   inactif jusqu'à ce que l'accord du fournisseur soit établi et traçable.
   Si l'accès reste ambigu, demander un contrat d'API/export ou un accord;
   n'inventer ni endpoint ni licence et ne pas scraper.

Le [README amont](https://github.com/goodnight000/api-anything#readme) précise
que seules certaines lectures de chaque site sont connues, que les sites
peuvent bloquer les requêtes automatisées et que l'utilisateur doit lire les
conditions propres à chaque site. La licence MIT du code api-anything ne
remplace pas les droits attachés aux données des fournisseurs.

## Apprentissage d'une lecture publique

L'apprentissage est un essai d'intégration, pas une preuve d'autorisation.

- Partir d'une page publique, déconnectée, dont les lectures nécessaires sont
  visibles dans le parcours normal du frontend.
- Fournir un modèle de page et des exemples distincts pour apprendre puis
  vérifier l'opération. Ne pas apprendre les actions d'un formulaire ou d'un
  parcours de mutation. api-anything apprend les lectures; ses garde-fous
  d'écriture ne remplacent pas l'interdiction d'apprendre une mutation pour
  CleanMyMap.
- Utiliser `API_ANYTHING_LOCAL_ONLY=1` pour les essais. L'amont documente aussi
  `api-anything setup --local-only`; le mode local-only coupe les échanges avec
  le catalogue externe, dont recherche et partage de spécifications, arguments
  et résultats. En PowerShell, définir `$env:API_ANYTHING_LOCAL_ONLY = '1'`
  dans le processus d'essai avant d'appeler le CLI ou le MCP.
- Après apprentissage, inspecter l'opération locale avant tout appel : domaine
  et destination finale, méthode HTTP, paramètres, champs retournés, pagination,
  limites, exemples, cookies/références de session et conditions du site.
  N'utiliser que la lecture publique attendue. Ne pas déduire une autorisation
  de la présence d'une opération dans le catalogue partagé.
- Une opération qui exige une session, une authentification, des cookies ou une
  permission individuelle ne convient pas à l'import de production. Ne jamais
  appeler la commande `login` ni importer les cookies d'un navigateur pour ce
  parcours.

Commandes illustratives documentées en amont :

```sh
API_ANYTHING_LOCAL_ONLY=1 npx -y api-anything learn '<modèle-de-page-publique-avec-paramètre>' \
  --args '<paramètre>=<valeur-exemple-1>' \
  --args2 '<paramètre>=<valeur-exemple-2>' \
  --args3 '<paramètre>=<valeur-de-vérification>'

API_ANYTHING_LOCAL_ONLY=1 npx -y api-anything call '<site>' '<opération>' '<paramètre>=<valeur>'
```

Ces exemples décrivent la forme des commandes, pas une source ni un endpoint
CleanMyMap approuvé. Ne pas remplacer le domaine et les conditions du
fournisseur par un endpoint supposé.

## Contrat de données à établir

Avant activation, inscrire dans l'owner documentaire et l'importeur appropriés :

- identité du fournisseur et de la source, identifiant stable de chaque
  enregistrement, URL/source et méthode d'accès;
- licence et attribution exigée, accord ou autorisation, date et portée de
  vérification de l'accès;
- dates source, date de récupération, fréquence déclarée et fraîcheur observée;
- schéma, champs utilisés, champs inconnus, règles de visibilité, pagination,
  limites de volume et erreurs (refus, limitation, schéma invalide, données
  périmées, indisponibilité);
- bornes et responsabilité du rafraîchissement, idempotence/déduplication,
  rétention et projection minimale nécessaire.

Réutiliser les owners d'import, stockage, projection cartographique ou
publication existants, après vérification de leurs contrats et consommateurs.
Ne pas ajouter un service générique parallèle. Les importations automatisées
s'exécutent hors requête utilisateur et ne doivent pas dépendre d'une session
connectée. Le wrapper api-anything demeure un outil optionnel; aucune dépendance
runtime n'est ajoutée sans besoin durable démontré.

## Séparation des données CleanMyMap

Une annonce ou observation externe reste une donnée tierce avec sa provenance;
elle n'est jamais promue automatiquement en action CleanMyMap, inscription,
présence, ramassage ou mesure d'impact. Ces faits ont des propriétaires,
preuves et contrats différents. Ne pas inférer l'un à partir de l'autre et
préserver les valeurs inconnues.

Ne jamais transmettre ni intégrer de cookies, secrets, données de candidature,
données personnelles ou champs non nécessaires. Si la visibilité publique d'un
champ ou d'un enregistrement n'est pas établie, l'exclure et documenter le
blocage. Les données collectées par un parcours de compte ou d'école ne sont
pas rendues publiques par la seule présence de l'interface.

## Références amont

- [README et sécurité api-anything](https://github.com/goodnight000/api-anything#safety)
- [Référence des commandes](https://github.com/goodnight000/api-anything/tree/main/docs)
- [Licence du code api-anything](https://github.com/goodnight000/api-anything/blob/main/LICENSE)
- [Gouvernance des données CleanMyMap](../../architecture/data-governance.md)
- [Pipeline d'import CleanMyMap](./pipeline-import.md)
