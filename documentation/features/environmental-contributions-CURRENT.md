# Référentiel des contributions environnementales complémentaires

## Contrat courant

Le catalogue exploitable par les estimateurs est
`apps/web/src/lib/environmental-impact-estimator/environmental-contribution-catalog.ts`.
Sa version est exposée par `ENVIRONMENTAL_CONTRIBUTION_CATALOG_VERSION`.
Il décrit des actions complémentaires aux cleanwalks, leurs profils,
conditions, démarches, efforts connus, classes d'impact, sources et contenus
français/anglais. `listEnvironmentalContributionsForActor` fournit les entrées
éligibles au profil déclaré; le profil du compte ne doit pas être inféré.

Les facteurs physiques sont la propriété de `scientific-registry.ts` et des
fonctions métier existantes, notamment `ai-climate-contributions.ts`. Le
catalogue les référence sans les recopier ni créer d'équation concurrente.
Les coûts, durées et bénéfices inconnus restent `null`/`NA`; les actions
qualitatives restent utilisables sans bénéfice quantitatif fictif. Une valeur
commerciale datée déjà présente dans le registre des contributions demeure une
référence variable, jamais un prix universel du carbone.

## Qualification des impacts

- `SOURCE_REDUCTION` décrit la réduction future à la source, à confirmer par
  mesure et scénario de référence.
- `POTENTIAL_SUBSTITUTION` décrit une substitution seulement si l'activité ou
  l'achat de référence est réellement évité.
- `PROJECT_FINANCE` décrit le soutien financier à un projet. Il ne prouve ni
  réduction vérifiée, ni livraison, ni attribution au financeur.
- `FINANCE_VERIFIED_REDUCTION` est réservé aux cas où vérification, unités,
  registre et règles d'attribution du projet sont documentés.
- `SEQUESTRATION` reste distincte des réductions, avec temporalité et risques
  de réversibilité propres au projet.
- `ECOLOGICAL_NON_CARBON` et `AWARENESS` ne sont pas convertis en équivalents
  carbone sans méthode, périmètre et données appropriés.

Chaque bénéfice porte indicateur, unité, périmètre, source, date de revue,
niveau de preuve et scénario de référence. Les coûts, durées et ressources
portent les mêmes métadonnées de provenance, y compris lorsque la quantité
est inconnue. Les liens officiels et références existantes sont maintenus dans
`ENVIRONMENTAL_CONTRIBUTION_SOURCES`; les
conditions concrètes (autorisation, saison, sécurité, accessibilité et
encadrement) restent à vérifier auprès des responsables locaux.

Les changements doivent ajouter des identifiants stables et des tests de
cohérence, d'éligibilité et de non-invention. Ne pas récupérer de données
réseau au chargement, créer de paiement ou persister ce catalogue dans une
nouvelle table. Réviser cette fiche et la date/version du catalogue lorsque le
contrat ou ses sources évoluent.
