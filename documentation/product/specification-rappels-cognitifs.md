# Spécification produit - Rappels cognitifs par rubrique

Version cible pour implémentation incrémentale.  
Objectif: renforcer la mémorisation, l'engagement utile et la rétention long terme sans complexifier le site.

## Contraintes
- Ne pas modifier la logique métier existante.
- Ne pas ajouter de dépendance.
- Ne pas créer de système de notification intrusif.
- Garder l'identité visuelle semi-dark émeraude/cyan/violet.
- Préserver la simplicité de navigation et la lisibilité.
- Les labels ci-dessous sont les libellés UX de référence.

## Labels UX canoniques
- `Quiz`
- `Apprendre`
- `Impact`
- `Actions`
- `Rapports`
- `Réseau`
- `Nouvelles`
- `Échouées`
- `À revoir`
- `Maîtrisées`
- `Prochaine révision`
- `Mini-défi`
- `Feedback immédiat`
- `Questions mélangées`
- `Rappel à revoir`
- `Reprendre demain`
- `Progression de maîtrise`
- `Curiosité`

## Comportement attendu par rubrique (`PLAN`)

Les principes retenus (pratique de récupération, répétition espacée, interleaving, amorçage par la curiosité et consolidation passive) s'appliquent sans modifier la logique métier existante, sans nouvelle dépendance, sans changement de schéma ou d'API, et sans UX de type LMS :

| Rubrique / module | Libellés UX applicables | Invariants et règles de comportement |
|---|---|---|
| `Quiz` | `Quiz`, `Nouvelles`, `Échouées`, `À revoir`, `Maîtrisées`, `Prochaine révision`, `Feedback immédiat`, `Mini-défi`, `Questions mélangées` | `Nouvelles` (jamais vues), `Échouées` (réponses fausses/non maîtrisées), `À revoir` (dues selon `next_review_at`), `Maîtrisées` (stables, espacées) ; `Mini-défi` après série de bonnes réponses ; statut visible avant réponse, feedback juste après, sessions mélangées (éviter les sessions monothèmes). |
| `Apprendre` | `Apprendre`, `Curiosité`, `Questions mélangées`, `À revoir`, `Reprendre demain` | Ouvrir par une question, un contraste ou une donnée surprenante ; alterner les thèmes ; rappel discret des notions récentes ; reprise courte prévue. |
| `Impact` | `Impact`, `Progression de maîtrise`, `À revoir`, `Maîtrisées` | Mettre en avant ce qui a réellement changé ; relier l'impact à une notion mémorisable et à un rappel court de la preuve utile ; trajectoire plutôt que score abstrait. |
| `Actions` | `Actions`, `Feedback immédiat`, `Rappel à revoir`, `Mini-défi` | Rappel de récupération en une phrase avant l'action ; feedback après l'action ; interface opérationnelle non ralentie. |
| `Rapports` | `Rapports`, `À revoir`, `Prochaine révision`, `Maîtrisées`, `Reprendre demain` | Version courte à relire rapidement, points à revoir marqués, prochaine révision visible, ton analytique et sobre. |
| `Réseau` | `Réseau`, `Curiosité`, `Questions mélangées`, `Mini-défi` | Liens entre acteurs, territoires, formats et thèmes ; découverte par proximité thématique et pistes croisées. |
| Micro-interactions | `Feedback immédiat`, `Rappel à revoir`, `Mini-défi`, `Progression de maîtrise`, `Questions mélangées`, `Reprendre demain` | Feedback immédiat non saturant, badge discret pour les éléments à revoir, consolidation nocturne uniquement passive (aucune notification intrusive). |

## Résultat attendu

Cette spécification reste la référence produit des libellés et comportements cognitifs, sous réserve des arbitrages d'XP du [moteur de gamification](../features/gamification/GAMIFICATION_ENGINE.md).
