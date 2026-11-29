# Organisations entreprise — CURRENT

État CURRENT : les migrations fondatrices entreprise `20261128000002`, `20261128000004`, `20261128000005`, `20261128000006`, `20261128000007` et `20261128000008` sont enregistrées dans l'historique Supabase lié; ne pas les réappliquer. Le workspace du code courant comprend huit vues : équipe, collectes Actions, établissements, campagnes, bilans RSE, opportunités publiques, communication et vue d’ensemble. Les contrats PostgreSQL de fondation, de cycle Actions et de rapports privés sont des preuves distinctes; leurs artefacts versionnés restent attachés aux candidats qu'ils valident.

La preuve PostgreSQL ciblée du roster a réussi sur le SHA `bf7b599aa7917ade285d9c75ca5204edb14c10ee` : 83 assertions planifiées, exécutées et réussies, zéro échec (run `46280839816`, artefact SQL `15317588048`, cible `enterprise-organization-foundation.pgtap.sql`). Les trois comparaisons ordonnent les deux côtés de façon identique et attendent les rôles/états métier explicites, sans modifier le RPC. La réception navigateur entreprise multi-compte et sa matrice responsive restent à exécuter dans la lane Clerk Development avec PostgreSQL éphémère; l'ancien run E2E en échec au setup Clerk ne constitue pas une preuve du scénario entreprise.

## Accès et parcours

Un compte Clerk avec une adhésion active ou une invitation valide voit l’accès « Espace entreprise » depuis `/dashboard` et l’onglet organisation de `/sponsor-portal`, quel que soit son rôle actif. Ce rôle reste une préférence de parcours; l’autorisation vient de l’adhésion serveur. Les routes `/api/organizations` et `/api/reports/organization` dérivent l’acteur de la session, refusent les scopes étrangers et retournent des réponses privées `no-store`.

Le bootstrap d’organisation reste réservé à l’administration. La page privée `/admin/organizations` présente les demandes acceptées non encore activées, le compte déposant et l’identité légale déclarée; l’administrateur confirme le contrôle du mandat et saisit la référence d’organisateur. L’API résout cette référence dans l’annuaire, exige l’égalité exacte avec `legal_identity` et l’existence du compte Clerk avant d’attribuer le premier rôle owner. La file SQL est bornée, sans accès navigateur, et ne transmet pas d’identifiant Clerk brut à l’interface.

## Équipe et opérations disponibles

Dans l'onglet Collectes, le formulaire canonique d'action est embarqué : ses étapes et espaces restent dans le workspace, et la création actualise la projection d'organisation. Les vues À venir, Mes inscriptions et Historique réutilisent les mécanismes Actions existants. Les listes de participation et d'historique sont limitées côté serveur aux actions liées au workspace actif avant application de la limite; une organisation sans action reçoit une réponse vide autorisée. Trois modes restent distincts : `public` suit l'inscription publique existante; `invite_link` suit exclusivement le contrat d'invitation révocable existant; `internal` est réservé aux membres actifs et autorisés de l'organisation et de son site. La création interne exige un lien canonique de collecte organisationnelle. Chaque lecture organisationnelle et inscription revérifie l'adhésion active, le rôle/site autorisé et le rattachement; l'inscription et l'annulation sont atomiques avec révocation et détachement. Changer la visibilité ne supprime pas les inscriptions historiques, et un ancien inscrit actif peut annuler sa demande via le scope organisationnel. Le mode interne n'émet pas de lien, QR public ni route publique, et reste absent des cartes, recherches, rapports et exports publics. Une collecte `invite_link` n'est jamais convertie implicitement.

Les membres actifs autorisés voient le roster minimisé et la projection partagée en lecture seule des collectes liées, des établissements de leur périmètre, des campagnes actives ou terminées et du bilan agrégé autorisé. Les migrations `20261128000004` et `20261128000005` sont enregistrées dans l'historique Supabase lié. La RPC `read_organization_member_collections` vérifie l'adhésion active, limite la page à 100 lignes, exclut les actions privées, les brouillons de campagne et les identifiants Clerk bruts, et ne fournit aucun candidat de rattachement. Le scope `organization_report_action_ids` permet aux membres de résoudre les actions du périmètre; l'API ne livre qu'un résumé collectif aux membres et réserve le CSV ligne par ligne aux rôles responsables. Le paramètre `actionId` est rejeté afin d'empêcher la reconstruction d'une ligne privée par sélection d'une collecte. Les périodes comparatives sont personnalisées et doivent conserver le même périmètre organisation/site/campagne; le bilan expose également une consolidation annuelle. Les sommes portent le nombre d'observations connues, le total et la couverture. La masse déclarée et le champ d'impact historique sont exposés séparément; ce dernier reprend la masse déclarée et ne constitue pas une seconde mesure. Aucune masse calculée indépendante n'est disponible tant qu'une formule distincte n'est définie. Typologies, mégots, participations cumulées, collecteurs avec provenance et durées d'action restent des indicateurs distincts. Personnes uniques et heures individuelles démontrées restent `UNKNOWN` faute de données individuelles dans la projection. Les catégories et répartitions massiques sont couvertes par indicateur lorsqu'elles sont renseignées. Le modèle courant ne porte pas de destination finale des déchets; aucune destination n'est déduite d'une catégorie. Chaque réponse revalide adhésion, rôle et établissement avant restitution. La preuve SQL historique ne valide pas le schéma postérieur à `e0de306`. Les adhésions à un site restent limitées à ce site. Le owner voit aussi ses invitations non expirées. L'invitation part d'une adresse email vérifiée et est résolue côté serveur après vérification du rôle owner; le navigateur ne fournit jamais l'identifiant Clerk à la RPC. Un membre peut accepter/refuser sa propre invitation et quitter l'organisation. Le owner peut inviter/révoquer, transférer la responsabilité à un gestionnaire actif et gérer les sites/campagnes. Le dernier owner ne peut ni transférer sa responsabilité sans successeur valide ni quitter l'organisation.

