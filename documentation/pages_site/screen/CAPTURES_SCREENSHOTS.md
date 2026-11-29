# Captures d'écran automatisées

> **Statut du dossier `screen/` : `TOOLING`.** Ce document décrit l'outillage
> de capture et son pipeline. Les images produites sont des `SNAPSHOT` ; elles
> ne sont jamais une source fonctionnelle `CURRENT` et vivent dans le périmètre
> d'artefacts prévu par le pipeline. Aucun script ni aucune capture n'est
> modifié par cette clarification.

Les captures et screenshots sont des `SNAPSHOT` : ils décrivent une
photographie datée d'un rendu et ne sont jamais une source supérieure au
runtime ou à une fiche fonctionnelle `CURRENT`.

Pour toute future capture, documenter lorsque disponible la route ou page, le
viewport `desktop` ou `mobile`, la date et éventuellement le SHA ou la version
de l'application. Une évolution fonctionnelle ne déclenche pas
automatiquement une nouvelle capture.

## Organisation des captures

Le registre canonique des routes et l'inventaire exhaustif sont maintenus dans
`documentation/pages_site/INDEX.md`. Les snapshots route-first conservés avec
une page vivent sous
`documentation/pages_site/routes/<family>/<page>/screenshots/desktop/` ou
`screenshots/mobile/`. Le pipeline d'écran produit séparément ses sorties dans
`artifacts/screenshots/pages-site/` ; ces sorties ne remplacent pas les
snapshots documentaires colocalisés. Le miroir legacy
`documentation/liberte-UX-UI/` reste inchangé.

Les snapshots d'un composant partagé qui n'est pas une page, comme les menus
de navigation par bloc, vivent dans la documentation UI spécialisée, par
exemple `documentation/design-system/navigation-dropdowns-snapshots/`.

### Règle impérative

- Les sorties générées du nouveau pipeline doivent être enregistrées dans
  `artifacts/screenshots/pages-site/<family>/<slug>/desktop.png`.
- Le format de sortie du pipeline est PNG uniquement.
- Les snapshots documentaires manuels restent dans le dossier `screenshots/`
  de leur page canonique, avec leur format et leur nom existants.
- Les anciens dossiers `photo/` ont été migrés vers les pages propriétaires ;
  aucune nouvelle capture ne doit y être déposée.
- L'ancien producteur `capture-pages2.mjs` n'enregistre plus de nouvelles sorties sous `artifacts/screenshots/legacy/`; les fichiers historiques de `documentation/liberte-UX-UI/...` restent inchangés.
- Ne pas déposer de sortie générée en dehors de `artifacts/screenshots/` et ne
  pas déposer de snapshot de page hors de son dossier canonique.
- Les fichiers de contexte, alias temporaires ou exports intermédiaires doivent rester séparés des captures officielles.
- Les fiches route continuent de documenter la capture attendue, même lorsque
  le dossier `screenshots/` de la page est encore vide.

### Campagne documentaire explicitement demandée

La demande du 29 novembre 2026 autorise desktop et mobile. La référence documentaire est une capture intégrale du runtime réel : GoFullPage sur Chrome desktop et Capture full size screenshot dans Chrome DevTools mobile. Viewports cibles 1440 × 960 et 390 × 844 CSS px, français, mode exhaustif, refus des cookies. Se référer à [README.md](../README.md) pour les paramètres, la confidentialité et la provenance.

Les sorties Playwright de QA restent dans les artefacts et ne remplacent jamais ces références. Ne pas appliquer de CSS qui rend visible un contenu normalement caché, neutralise une transformation ou change le rendu pour embellir la capture. Le manifeste de chaque page doit distinguer les vues nominales, les états de gate et les captures manquantes.

### Structure des dossiers

```
documentation/pages_site/
├── INDEX.md
├── screen/
│   ├── README.md
│   ├── capture-pages.mjs
│   ├── capture-routes.mjs
│   └── ...
└── routes/
    ├── 00-homepage/
    │   └── homepage/
    │       ├── homepage-README.md
    │       └── screenshots/
    │           ├── desktop/
    │           └── mobile/
    └── ...

artifacts/screenshots/
├── canonical/routes/<route>/
├── legacy/<section>/
└── pages-site/<family>/<slug>/desktop.png

documentation/liberte-UX-UI/
└── [captures historiques, non réécrites par les pipelines]
```

### Formats générés

**Sorties du pipeline QA historique (non documentaires)** :
- `artifacts/screenshots/pages-site/<family>/<slug>/desktop.png` (1440x1200, PNG, full page)
- ce pipeline reste desktop ; la campagne documentaire mobile utilise DevTools

## Utilisation

```bash
# Serveur local
npm run dev
npm run screenshots:screen

# URL déployée
BASE_URL=https://mon-site.vercel.app npm run screenshots:screen
```

## Fonctionnalités avancées

### Auto-scroll intelligent
Pour les pages complètes, le script effectue un scroll automatique pour charger les sections lazy-loaded avant la capture.

### Captures PNG automatiques
Les pages principales génèrent automatiquement des captures PNG dans
`artifacts/screenshots/pages-site/` :
- **Redimensionnement et compression** : Sharp ré-encode le PNG en sortie finale
- **Optimisation** : le rendu est généré en full page desktop pour réduire les captures manuelles

### Configuration des routes
Les routes sont lues depuis `documentation/pages_site/INDEX.md` par
`capture-routes.mjs`, via le parseur commun utilisé par l'audit de dérive des
pages. Les alias, redirections et patterns dynamiques ne sont pas capturés.
La branche publiée signale aussi un ancien état de QA où `capture-routes.mjs`
référençait l'export `entries` de `generate-canonical-pages.mjs`. Cet export a
été supprimé ; le registre canonique reste `INDEX.md`. Vérifier la voie QA avant
réutilisation et ne pas réintroduire de génération destructive.

### Actions avant capture
Le pipeline supporte des actions optionnelles avant capture :
- refuser les cookies si le bandeau est présent
- ouvrir un menu de bloc
- ouvrir le menu de préférences
- cliquer le menu profil
- cliquer un sélecteur arbitraire
- attendre avant la capture

## Rapport de capture

Le script génère un rapport détaillé indiquant :
- ✅ Captures réussies
- ❌ Captures échouées
- 🔍 Routes en échec avec la raison

## Dépendances

- **Playwright** : capture d'écran et orchestration navigateur
- **Sharp** : ré-encodage et compression du PNG de sortie

