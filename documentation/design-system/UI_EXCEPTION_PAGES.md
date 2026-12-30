# Pages UI à exception assumée

Ce document sert de matrice de référence pour les agents.

Règle générale :
- une page classique suit le canvas neutre et les surfaces colorées de sa famille visuelle, conformément à `BLOC_COLOR_SYSTEM_PREMIUM.md`;
- homepage, sommaire, connexion/inscription et impression conservent leur composition autonome documentée ; les palettes indiquées ci-dessous décrivent l'identité de famille et non un fond de page coloré;
- la homepage (`/` et `/accueil`) constitue une famille autonome avec sa propre palette, ce n'est pas une exception de bloc;
- une exception UI doit être explicitement documentée avant tout changement de palette;
- une exception validée reste stable tant qu'elle sert de référence UX.

Lecture de la colonne `Exception UI ?` :
- `oui` = la route déroge à la palette standard de sa famille;
- `non` = la route suit la règle standard;
- `n/a` = route technique, alias ou redirection qui ne porte pas de UI propre.

## Exceptions validées

| Route | Raison | Palette conservée |
|---|---|---|
| `/explorer` | Sommaire du site déjà abouti, utilisé comme référence de navigation et de structure visuelle | Palette dédiée du Sommaire |
| `/methodologie` | Exception rouge alignée sur les pages d'impact, exposée comme rubrique cliquable du bloc Cartographie & Impact | Rouge d'impact |

## Exceptions rouges d'impact

| Route | Raison | Palette conservée |
|---|---|---|
| `/reports` | Page d'impact rouge conservée comme exception visuelle du bloc Cartographie & Impact | Rouge d'impact |
| `/estimateur-token-ia` | Estimateur partagé avec l'onglet Mon empreinte IA des Rapports | Rouge d'impact, exception `reports-impact` |
| `/gamification` | Variante d'impact rouge, même logique visuelle que les pages d'impact | Rouge d'impact |

## Routes avec rappel de complétion non bloquant

Ces routes utilisent le rappel de complétion de compte en plus de leur UI
canonique. Elles ne sont pas des exceptions de palette et leur contenu ne
dépend pas d'un compte entièrement renseigné. L'AuthN/AuthZ de la page et les
validations propres à chaque opération restent séparées.

| Route | Statut | Note |
|---|---|---|
| `/dashboard` | `completion reminder` | Mon espace, contenu personnel et réglages liés au compte |
| `/sponsor-portal` | `completion reminder` | Portail décideur, après AuthN/AuthZ propre à la surface |
| `/signalement` | `completion reminder` | Entrée terrain ; identité demandée au moment de transmettre ou consulter ses données |
| `/actions/history` | `completion reminder` | Historique terrain authentifié |
| `/partners/dashboard` | `completion reminder` | Pilotage réseau et gestion des fiches, selon les permissions métier |
| `/partners/onboarding` | `completion reminder` | Parcours partenaire ; son formulaire porte ses champs obligatoires |
| `/reports` | `completion reminder` | Rapports d'impact ; identité demandée pour les fonctions personnelles et l'export |
| `/admin` | `completion reminder` | Back-office central après contrôle du rôle administratif |

## Familles UI autonomes

Ces familles ne sont pas des exceptions de bloc. Elles suivent un système visuel propre, stable et indépendant.

| Famille | Routes principales | Tonalité de base | Note |
|---|---|---|---|
| Homepage autonome | `/`, `/accueil` | `home` | Identité de page indépendante |
| Auth & Onboarding | `/sign-in`, `/sign-up`, `/onboarding`, `/onboarding/localisation` | `auth` | `/sign-in` et `/sign-up` utilisent le canvas emerald lumineux et les surfaces emerald d'Agir sans changer leur autonomie fonctionnelle ; l'onboarding conserve son contrat propre |
| Institutionnel & Légal | `/contact`, `/conditions-*`, `/mentions-legales`, `/politique-*` | `legal` | Pages juridiques et institutionnelles, palette slate / gris clair / blanc, sans esthétique marketing blocks |
| Système & Utilitaires | `/reglages`, `/preview/actions/new`, `/error/429` | `system` | Pages outillage / support / prévisualisation QA, avec identité bleu pétrole/acier sur canvas neutre; les états système suivent une charte commune `SystemStateLayout` |
| Admin & Super-admin | `/admin`, `/admin/forms`, `/admin/services`, `/admin/console` | `admin` | Console et supervision restreinte |
| Print & Export | `/impressions/rapport` | `print` | Rapport imprimable et export visuel, ambiance documentaire autonome |

