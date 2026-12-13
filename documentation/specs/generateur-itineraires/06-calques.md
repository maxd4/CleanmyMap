# 06 | Calques explicables et accès contextuels (P1)

Owner : `route-map.tsx`, `RouteRiskHeatmapLayer`, `route-section.results`, plan canonique `documentation/plans/calques-carte-itineraire.md`. Ne pas calculer les scores dans le navigateur. Les plans L1 à L4 existants restent la référence de structure ; pas de nouveau composant concurrent de carte.

Calques résultat : déchets/mégots/mixte, priorité globale et valeur bénévole si disponibles. Comprendre : affluence, propreté habituelle, morphologie, intervention municipale, confiance et fraîcheur si disponibles. Repères : signalements observés, événements, marchés, stations de mobilité, espaces verts, obstacles, départ, arrivée, rendez-vous et groupes. Itinéraires/contraintes/évités uniquement avec preuve de projection. Distinguer état indisponible/inconnu, masqué, chargement, erreur. Un clic expose provenance, unité spatiale, confiance, période, contribution effectivement utilisée ; un proxy expérimental est étiqueté non utilisé pour la recommandation.

Préserver projection segmentaire Leaflet et attribution CARTO ; pas de précision inventée, requêtes dupliquées, recomputation par toggle ou téléchargement intégral d'une ville. Réutiliser couleurs et motifs des groupes. Tester accessibilité, toggles, changements de viewport et cohérence carte/export.

Accès : carte des actions (« Planifier une collecte ici »), fiche signalement (« Organiser une collecte autour de ce lieu »), événements, coordinateur, entreprise et gestion des actions futures. Réutiliser canonical href `/actions/new?panel=itineraire` avec contexte vérifié et préremplissage canonique. Pour événement conserver ID et autorisation, pour signalement n'exposer que les données autorisées, pour organisation garder mode embedded et owner. Ne pas dupliquer `/sections/route` ou le planner ; SPOGOMI reste spécialisé. Jour J est consultation du parcours actif, pas un nouveau générateur. Vérifier les routes réelles et noms de CTA avant intégration.

Aucun patch de calque ajouté : la projection existante et le résultat des lots 3/5 doivent déterminer les propriétés effectivement disponibles. Les informations manquantes ne doivent pas être simulées.

STOP CONDITION : un seul moteur et un seul parcours de génération ; accès contextualisés sans perte de scope ; calques explicables, vérifiés et sans scores inventés.
