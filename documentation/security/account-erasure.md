# Suppression de compte : contrat canonique cible

**État : `MIXTE`.** `CURRENT` : demande serveur durable unique par compte, transitions contrôlées, gel des écritures de profil et raccordement à la synchronisation Clerk. `PLAN / TARGET` : inventaire exhaustif, traitements de domaine, révocation des accès tiers, purge des rapports/objets, vérification, restauration et suppression réelle de Clerk. La décision produit date du 28 novembre 2026. Ce socle ne prouve ni l'effacement automatique complet ni la conformité opérationnelle. Owner : cycle de vie de l'identité, AuthN/AuthZ et données personnelles. Web et Mobile utilisent un seul owner serveur. Le contrat runtime général reste [authz-authn-donnees.md](./authz-authn-donnees.md) et la [gouvernance des données](../architecture/data-governance.md).

## 1. Invariants

- L'effacement du compte n'est ni une simple désactivation ni une suppression en cascade du profil. L'identité Clerk, les accès et les données personnelles supprimables disparaissent ; les faits collectifs et les échanges admissibles sont préservés.
- Aucune nouvelle permission, participation, présence, mesure, attribution individuelle, XP ou récompense ne résulte d'un effacement. Les contributions scientifiques restent historisées avec leurs versions et leurs valeurs connues ou inconnues.
- La conservation d'une donnée identifiable exige une finalité, une base juridique, une durée et un accès justifiés. Un pseudonyme, un identifiant opaque ou un hash peuvent encore être des données personnelles. Les textes libres et médias sont inclus dans l'examen de réidentification.
- Les demandes légitimes d'effacement et les exceptions sont instruites conformément aux articles 12, 17 et 19 du RGPD. Réponse sans retard injustifié et au plus tard un mois après réception, prolongation de deux mois seulement si nécessaire et information motivée dans le premier mois. Ne pas promettre un effacement fournisseur ou une anonymisation non vérifiés.
- Aucun compte réel ne sert de fixture destructive. L'activation de la suppression réelle exige la réception de tous les traitements et des preuves de bout en bout.

## 2. Décision par famille de données

| Famille | Traitement cible |
|---|---|
| Clerk, profil, nom, email, avatar, méthodes de connexion, résidence, travail, préférences, sessions | Révoquer les accès, effacer les données supprimables, supprimer Clerk après traitement des dépendances |
| Rôles, mandats, permissions, parrainage, consentements, inscriptions et demandes futures | Révoquer ou annuler ; traiter les dépendances et responsabilités avant effacement |
| Notifications, newsletter, abonnements, quotas, historique individuel, quiz/SRS, progression, XP, badges et classements | Effacer les données personnelles, retirer les projections et arrêter les envois ; exceptions d'audit minimales justifiées |
| Mon empreinte IA, lieux visités, traces GPS personnelles, brouillons privés | Effacer les données et objets associés |
| Messages des canaux de discussion | Conserver le contenu admissible, ordre, dates, contexte, réponses et fil ; dissocier l'identité et supprimer ou occulter les éléments personnels non justifiés |
| Messages privés et pièces jointes | Examiner les droits des destinataires et la nécessité de conservation ; conserver les échanges admissibles sans ouvrir de nouveau canal ni divulguer de données |
| Retours utilisateurs, bugs, suggestions, prises de contact | Conserver les contenus utiles, références, dates, statuts et décisions ; supprimer les coordonnées et identifiants non nécessaires, examiner captures, pièces jointes et texte libre |
| Actions terminées et mesures collectives | Conserver les faits admissibles si anonymisation effective possible ; préserver mesures, effectifs physiques, durée, versions statistiques et méthodes |
| Actions futures, événements, équipes et organisations | Annuler les inscriptions du compte, retirer les rôles ; transfert autorisé ou suspension/annulation en l'absence de responsable |
| Rapports d'impact générés par le compte | Effacer intégralement, toutes portées et tous thèmes, y compris publications, PDF, instantanés et partages |
| Données comptables, obligations légales, litiges et audit nécessaire | Conservation minimale, accès restreint, durée et justification explicites ; pas de conservation générale par commodité |
| Fournisseurs, caches, objets et sauvegardes | Purge ou traitement documenté selon capacité, finalité et rétention ; vérifier les restaurations |