## Matrice UI exhaustive

### Homepage autonome

| Route | Canonique / alias | Bloc / famille | Exception UI ? | Note |
|---|---|---|---:|---|
| `/` | Canonique | Homepage autonome | non | Palette homepage dédiée |
| `/accueil` | Alias de `/` | Homepage autonome | non | Même logique que `/` |

### Accueil & Pilotage

| Route | Canonique / alias | Bloc / famille | Exception UI ? | Note |
|---|---|---|---:|---|
| `/dashboard` | Canonique | Accueil & Pilotage | non | Palette `amber/orange` |
| `/profil` | Canonique | Accueil & Pilotage | non | Palette `amber/orange` |
| `/profil/impact` | Canonique | Accueil & Pilotage | non | Variante profil, même famille |
| `/profil/[profile]` | Dynamique | Accueil & Pilotage | non | Hérite de la famille profil |

### Pilotage

| Route | Canonique / alias | Bloc / famille | Exception UI ? | Note |
|---|---|---|---:|---|
| `/pilotage` | Canonique | Pilotage | non | Palette `amber/brun` |
| `/sponsor-portal` | Canonique | Pilotage | non | Palette `amber/brun` |
| `/sections/elus` | Canonique (section) | Pilotage / gouvernance | non | Gouvernance, même famille pilotage |

### Admin & Super-admin

| Route | Canonique / alias | Bloc / famille | Exception UI ? | Note |
|---|---|---|---:|---|
| `/admin` | Canonique | Admin & Super-admin | non | Famille autonome, console administrative |
| `/admin/forms` | Canonique | Admin & Super-admin | non | Famille autonome, gestion des formulaires |
| `/admin/services` | Canonique | Admin & Super-admin | non | Famille autonome, supervision technique |
| `/admin/console` | Canonique | Admin & Super-admin | non | Famille autonome, super-admin |

### Print & Export

| Route | Canonique / alias | Bloc / famille | Exception UI ? | Note |
|---|---|---|---:|---|
| `/impressions/rapport` | Canonique | Print & Export | non | Rapport imprimable et export visuel |

### Agir

| Route | Canonique / alias | Bloc / famille | Exception UI ? | Note |
|---|---|---|---:|---|
| `/actions/new` | Canonique | Agir | non | Palette `emerald` |
| `/actions/history` | Canonique | Agir | non | Palette `emerald` |
| `/missions/[id]` | Dynamique | Agir | non | Palette `emerald` |
| `/parcours` | Canonique | Agir | non | Palette `emerald` |
| `/parcours/[profile]` | Dynamique | Agir | non | Palette `emerald` |
| `/signalement` | Canonique | Agir | non | Palette `emerald` |
| `/sections/route` | Compatibilité vers `/actions/new?panel=itineraire` | Agir | non | Redirection vers le panneau itinéraire, palette `emerald` |

### Cartographie & Impact

| Route | Canonique / alias | Bloc / famille | Exception UI ? | Note |
|---|---|---|---:|---|
| `/actions/map` | Canonique | Cartographie & Impact | non | Palette `sky` |
| `/sandbox` | Alias vers `/sections/sandbox` | Cartographie & Impact | n/a | Redirection sans UI propre |
| `/sections/sandbox` | Canonique (section) | Cartographie & Impact | non | Palette `sky` |
| `/reports` | Canonique | Cartographie & Impact | non | Palette `red` |
| `/estimateur-token-ia` | Canonique | Cartographie & Impact | oui | Palette `red`, exception `reports-impact` |
| `/gamification` | Alias vers `/sections/gamification` | Cartographie & Impact | n/a | Redirection sans UI propre |
| `/sections/gamification` | Canonique (section) | Cartographie & Impact | non | Palette `red` |

### Réseau & Discussions

