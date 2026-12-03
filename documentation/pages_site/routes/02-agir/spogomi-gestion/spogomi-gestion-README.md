# Gestion SPOGOMI

```capture-plan
{"businessRequirements":["organizerMandate"],"businessAuthorization":"verified organizer mandate scoped to the selected event","views":[{"id":"organizer-workspace","kind":"authorized-workflow","sessionProfile":"benevole","expectedAccess":"authorized role","dom":{"selector":"main","text":"SPOGOMI"}}]}
```

## Fiche canonique

- **Route canonique** : `/spogomi/[eventSlug]/espace`
- **Alias de compatibilité** : `/spogomi/[eventSlug]/gestion` redirige vers la route canonique
- **Source** : `apps/web/src/app/(app)/spogomi/[eventSlug]/espace/page.tsx`
- **Type fonctionnel** : cockpit privé de préparation
- **Famille / bloc fonctionnel** : Agir
- **Statut** : CURRENT — lot 5, prolongement des services des lots 2 à 4
- **Accès / SEO** : `protected` ; session puis relation événementielle active (organisateur, arbitre, accueil, opérations terrain ou observation) vérifiée côté serveur ; `NOINDEX`, `INTERNAL_ONLY`, `NONE`
- **Entrée** : `/spogomi/mes-evenements` liste les événements réellement accessibles par l'identité courante et renvoie vers la section compatible avec la capacité choisie ; la route canonique revalide ensuite l'autorisation côté serveur
- **Démonstration mixed** : l’édition synthétique Cachan, lorsqu’elle est réellement présente, affiche son marquage non officiel dans le cockpit. Casual et World Cup restent séparées par les onglets et les sections existantes ; les cartes d’état exposent les données persistées et signalent préparation, règlement incomplet, résultats non certifiés ou publication bloquée sans créer de statut métier côté UI.
- **Parcours réutilisés** : consultation/publication de l'événement, visibilité publique des résultats, import CSV/XLSX, formation manuelle ou proposition automatique des équipes, création d'une équipe sans import, ajout/édition de places privées et affectation dans la division active, verrouillage des équipes, édition auditée des pseudonymes publics (`spogomi_teams.public_name`) sans changement d'effectif, configuration complète du règlement de la division active depuis Paramètres (bornes Casual, source/version, catégories, unités, coefficients non présumés officiels, arrondis, éligibilité, départages et correspondances environnementales), génération volontaire puis ouverture directe du lien temporaire de saisie équipe, révocation, revue et certification des versions, publication des classements officiels, éditeur de parcours prévu partagé historique ou distinct par division (dessin cartographique, GPX et image de référence privée), versions et motifs de correction avec contrôle de révision, aperçu et publication explicite du bilan environnemental dans l'action cible, export XLSX authentifié
- **Confidentialité** : roster et opérations restent dans les routes API protégées ; aucun rôle global ni paramètre client ne suffit
- **Refus d'accès** : l'autorisation reste vérifiée avant le chargement des données privées. Un compte authentifié sans capacité événementielle reçoit une réponse HTTP 404 et l'état CleanMyMap « Cette page n'est pas accessible », sans contenu privé transmis au client ; une session absente conserve la redirection Clerk.
- **Export** : `GET /api/spogomi/events/[eventId]/export.xlsx` reste réservé à l'organisateur habilité. Le classeur contient `Synthèse`, `Équipes`, `Catégories` et `Traçabilité`; les valeurs brutes non certifiées sont exclues des données exportées.
- **Limites** : aucune création d'action par équipe, aucun transfert vers `public.forms` ou la gamification, aucune publication automatique de l'action ; les configurations incomplètes et les correspondances indécidées restent explicitement bloquées pour la certification, et une révision concurrente ou une soumission existante refuse la mutation

La route serveur `GET|POST /api/spogomi/events/[eventId]/consolidation` est
réservée à l'organisateur authentifié, limitée en débit et sépare l'aperçu de
la publication. La publication exige le hash de l'aperçu courant. Elle écrit
une projection versionnée dans l'action déjà liée à l'événement ; une
correction remplace la projection courante et conserve la version précédente.

Le panneau des équipes affiche `Équipe <numéro> — <pseudonyme>` et propose
Modifier, Enregistrer et Annuler pour les organisateurs autorisés à tous les
états de l'événement. Le serveur normalise et valide le pseudonyme, contrôle
les collisions dans l'événement et refuse une écriture concurrente fondée sur
une valeur obsolète. Le numéro, l'identifiant, les accès, les participants,
les soumissions et les classements ne sont jamais recréés ou modifiés par ce
parcours ; un refus doit être rechargé depuis l'état canonique courant.

La section « Former les équipes » conserve les places non affectées et les
compteurs par équipe. Une place importée reste identifiée par son `N. Billet` ;
un libellé prénom/nom ou une place créée manuellement est une donnée de roster
privée et non une identité Clerk. Les avertissements d'effectif Casual/World Cup
restent visibles dans le brouillon sans transformer une composition incomplète
en conformité officielle. La création, l'affectation et l'édition des libellés
utilisent les RPC de composition versionnées et auditées, strictement bornées à
la division active ; les projections publiques ne lisent pas ces libellés.

Le contrat métier est [`documentation/features/spogomi.md`](../../../../features/spogomi.md).
