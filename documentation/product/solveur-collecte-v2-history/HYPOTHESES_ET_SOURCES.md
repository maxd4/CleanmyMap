# Hypothèses, preuves, notation et calibration

Statut : PLAN / CANDIDATE. Les constantes exploratoires sont l'owner candidat `candidates/collection-scenario-parameters.ts`. Les facteurs scientifiques pérennes restent dans `scientific-registry.ts` (patch fourni). Les tableaux ci-dessous explicitent le pourquoi et le périmètre ; pas de second référentiel runtime.

## 1. Choix exploratoires

Étiquette demandée : **Inventé par GPT 6.2 sol élevé | 04/12/2026 | HYPOTHESIS/PROXY | non calibré**. Elle qualifie les choix hypothétiques, non les facteurs ADEME ni les observations d'études. Les scénarios bas/central/haut ne sont ni quantiles, ni probabilités, ni minima/maxima physiques. Les valeurs 9,9 et 380 ont une origine historique dans le projet ; leur présence en scénario haut ne constitue pas une preuve de généralisation.

| Paramètre | Bas | Central | Haut | S initiale /10 | Justification |
|---|---:|---:|---:|---:|---|
| kg hors mégots/personne-h | 2 | 5 | 9,9 | 2 | Sensibilité prudente ; estimation écossaise à 9,9 kg/h ; aucune calibration CMM |
| mégots/personne-h | 60 | 180 | 380 | 2 | 175/h observés sur un campus Alaska ; étude San Diego très polluée près de 1,05/10 s ; variations de contexte |
| fraction orientée vers recyclage | 0,30 | 0,60 | 0,90 | 1 | Choix exploratoires, non taux nationaux |
| rendement d'incorporation après orientation | 0,50 | 0,75 | 0,90 | 1 | Choix exploratoires, non rendement mesuré |
| fraction traitée des mégots d'une filière qualifiée | 0,30 | 0,60 | 0,90 | 1 | Opt-in filière seulement, jamais supposée sans sélection |

Le produit orientation × rendement est 0,15 / 0,45 / 0,81. Garder les fractions distinctes, même si elles s'appliquent toutes deux à la quantité collectée. Les valeurs « bas » représentent ici un rendement défavorable et peuvent produire un temps plus haut.

Mix massique central historique 50 % plastique / 10 % aluminium / 40 % verre : S=1. Variantes nouvelles, même provenance GPT : plastique dominant 70/5/25, métal riche 30/30/40. Ces trois compositions fictives sont choisies pour explorer la sensibilité de la composition, pas pour représenter des moyennes réelles. Toute composition réelle doit être déclarée ou mesurée avec sa provenance. Une sélection de tags n'est pas une caractérisation. Les scénarios n'activent pas automatiquement une filière ; le résidu peut rester UNKNOWN ou être explicitement modélisé sans crédit recyclage.

## 2. Facteurs BNR confirmés

Source : Bilan national du recyclage 2012-2021, évaluation environnementale, ADEME, France, unité par tonne de matière recyclée incorporée, division par 1000 pour kg. Pages officielles consultées le 04/12/2026. BNR comporte collecte/tri/préparation, substitution vierge et fin de vie évitée ; ne pas retrancher une seconde fois les mêmes postes. Les facteurs millésime 2021 sont conservés pour comparabilité. Une édition BNR ultérieure ne change pas automatiquement les instantanés historiques.

| Flux compatible | kgCO2e/kg MPR | kWh fossiles économisés/kg MPR | S source |
|---|---:|---:|---:|
| Plastique | 2,702 | 9,383 | 8 |
| Aluminium | 6,407 | 26,710 | 8 |
| Verre | 1,948 | 2,109 | 8 |
| Acier/fonte | 1,578 | 3,681 | 8 |
| Textile compatible | 7,454 | 7,527 | 8 |
| Papier-carton (PCR) | NA par défaut | -2,155 | 8 pour énergie fossile |

Le textile BNR exclut notamment le cuir, chaussures et flux où la part de fibres est faible. Ne pas appliquer le facteur à un textile souillé non recyclable. Les facteurs 8/10 qualifient la source dans son périmètre, pas la fiabilité du bénéfice d'une cleanwalk inconnue. Si le flux n'est pas démontré comparable, conserver NA ou qualifier l'hypothèse ; l'orientation et l'incorporation sont séparément peu solides.

Papier-carton : +6,676 kWh de ressources énergétiques totales économisées/kg, mais -2,155 kWh fossiles/kg. Le rapport détaillé p.75 indique une moyenne climatique de 0,084 kgCO2e/kg sans incertitudes et précise que le signe du bilan climatique n'est pas établi avec assurance. Cette lecture du texte PDF est documentée, mais la capture de page a échoué ; **ne pas activer le coefficient carbone papier-carton dans les contraintes**. L'énergie totale est une référence indépendante préparée au registre, pas additionnable aux ressources fossiles. Bois et autres flux : NA en l'absence de facteur compatible vérifié dans ce lot.

