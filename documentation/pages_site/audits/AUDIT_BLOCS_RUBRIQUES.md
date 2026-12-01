# Audit des Blocs et Rubriques — Guide de Production

> **Statut documentaire : `AUDIT` historique, non normatif.**
>
> Ce document conserve une ancienne méthode de production UI et ses prompts.
> Ses consignes, inventaires, priorités, estimations et exemples de code sont
> des éléments de contexte, pas des instructions `CURRENT` à exécuter.
> La mention « non négociable » ci-dessous appartient à l'audit d'origine et
> ne crée aucune obligation dans le projet actuel.
>
> **Contrats à lire pour un nouveau chantier :**
> [`INDEX.md`](../INDEX.md), [`PAGE_FAMILIES.md`](../PAGE_FAMILIES.md),
> les fiches de [`routes/`](../routes/),
> [`BLOC_COLOR_SYSTEM_PREMIUM.md`](../../design-system/BLOC_COLOR_SYSTEM_PREMIUM.md),
> [`DISPLAY_MODES_CANONICAL.md`](../../design-system/DISPLAY_MODES_CANONICAL.md),
> puis les composants et tests réellement consommés dans le runtime.
>
> **Ne pas réutiliser directement les prompts de ce document.** Ils contiennent
> notamment des prescriptions de fond `slate-950`, d'accent unique et de
> visualisation systématique des chiffres qui ne constituent pas les contrats
> visuels actuels. La consigne historique autorisant à retourner `null` en
> mode sobre ne doit jamais masquer un contenu ou une fonctionnalité :
> les modes d'affichage ne changent que la présentation.
>
> Les mentions de lots « produits », « terminés » ou « prochain à traiter »
> sont des observations historiques, à requalifier depuis `main` avant tout
> nouveau travail. Conserver le texte d'origine ci-dessous pour la traçabilité.

---

## Statut de production (mis à jour manuellement)

> **Nouveau registre canonique** : les pages UI doivent désormais être lues d'abord dans `documentation/pages_site/INDEX.md` puis dans `documentation/pages_site/routes/`. Les dossiers de bloc historiques restent utiles comme archive et contexte, mais la source de vérité route-first est le nouveau registre.

**⚠️ NOUVELLE STRUCTURE (5 blocs homepage)** : Les blocs ont été restructurés avec logique multi-teintes.

| # | Bloc Homepage | Dossier | AUDIT produit | Rubriques produites | KAIZEN produit |
|---|---------------|---------|:---:|:---:|:---:|
| 01 | Accueil & Pilotage | `1-BLOC-ACCUEIL&PILOTAGE` | ❌ | — | — |
| 02 | Agir | `2-BLOC-AGIR` | ❌ | 7 rubriques `.md` (pas de RUBRIQUE-*) | — |
| 03 | Cartographie & Impact | `3-BLOC-VISUALISER&IMPACTER` | ❌ | 4 rubriques `.md` | — |
| 04 | Réseau & Discussions | `4-BLOC-RESEAU&DISCUSSION` | ❌ | 4 rubriques `.md` | — |
| 05 | Apprendre | `5-BLOC-APPRENDRE` | ❌ | 2 rubriques `.md` | — |

**Blocs système (non homepage)** :
- Impact (standalone) : fusionné dans "Cartographie & Impact"
- Discussion : bloc `connect` / rose-pink
- Piloter : fusionné dans "Accueil & Pilotage"

> **Note :** Les fichiers `.md` dans les sous-dossiers sans préfixe `RUBRIQUE-` sont des specs de rubriques informelles (pré-audit). Ils ne remplacent pas les `RUBRIQUE-[NOM].md` normés.

