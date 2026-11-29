# Réception I3 du design system Web

**Statut : PLAN / I3 ouvert.** I1/I2 sont intégrés et leurs candidats consommés. Le board dynamique a été régénéré depuis l'état courant. `check:surfaces`, `check:states`, `check:motion`, `check:page-header`, `check:icons` et les tests comportementaux ciblés passent après correction des écarts trouvés ; `check:text-colors` échoue encore sur plusieurs variantes blanches/noires opaques du checkout. Ce document conserve uniquement les preuves encore nécessaires à I3 ; les contrats durables appartiennent à `documentation/design-system/` et les comportements de page à leurs fiches route-first.

## Périmètre restant

- Vérifier les contrats existants du design system et leurs consommateurs réels après intégration des lots de pages ; corriger uniquement les écarts encore démontrés.
- Contrôler les exceptions documentées (homepage, explorer, Clerk, impression/export, admin, onboarding, légal et utilitaires) sans recopier les palettes, recettes ou contrats déjà présents dans les sources canoniques.
- Régénérer le board via `scripts/design/generate-design-system-board.mjs`. Ne jamais modifier les sorties générées à la main.
- Contrôler les exceptions de titres : les H1 privés de l'invitation sont désormais rendus par `PageHeader`, l'onglet Empreinte IA utilise un H2 sous le titre principal de Rapports ; les rendus documentaires, print, PDF/export, étapes internes et refus d'accès restent des exceptions de structure explicitement documentées.
- `audit:pages-site-drift` a signalé 5 routes runtime absentes de l'index et un index orphelin ; aucun lien canonique manquant ni contradiction détectés. Les routes admin restent hors de ce lot, la route print Brigade Verte est ajoutée aux exceptions documentées.
- L'audit visuel existant ne couvre pas encore toutes les familles, dimensions demandées (390/768/1280/1440/1920), thèmes, FR/EN et contrastes AA rendus ; aucune clôture I3 ne peut être déduite du board généré ou d'un audit statique.
- Exécuter les preuves de rendu manquantes sur les surfaces effectivement concernées : largeurs représentatives jusqu'à 1920 px, langues FR/EN, thèmes/modes exposés, focus clavier, reduced motion, débordements et contrastes WCAG AA réellement rendus. Les captures doivent provenir du navigateur et être attribuées au candidat exact.
- Préserver la matrice UI/UX gelée, la navigation, les CTA, les couleurs métier et les décisions déjà validées. Aucun changement Mobile, métier ou AuthZ sans dépendance démontrée.

## Preuves manquantes et clôture

La réception finale reste ouverte tant que les consommateurs non encore intégrés, les preuves de rendu réelles (captures représentatives de chaque famille et exception, FR/EN, modes, thèmes exposés, dimensions, focus, reduced motion, débordement et contraste AA mesuré) et validations des surfaces modifiées ne sont pas obtenus sur un candidat exact. Le board est régénéré localement, mais la publication et la convergence Git ne sont pas établies. Ne pas rejouer les candidats I1/I2 ou leurs patches documentaires consommés. Mettre à jour leurs owners canoniques dans le lot qui corrige un comportement durable.

**STOP CONDITION :** consommateurs concernés cohérents avec les contrats canoniques, validations comportementales et couverture ciblée satisfaites pour les fichiers modifiés, preuves navigateur réelles et board régénéré, références documentaires contrôlées, publication vérifiée. Après réception complète, supprimer ce sous-dossier.
