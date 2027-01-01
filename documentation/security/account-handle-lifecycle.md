# Modification du pseudonyme : contrat canonique cible

**État : `PLAN / TARGET`, décision produit validée le 28 novembre 2026.** Contrat cible de modification du handle public, pas une preuve de comportement livré. Owner : identité publique et cycle de vie du profil. Web et Mobile partagent le même contrat serveur. Voir [suppression de compte](./account-erasure.md) et [AuthN/AuthZ données](./authz-authn-donnees.md).

La migration versionnée et ses consommateurs restent soumis à la convergence protégée Supabase; leur présence dans Git ne prouve pas l'activation runtime.

## 1. Identité stable

- profiles.id / identité Clerk est immuable. Le handle est un attribut public modifiable, jamais une clé d'autorisation, de relation, de permission, de calcul scientifique ou de progression.
- Conserver toutes les contributions, rôles, adhésions, droits, XP, badges, historique personnel et statistiques inchangés. Aucune réattribution, duplication de compte ou nouvelle récompense.
- Conserver le format existant : 3 à 30 caractères, lettres minuscules ASCII, chiffres et underscores. Normalisation identique sur les voies d'écriture, unicité garantie en base, protection des noms institutionnels réservés et des usurpations. Ne pas créer de nouveau système d'identité.
- Le choix nom complet/pseudonyme reste distinct du handle ; ne jamais réexposer un nom réel auparavant masqué.

## 2. Règles temporelles

Un changement effectif maximum toutes les 168 heures (7 jours glissants). Premier changement possible sans inventer une date historique. La création initiale du handle ne constitue pas un changement. Une sauvegarde sans modification effective ou une requête refusée ne consomme pas le délai et ne renouvelle pas la transition.

Après changement, afficher pendant trois mois calendaires le pseudonyme immédiatement précédent, sous la forme :

```text
nouveaupseudo [ex ancienpseudo]
```

Conserver uniquement le précédent handle, sa date d'expiration et la date du dernier changement effectif. À chaque nouveau changement autorisé, remplacer le précédent et repartir pour trois mois. Ne pas accumuler une liste de pseudonymes historiques. Un ancien ancien pseudo cesse d'être affiché et recherché immédiatement. L'ancien pseudo affiché reste réservé au même compte pendant la transition, puis peut être libéré ; en cas de remplacement, libérer la réservation devenue inutile. Le titulaire peut reprendre son ancien pseudo si les règles de délai et d'unicité sont satisfaites. Aucun autre utilisateur ne peut le prendre tant que la réservation est active.

Temps serveur UTC, date du dernier changement distincte de updated_at. Les trois mois sont une addition calendaire, avec ajustement au dernier jour du mois si nécessaire, pas 90 jours fixes. La validité est un intervalle semi-ouvert jusqu'à l'échéance : à l'instant exact de l'expiration, le suffixe n'est plus projeté. Ne jamais prolonger via cache ou relecture. Purger la valeur expirée selon le mécanisme de maintenance existant, sans nouvelle conservation injustifiée ni nouveau cron indépendant.

Exemple (dates fictives) :

| Date | Affichage |
|---|---|
| 28/11/2026 | ecoparis |
| 05/12/2026 | greenrunner [ex ecoparis] |
| 12/12/2026 | cleanrunner [ex greenrunner] |
| 12/03/2027 à l'heure d'expiration | cleanrunner |

Le premier suffixe disparaît dès le deuxième changement. En cas de suppression du compte, retirer le suffixe et appliquer uniquement le libellé historique autorisé par le contrat d'effacement. Prévoir une procédure exceptionnelle de retrait d'un ancien pseudonyme pour motif légitime de confidentialité ou sécurité, avec décision habilitée, sans rendre le délai hebdomadaire ordinaire contournable.

## 3. Persistance et sécurité