**Prochain à traiter :** `2-BLOC-AGIR` (6 rubriques déjà spécifiées, priorité haute — bloc d'action principal).

---

## Ce que produit ce système

Pour chaque bloc, on produit trois fichiers de travail à utiliser dans cet ordre :

1. **`AUDIT-[BLOC].md`** — 5 prompts de cadrage. L'agent les reçoit en premier. Ils posent la logique UX/UI choisie pour le bloc, la direction artistique, les contraintes globales et l'ordre d'exécution.
2. **`RUBRIQUE-[NOM].md`** — prompts d'implémentation détaillés, un fichier par rubrique. L'agent les reçoit après le cadrage, rubrique par rubrique.
3. **`KAIZEN-[NOM].md`** — audit d'amélioration continue associé à chaque rubrique. Produit après `RUBRIQUE-[NOM].md`, à partir du template Kaizen officiel. Il sert à proposer des améliorations concrètes de fond et de forme, des pistes UX/UI, des évolutions fonctionnelles réalistes, des corrections d'incohérences, des besoins desktop/mobile, ainsi que les impacts accessibilité, performance, sécurité, abus, analytics, SEO et architecture quand c'est pertinent.

**Séquence d'utilisation :**
→ Envoyer les 5 prompts de `AUDIT-[BLOC].md`
→ Puis envoyer les prompts de `RUBRIQUE-[NOM].md` dans l'ordre de priorité indiqué
→ Générer ensuite `KAIZEN-[NOM].md` pour chaque rubrique traitée

---

## Principes de rédaction (valables pour les deux niveaux)

- ✅ Concret : `bg-emerald-600 hover:bg-emerald-500 rounded-2xl h-14 px-8 font-bold shadow-lg shadow-emerald-900/20`
- ❌ Vague : "Améliorer le bouton"
- ✅ Aligné charte : `CmmButton`, `cmm-text-h1`, `cmm-text-primary`, `useSitePreferences()`
- ❌ Hors charte : `text-[32px]`, `font-extrabold`, fonds blancs, boutons custom from scratch
- ✅ Visual Storytelling : "SVG sparkline animé (stroke-dasharray) pour la tendance des métriques"
- ❌ Texte brut : "Afficher '+5% ce mois'"
- ✅ Mesurable : "LCP < 2.5s sur Lighthouse mobile, contraste WCAG AA (4.5:1) sur WebAIM"
- ❌ Subjectif : "Améliorer la lisibilité"

---

## Direction artistique globale (à intégrer dans chaque AUDIT-[BLOC].md)

Règles non négociables à reprendre dans le PROMPT 2 de chaque audit :
- Fond de page : teinte claire/lumineuse de la couleur du bloc. Référence : page sommaire `/` et `accueil-pillars.tsx`.
- Cartes et bulles : fond sombre teinté dans la même couleur + `backdrop-blur-xl` + bordure `border-[accent]-200/18`.
- Titres / chiffres / sous-titres : colorés dans l'accent du bloc (`text-[accent]-100`). Jamais de couleurs arbitraires.
- Petits textes : `text-white` ou `text-white/80` par défaut.
- Polices : Outfit (titres) + Inter (corps). Classes `cmm-text-h1` à `cmm-text-caption`. Poids 400–700 uniquement. Jamais `font-extrabold`.
- Composants : `CmmButton` et `CmmCard` uniquement. Max 1 CTA primaire + 1 secondaire par section.
- Animations : Framer Motion `spring` (stiffness 400, damping 10). Max 3 simultanées par section. `prefers-reduced-motion` toujours géré.
- Mode sobre : fallback statique obligatoire via `useSitePreferences()`.
- Toute donnée chiffrable → SVG animé, D3, jauge ou sparkline. Jamais de chiffre brut seul.

**⚠️ NOUVELLE STRUCTURE (5 blocs, multi-teintes)** :

Certains blocs ont plusieurs teintes directrices selon le type de page :

**Bloc "Accueil & Pilotage"** :
- Page accueil centrale (`/dashboard`) → `amber` / `orange`
- Alias de compatibilité (`/profil`) → même rendu que `/dashboard`
- Hub pilotage (`/pilotage`) → `amber` / `brun`
- Surfaces secondaires du hub (`/sponsor-portal`, `/sections/elus`) → même socle de KPI et de synthèse, mais point d'entrée réduit dans la navigation
- Sommaire (`/explorer`) → exception validée, palette dédiée conservée
- Le quatuor `Mon espace` / `Pilotage` / `Portail Décideur` / `Gouvernance` partage un socle commun de KPI, d'insight et de navigation pour éviter les doublons de contenu. `Pilotage` concentre maintenant trois onglets internes - décideurs, pilotage, gouvernance - tandis que seules les deux premières surfaces restent visibles dans la navigation principale, les deux autres étant accessibles depuis le hub.

**Bloc "Cartographie & Impact"** :
- Cartographie (`/actions/map`) → `sky`
- Impact (`/reports`, `/gamification`, `/methodologie`) → `red`

**Familles autonomes hors 5 blocs** :
- Auth & Onboarding (`/sign-in`, `/sign-up`, `/onboarding`, `/onboarding/localisation`) → `auth`
- Institutionnel & Légal (`/contact`, `/conditions-*`, `/mentions-legales`, `/politique-*`, `/en`) → `legal`
- Système & Utilitaires (`/reglages`, `/form-comparison`, `/declaration-simple`, `/preview/actions/new`, `/error/429`) → `system`
- Admin & Super-admin (`/admin`, `/admin/forms`, `/admin/services`, `/admin/godmode`) → `admin` et `max`; le bloc 01 expose `/pilotage` et `/sections/elus` au profil `admin`, tandis que `/admin/godmode` reste une sous-partie cachée réservée au profil `max` et n'apparaît pas dans la navigation publique
- Print & Export (`/prints/report`) → `print`

**Bloc "Cartographie & Impact"** :
- Pages carto (`/actions/map`) → `sky`
- Pages impact (`/reports`, `/gamification`) → `red` / `rose`

**Autres blocs (teinte unique)** :
- Agir → `emerald`
- Réseau & Discussions → `pink` (réseau) + `indigo` (partenaires)
- Apprendre → `yellow` / `amber`

**Règle stricte** : Une page = une teinte dominante. Ne pas mélanger orange ET brun, ou sky ET red/rose sur la même page.

**Référence complète** : `documentation/design-system/BLOC_COLOR_SYSTEM_PREMIUM.md` et `documentation/product/matrice-rubriques.md`

---

## Critères de niveau de priorité (PROMPT 5)

Utiliser les niveaux suivants pour classer les rubriques dans le PROMPT 5 :

| Niveau | Critère |
|--------|---------|
| **[CRITIQUE]** | Visible above the fold, CTA principal, première impression utilisateur |
| **[HAUTE]** | Conversion directe, parcours principal, données temps réel |
| **[MOYENNE]** | Enrichissement UX, micro-interactions, états secondaires |
| **[BASSE]** | Edge cases, états vides, accessibilité non bloquante, animations décoratives |

---

## Template — AUDIT-[BLOC].md

Produire exactement 5 prompts. Chaque prompt est un bloc de texte délimité par des backticks triples, prêt à être copié-collé vers un agent.

```markdown
# Audit UX/UI : [Nom du Bloc]

## Identification

**Bloc** : [Nom complet]
**Route** : `/route`
**Fichier principal** : `apps/web/src/app/[route]/page.tsx`
**Composants** :
- `[NomComposant]` → `apps/web/src/components/[bloc]/[fichier].tsx`
- [répéter pour chaque composant du bloc]

---

## Prompts de Cadrage — À envoyer à l'agent avant toute rubrique

Ces prompts établissent la logique UX/UI choisie pour l'ensemble du bloc [Nom].
Les envoyer en premier, avant les prompts de chaque `RUBRIQUE-*.md`.

---

### PROMPT 1 : Contexte et mission du bloc
\`\`\`
Tu vas travailler sur [Nom du bloc] de CleanMyMap (route `[route]`, fichier `[fichier principal]`).

[Décrire en 3-5 phrases : à qui s'adresse ce bloc, quel est son rôle dans le parcours utilisateur,
quel objectif il doit atteindre en combien de secondes/interactions, quelle est l'émotion principale.]

Le bloc est composé de [N] sections dans cet ordre :
1. [Nom section] — [rôle en 5 mots]
2. [Nom section] — [rôle en 5 mots]
[...]

Ne touche à aucune logique métier, route API, schéma de données ou permission.
\`\`\`

---

### PROMPT 2 : Direction artistique du bloc
\`\`\`
Le bloc [Nom] suit le Pattern [A/B/autre] "[Nom du pattern]" de la charte UI CleanMyMap.
[Décrire en 1 phrase pourquoi ce pattern est adapté à ce bloc.]

Règles à appliquer sur toutes les sections sans exception :

FOND & SURFACES
- Fond global : slate-950 uniquement. Aucun fond blanc ou clair.
- Surfaces : bg-slate-900/40 à bg-slate-900/80 + backdrop-blur-xl + border-white/5
- Glassmorphism autorisé uniquement sur les fonds décoratifs, jamais sur les conteneurs de texte principal.
[Ajouter toute règle de surface spécifique à ce bloc.]

TYPOGRAPHIE
- Polices : Outfit (titres) + Inter (corps), chargées via next/font.
- Classes obligatoires : cmm-text-h1 à cmm-text-caption pour tous les titres et textes.
- Tokens couleur obligatoires : cmm-text-primary, cmm-text-secondary, cmm-text-muted.
- Poids autorisés : 400, 500, 600, 700. Jamais font-extrabold (800+).
- Jamais de tailles arbitraires text-[Xpx].
[Ajouter toute règle typo spécifique à ce bloc : densité mobile, line-clamp, etc.]

COMPOSANTS
- Boutons : CmmButton uniquement (apps/web/src/components/ui/cmm-button.tsx).
- Cards : CmmCard uniquement (apps/web/src/components/ui/cmm-card.tsx).
- CTA primaire : bg-[couleur-accent]-600 hover:bg-[couleur-accent]-500, h-14, rounded-2xl, font-bold, shadow-lg.
- CTA secondaire : border-slate-800/60 bg-slate-900/40 backdrop-blur-md, h-14, rounded-2xl.
- Maximum 1 CTA primaire + 1 CTA secondaire par section.
[Ajouter tout composant spécifique à ce bloc.]

ANIMATIONS
- Micro-interactions : Framer Motion spring (stiffness 400, damping 10) exclusivement.
- Maximum 3 animations simultanées par section.
- Toujours gérer prefers-reduced-motion.
- Toujours prévoir un fallback statique pour le mode "sobre" via useSitePreferences().
[Ajouter toute règle d'animation spécifique : parallax, count-up, stagger, etc.]

VISUAL STORYTELLING
- Toute donnée chiffrable doit être visualisée : SVG animé, D3, jauge, sparkline.
- Interdiction d'afficher un chiffre brut sans représentation visuelle associée.
[Ajouter les types de visualisation attendus pour ce bloc.]
\`\`\`

---

### PROMPT 3 : Identité visuelle par section
\`\`\`
Chaque section du bloc [Nom] a une couleur d'accent propre. Respecter cette attribution :

- [Section 1] : [couleur] ([justification émotionnelle courte])
- [Section 2] : [couleur] ([justification])
[...]

Règle : une section = une couleur dominante + neutres slate. Pas de mélange d'accents dans une même section.
\`\`\`

---

### PROMPT 4 : Contraintes techniques globales
\`\`\`
Ces contraintes s'appliquent à toutes les sections du bloc [Nom] sans exception.

[CONTRAINTE 1] Ne jamais modifier la logique métier : routes API, schémas, payloads, permissions, authz.
[CONTRAINTE 2] Utiliser uniquement CmmButton et CmmCard. Jamais de bouton ou card custom from scratch.
[CONTRAINTE 3] Utiliser uniquement les tokens cmm-text-* et les couleurs sémantiques. Jamais de classes arbitraires.
[CONTRAINTE 4] Chaque composant animé doit retourner null ou un rendu statique en mode "sobre".
[CONTRAINTE 5] Max 3 animations simultanées par section. prefers-reduced-motion doit désactiver toutes les animations.
[CONTRAINTE 6] Contraste WCAG AA minimum (4.5:1) sur tous les textes. Valider sur WebAIM Contrast Checker.
[CONTRAINTE 7] Images : format WebP, max 500KB, attribut loading="lazy" obligatoire.
[CONTRAINTE 8] Lighthouse cible : Performance > 90, LCP < 2.5s, CLS < 0.1 sur mobile et desktop.
[Ajouter toute contrainte spécifique au bloc : données temps réel, permissions, états vides, etc.]
\`\`\`

---

### PROMPT 5 : Ordre d'exécution des rubriques
\`\`\`
Traiter les rubriques dans cet ordre de priorité. Chaque rubrique a son propre fichier de prompts détaillés.
Critères : [CRITIQUE] = above the fold / CTA principal | [HAUTE] = conversion directe | [MOYENNE] = enrichissement UX | [BASSE] = edge cases / décoratif

1. [CRITIQUE] [Nom rubrique] → prompts dans RUBRIQUE-[NOM].md
2. [HAUTE]    [Nom rubrique] → prompts dans RUBRIQUE-[NOM].md
3. [MOYENNE]  [Nom rubrique] → prompts dans RUBRIQUE-[NOM].md
4. [BASSE]    [Nom rubrique] → prompts dans RUBRIQUE-[NOM].md

Avant chaque rubrique : lire le fichier composant concerné pour connaître l'état actuel du code.
Ne pas enchaîner deux rubriques sans valider les tests de la précédente.
\`\`\`
```

---

## Template — RUBRIQUE-[NOM].md

Produire autant de prompts que nécessaire, classés par priorité décroissante. Chaque prompt est un bloc délimité par des backticks triples.

```markdown
# Audit Rubrique : [Nom]

## Identification

**Rubrique** : [Nom]
**Bloc parent** : [Nom du bloc]
**Fichier** : `apps/web/src/components/[bloc]/[fichier].tsx`
**Route** : `/route`
**Audit Kaizen associé à produire** : `KAIZEN-[NOM].md`

---

## Contexte & Rôle

\`\`\`
Ce bloc sert à [utilité précise].
Utilisateurs cibles : [profils].
Action principale : [action attendue].
Émotion : [émotion]. Ton : [ton].
Impression recherchée : "[phrase du point de vue utilisateur]".
\`\`\`

---

## Prompts d'Implémentation

### PROMPT 1 : [Titre] (CRITIQUE)
\`\`\`
[Specs techniques précises : noms de composants, classes Tailwind exactes, comportements,
valeurs numériques, structure JSX si nécessaire.]
\`\`\`

### PROMPT 2 : [Titre] (HAUTE)
\`\`\`
[...]
\`\`\`

### PROMPT N : [Titre] (MOYENNE/BASSE)
\`\`\`
[...]
\`\`\`

---

## Contraintes Techniques

\`\`\`
[CONTRAINTE 1] [Action interdite ou obligatoire + raison.]
[CONTRAINTE N] [...]
\`\`\`

---

## Tests de Validation

\`\`\`
[TEST 1] [Critère mesurable sur contexte précis : outil, seuil, condition.]
[TEST N] [...]
\`\`\`

---

## Composants à Créer

[Si un nouveau composant est nécessaire, inclure le code TypeScript complet.]

\`\`\`typescript
// apps/web/src/components/[bloc]/[fichier].tsx
[code]
\`\`\`

---

## Fichiers à Modifier

- `[chemin]` ([ce qui change])

## Fichiers à Créer

- `[chemin]`
```

---

## Template — KAIZEN-[NOM].md

Produit après `RUBRIQUE-[NOM].md`. Ne pas réinventer la structure — utiliser le template officiel.

```markdown
# Audit Kaizen - [Nom de la rubrique] ([chemin du composant])

Sources obligatoires (lire avant de produire ce fichier) :
- `documentation/development/kaizen/templates/TEMPLATE-AUDIT.md` → structure exacte à suivre
- `documentation/development/kaizen/AUDIT_METHOD.md` → comment remplir chaque section
- `documentation/development/kaizen/PRINCIPLES.md` → posture d'amélioration continue attendue

Règles :
- Nom : `KAIZEN-[NOM].md` (même NOM que le fichier RUBRIQUE associé)
- Périmètre : le composant réel + ses fichiers directement liés uniquement
- Ne pas recopier le fichier RUBRIQUE-[NOM].md — identifier des opportunités complémentaires

Contenu obligatoire (6 sections) :
1. État actuel — points forts et dettes identifiées
2. Audit Fond — logique, données, architecture, performance
3. Audit Forme — visuel, UX, accessibilité, animations
4. Innovations proposées — idées actionnables avec effort/impact estimés
5. Temps estimé — par opportunité
6. Impact attendu — par opportunité

Chaque opportunité = problème concret + solution explicite + prompt à exécuter + temps + impact.
```

---

## Ressources — Ce qu'il faut retenir de chaque fichier

| Fichier | Ce qu'il apporte | Quand le lire |
|---------|-----------------|---------------|
| `documentation/design-system/charte-ui-pro-moderne-futuriste.md` | Patterns A/B/C, règles de surface, glassmorphism, accents par bloc | Avant tout PROMPT 2 |
| `documentation/design-system/BLOC_COLOR_SYSTEM_PREMIUM.md` | Système de couleurs par bloc (5 blocs, multi-teintes) | Avant tout PROMPT 2 |
| `documentation/design-system/BLOC_COLOR_SYSTEM_PREMIUM.md` | Mapping rubrique → teinte (référence rapide) | Avant tout PROMPT d'implémentation |
| `documentation/design-system/VISUAL_STORYTELLING.md` | Types de visualisation (sparkline, jauge, D3, SVG), règle "jamais de chiffre brut" | Avant tout PROMPT d'implémentation avec données chiffrées |
| `documentation/design-system/TYPOGRAPHY_SYSTEM.md` | Liste exacte des classes `cmm-text-*`, poids autorisés, cas d'usage par niveau | Avant tout composant textuel |
| `documentation/design-system/display-modes-chartes.md` | Comportement mode sobre (`useSitePreferences()`), fallbacks statiques | Avant tout composant animé |
| `documentation/development/kaizen/templates/TEMPLATE-AUDIT.md` | Structure officielle des 6 sections Kaizen | Avant de produire tout `KAIZEN-*.md` |
| `documentation/development/kaizen/AUDIT_METHOD.md` | Comment remplir chaque section | Avant de produire tout `KAIZEN-*.md` |
| `documentation/development/kaizen/PRINCIPLES.md` | Posture d'amélioration continue, critères de priorisation, ton attendu | Avant de produire tout `KAIZEN-*.md` |
| `apps/web/src/components/ui/cmm-button.tsx` | Props, variantes, classes générées par CmmButton | Avant tout prompt touchant aux boutons |
| `apps/web/src/components/ui/cmm-card.tsx` | Props, variantes, classes générées par CmmCard | Avant tout prompt touchant aux cards |
| `apps/web/tailwind.config.ts` | Palette complète, tokens custom, breakpoints | En cas de doute sur une couleur ou classe |