| Route | Canonique / alias | Bloc / famille | Exception UI ? | Note |
|---|---|---|---:|---|
| `/sections/feedback` | Canonique (section) | Réseau & Discussions | non | Famille discussion, palette rose |
| `/community` | Alias vers `/sections/rejoindre-une-action` | Réseau & Discussions | n/a | Redirection sans UI propre |
| `/sections/community` | Alias vers `/sections/rejoindre-une-action` | Réseau & Discussions | n/a | Ancienne page autonome supprimée |
| `/messagerie` | Alias vers `/sections/messagerie` | Réseau & Discussions | n/a | Redirection sans UI propre |
| `/sections/messagerie` | Canonique (section) | Réseau & Discussions | non | Famille discussion, palette rose |
| `/sections/dm` | Canonique (section) | Réseau & Discussions | non | Messages privés, même famille réseau rose |
| `/sections/actors` | Alias vers `/sections/annuaire?tab=map` | n/a | n/a | Redirection sans UI propre |
| `/sections/annuaire` | Canonique (section) | Réseau & Discussions | non | Annuaire partenaire, palette rose |
| `/sections/funding` | Canonique (section) | Réseau & Discussions | non | Soutien / parrainage, palette rose |
| `/partners/network` | Alias vers `/sections/annuaire` | Réseau & Discussions | n/a | Redirection sans UI propre |
| `/partners/dashboard` | Canonique | Réseau & Discussions | non | Annuaire / pilotage du réseau, palette indigo |
| `/partners/onboarding` | Canonique | Réseau & Discussions | non | Parcours partenaire, palette indigo |
| `/open-data` | Alias vers `/sections/open-data` | Réseau & Discussions / utilitaire | n/a | Redirection sans UI propre |
| `/sections/open-data` | Canonique (section) | Réseau & Discussions / analyse | non | Observatoire public, lecture analytique, palette rose |

### Apprendre

| Route | Canonique / alias | Bloc / famille | Exception UI ? | Note |
|---|---|---|---:|---|
| `/learn/hub` | Canonique | Apprendre | non | Index léger, palette `yellow` |
| `/learn/comprendre` | Canonique | Apprendre | non | Palette `yellow` |
| `/learn/s-entrainer` | Canonique | Apprendre | non | Palette `yellow` |
| `/learn/bonnes-pratiques` | Canonique | Apprendre | non | Palette `yellow` |
| `/learn/ressources` | Canonique | Apprendre | non | Palette `yellow` |

### Familles autonomes / utilitaires

| Route | Canonique / alias | Bloc / famille | Exception UI ? | Note |
|---|---|---|---:|---|
| `/sections/[sectionId]` | Dynamique | Section dynamique | non | La famille réelle dépend de `sectionId` |
| `/sections/climate` | Canonique (section) | Cartographie & Impact | non | Famille décidée : `cartographie-impact` |
| `/sections/recycling` | Canonique (section) | Apprendre | non | Famille décidée : `apprendre` |
| `/sections/compost` | Canonique (section) | Apprendre | non | Famille décidée : `apprendre` |
| `/sections/weather` | Compatibilité vers `/actions/new?panel=meteo` | Agir | non | Redirection vers le panneau météo terrain |
| `/sections/guide` | Compatibilité vers `/actions/new?panel=meteo` | Agir | non | Redirection vers le panneau météo terrain |
| `/sections/trash-spotter` | Canonique (section) | Terrain | non | Signalement de déchets |
| `/onboarding` | Canonique | Auth & Onboarding | non | Écran de démarrage |
| `/onboarding/localisation` | Canonique | Auth & Onboarding | non | Étape de configuration |
| `/reglages` | Canonique | Système & Utilitaires | non | Préférences et réglages, ambiance neutre autonome |
| `/sign-in/[[...sign-in]]` | Canonique | Auth & Onboarding | non | Écran Clerk |
| `/sign-up/[[...sign-up]]` | Canonique | Auth & Onboarding | non | Écran Clerk |
| `/preview/actions/new` | Outil QA | Système & Utilitaires | non | Prévisualisation publique du formulaire canonique, sans second parcours métier |
| `/error/429` | Canonique | Système & Utilitaires | non | Page de limitation temporaire, palette d erreur dédiée: amber principal, red très léger, logique système commune |
| `/contact` | Canonique | Institutionnel & Légal | non | Page institutionnelle |
| `/conditions-generales-utilisation` | Canonique | Institutionnel & Légal | non | Page juridique |
| `/conditions-utilisation` | Canonique | Institutionnel & Légal | non | Page juridique |
| `/mentions-legales` | Canonique | Institutionnel & Légal | non | Page juridique |
| `/politique-confidentialite` | Canonique | Institutionnel & Légal | non | Page juridique |
| `/politique-cookies` | Canonique | Institutionnel & Légal | non | Page juridique |

## Exceptions de structure (hors header de page classique)

