# Réception I3 du design system Web

**Statut : PLAN / I3 ouvert.** I1/I2 sont intégrés et leurs candidats consommés. Le pilote navigateur couvre maintenant les 11 familles canoniques et les exceptions réellement retenues, avec les largeurs 390/768/1280/1440/1920, FR/EN, les trois modes et les thèmes disponibles (`mixed`, `dark`). La mesure compose les couleurs alpha sur les fonds DOM rendus et convertit les syntaxes CSS couleur via Canvas ; les gradients/images, filtres d'arrière-plan, pseudos peints, textes SVG, textes visuellement masqués et pictogrammes décoratifs sont qualifiés explicitement comme non mesurables.

Le board dynamique a été régénéré depuis les sources courantes ; son test de génération passe. `check:text-colors`, les contrôles ciblés et les cellules publiques de la matrice sont passés, mais les preuves restent liées au worktree et ne satisfont pas la réception sur un SHA publié. Deux exécutions du harness Clerk officiel ont échoué au setup authentifié (`main[data-display-mode]` non visible avant le délai de 30 s) : les six vues protégées correspondantes n'ont donc pas de preuve. Ne pas contourner l'authentification ni modifier son setup sans cause démontrée. Ce document conserve uniquement les preuves encore nécessaires à I3 ; les contrats durables appartiennent à `documentation/design-system/` et les comportements de page à leurs fiches route-first.

## Périmètre restant

- Vérifier les contrats existants du design system et leurs consommateurs réels après intégration des lots de pages ; corriger uniquement les écarts encore démontrés.
- Contrôler les exceptions documentées (homepage, explorer, Clerk, impression/export, admin, onboarding, légal et utilitaires) sans recopier les palettes, recettes ou contrats déjà présents dans les sources canoniques.
- Régénérer le board via `scripts/design/generate-design-system-board.mjs`. Ne jamais modifier les sorties générées à la main.
- Contrôler les exceptions de titres : les H1 privés de l'invitation sont désormais rendus par `PageHeader`, l'onglet Empreinte IA utilise un H2 sous le titre principal de Rapports ; les rendus documentaires, print, PDF/export, étapes internes et refus d'accès restent des exceptions de structure explicitement documentées.
- `audit:pages-site-drift` : PASS, aucune route, fiche, package, famille ni référence invalide. Les contrats de route et la réconciliation d'alias : 15/15 tests PASS. `/accueil` renvoie 404 et n'est pas une exception canonique ; le pilote ne le traite pas comme alias.
- `check:text-colors` : PASS après correction avec les tokens/classes sémantiques. Les tests UI ciblés : 4 fichiers, 14 tests PASS. La couverture V8 exacte des fichiers runtime touchés reste à produire.
- Première exécution des vues de familles : 16 cellules publiques PASS ; les captures du projet mobile sont sautées par la matrice déterministe. Les 6 cellules protégées n'ont pas démarré après l'échec du setup Clerk. Les preuves capturées ont `candidateSha: UNBOUND_WORKTREE` et ne sont pas recevables comme preuve du SHA final.
- Après la publication du candidat final, exécuter de nouveau le pilote complet sur son SHA : capturer chaque vue desktop/mobile nécessaire, vérifier les surfaces protégées par le setup Clerk officiel, et conserver les traces JSON/screenshot des mesures, focus clavier, reduced motion, débordements et contrastes réellement rendus.
- Préserver la matrice UI/UX gelée, la navigation, les CTA, les couleurs métier et les décisions déjà validées. Aucun changement Mobile, métier ou AuthZ sans dépendance démontrée.

## Preuves manquantes et clôture

La réception finale reste ouverte tant que la couverture V8 ciblée, les preuves des six scénarios authentifiés, les captures représentatives de chaque famille et exception, et les mesures AA rendues ne sont pas obtenues sur un SHA candidat exact. L'exécution Clerk échouée reste une preuve `FAIL`, pas un succès ni une autorisation de contourner AuthN. Le board a été régénéré et son test de génération passe. Ne pas rejouer les candidats I1/I2 ou leurs patches documentaires consommés. Mettre à jour leurs owners canoniques dans le lot qui corrige un comportement durable.

**STOP CONDITION :** consommateurs concernés cohérents avec les contrats canoniques, validations comportementales et couverture ciblée satisfaites pour les fichiers modifiés, preuves navigateur réelles et board régénéré, références documentaires contrôlées, publication vérifiée. Après réception complète, supprimer ce sous-dossier.