Étendre PATCH /api/users/profile/handle. La lecture du profil courant, la validation du délai, la disponibilité du handle et des réservations et l'écriture atomique doivent être protégées contre deux demandes simultanées. L'index UNIQUE existant reste en place ; garantir aussi l'exclusion entre handles actifs et réservations, y compris initialisation concurrente. Choisir la plus petite extension du schéma et le owner transactionnel adapté aux contrats existants ; aucune table d'historique exhaustive.

Le 28 novembre 2026, la route mettait à jour uniquement handle et updated_at, tandis que le rôle authenticated pouvait directement INSERT et UPDATE profiles.handle en base. Le délai ne peut donc pas être un contrôle exclusivement Next.js ou UI. Fermer les contournements de changement par Data API, INSERT/UPSERT, suppression/recréation de profil et synchronisation Clerk, en préservant la création légitime. Ne pas ouvrir les métadonnées privées ou affaiblir les RLS. Le serveur déduit le compte de la session et refuse le compte en cours d'effacement.

En mode pseudo, la projection display_name doit rester cohérente avec handle dans la même transition ; en mode nom complet, ne pas écraser le nom choisi. sync-handle.ts, sync-orchestration.ts et sync-persistence.ts ne doivent pas rétablir une valeur lue avant un changement concurrent. Examiner également le changement de mode, les autres writers des profils et les caches.

Retourner des erreurs distinctes pour format, indisponibilité (y compris réservation), délai, compte supprimé/en cours d'effacement et indisponibilité technique. Renvoyer les dates canoniques de prochaine modification et d'expiration de transition. Les clients n'imposent pas leur horloge et ne déduisent pas l'état depuis une réponse tardive d'un autre compte.

## 4. Projections dynamiques

Toutes les surfaces autorisées qui affichent une identité active utilisent le nouveau pseudonyme, y compris les contributions antérieures. Le suffixe est une propriété de présentation distincte, jamais incorporée dans handle, display_name, URL, clé métier, mention technique ou contenu de message. Ne pas réécrire massivement les contributions ni leurs snapshots de preuve.

Consommateurs : profil et navigation, messagerie et messages privés, actions et organisateurs, participants, organisations et équipes, SPOGOMI, retours et suggestions, classements/badges/légendes, recherche et notifications dynamiques. Respecter chaque scope public/privé et opt-in. Afficher le suffixe uniquement sur les surfaces où le handle est légitimement exposé ; ne pas utiliser la transition pour lever une préférence de confidentialité. L'ancien handle valide est recherchable uniquement dans les mêmes scopes que le handle actuel, et retourne le profil actuel, pas un second résultat. Après expiration ou remplacement il ne permet plus de retrouver l'ancien titulaire. Aucun historique public complet ni lien vers un ancien nom réel.

Les documents et rapports d'impact déjà générés restent inchangés (instantanés datés) ; les nouvelles générations utilisent l'identité actuelle. Les pièces de preuve, contacts archivés et journaux nécessaires restent privés et soumis à leurs durées/justifications ; ne pas y propager artificiellement le suffixe. La suppression de compte suit le contrat d'effacement, y compris pour tous les rapports générés.

Actualiser les données et caches autorisés immédiatement après la mutation, sans rechargement intégral inutile ; garantir le retrait du suffixe à échéance y compris sur une session longue et sans nouvelle requête globale périodique. Les caches privés restent isolés par compte. Ne pas rendre les colonnes privées publiques par commodité.

## 5. Interface

Étendre /reglages via AccountSettingsEditor et AccountSettingsView, et converger les autres points d'entrée. Afficher le handle actuel, le champ normalisé, l'aperçu du futur handle et de son suffixe, la date exacte de disparition de la mention et la prochaine date de modification autorisée. En cas de délai actif, indiquer clairement la date et désactiver la modification effective.

