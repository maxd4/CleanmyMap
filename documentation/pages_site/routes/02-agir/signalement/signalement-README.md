# Signalement déchets

## Fiche canonique

- **Route** : `/signalement`
- **Fichier(s) source(s)** :
- `apps/web/src/app/(app)/signalement/page.tsx`
- **Type fonctionnel** : page d'action
- **Famille / bloc fonctionnel** : Agir (bloc)
- **Accès runtime** : `clerk-context` ; l'entrée, le choix du type d'observation et la préparation du formulaire sont accessibles au visiteur sans compte. La page affiche sa surface sans hard gate ; un compte est demandé pour transmettre l'observation, gérer ses preuves et consulter la boucle propriétaire.
- **Contrat SEO** : `ACCESS=HYBRID`, `SEARCH=INDEX`, `DISCOVERY=SITEMAP`, `CANONICAL=SELF`. La préparation est publique ; la transmission, les preuves et la boucle propriétaire restent authentifiées.
- **Complétion du compte** : Un profil incomplet affiche un rappel non bloquant ; les contrôles d'identité propres à la transmission, aux preuves et aux observations restent appliqués au moment de l'opération.
- **Objectif utilisateur principal** : Préparer et transmettre une observation de terrain, puis suivre les observations récentes créées par le compte.
- **Entrée Agir canonique** : unique entrée de création « Signaler un déchet ». Depuis cette page, le CTA secondaire « Consulter les signalements » mène vers `/sections/trash-spotter`, réservé à la consultation/au monitoring secondaire.
- **Action principale attendue** : Choisir `spot` ou `clean_place`. Un lieu propre accepte une rue, un parc, un jardin ou un repère, une date d'observation facultative distincte de sa création, puis un point observé, un contour déclaré ou un contour de référence compatible avec le libellé. Les photos restent facultatives.
- **Portée géographique** : Un point représente un point observé. Un contour manuel représente une zone déclarée. Un contour issu de `geometry-reference` décrit uniquement une emprise géographique de référence, pas une observation exhaustive ni la propreté de toute sa surface.
- **Surface mobile** : `apps/mobile` réutilise la même source `trash_spotter_spots`, propose la position actuelle ou une saisie manuelle, les catégories, la reprise en cas de succès partiel et l'accès à `Mes observations`. Les photos facultatives passent par les intents et URLs signées du contrat média existant ; le mobile ne restaure pas l'ancienne table `spots`.
- **Lecture API bornée** : `GET /api/spots` reste une lecture authentifiée de consultation ; sans filtre, il ne lit que les observations `validated` et `cleaned`. Les statuts `new` et inconnus sont refusés explicitement. Sa projection retourne `created_at`, `observed_at`, `label`, `spot_type`, `latitude`, `longitude`, `geometry_kind`, `geometry_geojson`, `geometry_confidence`, `geometry_source` et `status` ; elle ne contient ni identifiant de compte, ni identifiant interne de ligne, ni notes privées et n'est pas mise en cache.
- **Boucle propriétaire** : La section `#mes-observations`, sous le formulaire, lit exclusivement les lignes `trash_spotter_spots` créées par le compte Clerk courant via `GET /api/signalements/me`. Elle affiche uniquement les types `spot` et `clean_place`, avec les statuts `new`, `validated` et `cleaned`, dans l'ordre du plus récent au plus ancien.
- **Preuves photo** : Aucun média n'est chargé avec la liste. Chaque observation conserve le contrôle explicite `Voir les preuves photo` de `SignalementMediaProofs`; l'auteur peut consulter ses preuves même lorsque le signalement est `new`.
- **Cycle de vie des preuves** : l'intent est idempotent par `clientUploadId`, puis l'upload signé est finalisé explicitement. Un échec partiel laisse la ligne dans un état retryable ; une finalisation répétée d'une preuve `ready` ne crée pas de doublon. La relecture reste une opération authentifiée et à la demande. Le contrat courant n'expose pas de mutation client autonome pour supprimer une preuve déjà persistée : retirer une sélection avant l'intent ne supprime donc aucun objet Storage déjà créé.
- **Après création** : La création réussie rafraîchit cette liste sans recharger la page ni la carte globale et expose un CTA vers `#mes-observations`. Le retry photo et le partial success restent inchangés.
- **Palette attendue** : emerald
- **Scope** : formulaire Trash Spotter et boucle propriétaire des observations `spot`/`clean_place`, avec transmission authentifiée, statuts `new`/`validated`/`cleaned`, preuves photo à la demande et rafraîchissement après création.
- **Terminée** : oui pour le périmètre actuellement livré ; les labels d'habillage non étayés par un contrat métier restent une dérive de contenu runtime à traiter séparément.
- **Couleurs actuellement détectées** : emerald — canvas #e8f8ef, halo rgba(34, 197, 94, 0.22)
- **Incohérences de couleurs** : Aucune incohérence de couleur détectée avec la règle actuelle.
- **Risque de conflit avec les couleurs existantes** : moyen : le vert doit rester distinct des panneaux de support et des surfaces techniques.
- **Niveau de surcharge textuelle** : moyen
- **Textes à conserver** :
- Titre de tâche
- champs utiles
- CTA principal
- validation et erreurs
- **Textes à réduire ou supprimer** :
- Aides répétées
- cartes descriptives redondantes
- contextes décoratifs
- **Bulles / cartes / contextes trop nombreux** : Les formulaires et cartes de guidance peuvent multiplier les micro-blocs.
- **Composants UI concernés** :
- Formulaires
- cards d'aide
- CTA
- résultats de validation
- navigation de section
- **Captures attendues** : desktop, mobile
- **Priorité de correction** : faible


## Accès progressif

Le visiteur peut ouvrir le formulaire, préparer une observation et utiliser les
contrôles locaux nécessaires à sa saisie. La transmission, les opérations sur
les preuves photo et `GET /api/signalements/me` restent des capacités
authentifiées ; cette dernière ne lit que les observations du compte courant.
La surface publique ne rend donc pas les observations d'autres utilisateurs
accessibles et ne confère aucune permission supplémentaire.


## États à documenter

- **loading** : fond `slate`, skeletons sobres, loader discret, même largeur et mêmes espacements que les autres états.
- **empty state** : fond `slate` doux, ton encourageant, CTA utile unique.
- **access refused** : `slate` avec léger `red` / `orange`, ton neutre et professionnel, pas de dramatisation.
- **Architecture commune** : `SystemStateLayout`, `SystemStateIcon`, `SystemStateTitle`, `SystemStateDescription`, `SystemStateAction`, `SystemStateMeta`.
- **Variantes** : `variant="loading"`, `variant="empty"`, `variant="forbidden"`.
- **Règle** : aucune route de ce type ne doit avoir un état vide sans CTA utile.
- **États de Mes observations** : le chargement est discret, l'état vide renvoie vers le formulaire situé plus haut et l'erreur propose une nouvelle tentative.



## Références legacy

- Référence legacy non versionnée dans le dépôt actuel ; consulter les documents canoniques de cette page et ne pas recréer l'ancien chemin.

## Notes d'audit

- Cette fiche est la source de vérité canonique pour la page.
- Les dossiers legacy de `documentation/pages_site/` restent lisibles pour transition, mais ils ne sont plus la référence principale.