La matrice d'exécution doit recenser toutes les relations réelles, clés d'identité, FK, JSON, textes, vues, caches, jobs, fournisseurs et fichiers. Catégories : DELETE, ANONYMIZE, RETAIN_JUSTIFIED, NOT_APPLICABLE. Une relation non classée ou une obligation non résolue interdit de déclarer l'effacement complet. La matrice peut être générée ou contrôlée contre le schéma ; ne pas figer ici un compteur de tables.

### Matrice initiale des familles connues

Cette matrice fixe la destination de traitement; elle ne signifie pas que le
handler existe ni que la preuve d'effacement est acquise. `ERASURE-BASE` ne
traite aucune famille destructive. Les relations indirectes, références
partagées et objets manquants restent à inventorier dans les lots de domaine.

| Famille / owner observé | Classification cible | État d'intégration |
|---|---|---|
| `account_erasure_requests` (nouvel owner serveur) | `RETAIN_JUSTIFIED` — état minimal et borné de demande/gel; aucune donnée de domaine | `CURRENT` — accès service-role, une demande non terminale par compte |
| `app_notifications`, `notification_preferences`, `notification_information_mutes`, `quiz_srs`, `quiz_type_progress`, `progression_profiles`, `progression_events` (clé `user_id` = Clerk) | `DELETE` — données/projections individuelles; aucune attribution ni récompense n'est créée pendant le traitement | `CURRENT / ERASURE-PRIVATE` — handler serveur agrégé et borné à 100 lignes par table et passage; suppression synthétique seulement tant que le verrou global est actif |
| `personal_ai_monthly_budgets`, `personal_ai_scientific_revisions`, `personal_ai_link_requests`, `personal_ai_action_links` (clé `owner_clerk_id` = Clerk) | `DELETE` — paramètres, révisions et liens/projections personnels; le fait d'action lui-même n'est pas supprimé | `CURRENT / ERASURE-PRIVATE` — suppression limitée aux lignes qui portent le propriétaire Clerk cible |
| `newsletter_subscriptions` (email, sans clé Clerk), déclarations IA et liens organisationnels | `RETAIN_JUSTIFIED` provisoire — l'identité newsletter et les références partagées des déclarations ne sont pas prouvées comme exclusivement personnelles | `PLAN / TARGET` — rapprochement propriétaire, révocation collective et durée requis; aucun email n'est utilisé comme clé de purge |
| `avatars` (chemin `profiles/<Clerk id>/...`) | `RETAIN_JUSTIFIED` provisoire — le chemin suggère un propriétaire, mais la suppression du profil est exclue et aucune référence partagée n'est revalidée ici | `PLAN / TARGET` — aucun appel Storage dans ce handler |
| GPS, missions et lieux visités à clé UUID/profil | `RETAIN_JUSTIFIED` provisoire — les missions et faits de terrain peuvent être collectifs et la correspondance Clerk/UUID n'est pas établie | `PLAN / TARGET` — isolation et partage à démontrer |
| `profiles` et avatar du compte (`avatars`) | `DELETE` | `PLAN / TARGET` — le gel empêche les écritures; aucune suppression |
| `contact_requests` de type `erasure` | `ANONYMIZE` après reprise du dossier et retrait des coordonnées/identifiants non nécessaires | `PLAN / TARGET` — la notification reste distincte de l'état métier |
| `reports`, `report_generations`, `report_generation_pdf_artifacts`, `report_generation_pdf_shares`, `report_generation_publications`, bucket `reports` | `DELETE` pour toutes les portées et variantes appartenant au compte | `PLAN / TARGET` — révocation, FK, Storage et vérification non raccordés |
| `community_bug_reports` et contenus de contact | `ANONYMIZE` après examen des textes, pièces jointes et références de traitement | `PLAN / TARGET` — aucun handler |
| `app_messages` et `chat-attachments` | `ANONYMIZE` l'identité; `RETAIN_JUSTIFIED` seulement pour l'échange admissible, après contrôle de confidentialité et des droits des destinataires | `PLAN / TARGET` — candidate SQL : dissocier l'expéditeur supprimé, conserver les messages admissibles et regrouper le DM sous une clé de fil opaque avec un libellé figé; les pièces jointes restent à traiter. Migration non appliquée au projet lié. |
| `signalement-evidence` | `DELETE` si l'objet est propre au compte; `RETAIN_JUSTIFIED` uniquement si une base et une référence partagée sont prouvées | `PLAN / TARGET` — ownership et références à inventorier |
| `action-photos` et autres médias d'actions | `ANONYMIZE` l'attribution personnelle; `RETAIN_JUSTIFIED` les preuves collectives admissibles sans identité indirecte | `PLAN / TARGET` — partage/réidentification non vérifiés |
| Actions terminées, mesures, résultats collectifs et récompenses | `RETAIN_JUSTIFIED` les faits collectifs; `DELETE` les relations, droits et projections individuelles | `PLAN / TARGET` — aucun traitement de domaine |
| Inscriptions, événements, équipes, organisations, mandats et actions futures | `DELETE` ou transfert/suspension selon l'owner autorisé; jamais d'attribution automatique | `PLAN / TARGET` — dernier responsable et dépendances à traiter |
| Sessions, fournisseurs, caches, jobs et sauvegardes | `DELETE` ou `RETAIN_JUSTIFIED` selon la rétention et la preuve de non-réapparition | `PLAN / TARGET` — pas de convergence fournisseur/restauration |

