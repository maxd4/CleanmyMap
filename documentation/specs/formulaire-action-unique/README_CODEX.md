# CANDIDAT v3 : formulaire unique, suppression des interfaces de revue redondantes

## État de réconciliation sur le checkout courant

La composition v3 est déjà présente dans les owners du formulaire canonique : page unique, terrain et météo dans leur ordre fonctionnel, formalités conservées, bloc de revue/récapitulatif/suggestions génériques/aperçu redondant absent, éditeur d’équipes partagé avec le registre. Le script `prepare-patch.py` rencontre une empreinte divergente dans `action-route-entry-panel.tsx`; son patch n’a pas été appliqué. La réconciliation s’est faite à partir des sources courantes et des tests existants. Les tests Web ciblés et le typecheck passent. La réception UI desktop/mobile reste bloquée par le préflight d’artefacts ; garder les candidats jusqu’à obtention des preuves responsive et vérification métier restantes.

Cette version remplace les v1 et v2 du même dossier. La décision utilisateur autorise désormais la suppression de la revue et du récapitulatif. Les autres arbitrages sont détaillés ci-dessous. Si une version précédente est déjà intégrée, réconcilier ses modifications avec la v3 et ne pas réappliquer les patches reçus.

Base observée sur main : 47077e92b9fa8fa210127aa848b4a18ba47b3455. Ce lot remplace la composition en deux étapes, pas les contrats métier ni le cycle de vie de l'action. Aucun commit ni déploiement n'a été effectué par ChatGPT.

## Intégration

1. Décompresser à la racine du dépôt. Utiliser aussi `documentation/specs/generateur-itineraires` de l'archive précédente. Vérifier main et les règles scoped. Réconcilier les changements concurrents, sans écrasement.
2. Si non intégrés, reprendre les patches 00, 01, 02 et les trois candidats du lot 01 de l'archive itinéraires. Du patch 03, intégrer seulement le raccord model/form (chemins `apps/web/src/components/actions/action-declaration/before/model.ts` et `.../before/form.tsx`). Le raccord historique du shell est remplacé par le présent lot. Ne pas réappliquer les hunks déjà intégrés. Les autres lots scientifiques et opérationnels restent indépendants, sous réserve de cette nouvelle composition.
3. Depuis la racine, produire le diff :
   ```sh
   python documentation/specs/formulaire-action-unique/prepare-patch.py > /tmp/formulaire-action-unique.patch
   git apply --check /tmp/formulaire-action-unique.patch
   git apply /tmp/formulaire-action-unique.patch
   ```
   Utiliser un chemin temporaire adapté au système. Le script ne modifie aucun fichier du checkout, vérifie les empreintes des fichiers remplacés et exige des ancres uniques. En cas de divergence, réconcilier les changements à la main avec les fichiers candidats ; ne pas rétablir les anciennes versions. Ne pas appliquer un diff vide ou incomplet. Les fichiers candidates ne sont pas un second arbre runtime.
4. Vérifier les tests existants affectés, dont shell, actions-new, routes historiques, formulaire, publication et permissions, et adapter les attentes de présentation uniquement. Exécuter typecheck, lint, Vitest ciblé, tests Playwright pertinents. Contrôler le rendu réel en mobile et desktop. Mettre à jour la documentation canonique selon le comportement prouvé, puis suivre les règles du publisher et de réception du dépôt. Retirer les specs temporaires réceptionnées selon les règles actuelles.

## Décisions produit

