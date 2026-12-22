# Overlays & Dialogs — contrat canonique

## `CmmDialog`

`CmmDialog` est la primitive canonique des modales génériques de CleanMyMap.
Elle porte le shell comportemental commun et rend uniquement lorsqu’elle est
ouverte. Son panneau expose :

- `role="dialog"` et `aria-modal="true"` ;
- un nom accessible obligatoire via `ariaLabel` ou `ariaLabelledBy` ;
- le verrouillage temporaire du scroll du `body` ;
- le focus initial, avec `initialFocusRef` lorsqu’il est fourni ;
- le confinement de `Tab` et `Shift+Tab` dans le panneau ;
- la restauration du focus précédent à la fermeture ;
- la fermeture par `Escape` et par le backdrop selon les options ;
- les tailles `sm`, `md`, `lg` et `xl` ;
- les adaptations de surface et de mouvement des modes `Exhaustif`,
  `Minimaliste` et `Sobre`, ainsi que `prefers-reduced-motion`.

Le contenu, la surface métier éventuelle et les classes structurelles
spécifiques restent composables via les enfants et les classes prévues par la
primitive. Le consommateur conserve le titre, la description, les actions, la
logique métier, les états asynchrones et la tonalité spécifique de son contenu.

## Dismissible

```text
dismissible=true
→ fermeture utilisateur possible selon Escape/backdrop

dismissible=false
→ modale bloquante
→ fermeture uniquement par action métier explicite
```

`closeOnEscape` et `closeOnBackdrop` affinent le comportement lorsque la
modale est dismissible. Le backdrop ne ferme le dialog qu’après un clic
réellement hors panneau.

Un consommateur ne doit pas recoder :

- le backdrop générique ;
- le scroll-lock ;
- le focus trap ;
- la restauration du focus ;
- le listener Escape générique ;
- `role="dialog"` ou `aria-modal="true"`.

Il ne doit pas dépendre du hover pour ouvrir ou fermer une modale.

## Frontières

```text
CmmDialog
≠ navigation non modale
≠ popover
≠ tooltip
≠ drawer
≠ feedback inline
```

Un lien, un bouton, un menu ou une navigation ressemblant visuellement à une
modale reste gouverné par sa sémantique interactive propre. De même, un
feedback inline ne devient pas une modale parce qu’il possède une surface.

`app-navigation-tree-menu.tsx` utilise `aria-modal="false"` pour une
navigation non modale et reste volontairement hors de `CmmDialog`.

`CmmToast` est une notification flottante temporaire et présentational ; il
ne devient ni une modale ni un panneau contextuel :

```text
CmmToast ≠ CmmDialog ≠ CmmPopover
```

## `CmmPopover`

`CmmPopover` est la primitive canonique des panneaux contextuels riches et
non modaux. Il se distingue de `CmmDialog` par l’absence de backdrop, de
verrouillage du scroll, de focus trap et de `aria-modal="true"`. Le panneau
reste interactif et expose `role="dialog"` avec un nom accessible obligatoire
via `ariaLabel`.

Le déclenchement est explicite par clic ou par `Enter`/`Space`. Le hover ne
doit jamais être requis pour découvrir ou ouvrir le contenu. `Escape`, un
pointerdown extérieur et les actions métier peuvent fermer le panneau ; le
focus revient alors au déclencheur. Le consommateur conserve le focus dans le
flux normal et ne recode pas un focus trap.

`CmmPopover` est une façade de `CmmDropdown` : le placement vertical, la
collision, le centrage horizontal, le pont et la flèche restent portés par
`use-dropdown-placement` et la primitive partagée. `CmmDropdown` reste le
contrat des menus/navigation flottants, tandis que `CmmPopover` porte le
contenu riche non modal. `SiteTooltips` reste la primitive des aides
contextuelles courtes et ne doit pas être remplacée par un popover.

### Infobulles courtes — `SiteTooltips`

`apps/web/src/components/ui/site-tooltips.tsx` est l'unique propriétaire des
infobulles textuelles courtes. Elles ne servent qu'à compléter une information
absente de l'interface ; un nom accessible, un libellé visible ou un titre de
dropdown ne doit pas être répété comme infobulle. La surface canonique est une
bulle compacte sombre, lisible, avec bordure claire discrète, rayon court,
padding réduit et ombre légère ; elle est rendue dans un portail et n'est pas
interactive (`pointer-events: none`).

