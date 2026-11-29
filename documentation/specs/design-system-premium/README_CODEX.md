# Réception I3 du design system Web

**Statut : PLAN / réception partielle.** I1/I2 sont intégrés et leurs candidats consommés. Ce document conserve uniquement les conditions encore nécessaires à la réception I3 ; les contrats durables appartiennent à `documentation/design-system/` et les comportements de page à leurs fiches route-first.

## Périmètre restant

- Vérifier les contrats existants du design system et leurs consommateurs réels après intégration des lots de pages ; corriger uniquement les écarts encore démontrés.
- Contrôler les exceptions documentées (homepage, explorer, Clerk, impression/export, admin, onboarding, légal et utilitaires) sans recopier les palettes, recettes ou contrats déjà présents dans les sources canoniques.
- Régénérer le board via `scripts/design/generate-design-system-board.mjs`. Ne jamais modifier les sorties générées à la main.
- Exécuter les preuves de rendu manquantes sur les surfaces effectivement concernées : largeurs représentatives jusqu'à 1920 px, langues FR/EN, thèmes/modes exposés, focus clavier, reduced motion, débordements et contrastes WCAG AA réellement rendus. Les captures doivent provenir du navigateur et être attribuées au candidat exact.
- Préserver la matrice UI/UX gelée, la navigation, les CTA, les couleurs métier et les décisions déjà validées. Aucun changement Mobile, métier ou AuthZ sans dépendance démontrée.

## Preuves manquantes et clôture

La réception finale reste ouverte tant que les consommateurs non encore intégrés, les preuves de rendu réelles et la régénération du board ne sont pas vérifiés sur l'état courant. Ne pas rejouer les candidats I1/I2 ou leurs patches documentaires consommés. Mettre à jour leurs owners canoniques dans le lot qui corrige un comportement durable.

**STOP CONDITION :** consommateurs concernés cohérents avec les contrats canoniques, validations comportementales et couverture ciblée satisfaites pour les fichiers modifiés, preuves navigateur réelles et board régénéré, références documentaires contrôlées, publication vérifiée. Après réception complète, supprimer ce sous-dossier.
