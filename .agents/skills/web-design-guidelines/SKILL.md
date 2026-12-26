---
name: web-design-guidelines
description: "Use when reviewing UI code for accessibility, keyboard focus states, forms, typography, layout clarity, copy simplicity, and responsive web interface compliance."
category: external-reference
risk: low
source: https://github.com/vercel-labs/agent-skills
tags: "[ui, ux, accessibility, forms, copy, review]"
---

# Web Interface Guidelines (audit UI)

> Provenance : condensé autonome de `https://github.com/vercel-labs/web-interface-guidelines` (commit `434b7f91364665f2f733b310ec54809bf8f37937`) adapté à CleanMyMap (zéro requête réseau). Complète `cleanmymap-design-system` et `cleanmymap-accessibility`.

## Grille de revue (format court `fichier:ligne`)

- **Accessibilité** : `aria-label` sur boutons icône seuls ; `<label>` ou `aria-label` sur tout champ ; HTML sémantique (`<button>` pour action, `<a>`/`<Link>` pour navigation, pas `<div onClick>`) ; `aria-hidden="true"` sur icônes décoratives ; `alt` sur images (`alt=""` si décorative) ; `aria-live="polite"` sur messages async/validation ; hiérarchie `<h1>`–`<h6>` et skip link.
- **Focus & clavier** : focus visible (`focus-visible:ring-*`) ; jamais `outline-none` sans remplacement ; `:focus-visible` plutôt que `:focus` ; overlays/headers sticky ne masquent jamais l'élément focalisé.
- **Formulaires** : `type`, `inputmode`, `name`, `autocomplete` corrects ; `spellCheck={false}` sur emails/codes/identifiants ; ne jamais bloquer le collage (`onPaste`) ; labels cliquables (`htmlFor` ou wrapper) ; erreurs claires reliées (`aria-describedby`, `role="alert"`).
- **Copy & clarté CleanMyMap** : français/anglais naturel sans jargon technique interne (garder la cohérence avec le garde jargon UI), statuts explicites (`indisponible`/`partiel`/`inconnu` ≠ `0`), aucun repère basé uniquement sur la couleur.
- **Responsive & performance visuelle** : zéro overflow horizontal sur mobile, cibles tactiles confortables (`>= 44 px` / `min-h-11`), `tabular-nums` pour les compteurs/KPI, images dimensionnées sans layout shift.
- **Animation & mouvement** : respecter `prefers-reduced-motion` ; transitions sobres et fonctionnelles.