Sources exactes :
- https://economie-circulaire.ademe.fr/bnr/plastiques
- https://economie-circulaire.ademe.fr/bnr/aluminium (également https://economie-circulaire.ademe.fr/en/node/168)
- https://economie-circulaire.ademe.fr/bnr/verre
- https://economie-circulaire.ademe.fr/bnr/metaux-ferreux
- https://economie-circulaire.ademe.fr/bnr/textile
- https://economie-circulaire.ademe.fr/bnr/papiers-cartons
- https://presse.ademe.fr/wp-content/uploads/2024/03/Bilan-national-du-recyclage-2012-2021.pdf#page=75

## 3. Mégots : registres distincts

SMET 71, rapport 2023 : facteur historique CMM de 63 kg CO2 déclarés pour 18 000 mégots, soit 0,0035 kg CO2/mégot. S=3/10, allégation fournisseur, pas ACV indépendante. La source est celle du registre existant : https://www.smet71.fr/media/Documents/RA_2023.pdf. Pas de nouvelle validation indépendante dans ce lot. Le registre historique porte une unité kgCO2e/butt, mais l'adaptateur candidat rétablit explicitement la nature CO2 déclarée pour le calcul opt-in. Une modification de l'unité canonique doit être versionnée sans casser les instantanés.

Le proxy 500 L/mégot (S=1/10) reste une convention pédagogique historique. Il n'est pas un seuil toxicologique universel. Aucun calcul inverse pour atteindre l'empreinte hydrique IA. Aucune valeur inventée de consommation d'eau ACV, de toxicité, de volume réellement dépollué, d'incendies évités ou d'effet causal local.

Sources de toxicologie vérifiées :
- Slaughter et al. (2011), https://pubmed.ncbi.nlm.nih.gov/21504921/ : LC50 d'environ 1 mégot/L pour deux espèces de poissons dans les conditions d'exposition de l'étude, pas un seuil de potabilité.
- Waterborne Toxicity to Neotropical Invertebrates and Hazard of Cigarette Butt Leachates in Marine Environments (2024), https://doi.org/10.1002/etc.5785 : seuil préliminaire et estimation de 67 L d'eau de mer potentiellement concernés par mégot. Non transférable automatiquement à l'eau douce, ni aux milieux naturels tous contextes.
- Rapid, detrimental response of estuarine benthic macrofauna communities to pollution by littered cigarette filters and e-liquid (2024), https://pubmed.ncbi.nlm.nih.gov/39489055/ : expérience sur communautés benthiques à 0,25 et 1 mégot/L, effets écologiques dépendants du contexte.
- Revue des polluants relargués (2024), https://www.sciencedirect.com/science/article/pii/S0048969724024707 : relargage et toxicité variables selon composition, temps, milieu et espèces.

Les mégots contiennent des contaminants (notamment nicotine, métaux, autres composés) et des filtres susceptibles de se fragmenter. Les risques pour les sols, la biodiversité et l'incendie sont des axes de recherche et de prévention, sans coefficient général. Une collecte n'est pas une mesure de restauration écologique. Les sachets nicotine ne sont pas des mégots ; aucune application du 500 L ou du facteur fournisseur à ces produits.

## 4. Rendements : sources de contexte et protocole pilote

- Gouvernement écossais, Scale and Cost of Litter and Flytipping, chapitre bénévolat (2023), https://www.gov.scot/publications/scale-cost-litter-flytipping-scotland/pages/5/ : hypothèse KSB 1,5 sac/h de 6,6 kg, soit 9,9 kg/h, contexte britannique.
- University of Alaska Anchorage, https://www.uaa.alaska.edu/about/initiative/tobacco-free/cigarette-butts-study.cshtml : 175 mégots/h par bénévole dans une opération de campus.
- Sawdey et al., Smoke-free college campuses (2011), https://pmc.ncbi.nlm.nih.gov/articles/PMC3088459/ : environ 1,05 mégot/10 s par bénévole dans un campus fortement saturé, ≈378/h. Ne pas extrapoler aux forêts, plages et autres contextes.