La liste ci-dessus couvre les familles déjà nommées par ce contrat; elle ne
remplace pas encore le rapprochement exhaustif au catalogue distant, aux
références JSON/texte, aux jobs et à chaque clé d'identité. Tant que ce
rapprochement n'est pas publié, la matrice globale reste incomplète.

## 3. Contributions conservées et auteur supprimé

Dans un canal de discussion, les messages d'une personne supprimée restent lisibles et les autres membres conservent leurs échanges. Les retours, suggestions, signalements et prises de contact restent exploitables avec leur historique de traitement. L'affichage retenu, si le maintien de l'ancien pseudonyme est légitimement justifié, est :

```text
ancienpseudo [Utilisateur supprimé le JJ/MM/AAAA]
```

Sinon utiliser `Utilisateur supprimé le JJ/MM/AAAA` sans pseudonyme. La date correspond à la suppression effective ; si la date est inconnue, omettre la date sans l'inventer. Le suffixe de transition du [changement de pseudonyme](./account-handle-lifecycle.md) disparaît. Ne pas exposer un nom réel auparavant masqué. Pas d'avatar, lien de profil, possibilité de message ou mention active, identifiant Clerk public, droit ou compte authentifiable fictif. Distinguer la représentation historique minimale du profil actif. Le libellé ne doit pas être une nouvelle clé d'authentification. Le formatage déterministe conserve `ancienpseudo [Utilisateur supprimé le JJ/MM/AAAA]` uniquement si `preserveHandle` est vrai et qu'un pseudonyme nettoyé de tout suffixe transitoire est fourni ; sinon il utilise `Utilisateur supprimé le JJ/MM/AAAA`, sans date si inconnue.

Le schéma observé le 31 décembre 2026 conserve actuellement une FK `app_messages.sender_id` vers `profiles.id` avec ON DELETE CASCADE et `sender_id NOT NULL`; la FK `recipient_id` applique ON DELETE SET NULL. La migration candidate `20261231000009_anonymize_dm_senders.sql` vise à rendre l'expéditeur nullable sous contrainte d'un horodatage d'effacement, à conserver les messages admissibles et à donner au fil privé une clé opaque avec libellé figé. La RPC reste `SECURITY INVOKER`, et la lecture du fil doit rester limitée aux participants. Cette migration n'est pas appliquée au projet lié; le comportement cible n'est donc pas présenté comme disponible. Les pièces jointes restent à traiter. Avant de supprimer les profils, adapter les dépendances et projections de manière à préserver les échanges et leur confidentialité. Une conversation privée ne doit jamais devenir publique parce que son destinataire est effacé. Les FK des missions et les références aux retours utilisateurs imposent également un traitement explicite. Les champs d'identité de `community_bug_reports` et `contact_requests` ne doivent pas obliger à garder un email ou un compte fictif. Préserver les statuts et décisions utiles ; prévoir un traitement ciblé des contenus identifiants. Aucun simple remplacement global de chaînes de caractères. Règle de décision `CURRENT` : retirer les coordonnées et identifiants directs du déclarant (`STRIP_DIRECT_PII`), puis soumettre tout texte libre non vide et tout média joint à une revue manuelle (`REQUIRES_MANUAL_REVIEW`). Cette règle garde les statuts et décisions utiles ; aucun remplacement global de chaînes n'est appliqué.

