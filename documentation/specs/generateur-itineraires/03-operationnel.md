# 03 | Fonctions opérationnelles (P1)

Candidat 04 : accepter les sources address/gps déjà prévues au contrat pour l'arrivée persistée ; message d'échec moins trompeur. Pas de nouvelle logique serveur nécessaire pour la seule arrivée. Inspecter le contrôle existant `RouteDestinationField`, les contrôles de départ et le modèle `RouteOptions.arrival` avant raccord.

- Pour un trajet ouvert, saisir une arrivée facultative par adresse, coordonnées ou carte, afficher un marqueur distinct et permettre de l'effacer. Une boucle n'envoie pas d'arrivée divergente. Respecter les valeurs du formulaire canonique, pas de coordonnées à 0 par défaut ; tester les quatre sources et les bornes. Pas de géocodage externe répété à chaque frappe.
- Mode territorial guidé : modifier secteurs, passages ordonnés et effectifs avec les composants existants ; validations de groupe, ordre, points impossibles et limites, réutiliser les contrats. Le refresh d'une action publiée conserve les contraintes actuelles tant que l'édition explicite n'est pas prise en charge.
- Dans le refresh futur, montrer route active et proposition sur une carte commune, styles distinguables y compris daltonisme, légende et liste de différences (distance, temps, groupes, arrêts communs/ajoutés/retirés). Ne montrer la couverture que si le contrat la fournit. Garder la version active intacte tant que la proposition n'est pas acceptée ; gérer concurrence de version et refus serveur.
- Présenter séparément déplacement, durée de collecte estimée si disponible, marge organisation et total. Inconnus affichés comme indisponibles, pas zéro ; aucune promesse de quantité de déchets ou de durée calibrée. Préserver géométrie réseau vs estimée, avertissements.
- Dans Jour J, réutiliser l'itinéraire opérationnel actif de l'action, par groupe, départ/arrivée/rendez-vous et export existant. Ne pas exposer une preuve privée ni une proposition non acceptée ; accessibilité et autorisations existantes.

STOP CONDITION : tests boucle/trajectoire ouverte, arrivée, groupes, refresh refusé/accepté, parcours dégradé et Jour J. Aucun remplacement implicite du parcours publié.