- Une seule page et un seul état métier de formulaire. Le lieu précède le créneau. Les anciens liens et identifiants de sections restent compatibles sans navigation en deux étapes. Jour J et Bilan restent distincts.
- Organisation : effectifs par structure et indépendants, nombre d'équipes, composition, invitations et comptes. Le registre privé nécessite toujours un identifiant d'action ; permettre l'enregistrement sans quitter le formulaire. Rapprocher le registre nominatif, les rôles et privilèges des structures et équipes. Les deux surfaces actuelles utilisent ActionAttendanceTeamsEditor ; terminer leur consolidation autour d’une seule instance avec les callbacks de synchronisation des effectifs et les capacités du registre (ajout, filtre, présence, inscriptions, rôles, transfert, privilèges). La v3 conserve encore le registre complet après sauvegarde tant que cette consolidation n’est pas validée. Conserver partage, réutilisation, suivi administratif et conditions d’accès.
- Terrain : quatre méthodes de parcours prévu (description, GPX, image, génération). Générateur monté uniquement à la demande ; reprise de l'action, lieu, horaires, objectif, effectifs et équipes. Rattachement automatique à l'action, preuve et géométries conservées ; aucune route prévue ne devient une trace observée. Ne jamais ajuster silencieusement les effectifs pour les limites du générateur. Vérifier que les champs d'arrivée/topologie ne sont pas répétés et que changer de mode ne réinitialise pas un parcours déjà rattaché.
- Terrain : type de zone, difficulté et déchets attendus avant le parcours ; accessibilité juste après. Message public avec les participants. Matériel et checklist après les équipes : besoins, quantités, matériel personnalisé, suivi promis/reçu après sauvegarde et notes internes. Guide de sécurité et consignes particulières conservés, sans conseil générique redondant.
- Météo adjacente à date/heure : prévision du jour lorsque seul le jour est renseigné, analyse du créneau complet une fois horaires et durée connus. Une requête multi-jours par lieu/fuseau, pas une par modification de date. Alerte pluie/chaleur/vent/froid à partir des données et règles existantes. Détail et conseils contextuels sur demande. Alternative ultérieure à horaire et durée identiques uniquement si toute la fenêtre est couverte, sèche et favorable. Aucune modification sans clic. Les prévisions de chaleur ne constituent pas une vigilance canicule officielle. Pas de météo inventée hors horizon, sans lieu confirmé ou si données incomplètes ; pas de repli sur la position du navigateur.
- Supprimer `ActionBeforeVerificationSection`, son récapitulatif, sa revue, ses suggestions génériques et son aperçu bénévole redondant. Extraire uniquement le raccord aux formalités via `ActionBeforeFormalitiesSection` et préserver le test de confidentialité directement sur la projection publique. Ne pas supprimer la vraie page publique, ni les calculs, tests et consommateurs métier. Les erreurs réellement retournées restent affichées (champs et message de sauvegarde) ; les formalités applicables restent en fin de formulaire. Aucun bloc « Autres fonctionnalités ».
- Supprimer également la synthèse de `ActionBeforePublicationView` et le détail répété dans `PublicationConfirmationDialog`. Conserver l'état réel privé/publié/en validation, les erreurs, les actions de gestion, le bouton de publication explicite et une confirmation courte. Aucun contournement des règles serveur. La publication ne peut partir tant que des changements locaux ne sont pas sauvegardés.
- Les conseils de météo, de sécurité selon les déchets et de checklist opérationnelle sont des outils contextuels conservés ; les recommandations générales de revue de publication sont supprimées. Les contrôles de terrain et de préparation ne deviennent pas des conditions automatiques de publication.
- Réceptionner la migration du registre et des rôles sans dupliquer l’éditeur d’équipes ni affaiblir les permissions. Vérifier la révision des besoins matériels après une sauvegarde et le suivi promis/reçu. Ne pas créer de données ou de comptes automatiquement.


## Réception

| Invariant | Preuve attendue |
|---|---|
| Une page, aucune duplication | deux anciennes routes et deep-link itinéraire, portail organisation, même FormState |
| 4 méthodes | activation du générateur au clic, aucun montage initial sauf deep-link, 3 méthodes seulement pour trace observée |
| Equipes | modification des effectifs/nombre, persistance, composition, droits privés, pas de réallocation silencieuse |
| Parcours | auto-rattachement, retour aux autres onglets, remplacement/suppression, reprise, preuve, limites |
| Météo | date seule, créneau complet, changement de lieu, pluie, chaleur, valeurs manquantes, hors horizon, changement de jour, créneau à cheval sur minuit, heure ambiguë, alternative sur confirmation |
| Publication | création, modification, brouillon enregistré, édition après sauvegarde, erreur, blocage légal, action privée, confirmation, publication et validation administrative |
| Non-régression | GPX/image/description, invitations, registre, matériel, droits, Jour J, Bilan, mobile/desktop et clavier |
| Suppression ciblée | absence de revue, récapitulatif, suggestions générales et aperçu redondant dans le formulaire, la vue sauvegardée et la confirmation ; erreurs, formalités, conseils contextuels et protections réels conservés |
| Emplacement et unicité | terrain avant parcours, accessibilité après, message avec participants, notes et suivi matériel avec logistique ; registre et permissions consolidés dans l’organisation sans double éditeur |

## Preuves disponibles

Lecture du main et des consommateurs concernés au SHA indiqué ; candidats v3 et script de génération révisés. Le registre complet reste à consolider avec l’éditeur de composition d’équipes (preuve des capacités non redondantes à établir sur le checkout). Le patch complet, les types, les tests Vitest et Playwright, la validation de la publication, la CI et le déploiement ne sont pas prouvés. Ne pas assimiler une transpilation syntaxique à ces validations. Aucun commit publié par ChatGPT.