## 4. Rapports d'impact

Le module serveur `report-account-erasure.ts` implémente localement `dryRun`, `execute` par lots (1–100) et `verify` pour `reports.owner_clerk_id` et `report_generations.created_by_clerk_id`. Il révoque d'abord les publications et partages, annule les artifacts `rendering`, supprime les objets via l'API Storage officielle et vérifie leur inaccessibilité, puis supprime les publications, partages, artifacts, générations et rapports dans cet ordre. Une erreur Storage conserve les métadonnées et renvoie un résultat non terminé reprenable. Un chemin encore référencé par un autre owner est conservé. La migration `20261230000005_report_erasure_delete_grant.sql` accorde `DELETE` sur `public.report_generations` au seul `service_role`; `anon` et `authenticated` n'ont pas ce privilège. L'orchestration destructive globale reste désactivée, et `executeReportAccountErasure` appelle ce verrou avant toute lecture ou mutation. Seuls les tests unitaires peuvent injecter un dépôt synthétique et le garde de test explicite; ce seam n'est pas exposé par une route HTTP.

Cette implémentation ne raccorde pas l'orchestration destructive globale. Les tests locaux n'établissent pas encore la sémantique du handler contre PostgreSQL isolé. Préserver les actions sources et les rapports indépendamment générés par des tiers. Ne jamais prétendre effacer une copie déjà téléchargée par un tiers ; informer les destinataires lorsque requis. Une conservation légale exceptionnelle est isolée et motivée, non une bibliothèque accessible.

## 5. Ressources partagées

Préserver les quantités de déchets, mégots, effectifs réellement présents, dates, durée, contexte mesuré, provenance et versions scientifiques. Effacer les relations nominatives et droits du compte ainsi que ses attributions personnelles. Examiner notes, descriptions, géométries et médias pour les risques de réidentification. Si nécessaire, retirer la projection publique ; ne pas déclarer une anonymisation en présence d'une identité indirecte.

Règle de décision `CURRENT` : quand le compte cible est le dernier responsable actif d'une action future, d'une organisation ou d'un événement SPOGOMI, suspendre la ressource en attente d'un transfert explicitement autorisé (`SUSPEND_PENDING_HANDOVER`). Ne réattribuer à personne automatiquement. Si un autre responsable actif subsiste, retirer uniquement l'adhésion du compte cible (`REMOVE_MEMBERSHIP_ONLY`). Ces décisions pures ne mutent aucune base et ne raccordent pas l'orchestration destructive ; `assertDestructiveExecutionDisabled()` reste actif. Préserver les résultats sportifs officiels et les preuves légalement nécessaires sans maintenir les accès de l'ancien compte. Traiter les synchronisations externes et tâches différées pour empêcher toute recréation de l'identité.

## 6. Parcours utilisateur

Point canonique Web : /reglages (AccountSettingsEditor et AccountSettingsView). Le profil, les menus de compte, AccountSettingsSection et les options de sécurité pertinentes y conduisent. Mobile utilise le même contrat serveur. /contact reste accessible aux personnes sans compte ou sans accès ; la vérification d'identité précède toute action destructive.

Trois surfaces distinctes :
1. Bouton initial « Supprimer mon compte », sans mutation.
2. Dialogue informatif : données supprimées, conservées/anonymisées, tous les rapports générés supprimés, conséquences pour les responsabilités collectives, exceptions justifiées et possibilité d'obtenir une copie des données. Boutons Annuler et Continuer, aucun effet destructif.
3. Seconde confirmation sur une surface distincte : saisir la phrase « SUPPRIMER MON COMPTE » (équivalent localisé en EN), réauthentification récente et bouton final destructif à un emplacement différent des boutons précédents. Aucun autofocus destructif, propagation de clic, double clic, touche Entrée involontaire ou rejeu ne franchit plusieurs étapes. Retour et annulation possibles avant engagement.

