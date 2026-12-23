# Annuaire — seeds éditoriaux et UI

**Statut : CURRENT pour l'emplacement des sources.** Ce README n'est pas une certification de partenaires ni une base de données d'organisations. L'annuaire est un assemblage de données éditoriales et d'interfaces, avec des projections publiques à vérifier selon leur consommateur.

| Source locale | Responsabilité |
|---|---|
| `apps/web/src/lib/partners/annuaire-seed-associations.ts` | Entrées éditoriales d'associations |
| `apps/web/src/lib/partners/annuaire-seed-entreprises.ts` | Entrées éditoriales d'entreprises et commerces |
| `apps/web/src/lib/partners/annuaire-seed-evenements.ts` | Entrées éditoriales d'événements |
| `apps/web/src/lib/partners/annuaire-seed-schools.ts` | Entrées éditoriales d'établissements scolaires |
| `apps/web/src/lib/partners/annuaire-seed.ts` | Assemble les sources, impose des IDs uniques et marque l'origine `editorial_seed` |
| `annuaire-seed-contract.test.ts` | Régression des champs, faits et entrées synthétiques/éditoriales |
| `annuaire-section.tsx` et composants locaux | Composition UI ; la projection publique doit rester bornée |
| `public-cleanliness-organization.tsx` | Onglet 2D des services publics, alimenté par `lib/partners/public-cleanliness-organization.ts` ; moteur générique par ville, Paris documenté et autres villes sans données tant qu'elles ne sont pas sourcées |
| `documentation/features/organisation-services-publics-proprete.md` | Contrat CURRENT des datasets municipaux, entités, relations, preuves, navigation et isolation WebGL des deux onglets |

## Invariants de maintenance

- Le module `annuaire-seed.ts` affecte `verificationStatus: "en_cours"` et `qualificationStatus: "contact_non_qualifie"` : **une entrée seed n'est ni un partenariat accepté, ni une activité récente, ni un impact prouvé**.
- Les coordonnées de référents `internalAdminContact` et toute autre information admin ne deviennent pas publiques par simple propagation de l'objet seed. Contrôler les DTO, composants et endpoints consommateurs.
- Ne pas réintroduire les anciens champs qualitatifs non sourcés comme `impactHistory`, `availability` ou `structureStatus` dans les seeds ; le test de contrat en vérifie l'absence.
- Ajouter les nouvelles entrées dans le fichier propriétaire et préserver l'unicité des IDs. Vérifier les URLs et les sources externes au moment de leur mise à jour, sans considérer les anciennes informations comme vérifiées aujourd'hui.
- Ne pas recréer `annuaire-directory-seed.ts` : l'ancien chemin monolithique est retiré. Une migration vers une base n'est pas CURRENT et exige une décision métier/données explicite.

## Validation

Exécuter les tests ciblés de l'annuaire (`annuaire-seed-contract.test.ts`, rendu et navigation concernés), puis le typecheck/lint si les contrats changent. Pour les règles données et droits, consulter `apps/web/src/lib/partners/` et la documentation de sécurité applicable.
