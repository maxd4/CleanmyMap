# Réception des Formalités territoriales

**Statut : PLAN / réception partielle.** Les patches et fichiers complets déjà intégrés ont été supprimés après vérification du runtime publié. Les contrats applicables restent dans les owners `CURRENT` Actions et Formalités. La matrice [`COUVERTURE_METROPOLE.md`](COUVERTURE_METROPOLE.md) conserve uniquement les éléments utiles à la preuve territoriale encore incomplète.

## Invariants à préserver

- Le formulaire Paris reste prioritaire pour ses démarches locales ; les exigences doivent être vérifiées auprès de la source officielle actuelle.
- Un point de collecte ou un arrondissement ne démontre pas la couverture d'un territoire ou d'un itinéraire entier.
- Ne pas inférer un gestionnaire, un accord, une disponibilité de matériel ni une autorisation depuis le territoire ou une demande envoyée.
- Les contacts complémentaires restent modifiables et ne déclenchent aucun envoi automatique. Aucune nouvelle table ou règle RLS n'est requise par la réception documentaire.

## Preuves encore nécessaires

- Établir une couverture territoriale et des interlocuteurs par source officielle, sans présenter les plafonds d'API comme exhaustivité.
- Vérifier les formulaires, conditions et délais locaux réellement applicables ; distinguer demande, réception, refus et autorisation.
- Revalider tests Web/Mobile sur le runtime courant, y compris création et préremplissage mobile, couverture ciblée et rendu natif ; aucune validation sur appareil n'est acquise ici.
- Actualiser uniquement les fiches canoniques concernées après une correction runtime. Ne pas réappliquer les patches supprimés.

La réception complète exige la résolution ou une délimitation démontrée de ces inconnues et les validations correspondantes. Après réception, absorber les règles durables absentes des owners et supprimer ce sous-dossier.
