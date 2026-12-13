# 03 | Fonctions opérationnelles (P1)

Patch 04 appliqué : les brouillons restaurent les arrivées `address` et `gps` lorsque les coordonnées restent dans les bornes du contrat. Le message d'échec générique ne prétend plus que la géolocalisation est nécessaire. Le formulaire terrain conserve ses champs canoniques de destination.

- Pour un trajet ouvert, saisir une arrivée facultative par adresse, coordonnées ou carte, afficher un marqueur distinct et permettre de l'effacer. Une boucle n'envoie pas d'arrivée divergente. Respecter les valeurs du formulaire canonique, pas de coordonnées à 0 par défaut ; tester les quatre sources et les bornes. Pas de géocodage externe répété à chaque frappe.
- Mode territorial guidé : modifier secteurs, passages ordonnés et effectifs avec les composants existants ; validations de groupe, ordre, points impossibles et limites, réutiliser les contrats. Le refresh d'une action publiée conserve les contraintes actuelles tant que l'édition explicite n'est pas prise en charge.
- Le refresh montre route active et proposition sur la carte opérationnelle commune, avec tracé actuel plein et proposition violette pointillée et une légende textuelle. La liste distingue métriques et arrêts conservés/ajoutés/retirés ; la couverture n'est pas inventée. La version active reste intacte tant que la proposition n'est pas acceptée ; le contrat versionné arbitre la concurrence et les refus serveur.
- Présenter séparément déplacement, durée de collecte estimée si disponible, marge organisation et total. Inconnus affichés comme indisponibles, pas zéro ; aucune promesse de quantité de déchets ou de durée calibrée. Préserver géométrie réseau vs estimée, avertissements.
- Dans Jour J, réutiliser l'itinéraire opérationnel actif de l'action, par groupe, départ/arrivée/rendez-vous et export existant. Ne pas exposer une preuve privée ni une proposition non acceptée ; accessibilité et autorisations existantes.

Le briefing Jour J existant présente le type et les libellés de départ/arrivée, mais ne transmet pas les géométries opérationnelles par groupe. Le parcours groupe-par-groupe et son export restent à raccorder au briefing canonique ; aucune proposition non acceptée ne doit y apparaître.

STOP CONDITION : vérifier en R09–R11 la boucle/trajectoire ouverte, arrivée, groupes, refresh refusé/accepté, parcours dégradé, Jour J et le rendu réel responsive. Aucun remplacement implicite du parcours publié.