`CURRENT` dans le code livré : Web et Mobile utilisent les routes serveur communes `prepare`, `confirm` et `cancel`. La migration `20261231000005_account_erasure_confirmation_challenges.sql` est enregistrée comme appliquée sur la base distante vérifiée et crée leur stockage/RPC. Cette convergence ne lève pas le verrou destructif global : `assertDestructiveExecutionDisabled()` reste actif et les routes n'exécutent aucune purge. La confirmation est un jeton aléatoire dont seul le digest SHA-256 est stocké, lié à l'identité, à la session et à l'opération, valable dix minutes, consommé atomiquement et protégé contre rejeu. La confirmation finale exige la phrase exacte FR/EN, une adresse de suivi vérifiée et une réauthentification Clerk stricte récente. Le bouton initial ne mute rien ; les deux surfaces suivantes séparent l'information et la confirmation. Le bouton final n'a pas d'autofocus, Entrée ne soumet pas, et les doubles appels sont verrouillés côté client et idempotents côté serveur. Les trois surfaces offrent FR/EN et des libellés accessibles.

La demande crée seulement un état durable `requested` (ou réutilise la demande active), gèle les écritures concernées et déclenche une notification de suivi. `queued`, `sent` ou `failed` ne signifient jamais qu'un effacement a eu lieu. L'écran indique explicitement que la suppression n'est pas effectuée. L'annulation est possible tant que la demande est encore `requested`; une demande préparée non consommée expire après dix minutes. `/contact` reste disponible sans session. Le verrou `assertDestructiveExecutionDisabled()` reste actif et aucun handler de purge n'est appelé par ces routes.

Le composant Clerk de suppression libre-service doit rester désactivé dans la configuration du fournisseur afin qu'aucun chemin natif ne contourne ce traitement. Cette configuration distante n'a pas été vérifiée ni modifiée dans ce lot ; elle doit être contrôlée avant de considérer le parcours entièrement convergent. Respecter [UI_COPY_CONCISION](../design-system/UI_COPY_CONCISION.md) sans omettre les conséquences essentielles.

## 7. Orchestration, sécurité et restauration

Les routes partagées Web/Mobile créent ou réutilisent un état durable côté
serveur après confirmation. Le store `contact_requests` ne sert qu'à la notification; ses états
`queued`/`sent`/`failed` ne prouvent pas un effacement. La table métier porte
`requested`, `frozen`, `inventoried`, `processing`, `awaiting_exception`,
`retrying`, `verifying`, `closed` ou `cancelled`; une demande est gelée dès sa
création. Une contrainte partielle et un verrou transactionnel par compte
sérialisent les demandes; les transitions valident l'état attendu. Les rôles
navigateur ne lisent ni ne mutent cette table. Le sync Clerk et les écritures
de `profiles` échouent fermé pendant tout état non terminal.

Les interfaces `dryRun`, `execute` et `verify` des handlers idempotents sont
définies. Le handler `private-clerk-owned-data` inventorie et vérifie les onze
relations directement à clé Clerk ci-dessus et supprime au plus 100 lignes par relation et
passage. Les reprises sont idempotentes; le dry-run ne renvoie que des nombres
agrégés. `verify` reste volontairement à `complete: false` tant que les autres
familles personnelles ne sont pas traitées. Ce handler n'est pas encore raccordé à l'orchestration et son chemin
de production appelle le verrou global, qui reste explicitement actif. Les
tests injectent uniquement un dépôt synthétique. Le garde réutilisable protège le profil et la
synchronisation; il ne constitue pas encore un intercepteur universel de tous
les handlers de domaine, jobs ou fournisseurs. Ces intégrations restent
obligatoires avant de déclarer le gel global complet.

Dès engagement effectif, bloquer écritures, permissions et synchronisations du compte sur Web, Mobile, Data API et jobs, révoquer les sessions et empêcher les anciennes sessions ou requêtes tardives de recréer un profil. La suppression Clerk est une étape de clôture, pas le déclencheur unique. Traiter aussi les suppressions externes à l'application et les comptes critiques, sans rendre l'effacement impossible. Une nouvelle inscription avec la même adresse ne doit pas récupérer les anciennes données, droits ou récompenses.

