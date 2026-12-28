# Plan de correction UI / contenu

> **Statut documentaire : `PLAN`, non exécutable globalement.**
>
> Ce document conserve uniquement les arbitrages visuels, palettes attendues et
> invariants de composants par famille de pages. L'exécution des lots passe
> par la file canonique référencée dans `AI_WORKFLOW.md` après vérification d'un
> écart reproductible sur `main`.

Références responsables :

- [`INDEX.md`](../INDEX.md) et les fiches de [`routes/`](../routes/) pour les routes et les usages ;
- [`PAGE_FAMILIES.md`](../PAGE_FAMILIES.md) et le resolver runtime pour les familles ;
- [`BLOC_COLOR_SYSTEM_PREMIUM.md`](../../design-system/BLOC_COLOR_SYSTEM_PREMIUM.md) et les contrats du design system pour le rendu ;
- [`charte-pages-hors-blocs.md`](../audits/charte-pages-hors-blocs.md) seulement pour l'historique des arbitrages.

## État historique constaté lors de la rédaction

- **Pages critiques et compte (`/actions/map`, `/dashboard`, `/profil/[profile]`, `/sign-in`, `/sign-up`, `/onboarding`)** : lots historiques exécutés sur leurs surfaces principales ; `/profil` redirige vers `/dashboard` et `/onboarding/localisation` est une redirection historique vers `/onboarding`.
- **Alias de sections** : `/community`, `/messagerie`, `/open-data` et `/gamification` redirigent vers `/sections/[sectionId]`.
- **Bloc Apprendre** : réduit à 3 pages canoniques principales (`/learn/bonnes-pratiques`, `/learn/comprendre`, `/learn/sentrainer`) et `/learn/ecole` ; `hub` et `ressources` sont intégrés.
- **Autres familles** : standalone, légales, états système (`/error/429`) et routes dynamiques restent à vérifier au cas par cas sur `main`.

## Arbitrages de palette et d'architecture par famille

### Pages de blocs et compte

- Accueil (`/dashboard`, `/parcours`, `/parcours/[profile]`, `/profil/[profile]`) : `amber / orange`
- Pilotage : `amber / brun`
- Agir : `emerald`
- Cartographie (`/actions/map`) : `sky`
- Impact (`/methodologie`, `/sections/gamification`, `/reports`) : `red`
- Réseau (`/community`, `/messagerie`, `/open-data`) : `pink`
- Apprendre (`/learn/*`) : `yellow`

### Pages auth (`/sign-in`, `/sign-up`, `/onboarding`)

- Palette `auth` : fond lavande clair vers vert menthe clair ; carte Clerk violet nuit / indigo foncé ; texte blanc / lavande claire ; accents verts réservés aux validations, badges et icônes.
- Conserver les boutons existants et prévoir un fallback local stable si Clerk ne répond pas en localhost.
- La configuration initiale tient sur une seule page (`/onboarding`).

### Pages standalone (`/preview/actions/new`, `/reglages`, `/prints/report`)

- Palette autonome légère : `/preview/actions/new` (`vert + teal`), `/reglages` (`slate + gris doux`), `/prints/report` (`ardoise + bleu nuit + vert discret`).
- Priorité à la lisibilité fonctionnelle et à l'impression.

### Pages légales et institutionnelles (`/contact`, `/mentions-legales`, `/conditions-generales-utilisation`, `/conditions-utilisation`, `/politique-confidentialite`, `/politique-cookies`, `/en`)

- Palette `legal` : `slate / gris clair / blanc`, saturation très faible, contraste typographique sobre, sans gradients visibles, glow, textures ou halos.
- Composants privilégiés : `LegalSection` / `LegalLayout`, largeur de lecture limitée, ancres et accordions sobres.

### États système (`/error/429`, loading, empty state, access refused)

- Architecture commune : `SystemStateLayout`, `SystemStateIcon`, `SystemStateTitle`, `SystemStateDescription`, `SystemStateAction`, `SystemStateMeta`.
- Variantes : `error` (`red`), `warning` (`amber`), `empty` (`slate` doux), `loading` (`slate`), `forbidden` (`slate` + léger `red` / `orange`), `offline`.
- Aucun écran vide sans CTA utile ; pas de gros spinners, illustrations cartoon, emojis géants ou gradients agressifs.

### Routes dynamiques (`/missions/[id]`, `/parcours/[profile]`, `/profil/[profile]`, `/sections/[sectionId]`)

- Palette héritée de la famille parente ; reprendre `SystemState*` pour les états `loading`, `empty` et `forbidden`.

## Principes de sobriété éditoriale

- Réduire contextes répétés, labels redondants, introductions longues et badges décoratifs sans valeur d'état.
- Garder `/explorer` hors modifications tant que la page Sommaire reste la référence.
- Ne pas mélanger correction UI et correction de contenu lorsque séparables.
