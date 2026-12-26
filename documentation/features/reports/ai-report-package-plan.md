# Paquet de pièces du rapport IA — `PLAN`

> **Statut : `PLAN`.** Le contrat ci-dessous fixe une cible versionnée; aucun
> ZIP, manifeste de paquet, gabarit de pièce ni producteur de pièces n'est
> actuellement opérationnel. L'export `CURRENT` reste un fichier Markdown
> autonome décrit dans [`ai-markdown-export.md`](./ai-markdown-export.md).

## Sélection du conteneur

- Si aucune pièce additionnelle utile et autorisée n'a été effectivement
  produite, livrer le Markdown autonome seul. Ne pas créer un ZIP vide.
- Si au moins une pièce additionnelle utile et autorisée a été effectivement
  produite, le futur export peut livrer un ZIP contenant `manifest.json`,
  `brief.md` et uniquement les pièces présentes. Une pièce absente ou refusée
  est omise et son motif non sensible est inscrit dans `omissions`.
- La sélection du conteneur ne donne aucune autorisation de produire une carte,
  image, photo, graphique, donnée ou gabarit absent. Une capacité future doit
  établir ses sources, ses droits et son utilité avant de produire un artefact.

## Contrat proposé du manifeste v1

Le manifeste JSON utilise l'identifiant `cleanmymap.report-package-manifest`
et `manifestVersion: 1`. Il ne contient aucun identifiant de compte, email,
valeur privée de scope, URL signée, chemin local, jeton ou donnée brute non
autorisée.

```json
{
  "schema": "cleanmymap.report-package-manifest",
  "manifestVersion": 1,
  "packageStatus": "READY",
  "generatedAt": "date ISO fournie par le serveur",
  "briefSchemaVersion": 4,
  "selection": {
    "scopeKind": "scope autorisé sans sa valeur privée",
    "modules": {},
    "presentationMode": "default ou one_page"
  },
  "files": [
    {
      "path": "brief.md",
      "mediaType": "text/markdown; charset=utf-8",
      "sizeBytes": 1234,
      "status": "AVAILABLE",
      "provenance": ["public.actions"],
      "limitations": []
    }
  ],
  "omissions": [],
  "limits": { "maxPackageBytes": 1048576, "maxFileCount": 16 }
}
```

`packageStatus` distingue `READY`, `PARTIAL` et `UNAVAILABLE`. Chaque entrée
présente porte `AVAILABLE` ou `PARTIAL`, un chemin relatif, un type MIME, sa
taille réelle en octets, les sources et méthodes allowlistées, ainsi que ses
limites. Un artefact refusé ou indisponible ne reçoit pas de faux chemin : il
est décrit dans `omissions` avec un motif borné tel que `not-produced`,
`not-authorized`, `source-unavailable` ou `size-limit`. Les chiffres inconnus
restent explicitement inconnus; zéro reste une valeur mesurée ou déclarée
selon sa provenance. La version du brief reste indépendante de la version du
manifeste.

## Chemins, droits et compatibilité

Dans un ZIP, les chemins utilisent `/` et sont relatifs à la racine. Refuser les
chemins absolus ou réseau, préfixes de lecteur, segments vides, `.` ou `..`,
antislashs, NUL, séparateurs encodés, doublons après normalisation Unicode et
comparaison insensible à la casse, liens symboliques et chemins réservés par
l'OS. Le lecteur ne doit jamais extraire hors d'un répertoire privé neuf.

Le serveur doit refaire l'authentification, les permissions de scope et la
sélection des modules avant de créer le paquet. Chaque pièce doit être issue
d'une source autorisée à cette sélection; les droits d'une pièce ne se
déduisent ni de son existence ni de son nom. L'IA externe n'est jamais invitée
à compléter une pièce ou à remplacer un refus par une fabrication.

La limite proposée est de 1 Mio (1 048 576 octets) pour le paquet complet,
manifest inclus, et 16 fichiers au maximum. Elle reprend la limite actuelle du
Markdown et borne aussi les métadonnées et le coût d'extraction. Le calcul
contrôle à la fois les octets compressés et la taille totale décompressée pour
éviter les archives expansives. Tout dépassement produit une erreur explicite;
aucun fichier, champ ou octet n'est supprimé pour tenir dans la limite. Ces
limites sont un contrat PLAN et devront être testées par le futur producteur.

Les lecteurs exigent `manifestVersion: 1` pour un ZIP et `briefSchemaVersion`
reconnu pour `brief.md`; ils refusent les versions majeures inconnues et ne
devinent jamais les champs absents. Les ajouts compatibles restent optionnels
dans une même version majeure. Le Markdown autonome CURRENT continue d'être
lisible sans manifeste. Aucun gabarit HTML/PDF futur n'est déclaré disponible;
le renderer PDF actuel demeure distinct.

## Pipeline rédactionnel éventuel — `PLAN`

Toute rédaction automatique reste à évaluer, sans fournisseur ni modèle choisi.
Avant intégration, mesurer les transferts et la rétention, minimiser les données,
évaluer les injections, valider les faits et les statuts, et comparer coût,
latence, disponibilité et reproductibilité. Un modèle éventuel ne recevrait que
la projection allowlistée et ne pourrait fournir que du contenu structuré validé;
le renderer fixe resterait propriétaire de la composition PDF. L'absence de
pièce demeure un état valide et ne déclenche aucune demande de fabrication.