Traiter les buckets avatars, reports, signalement-evidence, chat-attachments et action-photos, en revalidant les références partagées. Ne pas supprimer directement storage.objects. Le handler privé actuel ne supprime aucun objet Storage; les avatars restent non résolus. Réutiliser le [dispositif de sauvegarde chiffrée](../operations/supabase-backup-restore.md) : contrôler les rétentions, préserver les archives immuables selon leur échéance, empêcher la réapparition des données effacées lors d'une restauration avant remise en service. La preuve minimale d'effacement ou le mécanisme de non-réapparition reste protégé, borné en durée et non public.

Recenser les fournisseurs effectivement utilisés (Clerk, Supabase, PostHog, Vercel, Sentry, Resend, Stripe, etc.). Distinguer suppression démontrée, traitement manuel requis et exception légale. Ne pas ajouter de cron parallèle au registre de maintenance existant. RLS/grants et RPC doivent empêcher la suppression d'un autre compte ou le contournement par le navigateur. Le dry-run et les logs ne contiennent pas de données personnelles inutiles.

### Registre fournisseur vérifié dans le dépôt

| Fournisseur | Preuve dans le dépôt | Action d'effacement | État / preuve attendue |
|---|---|---|---|
| Clerk | SDK `@clerk/nextjs`; identité et sessions utilisées par Web | Révocation des sessions, puis suppression du compte en dernier | Automatisation possible par owner serveur; aucun adaptateur d'effacement n'est raccordé. Preuve future : résultat et relecture de l'absence par identifiant de compte, sans journaliser l'identifiant. |
| Supabase | SDK serveur/client, PostgreSQL, Auth et Storage | Handlers par domaine et API Storage officielle | Automatisation partielle : `ERASURE-PRIVATE` et `ERASURE-REPORTS` ont des seams synthétiques; le registre complet manque. Preuve future : vérifications de chaque handler et de l'inaccessibilité Storage. |
| PostHog | `posthog-js` et `posthog-node` déclarés; provider client conditionné au consentement | Révocation du consentement et suppression de données/personne chez le fournisseur si applicable | Aucun adaptateur d'effacement vérifié. Confirmer l'identifiant effectivement envoyé, le mécanisme de suppression et le reçu fournisseur; sinon traitement manuel suivi. |
| Vercel | Analytics et Speed Insights déclarés | Pas de profil applicatif démontré; vérifier logs/diagnostics et leur durée | Aucune suppression par compte démontrée. Preuve attendue : périmètre de télémétrie et politique de conservation applicables. |
| Sentry | SDK `@sentry/nextjs`; capture d'erreurs côté serveur | Éviter les identifiants dans événements; demander suppression fournisseur si un événement les contient | Aucun flux de suppression par compte démontré. Preuve attendue : vérification des champs `user`/extra et ticket ou confirmation de suppression si nécessaire. |
| Resend | SDK `resend`; envoi de courriels applicatifs | Supprimer les coordonnées et contenus applicatifs; traiter les journaux/copies du fournisseur selon le contrat | Aucun adaptateur d'effacement démontré. Preuve attendue : suppression ou exception documentée par type de message et échéance fournisseur. |
| Stripe | SDK `stripe`, route checkout funding et webhook présents, même si le checkout est indiqué désactivé dans l'interface | Vérifier qu'aucun client ou paiement n'est associé; sinon dissocier/effacer ou retenir sur base légale | L'état d'interface ne prouve pas l'absence de données Stripe. Aucune purge d'effacement reliée n'est démontrée; revue manuelle nécessaire avant clôture. |

Les exceptions légales ne sont pas présumées par fournisseur : le responsable doit enregistrer le jeu de données minimal, le fondement, l'accès restreint, l'échéance et la preuve de purge. Répondre à la demande sans retard indu et au plus tard dans le mois; une prolongation de deux mois supplémentaires n'est recevable que si nécessaire compte tenu de la complexité ou du nombre de demandes, avec motifs communiqués dans le premier mois ([RGPD, article 12, paragraphe 3](https://eur-lex.europa.eu/eli/reg/2016/679/2016-05-04/eng/pdf#page=12)). Ce délai de réponse ne définit pas la durée de conservation des tombstones.