Owner canonique : `SCIENTIFIC_PROTOCOL.md` section Rendement des cleanwalks et protocole de calibration. Réutiliser les snapshots admissibles (`action_statistical_versions`) et le contexte métier. La RPC `action_collection_reference_averages_v2()` calcule des quantités par collecteur, pas des taux horaires par tâche. Les durées `duration_minutes` d'un événement ne suffisent pas à répartir les tâches. Pour un échantillon homogène, avec temps effectivement affectés et quantités mesurées : `R_D = sum(M_D)/sum(T_D,personnes)`, `R_M = sum(N_M)/sum(T_M,personnes)` ; publier N actions et effectifs, distribution des ratios et incertitude/dispersion, période, contexte, mesure et exclusions. Respecter les règles de confidentialité ; aucune donnée individuelle sensible nécessaire. Conserver la distinction entre présence, collecte réelle, heures-personne et unités opérationnelles estimées. Contrôler biais de sélection, disponibilité initiale, saturation, météo, équipements, durée effective, nettoyage antérieur et destination. Pas de nouveau pipeline tant que les données et le besoin ne sont pas qualifiés. Toute calibration remplace une hypothèse sous une nouvelle version, jamais les résultats historiques.

## 5. Double note scientifique

S /10 : 0 sans justification, 1-2 exploratoire non calibré, 3-4 preuve indirecte ou fournisseur fragile, 5-6 étude pertinente avec limites, 7-8 source robuste et périmètre compatible, 9 convergence validée, 10 mesure directement applicable et traçable avec incertitude documentée. Notes initiales sont des arbitrages méthodologiques, pas des probabilités ni des diagnostics du registre IA existant. Ne pas modifier le principe « aucun score de confiance numérique arbitraire » du diagnostic global ; cette note locale explicite les hypothèses du solveur seulement.

Pour un résultat Y et une variation isolée i : `D_i = max(abs((Y_bas-Y_c)/Y_c), abs((Y_haut-Y_c)/Y_c))`, `I_i=10*min(1,D_i)`, `P_i=(10-S_i)*I_i/10`. `S_pondérée=sum(S_i*D_i)/sum(D_i)` seulement sur un ensemble annoncé de perturbations renseignées et comparables. L'implémentation normalise par le D maximal pour éviter le dépassement numérique. Ne pas utiliser I plafonnée comme poids ; ne pas compter deux fois une même hypothèse. Si Y_c=0, donnée absente, statut changé, dénominateur nul, ou incompatibilité : I/P/agrégat NA avec motif, changement signalé séparément. Écart de faisabilité est une priorité structurelle même si I non calculable. Les scores ne sont pas un classement universel ; ils dépendent du scénario, de l'indicateur et de l'intervalle de variation. Pour un facteur sourcé sans plage fiable, S peut être renseignée mais I reste non calculée (aucune fourchette physique inventée). Le scénario avec fournisseur accepté/non accepté constitue un choix structurel, pas un intervalle probabiliste. Un résultat partiel peut être soumis à sensibilité seulement s'il est explicitement qualifié comme tel ; aucune moyenne ne transforme une contrainte UNKNOWN en MET.

## 6. Exemple reproductible calculé

Cible carbone 10 kgCO2e, cible mégots 100, eau désactivée, p=50 %, mix central historique, scénario explicite résidus sans crédit BNR, pas de facteur carbone mégots. Le temps comprend les mégots entiers. Référence générée `REFERENCE_NUMERIQUE.json` (valeurs non arrondies).

| Rendements/fractions | H personne-h | kg | mégots |
|---|---:|---:|---:|
| bas (défavorable) | 24,0631 | 24,0596 | 722 |
| central | 3,2095 | 8,0199 | 289 |
| haut (favorable) | 0,9027 | 4,4555 | 172 |
| meilleur des 101 candidats centraux (p=26 %) | 2,1706 | 8,0199 | 102 |

Le bilan BNR carbone vaut 10 dans ces exemples, pas des émissions compensées. Le bilan fossile comparatif vaut ~29,6153 kWh, distinct de l'électricité IA. L'eau ACV est NA. Le nombre cible 100 est un minimum, non une égalité. La solution analytique non contrainte par la grille (sans crédit mégots) vaut M/5 + 100/180 ≈ 2,15953 h ; la grille n'est donc pas un optimum global.

| Hypothèse | S | I temps | P temps |
|---|---:|---:|---:|
| rendement déchets | 2 | 10 | 8 |
| fraction recyclage | 1 | 10 | 9 |
| incorporation | 1 | 5,0087 | 4,5078 |
| rendement mégots | 2 | 0,3857 | 0,3086 |
| composition (alternatives exploratoires) | 1 | 2,1103 | 1,8993 |

S pondérée des cinq perturbations du temps = 1,4732/10. Ce n'est pas la solidité de l'ensemble de la science BNR, de l'empreinte IA ni des données terrain. Les résultats pour masse, mégots, carbone, eau et ressources fossiles sont conservés dans le JSON. Les variations combinées mettent en évidence l'influence conjointe, sans probabilité implicite.