Le délai reste de `300 ms`. Le placement préféré est adapté aux collisions puis
borné au viewport avec une marge de sécurité. Le survol et le focus clavier
peuvent l'ouvrir ; la perte de focus, la sortie du survol, `Escape`, un clic
extérieur et les gestes tactiles la ferment. Lorsqu'une description est
affichée, `aria-describedby` est géré temporairement puis restauré. Les
tooltips structurés des cartes, KPI et graphiques conservent leur comportement
spécialisé.

Les panneaux `CmmDropdown`/`CmmPopover` positionnés avec des coordonnées du
viewport sont rendus dans un portail sous `document.body`. Cette frontière
préserve la correspondance entre `getBoundingClientRect()` et `position: fixed`,
y compris lorsqu'un ancêtre de la carte utilise `backdrop-filter`. La fermeture
extérieure et le pont de survol doivent donc considérer le wrapper du
déclencheur et le panneau portalisé comme une même surface interactive.
Le conteneur positionné reste visible pour la flèche et le pont ; son contenu
est limité à la hauteur du viewport et défile dans une zone interne lorsque le
panneau est plus haut que l'espace disponible. Le placement mesure la largeur
rendue du panneau puis borne son rectangle à une marge viewport de 8 px ; il ne
réutilise pas un repère calculé dans le contexte CSS d'une carte ou d'un zoom.

## Dropdowns flottants

Tout menu déroulant flottant ouvert par un bouton, une icône ou un chip doit
être centré horizontalement sous son déclencheur :

```text
trigger center = trigger left + (trigger width / 2)
panel          = left: 50% + translateX(-50%)
```

Le panneau et sa flèche doivent partager ce même axe central. Les menus
peuvent s'ouvrir au-dessus du déclencheur uniquement lorsque la place
disponible sous celui-ci est insuffisante ; le centrage horizontal reste
obligatoire dans les deux cas.

Le placement vertical et la détection de collision sont portés par
`apps/web/src/components/ui/use-dropdown-placement.ts`. Les consommateurs ne
doivent pas réintroduire `right-0`, `left-0` ou un décalage mobile spécifique
pour aligner un panneau sur un bord du déclencheur. Une animation Framer Motion
doit également porter `x: "-50%"` lorsque son transform animé remplace le
transform CSS.

Ce contrat s'applique notamment aux menus de navigation, préférences, feedback,
profil, badges, notifications et export de carte. Il ne transforme pas les
`<select>` natifs, les accordéons `<details>` intégrés au contenu ni les
dialogs/drawers plein écran en dropdowns.

## Tailles, focus et accessibilité

Le nom accessible est obligatoire pour chaque `CmmDialog` ouvert. Préférer
`ariaLabelledBy` lorsque le contenu possède un titre visible et
`ariaDescribedBy` lorsqu’une description visible complète ce titre.

Le premier élément focusable reçoit le focus par défaut. Un consommateur peut
fournir `initialFocusRef` pour placer explicitement le focus sur une action
pertinente, par exemple le bouton de confirmation. À défaut d’élément
focusable, le panneau lui-même reçoit le focus.

La touche `Tab` reste confinée dans le panneau et `Shift+Tab` fonctionne dans
le sens inverse. Le focus antérieur est restauré lorsque le dialog est fermé.

## Modes d’affichage

- **Exhaustif** : backdrop et animation d’entrée existants autorisés ;
- **Minimaliste** : surface simplifiée, sans blur ni animation décorative ;
- **Sobre** : aucun blur, aucune animation et aucun gradient ou ombre
  décorative du shell ;
- **`prefers-reduced-motion`** : aucune animation ni transition de mouvement.

Le contenu et le comportement fonctionnel restent identiques entre les modes.

## Exceptions legacy bornées

Ces fichiers sont des exceptions actuelles explicitement allowlistées par
`check:overlays`. Ils ne constituent pas des patrons recommandés et ne
doivent pas être recopiés pour de nouveaux dialogs :

- `apps/web/src/components/gamification/infinite-badges/badge-modal.tsx` —
  présentation gamification historique dépendante de Framer Motion et de ses
  ornements propres ;

Toute nouvelle modale générique doit utiliser `CmmDialog`. Lorsqu’une
exception legacy devient canonique, son fichier doit être retiré de
l’allowlist en même temps que sa migration.
