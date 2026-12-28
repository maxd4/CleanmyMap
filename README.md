# CleanMyMap

<p align="center">
  <img src="./documentation/logo-grand-clair.png" alt="CleanMyMap — projet environnemental et pédagogique" width="640" />
</p>

<p align="center">
  <strong>Agir · Cartographier · Impacter · Sensibiliser</strong><br />
  Projet environnemental et pédagogique à deux piliers complémentaires.<br />
  cleanmymap.fr, plateforme numérique open source, accompagne l'organisation des cleanwalks ; les ateliers CleanMyMap sensibilisent les élèves au développement durable.
</p>

<p align="center">
  <a href="https://cleanmymap.fr">Voir CleanMyMap</a> ·
  <a href="https://cleanmymap.fr/actions/map">Explorer la carte</a> ·
  <a href="./documentation/README.md">Lire la documentation</a>
</p>

<p align="center">
  <img src="https://img.shields.io/website?url=https%3A%2F%2Fcleanmymap.fr&label=site&up_message=en%20ligne&down_message=indisponible" alt="Site en ligne" />
  <a href="https://github.com/maxd4/CleanMyMap/actions/workflows/ci.yml"><img src="https://github.com/maxd4/CleanMyMap/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI" /></a>
  <a href="https://github.com/maxd4/CleanMyMap/actions/workflows/codeql.yml"><img src="https://github.com/maxd4/CleanMyMap/actions/workflows/codeql.yml/badge.svg?branch=main" alt="CodeQL Analysis" /></a>
  <img src="https://img.shields.io/badge/Next.js-16-black?logo=nextdotjs" alt="Next.js 16" />
  <img src="https://img.shields.io/badge/TypeScript-6-blue?logo=typescript" alt="TypeScript 6" />
</p>

## Le problème

Une action de dépollution demande souvent de passer entre plusieurs outils pour repérer un besoin, préparer une intervention, réunir des participants, coordonner le terrain, déclarer ce qui a été fait et partager son impact.

## La proposition

CleanMyMap est un projet environnemental et pédagogique dont l'application est un outil au service du projet global. Il associe deux piliers complémentaires :

- **Volet numérique — cleanmymap.fr :** plateforme web open source qui facilite l'organisation, la participation et la valorisation des cleanwalks auprès des bénévoles, associations, entreprises et étudiants.
- **Volet pédagogique — ateliers CleanMyMap :** une vingtaine d'ateliers de sensibilisation en cours de conception pour les établissements scolaires. Ils visent à permettre aux élèves de s'approprier les principes du développement durable avant ou après une action de cleanwalk. Leur finalisation et leur déploiement restent `PLAN`.

Une cleanwalk est une action de terrain ; elle n'est ni la plateforme ni l'ensemble du projet. Les établissements scolaires, les enseignants et les élèves sont des publics du projet. Cette audience ne crée aucun rôle applicatif ni permission nouvelle.

Le projet s'adresse notamment aux bénévoles, associations, entreprises, étudiants et communautés éducatives. Les actions de cleanwalk restent portées par leurs organisateurs et participants ; les ateliers constituent un dispositif pédagogique distinct, en préparation.

La [vision et les objectifs](./documentation/product/vision-et-objectifs.md)
décrivent le positionnement `CURRENT` du projet et distinguent la plateforme
numérique existante, les cleanwalks de terrain et les ateliers pédagogiques
`PLAN`.

À long terme, CleanMyMap vise à devenir une infrastructure numérique commune
de coordination de la dépollution citoyenne, expérimentée à Paris puis
reproductible dans d'autres communes. Paris est un territoire d'expérimentation,
pas une limite géographique du produit ; cette ambition reste `PLAN / TARGET`.
Voir l'[ambition territoriale de référence](./documentation/product/ambition-territoriale-paris.md).

## Capacités principales

- **Agir** — signaler, rejoindre, préparer ou organiser une action de terrain.
- **Cartographier & mesurer** — visualiser les actions, le contexte territorial et les impacts documentés.
- **Réseau & discussions** — échanger avec les bénévoles et les acteurs locaux dans les espaces adaptés.
- **Apprendre** — accéder à des ressources et parcours pédagogiques sur les déchets et les bonnes pratiques.
- **Open data & transparence** — consulter les méthodes, les données exposées et les résultats selon leurs contrats réels.

Les limites importantes restent explicites : l'application mobile est en
développement et n'est pas prête pour la production ; l'intégration SPOGOMI
est partielle et ne démontre aucun partenariat officiel ; les bilans
spécialisés ne sont pas tous disponibles ; l'inclusion sociale et les effets
liés à l'activité physique sont des objectifs, non des résultats mesurés.

## La boucle produit

<p align="center">
  <img src="./documentation/resume-projet.png" alt="Boucle produit CleanMyMap : repérer, préparer, agir, mesurer et partager" />
</p>

Ces étapes forment une boucle continue de connaissance et d'action terrain :
les observations aident à préparer les interventions, les actions produisent
des éléments mesurables, puis les résultats rendent les prochaines décisions
plus lisibles.

<p align="center">
  <img src="./apps/web/public/brand/github-product-overview.webp" alt="Vue réelle de l'accueil CleanMyMap avec la carte des actions et les indicateurs d'impact" />