Le registre protégé de non-réapparition `restoration-suppression` a une durée
maximale de conservation de 90 jours. Cette fenêtre doit rester strictement
alignée sur la durée maximale pendant laquelle les archives R2 correspondantes
sont restaurables : aucune archive ne peut être restaurée après l'expiration du
registre qui supprime les identités effacées qu'elle pourrait réintroduire. Un
HMAC d'identité demeure une donnée personnelle pseudonymisée, pas une donnée
anonyme, et suit cette même limite de conservation. La règle lifecycle R2 à
90 jours est configurée manuellement par le propriétaire ; son activation
effective n'est pas vérifiée par le dépôt. La durée documentée ne prouve donc
pas à elle seule une purge effective.

Le moteur `closure.ts` séquence les handlers requis, vérifie chacun, révoque les sessions, puis demande la suppression du profil et enfin de Clerk. Il reste inaccessible en production via `assertDestructiveExecutionDisabled()`; son seam ne fonctionne qu'avec dépôt et finaliseur synthétiques. Le registre de production est volontairement incomplet : `collective-data`, `message-data`, `provider-data`, `report-data` et `restoration-suppression` doivent être raccordés aux owners reçus avant toute clôture. Le trigger actuel de gel empêche aussi le `DELETE` du profil pendant `verifying`; aucune migration ne l'assouplit dans ce lot.

## 8. Séquencement et réception

- ERASURE-BASE : `CURRENT` couvre l'état durable unique, le gel de profil, la sérialisation des demandes et l'interface de handlers; le catalogue complet et les gardes de chaque domaine restent `PLAN / TARGET`. Mutation destructive désactivée.
- ERASURE-PRIVATE et ERASURE-REPORTS : traitements personnels et rapports, révoquer les accès ; ne supprimer ni le profil ni Clerk avant résolution des dépendances collectives.
- ERASURE-UI : surfaces d'information, de confirmation et d'annulation livrées sur Web/Mobile ; seule la demande est enregistrée, le verrou global de suppression réelle reste actif et la configuration Clerk libre-service n'a pas été vérifiée.
- ERASURE-COLLECTIVE : messages, retours, contacts, actions, organisations, responsabilités, SPOGOMI, projections et anonymisation ; adapter la FK de messagerie avant suppression de profil.
- ERASURE-FINAL et ERASURE-UI : fournisseurs, sauvegardes, double confirmation et points d'entrée, suppression finale et vérification.

Tests : deux identités distinctes, accès anon/auth/service, références indirectes, dernier owner, actions terminées/futures, messages conservés et confidentialité DM, retours/contact, rapports tous thèmes et partages, échecs/reprise Storage et fournisseurs, ancienne session, concurrence, réinscription, restauration, double confirmation et annulation. Exécuter PostgreSQL isolé et E2E Clerk Development avec comptes synthétiques, mesurer les couvertures pertinentes indépendamment par workspace ; ne pas affaiblir RLS ni hooks.

STOP CONDITION : tous les traitements vérifiés sur le candidat exact et un compte de test, aucune perte collective injustifiée, aucun rapport du compte encore accessible, aucun accès résiduel, aucune identité conservée sans justification, exceptions bornées et preuve de publication. Mettre à jour les fiches CURRENT, politique de confidentialité et procédures opérationnelles uniquement à mesure de l'intégration démontrée.

## 9. Références

- [RGPD, règlement (UE) 2016/679, articles 5, 12, 17 et 19](https://eur-lex.europa.eu/eli/reg/2016/679/oj).
- [CNIL, droit à l'effacement](https://www.cnil.fr/fr/le-droit-leffacement-supprimer-vos-donnees-en-ligne).
- État de cette livraison : routes communes `apps/web/src/app/api/account/deletion-request/{prepare,confirm,cancel}/route.ts`, surfaces Web `/reglages` et Mobile Compte, notification distincte via `contact_requests`; la migration de challenges `20261231000005` est appliquée sur la base distante vérifiée, les routes n'exécutent aucune purge et la configuration Clerk libre-service reste à confirmer manuellement.