Confirmation simple avant enregistrement : le nouveau pseudo apparaît sur les contributions anciennes et futures ; l'ancien pseudo reste visible trois mois ; chaque changement remplace l'ancien affiché ; droits et données restent inchangés. Annulation sans mutation ; conflit et indisponibilité explicites. FR/EN, accessibilité clavier/focus, responsive et trois modes d'affichage. Ne pas exiger de changement de mot de passe ; réauthentification non requise par défaut pour cette mutation non destructive. Respecter le contrat d'authentification existant.

## 6. Séquencement et preuves

- **HANDLE-BASE — owner transactionnel et écriture sûre**
  1. Observer `public.profiles`, ses grants/colonnes, ses policies et le
     trigger `prevent_frozen_profile_write`, ainsi que la signature et les
     droits de `request_account_erasure`. Le verrou de transition doit rester
     `account-erasure:<Clerk id>` et lire `account_erasure_requests`; ne pas
     ajouter un second drapeau d'effacement.
  2. Ajouter à `profiles` seulement `handle_changed_at`, `previous_handle` et
     `previous_handle_expires_at`. Garder l'index UNIQUE du handle courant,
     borner les nouveaux handles à 3–30 caractères et garder les données
     précédentes privées. L'initialisation reste possible sans démarrer le
     délai.
  3. Faire de la transaction PostgreSQL appelée par PATCH l'unique mutation
     d'un handle existant. Elle authentifie l'appelant service, verrouille le
     profil puis le même verrou advisory d'effacement que le trigger, sérialise
     les handles demandés dans un ordre stable, vérifie les handles actifs et
     les réservations encore valides, puis met à jour handle, précédent,
     échéance et display_name pseudo atomiquement.
  4. Le no-op retourne l'état canonique avant le contrôle du délai et n'écrit
     aucune date. Un changement effectif accepte exactement `handle_changed_at
     + 168 hours`; l'expiration ajoute trois mois calendaires en UTC, en
     ajustant les fins de mois. Le remplacement libère l'ancien précédent et
     renouvelle uniquement le précédent immédiat.
  5. Retirer `INSERT(handle)` et `UPDATE(handle)` à `authenticated`. Garder la
     synchronisation Clerk pour les profils nouveaux; sur conflit, omettre le
     handle chargé d'un profil existant et faire protéger aussi les anciens
     upserts par le trigger. Les autres champs de synchronisation continuent
     sans rétablir le pseudo lu avant une mutation concurrente. Retirer aussi
     le DELETE de profil aux rôles authentifiés. Seul le service peut supprimer
     le profil pendant l'état `verifying` de l'effacement, sous le même verrou
     `account-erasure:<Clerk id>`.
  6. Faire correspondre les erreurs DB à des codes HTTP distincts pour le
     format/réservation, le délai et l'effacement. La route utilise l'ID Clerk
     courant, appelle l'RPC server-only et renvoie les dates DB, jamais une
     estimation de l'horloge client.
  7. Protéger ces choix avec Vitest route/synchronisation, pgTAP transactionnel
     et un test PostgreSQL deux sessions. Le test de course utilise l'RPC et
     vérifie un seul gagnant, l'identité des deux profils et l'absence de
     perte d'état. Ne pas exécuter ce test de concurrence en Production.
- **HANDLE-PROJECTION — owner de lecture dynamique**, après HANDLE-BASE.
  Rechercher et converger les lecteurs par ID Clerk, pas les textes historiques.
  Lire `previous_handle` uniquement dans les projections serveur déjà autorisées;
  la vue `public_profiles` ne projette que l'alias encore actif et laisse les
  colonnes brutes privées. Le job quotidien commun purge les valeurs expirées
  par lots bornés, après un aperçu et une revalidation explicite des IDs;
  rendre le suffixe comme champ de présentation séparé, jamais dans `handle`,
  `display_name`, URL, clé métier, mention stockée ou snapshot. La recherche
  ajoute une correspondance bornée par `previous_handle_expires_at > now()` au
  scope existant puis déduplique sur l'ID stable. Les lectures pseudo restent
  pseudonymes; les lectures `full_name` gardent leur règle actuelle. Les caches
  expirent au plus tard à la date DB et la réponse après mutation invalide les
  seuls tags concernés. Les rapports déjà produits restent immuables.