</p>

<p align="center"><em>Vue réelle de l'accueil : carte des actions et indicateurs pour rendre l'impact lisible.</em></p>

<p align="center">
  <img src="./apps/web/public/brand/github-actions-map.webp" alt="Aperçu cartographique réel de CleanMyMap avec des actions visibles autour de Paris" />
</p>

<p align="center"><em>Aperçu cartographique réel des actions visibles autour de Paris.</em></p>

Les rubriques et leurs routes sont répertoriées dans la [matrice produit](./documentation/product/matrice-rubriques.md) et l'[index des pages du site](./documentation/pages_site/INDEX.md).

## Architecture en bref

CleanMyMap est un monorepo composé de deux applications déployables qui partagent les contrats métier nécessaires :

```text
Web
├── Next.js / React — interface et routes API
└── Vercel — déploiement web

Mobile
└── Expo / React Native — parcours terrain natif

Web + Mobile
├── Clerk — identité et rôles
└── Supabase / PostgreSQL — données et persistance
```

La [documentation d'architecture](./documentation/architecture/README.md) décrit les frontières et décisions structurantes. La [méthodologie produit](./documentation/product/SCIENTIFIC_PROTOCOL.md) précise la lecture des mesures, estimations et limites.

## Stack

Next.js 16, React 19, TypeScript 6, Tailwind CSS 4, Clerk, Supabase/PostgreSQL, Vercel et Expo/React Native. Les versions exactes sont définies dans les manifestes du dépôt.

## Qualité, tests et sécurité

Le dépôt combine ESLint sans avertissement, TypeScript et validation runtime
Zod, tests Vitest / `node --test` / pytest, Ruff et analyses de sécurité
CodeQL, Semgrep, SonarQube Cloud et `pip-audit`. Les hooks Git, les contrôles
ciblés `check:lot-quality`, les audits `audit:quality` et la publication
`publish:main` protègent le scope attribué. Playwright existe, mais les
campagnes E2E sont suspendues par la politique en vigueur ; une suite présente
ne vaut pas preuve exécutée.

La [synthèse qualité, les mesures et le triage](./documentation/development/quality-index.md)
renvoie à la [matrice de couverture des contrôles](./documentation/development/quality-check-coverage-matrix.md)
et à l'[inventaire des contrôles, périmètres et limites](./documentation/development/quality-audit-control-inventory.md).

## Structure du monorepo

| Chemin | Rôle |
| --- | --- |
| `apps/web/` | Application web Next.js, interface et routes API |
| `apps/mobile/` | Application mobile Expo/React Native — développement actif, pas encore prête pour la production |
| `apps/web/supabase/` | Configuration et migrations Supabase du workspace web |
| `documentation/` | Documentation produit, architecture, sécurité, développement et opérations |
| `scripts/` | Contrôles et outils de maintenance du dépôt |

Les points d'entrée locaux spécialisés sont [`apps/web/src/lib/spogomi/README.md`](./apps/web/src/lib/spogomi/README.md),
[`apps/web/supabase/README.md`](./apps/web/supabase/README.md) et
[`scripts/ci/README.md`](./scripts/ci/README.md). Ils orientent vers les
contrats canoniques sans les recopier.

## Démarrage minimal

Pré-requis : Node.js 24.x et npm. Depuis la racine :

```bash
npm ci
npm run dev
```

Le serveur de développement utilise le port `3000` lorsqu'il est disponible. Les instructions propres à l'application web sont dans [`apps/web/README.md`](./apps/web/README.md) et la documentation complète est indexée par [`documentation/README.md`](./documentation/README.md).

## Contribuer

Pour proposer une correction, un test ou une amélioration, lire le
[guide de contribution](./.github/CONTRIBUTING.md). La configuration et les
identifiants de développement sont distincts des services de production.
Aucune donnée privée ni clé de production n'est nécessaire pour proposer
une correction documentaire ou un test isolé.

## Documentation et sécurité

- [Documentation générale](./documentation/README.md)
- [Produit et parcours](./documentation/product/README.md)
- [Architecture](./documentation/architecture/README.md)
- [Développement et validation](./documentation/development/README.md) · [tests](./documentation/development/TESTING.md)
- [Pages et routes](./documentation/pages_site/INDEX.md)
- [Sécurité, AuthN/AuthZ et RLS](./documentation/security/README.md)
- [Opérations et déploiement](./documentation/operations/README.md)
- [Politique de signalement](./SECURITY.md)

Les règles de confidentialité, mentions légales et autres contenus publics sont regroupés dans la [documentation juridique](./documentation/legal/README.md).

## Origine

CleanMyMap a été initié et conçu par [Maxence Deroome](./AUTHORS.md).

## Licence

Le code source propre à CleanMyMap est distribué sous la [GNU Affero General Public License v3.0](./LICENSE), SPDX `AGPL-3.0-only`. Cette licence concerne le code CleanMyMap ; les données personnelles ne sont pas placées sous licence ouverte, et les données tierces conservent leurs licences et conditions d'origine. Le nom, le logo et l'identité visuelle CleanMyMap restent réservés. Les frontières entre code, données, contenus et marque sont précisées dans la [documentation juridique](./documentation/legal/README.md).
