# Historique terrain

## Fiche canonique

- **Route** : `/actions/history`
- **Fichier(s) source(s)** :
- `apps/web/src/app/(app)/actions/history/page.tsx`
- **Type fonctionnel** : page d'action
- **Famille / bloc fonctionnel** : Agir (bloc)
- **Navigation** : workflow secondaire protégé hors navigation primaire
- **Statut** : protégé
- **Disponibilité registry** : `hidden` — non exposé dans la navigation primaire, sans signifier legacy ou désactivé.
- **Raccord événements historiques** : `/sections/rejoindre-une-action` consulte les événements communautaires historiques et renvoie vers les parcours canoniques d'action ; cette route reste la source canonique de l'historique terrain et n'est pas une page publique.
- **Accès runtime** : route protégée par le proxy Clerk ; l'authentification est requise avant l'accès à la page. `ClerkRequiredGate` reste une défense/fallback interne et ne constitue pas un aperçu public.
- **Contexte nécessaire** : Compte Clerk connecté ; le rappel de complétion du compte reste non bloquant. Les fonctions de supervision et d'audit appliquent leurs autorisations propres.
- **Complétion du compte** : Un profil incomplet affiche un rappel non bloquant ; l'historique reste soumis à l'authentification et à ses contrôles propres.
- **Objectif utilisateur principal** : Consulter les enregistrements accessibles, leur qualité et les corrections à effectuer.
- **Diagnostics de qualité** : le détail recalcule en mémoire `auditActionData` depuis les valeurs accessibles du contrat, affiche date, mesures, présences, provenance, anomalies bloquantes, améliorations et limites géographiques sans créer de score. Un lien vers le champ du formulaire n'est rendu que pour le créateur connu de l'action ; sinon, les diagnostics restent en lecture seule. Le contrôle ne modifie ni l'enregistrement ni son historique.
- **Action principale attendue** : Filtrer et inspecter les lignes, consulter le détail qualité/contexte, ouvrir le rapport d'impact mono-action lorsqu'une action est terminée, approuvée, publiée et visible, consulter les photos de bilan d'une action ou les preuves photo d'un signalement lorsque demandé, l'audit autorisé et exporter les lignes approuvées filtrées en PDF.
- **Palette attendue** : emerald
- **Scope** : historique et supervision des enregistrements d'actions et de signalements accessibles au compte connecté, avec filtres de statut/qualité, recherche, correction prioritaire, détail, preuves et export.
- **Terminée** : oui pour le périmètre actuellement livré ; les évolutions non implémentées restent dans la liste PLAN.
- **Rapport mono-action** : les CTA `Générer le PDF` et `Exporter les données` ne sont rendus que pour une action `action` admissible (`approved`, publiée, `post_action_complete`). L'export IA ouvre un popover de confirmation avant d'envoyer l'identifiant comme intention à `POST /api/reports/ai-export` ; le serveur résout à nouveau l'action et ses droits et renvoie une projection allowlistée sans historique ni quota PDF.
- **Formats de rapport distincts** : `Générer le PDF` ouvre le parcours de génération natif ; `Exporter les données` télécharge un fichier Markdown de préparation IA après confirmation, sans appel de modèle. Les exports JSON/CSV du rapport historique restent des lectures du snapshot et ne sont pas remplacés. Voir le [contrat Markdown IA](../../../../features/reports/ai-markdown-export.md).
- **Branding vérifié** : le détail d'une action affiche logo, nom et site d'un organisateur seulement si son branding est actif et validé par un admin CleanMyMap et si la relation canonique d'organisateur ou de coorganisation est admissible. Une référence d'annuaire libre seule ne produit aucun badge ni logo.
- **Données et états** : RSVP/inscription, présence, mission prévue, mission attestée et contribution post-action restent des concepts distincts. Une donnée de mesure absente reste non renseignée ; elle n'est pas convertie en zéro pour le rapport. Le détail d'une action terminée peut relire les décisions de `action_role_attestations` pour le compte autorisé ; cette preuve historique ne donne aucune permission et n'attribue pas d'XP immédiat. Seule la réconciliation peut enregistrer un bonus de sous-progression lorsqu'un palier de spécialisation est effectivement franchi.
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

## Preuves terrain

La supervision de l'historique peut afficher les preuves photo associées à un
signalement `spot` ou `clean_place`. Les enregistrements `action` ne sont pas
concernés par ce bloc.

- Aucun média n'est chargé avec la liste ni lors d'un simple changement de
  sélection.
- Le chargement démarre uniquement après l'action explicite « Voir les preuves
  photo » et appelle `GET /api/signalements/{signalementId}/media`.
- Le résultat est conservé dans l'instance du panneau après une réponse vide
  ou réussie ; une erreur propose un retry explicite et un refus d'accès est
  distingué comme preuve non publique.
- Les règles d'accès restent celles du service média : auteur/admin pour un
  signalement `new`, lecture publique signée pour `validated`/`cleaned`.
- Les URLs signées sont éphémères et ne sont jamais persistées côté client.

Les actions terminées disposent d'une consultation séparée des photos de bilan :

- le panneau reste fermé tant que le compte n'a pas demandé la lecture ;
- `GET /api/actions/{actionId}/media` exige l'authentification et la capacité canonique de gestion de l'action, notamment la relation `action_organizers` ;
- seules les lignes `ready` sont relues, avec des URLs signées temporaires ; une action publiée n'est pas pour autant lisible publiquement ;
- les photos historiques décrites seulement par leurs métadonnées restent affichées comme telles et ne sont pas transformées en preuves persistantes.


## États à documenter

- **loading** : fond `slate`, skeletons sobres, loader discret, même largeur et mêmes espacements que les autres états.
- **empty state** : fond `slate` doux, ton encourageant, CTA utile unique.
- **access refused** : `slate` avec léger `red` / `orange`, ton neutre et professionnel, pas de dramatisation.
- **Architecture commune** : `SystemStateLayout`, `SystemStateIcon`, `SystemStateTitle`, `SystemStateDescription`, `SystemStateAction`, `SystemStateMeta`.
- **Variantes** : `variant="loading"`, `variant="empty"`, `variant="forbidden"`.
- **Règle** : aucune route de ce type ne doit avoir un état vide sans CTA utile.



## Références historiques

- Référence legacy non versionnée dans le dépôt actuel ; consulter les documents canoniques de cette page et ne pas recréer l'ancien chemin.

## Notes d'audit

- Cette fiche est la source de vérité canonique pour la page.
- Les dossiers legacy de `documentation/pages_site/` restent lisibles pour transition, mais ils ne sont plus la référence principale.

## Accès contextuel

Un CTA « Consulter les rapports » ouvre /reports.