L'onglet **Bilans RSE** charge son résumé uniquement lorsqu'il est activé. Les filtres site/campagne/période restent dans l'état du workspace; une modification de périmètre annule la requête précédente et efface les résultats devenus obsolètes. La vue expose les indicateurs avec couverture, une série annuelle accessible, une comparaison de périodes ou d'établissements (même campagne et mêmes dates pour cette dernière) et le CSV détaillé réservé aux responsables.

**Lot 03, intégré au runtime publié; réception comportementale partielle :** le POST Reports canonique accepte une entrée organisationnelle stricte; la génération utilise les scopes et projections autorisés existants, le quota quotidien, le snapshot v2, la persistance `report_generations` et le renderer PDF officiel. Le panneau fournit la génération PDF privée, l'historique autorisé par adhésion/site, le téléchargement historique et le rejeu par dérivation; les accès de lignes, JSON, CSV et PDF revérifient l'adhésion et le scope, y compris après rendu PDF. Les snapshots organisationnels sont refusés par les routes de partage externe, la bibliothèque et la publication publiques. L'accès interne dépend des rôles actifs autorisés et cesse à la révocation; les membres gardent uniquement les agrégats. La migration forward-only `20261128000008` est enregistrée dans l'historique Supabase lié (confirmé le 29 novembre 2026); ne pas la réappliquer. Le contrat PostgreSQL ciblé `reports-persistent-contract.sql` et son test de concurrence PDF ont réussi dans le run `46220190386` pour les empreintes consignées dans son artefact; le run global reste `FAIL` à cause de trois assertions roster étrangères à Reports. Les tests Vitest couvrent révocation, portée inter-organisations, changement de gestionnaire et réutilisation des artefacts PDF, mais une preuve E2E authentifiée persistante des parcours privés PDF/CSV et historique reste à obtenir. L'archive candidate a un SHA-256 conforme à son manifeste et ses 54 cibles correspondent au commit `57277c93`; toutefois, les empreintes sources de ce manifeste ne correspondent pas à sa `baseSha` déclarée et ne constituent pas une preuve indépendante valide.

Un gestionnaire de site reste limité à son site. Dans « Mes collectes », le formulaire Actions canonique s'intègre à l'espace organisation et transmet l'organisation et l'établissement explicitement sélectionnés; le RPC canonique crée l'action et la rattache dans la même transaction après les contrôles serveur du membre actif, du rôle, du site, de la référence exacte d'organisateur et des droits sur l'action. Les vues « À venir », « Mes inscriptions » et « Historique » réutilisent l'API et le contrôleur d'inscription Actions. Le bouton « Rejoindre » n'est disponible que pour les collectes renvoyées comme publiques et admissibles par l'API canonique; les collectes privées ou sur invitation n'exposent pas d'inscription publique. L'annulation suit le même contrôleur. « Gérer la collecte » ouvre son `actionId` directement dans le formulaire canonique de l'espace entreprise, dans la préparation ou le bilan selon sa phase; la duplication utilise `duplicateFrom` et le scope explicite, sans recopier inscriptions ni présence. Les invitations de membres réutilisent le parcours canonique Actions. Le détachement appelle le RPC audité `unlink_organization_action`; création, rattachement, rollback, détachement, audit et refus d’acteur non autorisé ont été exécutés dans la preuve PostgreSQL ciblée du run `46211910662` (24 assertions). Les campagnes référencent les actions existantes sans les copier. Les migrations `20261128000006`, `20261128000007` et `20261128000008` sont enregistrées dans l'historique Supabase lié; elles ne sont pas à réappliquer. Les PDFs et l'historique privés relèvent du panneau Bilans RSE décrit ci-dessus; ils ne sont pas exposés par l'onglet Collectes. Aucun certificat privé n’est disponible.