- **HANDLE-UI — parcours utilisateur**, après l'API et le contrat de projection.
  L'éditeur affiche les dates renvoyées par le serveur, désactive uniquement
  une mutation effective avant `next_change_at`, distingue les erreurs métier,
  confirme le remplacement du précédent et conserve les trois modes
  d'affichage. Tester clavier/focus et FR/EN dans les composants; toute
  réception authentifiée E2E reste un lot séparé et soumis à sa politique.

### Déblocage et limites d'environnement

- L'inspecteur CLI est le premier outil read-only. Si le CLI n'est pas
  authentifié, identifier le projet par le `project-ref` du checkout Web,
  appeler `get_project`, puis inspecter les seules colonnes, grants, policies,
  fonctions et migrations nécessaires via MCP Supabase read-only. Ne jamais
  utiliser un projet choisi par son nom approximatif ni déduire le schéma
  distant des seules migrations locales.
- Si CLI et MCP sont indisponibles, continuer les travaux applicatifs et les
  preuves locales qui ne dépendent pas du catalogue; publier le lot Git
  conforme et qualifier la convergence distante `BLOCKED`. Ne pas appeler une
  RPC non observée comme si elle existait, inventer des colonnes, contourner
  les privilèges ou lancer une DDL manuelle.
- Avant toute convergence, préflight de toute la file publiée, sauvegarde selon
  le risque, preuve PostgreSQL ciblée, puis postflight `ALIGNED`, historique de
  migrations et Advisors. Une migration antérieure étrangère qui bloque la
  file reste chez son owner : diagnostiquer et réparer par migration forward
  selon son contrat, sans réordonner, supprimer, réparer l'historique ou
  contourner le workflow. Un blocage de DB n'empêche pas la publication Git du
  lot conforme; il empêche seulement de déclarer la migration appliquée.
- Ne pas lancer Supabase local/Docker, FULL, campagnes E2E, migration manuelle,
  déploiement ou campagne globale pour obtenir une preuve. Les contrôles ciblés
  Web, les tests pgTAP de lane éphémère et la convergence protégée restent
  séparés et portent chacun leur statut observé.

Tests : deux utilisateurs convoitant le même handle, réservation concurrente, première modification, no-op, requête refusée, double appel, seuil exact 168 heures, trois mois calendaires (fin de mois et année bissextile), changement successif, retour à son propre handle, expiration exacte, tentative directe SQL/Data API, synchronisation tardive, changement de mode, ancien pseudo en recherche, cache expiré, sessions distinctes, confidentialité, compte effacé, invariants XP/droits/contributions, rapports historiques inchangés. Exécuter preuves PostgreSQL, comportementales et navigateur avec couverture pertinente Web/Mobile. Mettre à jour les fiches CURRENT et la politique de confidentialité à mesure de la réception, sans présenter ce PLAN comme livré.

STOP CONDITION : règle hebdomadaire non contournable, réservation atomique, seul l'ancien immédiat visible trois mois, expiration effective, projection cohérente, aucune modification des relations ou droits, preuves et publication vérifiées.

## 7. Owners existants

Owners à maintenir ensemble : `apps/web/src/app/api/users/profile/handle/route.ts`,
`apps/web/src/app/api/users/profile/display-name-mode/route.ts`,
`apps/web/src/lib/auth/sync-handle.ts`, `sync-orchestration.ts`,
`sync-persistence.ts`, `apps/web/src/lib/account-erasure/server.ts`,
`apps/web/src/lib/authz-identity-names.ts`, les lecteurs identifiés dans Chat,
Actions, gamification et les consommateurs Web/Mobile, plus les migrations et
preuves sous `apps/web/supabase/`. Le catalogue distant est une observation
distincte de Git; une migration publiée ne devient `OBSERVED_REMOTE` qu'après
le postflight protégé.
