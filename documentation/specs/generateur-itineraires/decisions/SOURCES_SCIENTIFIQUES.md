# Sources et décisions scientifiques (PLAN)

| Source | Apport | Limite |
|---|---|---|
| https://pubmed.ncbi.nlm.nih.gov/32004828/ ; DOI 10.1016/j.envres.2020.109142 | Étude spatiale des mégots à Madrid, concentration autour de certains lieux de fréquentation et moindre densité dans les secteurs verts | Transfert à Paris et effet propre Vélib non prouvés |
| https://opendata.paris.fr/explore/dataset/velib-emplacement-des-stations/ | Emplacements et caractéristiques de stations fixes | Ni affluence ni quantité de mégots mesurées |
| https://opendata.paris.fr/explore/dataset/marches-decouverts/ | Référentiel marchés découverts | Vérifier calendrier et champs disponibles avant import |
| https://opendata.paris.fr/explore/dataset/que-faire-a-paris-/information/ | Agenda participatif, événements et périodes | Pas de fréquentation mesurée ; événements intérieurs possibles |
| https://opendata.paris.fr/explore/dataset/espaces_verts/ | Référentiel des espaces verts | Pas de mesure de pollution intérieure |
| https://www.paris.fr/pages/pour-ou-contre-les-trottinettes-en-libre-service-23231 | Retrait des trottinettes en libre-service de Paris au 1er septembre 2023 | Ne renseigne pas les autres communes ni les engins privés |

Ne pas transposer les coefficients de Madrid. La présence d'un point de mobilité est un proxy, pas une preuve de concentration de mégots ; distinguer stations fixes et véhicules mobiles, stations en service et historiques. Marchés et événements sont déjà intégrés au modèle ; étendre temporalité et précision avec le contrat existant. Les intérieurs de parcs ont déjà un malus morphologique, à distinguer des entrées/points actifs. Ne pas traiter une absence de données comme absence de pollution. Le patch 05 complète uniquement le plan et n'active aucun score. Contrôler licence, schéma, couverture, fraîcheur et géométrie des sources au moment de l'import. Toute modification du classement exige validation et traçabilité, y compris les interactions avec les facteurs existants.
