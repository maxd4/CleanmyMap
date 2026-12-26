# Paquet de pièces du rapport IA — `CURRENT` / pipeline `PLAN`

> **Statut : `CURRENT` pour le paquet v1 et les six PDF de référence des
> gabarits; `PLAN` pour l'intégration des gabarits dans le paquet, un pipeline
> de rédaction externe et la génération de rapports finaux par ces gabarits.** Le serveur produit un
> Markdown autonome quand aucun CSV utile et autorisé n'est disponible, sinon
> un ZIP contenant le brief, le CSV agrégé et `manifest.json`. Aucun modèle
> n'est appelé et aucun gabarit HTML/PDF n'est inclus dans ce paquet v1.

## Sélection du conteneur

- Si aucune pièce additionnelle utile et autorisée n'a été effectivement
  produite, livrer le Markdown autonome seul. Ne pas créer un ZIP vide.
- Si au moins une pièce additionnelle utile et autorisée a été effectivement
  produite, l'export livre un ZIP contenant `manifest.json`,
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
  "briefSchemaVersion": 5,
  "selection": {
    "scopeKind": "scope autorisé sans sa valeur privée",
    "modules": {},
    "presentationMode": "default ou one_page"
  },
  "files": [
    {
      "path": "brief.md",
      "role": "ai-writing-brief",
      "version": 5,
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
manifeste. Le manifeste v1 liste aussi sa propre taille UTF-8 finale; le
producteur calcule un point fixe de sérialisation avant d'assembler le ZIP.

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

La limite est de 1 Mio (1 048 576 octets) pour le paquet complet, manifest
inclus, 16 fichiers au maximum et 100 lignes CSV. Le calcul
contrôle à la fois les octets compressés et la taille totale décompressée pour
éviter les archives expansives. Tout dépassement produit une erreur explicite;
aucun fichier, champ ou octet n'est supprimé pour tenir dans la limite. Ces
limites sont appliquées par le producteur courant; un dépassement renvoie HTTP
413 sans troncature.

Les lecteurs exigent `manifestVersion: 1` pour un ZIP et `briefSchemaVersion`
reconnu pour `brief.md`; ils refusent les versions majeures inconnues et ne
devinent jamais les champs absents. Les ajouts compatibles restent optionnels
dans une même version majeure. Le Markdown autonome CURRENT continue d'être
lisible sans manifeste. Aucun gabarit HTML/PDF de référence n'est encore intégré
au paquet IA v1; le renderer PDF actuel demeure distinct.

## Production actuellement disponible — `CURRENT`

La route authentifie et autorise la demande, résout une seule fois les
sélections serveur, charge les éléments de contexte de session/profil puis
fige cette résolution en mémoire. Le brief et le CSV sont dérivés de cet objet
immuable. Le producteur ne crée aucun historique supplémentaire.

Le CSV n'est disponible qu'avec `detailedFiles`, hors mode `one_page`, et
uniquement pour les tableaux/indicateurs des parties effectivement sélectionnées
et des modules activés. Il contient des agrégats, leur statut, provenance et
couverture; `null` devient une cellule vide et le zéro reste `0`. Les lignes
d'action, profils, emails, identifiants privés et coordonnées ne sont pas
exportés. La résolution actuelle ne prouve ni géométrie exploitable avec
sélection exacte et droits/attribution du fond, ni droit photo de réutilisation.
Les cartes et photos sont donc omises avec un motif explicite dans le brief et
le manifeste lorsqu'elles sont demandées. Sans pièce produite, le serveur
retourne le `.md` autonome et ne crée pas de ZIP vide.

Le ZIP utilise DEFLATE sans perte. Les chemins générés sont relatifs, validés,
normalisés et contrôlés pour les collisions; le consommateur doit extraire
uniquement dans un dossier privé neuf. Le paquet compressé et son contenu
décompressé sont bornés à 1 Mio, le nombre de fichiers à 16 et les lignes CSV à
100. Un dépassement renvoie une erreur explicite; rien n'est tronqué. Cette
version v1 n'intègre pas les gabarits de référence et ne génère pas le PDF
final d'un rapport IA.

## Gabarits externes — références `CURRENT`, intégration `PLAN`

Les six variantes ont une source HTML/CSS éditable, une fixture explicitement
fictive et un PDF de référence séparé du rapport final. Les fichiers versionnés
sont des références visuelles; ils ne sont ni des rapports produits depuis une
sélection utilisateur ni une activation de génération intégrée. Le ZIP IA v1
ne les joint pas.

### Structures et couche de style

Les trois structures de base sont :

1. **Action unique — Par défaut** : cadrage de l'action et de la période,
   synthèse, résultats étayés, puis méthodes, couverture et limites utiles.
2. **Plusieurs actions — Par défaut** : cadrage agrégé, composition et
   couverture de la sélection, résultats consolidés, catégories et
   participation disponibles, puis méthodes et limites. Les détails d'action
   ne sont inclus que s'ils sont sélectionnés et autorisés.
3. **Synthèse — Une page** : hiérarchie compacte des résultats connus, de leur
   couverture et de leurs limites, avec empreinte de production distincte des
   impacts des actions. Une pagination exacte n'est pas garantie; les limites
   ne sont pas supprimées pour tenir sur une page.

Chaque structure peut recevoir l'une des deux couches de style communes :
**Noir et blanc, sobre** ou **Coloré**. Cela donne exactement six variantes.
La langue, la période et les parties sélectionnées modifient le contenu,
jamais la structure ni l'identifiant de variante. Une partie entière omise
faute de données reste omise; un emplacement vide ne concerne qu'une donnée
indisponible dans une partie conservée.

### Contrat de composition — `template-v1`

Les trois HTML de structure, le CSS commun, les deux feuilles de style et la
fixture bilingue sont mutualisés dans
[`reference-templates/source/`](./reference-templates/source/). Le générateur
[`render-report-reference-templates.mjs`](../../../apps/web/scripts/render-report-reference-templates.mjs)
utilise Chromium et Puppeteer du workspace Web et les mêmes dimensions A4 et
options d'impression que le renderer PDF existant. Il n'appelle aucun modèle
IA et ne lit aucune donnée applicative.

| Règle | Contrat |
| --- | --- |
| Page | A4 portrait, 210 × 297 mm; marges d'impression de 10 mm; zone de contenu 190 × 277 mm. |
| Composition détaillée — action unique | 2 pages : page 1, titre et avertissement fictif, période/périmètre/date, quatre indicateurs, synthèse, participation et couverture; page 2, catégories et quantités, état des valeurs, détail de l'action, provenance, limites, impacts des actions, empreinte de production et données/parties manquantes. |
| Composition détaillée — plusieurs actions | 2 pages : page 1, sélection, période, agrégats, synthèse et composition; page 2, tableau ventilé par action, participation, couverture, provenance, limites, impacts des actions, empreinte de production et omissions. |
| Composition — Une page | 1 page A4 : titre, contexte, quatre KPI, synthèse, résultats agrégés, participation/couverture, impacts des actions, empreinte de production séparée et limites visibles. |
| Composants communs | En-tête et avertissement, métadonnées, cartes d'indicateurs, tableaux à en-têtes, encadrés de méthode/limites, pied de page et pagination explicite. Aucun composant ne porte une information uniquement par sa couleur. |
| Styles | Le HTML et les données ne changent pas entre thèmes. `style-monochrome.css` et `style-colorful.css` ne modifient que les variables de présentation. Le contrôle compare le texte extrait des deux styles. |
| Locales | `lang` et les libellés/contenus viennent de la même fixture `fr`/`en`; les structures ne sont pas dupliquées. Les mêmes valeurs fictives, zones et nombres de pages sont contrôlés dans les deux langues. |
| Ressources | Aucune image, carte, photo, police distante, lien ou requête externe. Les gabarits n'inventent pas de ressource indisponible. |
| Données absentes | Une section entièrement sans données est omise dans tout rapport futur. Une valeur inconnue dans une partie conservée garde un état explicite et ne devient jamais zéro. Un module désactivé n'obtient pas de section de remplacement. |
| Débordement | Le générateur refuse un fichier si une page déborde, si ses blocs sortent de la zone, se chevauchent ou recouvrent le pied de page, ou si le nombre de pages diffère du contrat. Aucun contenu n'est tronqué pour respecter la pagination. |

La fixture `fictional-fixture.json` porte `FICTIONAL_DEMONSTRATION_ONLY`; chaque
page indique que son contenu est fictif et ne doit pas être cité comme un
résultat réel. Les masses et comptages ne sont pas des données observées. Les
impacts des actions sont signalés non calculés; l'empreinte de production est
indisponible faute de fournisseur, modèle, tokens et outils attestés. Aucun
facteur environnemental n'est extrapolé.

Reproduction et contrôles locaux, depuis `apps/web` :

```bash
node scripts/render-report-reference-templates.mjs
```

La commande régénère les six références françaises, puis rend aussi les six
variantes anglaises en mémoire pour contrôler leur pagination et leur texte.
Elle extrait le texte des PDF avec `pdfjs-dist`, vérifie l'avertissement fictif
sur chaque page, les titres et les agrégats, compare le contenu entre styles,
et refuse le résultat en cas de débordement, chevauchement, collision avec le
pied ou pagination inattendue. Les PDF sont des binaires Chromium; leur
empreinte n'est pas déclarée stable entre versions d'OS ou de navigateur. La
fidélité d'un outil d'IA externe qui consommerait ces sources reste à démontrer.

### Inventaire maintenable des variantes

`template-v1` versionne les sources et références. Les six identifiants de
variante restent stables. `Généré` est réservé à une ligne dont le PDF et les
sources correspondantes existent et ont passé les contrôles ci-dessus. `En
cours` désigne une source présente avec une référence manquante ou non
vérifiée. `À générer` désigne l'absence de source ou de PDF vérifié. La date
indiquée est celle des références v1, pas celle d'un rapport utilisateur.

| Identifiant stable | Structure | Conditions de contenu | Style | Statut | PDF de référence | Source modifiable | Date | Version de fichier | Modèle de production ou révision |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `report-template.single-action.default.monochrome.v1` | Action unique — Par défaut | Une action retenue; parties selon sélection et disponibilité | Noir et blanc, sobre | Généré | [PDF](./reference-templates/pdf/single-action-monochrome.v1.pdf) | [HTML](./reference-templates/source/single-action.html), [CSS commun](./reference-templates/source/common.css), [style](./reference-templates/source/style-monochrome.css), [fixture](./reference-templates/source/fictional-fixture.json), [générateur](../../../apps/web/scripts/render-report-reference-templates.mjs) | 2026-12-26 | `template-v1` | Chromium + Puppeteer; aucun modèle IA |
| `report-template.single-action.default.colorful.v1` | Action unique — Par défaut | Une action retenue; parties selon sélection et disponibilité | Coloré | Généré | [PDF](./reference-templates/pdf/single-action-colorful.v1.pdf) | [HTML](./reference-templates/source/single-action.html), [CSS commun](./reference-templates/source/common.css), [style](./reference-templates/source/style-colorful.css), [fixture](./reference-templates/source/fictional-fixture.json), [générateur](../../../apps/web/scripts/render-report-reference-templates.mjs) | 2026-12-26 | `template-v1` | Chromium + Puppeteer; aucun modèle IA |
| `report-template.multi-action.default.monochrome.v1` | Plusieurs actions — Par défaut | Actions retenues; détails ventilés seulement selon sélection et données | Noir et blanc, sobre | Généré | [PDF](./reference-templates/pdf/multi-action-monochrome.v1.pdf) | [HTML](./reference-templates/source/multi-action.html), [CSS commun](./reference-templates/source/common.css), [style](./reference-templates/source/style-monochrome.css), [fixture](./reference-templates/source/fictional-fixture.json), [générateur](../../../apps/web/scripts/render-report-reference-templates.mjs) | 2026-12-26 | `template-v1` | Chromium + Puppeteer; aucun modèle IA |
| `report-template.multi-action.default.colorful.v1` | Plusieurs actions — Par défaut | Actions retenues; détails ventilés seulement selon sélection et données | Coloré | Généré | [PDF](./reference-templates/pdf/multi-action-colorful.v1.pdf) | [HTML](./reference-templates/source/multi-action.html), [CSS commun](./reference-templates/source/common.css), [style](./reference-templates/source/style-colorful.css), [fixture](./reference-templates/source/fictional-fixture.json), [générateur](../../../apps/web/scripts/render-report-reference-templates.mjs) | 2026-12-26 | `template-v1` | Chromium + Puppeteer; aucun modèle IA |
| `report-template.one-page-summary.monochrome.v1` | Synthèse — Une page | Sélection conservée; synthèse, couverture et limites visibles | Noir et blanc, sobre | Généré | [PDF](./reference-templates/pdf/one-page-summary-monochrome.v1.pdf) | [HTML](./reference-templates/source/one-page-summary.html), [CSS commun](./reference-templates/source/common.css), [style](./reference-templates/source/style-monochrome.css), [fixture](./reference-templates/source/fictional-fixture.json), [générateur](../../../apps/web/scripts/render-report-reference-templates.mjs) | 2026-12-26 | `template-v1` | Chromium + Puppeteer; aucun modèle IA |
| `report-template.one-page-summary.colorful.v1` | Synthèse — Une page | Sélection conservée; synthèse, couverture et limites visibles | Coloré | Généré | [PDF](./reference-templates/pdf/one-page-summary-colorful.v1.pdf) | [HTML](./reference-templates/source/one-page-summary.html), [CSS commun](./reference-templates/source/common.css), [style](./reference-templates/source/style-colorful.css), [fixture](./reference-templates/source/fictional-fixture.json), [générateur](../../../apps/web/scripts/render-report-reference-templates.mjs) | 2026-12-26 | `template-v1` | Chromium + Puppeteer; aucun modèle IA |

### Paquet futur et compatibilité — `PLAN`

Quand le contrat sera intégré, un futur ZIP pourra inclure uniquement
son gabarit, sa source modifiable et son PDF de référence, en plus du Markdown,
du manifeste et des pièces utiles et autorisées. Les fichiers inexistants sont
omis; le paquet ne doit pas embarquer d'autres variantes. Le contrat v1 du
paquet continue à s'appliquer aux chemins, droits, tailles, statuts et
compatibilité. Toute extension au manifeste ou aux consommateurs devra être
versionnée et rétrocompatible selon les règles de ce contrat. Ces fichiers de
référence n'activent pas cette intégration et ne sont pas joints au paquet v1
actuel.

## Pipeline rédactionnel éventuel — `PLAN`

Toute rédaction automatique reste à évaluer, sans fournisseur ni modèle choisi.
Avant intégration, mesurer les transferts et la rétention, minimiser les données,
évaluer les injections, valider les faits et les statuts, et comparer coût,
latence, disponibilité et reproductibilité. Un modèle éventuel ne recevrait que
la projection allowlistée et ne pourrait fournir que du contenu structuré validé;
le renderer fixe resterait propriétaire de la composition PDF. L'absence de
pièce demeure un état valide et ne déclenche aucune demande de fabrication.