Ces exceptions ne sont pas des pages éditoriales standard ou ne portent pas un
H1 de page classique. Elles ne doivent pas être utilisées pour créer une
nouvelle variante de `PageHeader`.

| Surface | Raison vérifiée | Référence |
|---|---|---|
| `/` (accueil) | Hero autonome d'accueil avec composition dédiée (`cmm-home-hero-title`) et sélecteur de langue | `components/accueil/accueil-hero.tsx` |
| `/explorer` | Sommaire de navigation avec composition dédiée et cartes de rubriques | `app/(app)/explorer/page.tsx` |
| `/not-found` | État système 404 | `app/not-found.tsx` |
| `/sign-in`, `/sign-up` | Branding et structure Clerk Auth & Onboarding | pages auth dédiées |
| `/onboarding` | Étape de parcours de configuration, non page éditoriale | `app/onboarding/page.tsx` |
| `SystemState*` | États système réutilisables, pas des headers de page | `components/ui/system-state.tsx` |
| `report-cover` | Couverture du document PDF/export | `components/reports/web-document/report-cover.tsx` |
| formulaires et flows internes | H1 d'étape ou de sous-formulaire, sans rôle de titre de route | composants `actions/` et `account/` |
| onglet `Messagerie` | Titre de sous-vue compacte dans la rubrique Connect | `components/sections/rubriques/connect-section.tsx` |
| `impact-profile-page` | Libellé de carte d'impact interne, pas titre de page | `components/profil/impact-profile-page.tsx` |
| pages docs générées | Titres du HTML Markdown et de son viewer, produits depuis le contenu documentaire | `app/docs/[...segments]/route-markdown.ts`, `route-viewer.ts` |
| impression Brigade Verte | Titres dédiés au document imprimable | `app/(app)/impressions/brigade-verte/page.tsx` |
| fiche imprimable des formalités | Titre de document imprimé, distinct du chrome de route | `components/actions/action-formalities-print-sheet.tsx` |
| étapes de création d'action | Titres d'étapes et d'état de fin à l'intérieur d'un flow | `components/actions/action-creation-shell-completion.tsx` |
| état du formulaire de déclaration | Message de statut remplaçant le formulaire, pas un titre de route | `components/actions/action-declaration/before/form-status-views.tsx` |
| rendu PDF et rapports exportés | Titres du document généré hors DOM de page interactive | `components/reports/web-document/report-cover-sections.tsx`, `components/sections/rubriques/route/route-pdf-export.ts`, `lib/pdf-export/` |
| refus d'accès partenaire | Titre local à l'état d'accès refusé de la route partenaires | `app/(app)/partners/dashboard/page.tsx` |
| `/preview/actions/new` | Titre dédié à l'outil QA local de prévisualisation du formulaire | `app/preview/actions/new/page.tsx` |

Les exceptions sont gardées dans l'allowlist du garde-fou `check:page-header`.
Toute nouvelle exception doit être ajoutée ici et dans ce garde-fou avec une
justification propre à la surface. Les anciens H1 de route qui ne sont plus
consommés par ces exceptions doivent être migrés vers `PageHeader`.

### Exceptions de shell et de rythme

Les pages classiques utilisent `CmmPageLayout` pour la grille globale et
`CmmSectionGroup` pour le rythme entre sections. Les exceptions de structure
listées ci-dessus conservent leur shell spécialisé ; elles ne doivent pas
servir de modèle pour une nouvelle page éditoriale.

### Routes migrées sur `PageHeader`

| Route | Pourquoi la page n'est plus dans la liste précédente | Note |
|---|---|---|
| `/admin` | en-tête principal harmonisé sur le composant canonique | console admin autonome, sections internes conservées |
| `/admin/services` | en-tête principal harmonisé sur le composant canonique | supervision technique autonome, panneaux internes conservés |
| `/admin/console` | en-tête principal harmonisé sur le composant canonique | accès racine autonome, garde-fou `notFound()` conservé |
| `/reglages` | en-tête principal harmonisé sur le composant canonique | famille système, layout privé conservé |
| `/sections/open-data` | en-tête principal harmonisé sur le composant canonique | surface analytique publique, section métier conservée |
| `/partners/dashboard` | en-tête principal harmonisé sur le composant canonique | page réseau/pilotage, contenu métier conservé |
| `/partners/network` | redirection vers l’Annuaire des acteurs | alias partenaire conservé vers `/sections/annuaire` |
| `/partners/onboarding` | en-tête principal harmonisé sur le composant canonique | parcours partenaire, gate de connexion conservé |
| `/sections/route` | redirection vers le panneau itinéraire de `/actions/new` | moteur et CTA conservés dans `RouteSection` |
| `/impressions/rapport` | en-tête principal harmonisé sur le composant canonique | en-tête de document conservé, layout imprimable inchangé |
| `/missions/[id]` | en-tête principal harmonisé sur le composant canonique | détail mission, carte et statistiques conservées |
| `/learn/ressources` | en-tête principal harmonisé via le shell d'apprentissage | shell d'apprentissage inchangé |
| `/actions/history` | en-tête principal harmonisé via `PageReadingTemplate` et `PageHeader` centré | chronologie métier conservée |