Dans le panneau, le formulaire embarqué conserve la route entreprise après publication et notifie le parent pour recharger les collectes. Les lignes d’inscription affichent les consignes et le nombre de personnes inscrites via la projection canonique; elles gardent les boutons rejoindre/annuler du contrôleur Actions. « Jour J » ouvre la vue canonique uniquement pour une action dont `can_manage` est vrai, ce qui distingue le droit opérationnel du rôle d’organisation. Le contrat distingue `public` (inscription publique existante), `invite_link` (invitation existante sans conversion implicite) et `internal` (membres actifs autorisés du périmètre organisation/site). Le mode interne utilise la migration forward-only `20261129150000`, revérifie l’adhésion et le rattachement à chaque accès/inscription, protège l’inscription et l’annulation contre révocation ou détachement concurrent, et reste exclu des surfaces publiques. La preuve PostgreSQL dédiée à ce contrat et le parcours navigateur authentifié restent à réceptionner.

## Multisite, campagnes et vue d’ensemble

Le workspace présente Équipe, Collectes, Établissements, Campagnes, Bilans RSE,
Opportunités, Communication et Vue d’ensemble. Les panneaux métier ne sont montés qu’à l’ouverture de leur
onglet. La vue d’ensemble reprend le bilan agrégé Reports, les campagnes et les
collectes du workspace; elle ne recalcule pas les indicateurs métier dans le
navigateur. Les onglets utilisent la navigation clavier et gardent leurs états
de chargement, d’erreur et d’absence de données.

Les responsables autorisés créent, renomment et archivent les établissements.
L’archivage masque un établissement des nouveaux rattachements et conserve ses
relations et résultats historiques. Le owner affecte le rôle et le site d’un
membre actif ou invité; la responsabilité locale ne donne aucun droit
organisationnel général. Un gestionnaire de site ne reçoit que les collectes,
établissements et rapports de son site. Les rôles owner et manager peuvent
déplacer une relation `action_organizations` vers un établissement actif de la
même organisation ou vers le périmètre central. Le déplacement ne crée pas une
Action et conserve les rattachements de campagne. Les RPC
`assign_organization_membership_site` et `move_organization_action_site` sont
server-only, vérifient l’adhésion et le périmètre, enregistrent l’audit et
acceptent les reprises idempotentes.

Les campagnes réutilisent `organization_campaigns` et
`organization_campaign_actions`. Les états sont `draft → active → completed →
archived`, avec archivage également possible depuis le brouillon; aucun état
historique n’est supprimé. Les dates et objectifs campagne sont indépendants
des filtres de période des bilans RSE. L’objectif reste une cible, tandis que
la progression compte les Actions réellement terminées et admissibles selon
les filtres canoniques de visibilité, publication, provenance et accès public
ou par invitation. Une Action partagée entre plusieurs campagnes reste une
seule ligne d’Action; les agrégats organisationnels la dédupliquent. Le
calendrier des Actions rattachées est chargé à la demande via
`GET /api/organizations?view=campaign_calendar`, réservé aux rôles owner et
manager.

Les opportunités réutilisent le catalogue public canonique de l'annuaire et
la lecture des collectes publiques ouvertes; les demandes privées et
coordonnées non publiées n'y sont pas projetées. Communication ne propose que
les collectes que le compte peut gérer. Pour une collecte publique, le lien
canonique d'inscription sert au partage et au QR téléchargeable; pour une
collecte `invite_link`, le lien, sa révocation, son expiration et son QR
continuent de passer par le propriétaire d'invitations Actions. Les ressources
de préparation sont dérivées des consignes renseignées. Après clôture, le
support est généré par Reports avec son périmètre et les valeurs réellement
disponibles; la vue Communication ne fabrique ni indicateur ni certification.

## Limites de cycle de vie et preuves

- Les comptes Clerk supprimés sont signalés comme indisponibles dans l’interface de revue du mandat et ne peuvent pas être activés. Les identités d’adhésions existantes qui changent après bootstrap ne sont pas encore réconciliées automatiquement; les propriétaires peuvent révoquer une adhésion affichée.
- Une organisation suspendue est refusée par les lectures et mutations métier; une surface administrateur pour visualiser l’état suspendu et réactiver une organisation n’est pas disponible.
- La création, le rattachement atomique et le détachement audité possèdent des preuves PostgreSQL ciblées. Les rapports privés possèdent leurs preuves SQL de révocation, de portée et de reprise PDF, mais leur parcours navigateur authentifié reste à réceptionner. Les assertions roster 59, 62 et 66 ainsi que les comparaisons d'ensemble 60, 64 et 69 sont corrigées; le contrat de fondation a passé 83/83 assertions PostgreSQL sur `bf7b599aa7917ade285d9c75ca5204edb14c10ee` (run `46280839816`). L'annulation d'un rattachement campagne-action reste indisponible dans l'interface.
- Les challenges restent `PLAN` tant qu’un besoin distinct des campagnes et une décision produit ne sont pas établis. Les extensions commerciales, la certification ESG et le reporting CSRD automatique restent hors périmètre.
- Les valeurs de couverture ciblée sont liées au SHA exact et aux fichiers instrumentés; elles ne valent ni couverture Web globale, ni preuve SQL, ni E2E. Les validations locales récentes doivent être publiées avec la candidate et sa preuve ciblée avant d'être utilisées pour réceptionner un changement runtime.
- Aucun test mutatif n’est lancé sur la base liée ou en production. La vérification liée a été strictement en lecture seule (`REMOTE_WRITES: NONE`).