### Familles autonomes où `PageHeader` n'est pas la bonne brique principale

| Route | Pourquoi | Composant de référence |
|---|---|---|
| `/sign-in`, `/sign-up` | écran Clerk / auth, la structure est pilotée par le fournisseur | écran auth dédié |
| `/onboarding` | parcours pas à pas, davantage un flow qu'une page éditoriale | shell onboarding |
| `/onboarding/localisation` | étape de configuration du parcours, même logique que l'onboarding | shell onboarding |
| `/error/429` | état système / quota, pas un header de page standard | `SystemState*` |

## Règles d'usage

- Ne pas recolorer `/explorer` pour le faire rentrer artificiellement dans `Accueil & Pilotage`.
- Ne pas traiter la homepage comme une exception de bloc: c'est une famille autonome.
- Toute nouvelle exception UI doit être ajoutée ici avant d'être appliquée dans le code.
- Si une page n'est pas listée dans ce document, elle doit suivre la palette standard de son bloc ou de sa famille technique.

## Annexe API

Les routes API n'ont pas de UI de page, donc la colonne `Exception UI ?` y est toujours `n/a`. Elles restent listées ici pour exhaustivité.

| Préfixe | Endpoints | Note |
|---|---|---|
| `/api/account` | `display-mode`, `profile-role` | Compte et préférences |
| `/api/actions` | `/`, `import`, `map`, `prefill`, `simple` | Flux d'actions |
| `/api/admin` | `codex-usage`, `creator-inbox`, `environmental-impact`, `free-plan-services`, `moderation`, `operations`, `partners/published-directory`, `promotion-requests`, `role-accounts`, `storage-usage` | Outils d'administration |
| `/api/analytics` | `funnel` | Mesure d'audience |
| `/api/chat` | `/`, `users` | Messagerie |
| `/api/community` | `bug-reports`, `events`, `events/ops`, `funnel.csv`, `promotion-requests`, `rsvps` | Communauté |
| `/api/cron` | `environmental-impact`, `storage-usage` | Jobs planifiés |
| `/api/documentation` | `[slug]` | Docs dynamiques |
| `/api/email` | `test` | Vérification mail |
| `/api/environmental-impact` | `/` | Impact environnemental |
| `/api/gamification` | `leaderboard`, `me` | Progression |
| `/api/geo` | `address-suggestions` | Géocodage |
| `/api/health` | `/` | Santé système |
| `/api/newsletter` | `subscribe` | Inscription newsletter |
| `/api/partners` | `onboarding-requests`, `published-directory` | Réseau partenaires |
| `/api/pilotage` | `overview` | Pilotage |
| `/api/recycling` | `breakdown` | Tri / recyclage |
| `/api/reports` | `actions.csv`, `actions.json`, `elus-dossier`, `governance-monthly` | Rapports |
| `/api/route` | `recommend` | Itinéraire |
| `/api/sandbox` | `runbook-checks` | Sandbox |
| `/api/send` | `/` | Envoi générique |
| `/api/services` | `/` | Services |
| `/api/spots` | `/` | Spots / localisations |
| `/api/stripe` | `webhook` | Paiement |
| `/api/system` | `backpressure` | Contrôle système |
| `/api/uptime` | `/` | Disponibilité |
| `/api/users` | `checklist-progress`, `profile/display-name-mode`, `profile/handle` | Utilisateurs |

## Références associées

- [`BLOC_COLOR_SYSTEM_PREMIUM.md`](./BLOC_COLOR_SYSTEM_PREMIUM.md)
- [`theme-visibility-rules.md`](./theme-visibility-rules.md)
- [`README.md`](./README.md) pour l’index des contrats et façades du design system.
