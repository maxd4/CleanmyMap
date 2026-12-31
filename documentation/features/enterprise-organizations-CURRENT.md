# Organisations entreprise — CURRENT

## Objectifs environnementaux

Les objectifs volontaires utilisent le snapshot scientifique IA enregistré.
Le périmètre opérationnel ou ACV partielle est choisi explicitement. Les
objectifs organisationnels utilisent un bilan agrégé versionné et vérifié.
Les responsables doivent disposer d’un mandat actif sur l’organisation entière.
Un mandat limité à un établissement ne donne pas accès à cet agrégat.

La cible carbone conserve les kg CO₂e du snapshot choisi. La cible hydrique
conserve les litres opérationnels disponibles. Le budget indicatif de chaque
projet est calculé sur le CO₂e restant en tonnes, au tarif compatible du projet.
Les offres sont des alternatives dans leur devise. Les scénarios de déchets,
mégots et heures restent prévisionnels.

Les versions précédentes restent historiques et une seule version est effective
par plan. Une source devenue inéligible retire son objectif de la publication.
Les allocations physiques historiques restent consultables selon leurs droits.
Les contributions qualifiées conservent leur origine et leur preuve. Aucun
résultat ultérieur ne modifie l’empreinte historique. Voir le
[contrat ENG-14](../specs/empreinte-ia/ENGAGEMENTS_IA_ORGANISATIONS/ENG-14_BILANS.md).

Le solde distingue les sources actives connues, les sources actives dont la
quantité reste inconnue et les sources historiques devenues inadmissibles.
Ces dernières restent conservées pour l’audit et ne contribuent ni au nombre
de sources connues ou inconnues ni au solde mobilisable. Une quantité active
nulle reste une mesure connue. La synchronisation réduit les affectations qui
dépassent la quantité admissible et journalise les corrections. Le retour d’une
preuve rend sa quantité disponible sans recréer les affectations retirées.
Les écritures concurrentes sont sérialisées par périmètre et les révisions
des sources sont vérifiées avant affectation.

## Coorganisation et bilan collectif

Les comparaisons de périodes du workspace Organisations exigent le même
périmètre organisation/site/campagne et la même durée. Masse déclarée et
mégots ne sont comparés que si indicateur, unité, méthode/version, statut de
mesure, catégorie, agrégation, dénominateurs connus et positifs, couverture et
provenance sont compatibles. Sinon les valeurs sont masquées et
« Comparaison non disponible » s'affiche avec les raisons exactes. Un résultat
disponible expose périodes, périmètres, échantillons, couverture, provenance
et limites d'interprétation.

Les structures coorganisatrices vérifiées sont incluses dans
la projection privée du bilan collectif de leur organisation, sous réserve
d’une adhésion active et des contrôles de périmètre habituels. Une saisie libre sans référence vérifiée ne confère pas d’accès. La structure
principale conserve seule la quote-part organisateur existante. Les rapports
dédupliquent par identifiant de l’Action : chaque Action canonique et ses
observations environnementales ne sont comptées qu’une fois, même si plusieurs
organisations coorganisent l’événement. Cette relation ne crée aucun droit de
gestion, de compte coorganisateur, d’inscription ou de présence. Le comportement
de la migration forward-only locale reste à valider sur une base PostgreSQL
éphémère avant toute application distante.

État CURRENT : les migrations fondatrices entreprise `20261128000002`, `20261128000004`, `20261128000005`, `20261128000006`, `20261128000007` et `20261128000008` sont enregistrées dans l'historique Supabase lié; ne pas les réappliquer. Le workspace du code courant comprend neuf vues : équipe, collectes Actions, établissements, campagnes, bilans RSE, opportunités publiques, communication et vue d’ensemble. Les contrats PostgreSQL de fondation, de cycle Actions et de rapports privés sont des preuves distinctes; leurs artefacts versionnés restent attachés aux candidats qu'ils valident.

La preuve PostgreSQL ciblée du roster a réussi sur le SHA `bf7b599aa7917ade285d9c75ca5204edb14c10ee` : 83 assertions planifiées, exécutées et réussies, zéro échec (run `46280839816`, artefact SQL `15317588048`, cible `enterprise-organization-foundation.pgtap.sql`). Les trois comparaisons ordonnent les deux côtés de façon identique et attendent les rôles/états métier explicites, sans modifier le RPC. La réception navigateur entreprise multi-compte et sa matrice responsive restent à exécuter dans la lane Clerk Development avec PostgreSQL éphémère; l'ancien run E2E en échec au setup Clerk ne constitue pas une preuve du scénario entreprise.

## Répartition des collectes

Le panneau Bilans RSE présente séparément les collectes organisées et coorganisées, la quote-part historique, les parts transférées, les apports internes et externes, et les quantités attribuées et disponibles. Le serveur vérifie le rôle de responsable et résout les identités canoniques. L’autorisation des apports externes est désactivée par défaut et sa modification est auditée. Les données individuelles restent privées. Les projections utilisent les décisions versionnées ENG-15 et le moteur de participation existant. Les affectations aux objectifs IA sont réservées au lot 3. La migration `20261226000011` suit le workflow de convergence protégé.

## Accès et parcours

Un compte Clerk avec une adhésion active ou une invitation valide voit l’accès « Espace entreprise » depuis `/dashboard` et l’onglet organisation de `/sponsor-portal`, quel que soit son rôle actif. Ce rôle reste une préférence de parcours; l’autorisation vient de l’adhésion serveur. Les routes `/api/organizations` et `/api/reports/organization` dérivent l’acteur de la session, refusent les scopes étrangers et retournent des réponses privées `no-store`.

Le bootstrap d’organisation reste réservé à l’administration. La page privée `/admin/organizations` présente les demandes acceptées non encore activées, le compte déposant et l’identité légale déclarée; l’administrateur confirme le contrôle du mandat et saisit la référence d’organisateur. L’API résout cette référence dans l’annuaire, exige l’égalité exacte avec `legal_identity` et l’existence du compte Clerk avant d’attribuer le premier rôle owner. La file SQL est bornée, sans accès navigateur, et ne transmet pas d’identifiant Clerk brut à l’interface.

## Équipe et opérations disponibles

Le flux d'inscription du workspace transmet uniquement l'identifiant d'organisation au serveur, qui résout les actions autorisées. Le contrôle des collectes internes utilise une RPC privée réservée au rôle serveur, avec adhésion active et périmètre d'établissement vérifiés. Il ne nécessite aucun accès direct aux tables d'organisation. Le détachement d'une collecte publique conserve l'identité de l'Action et son audit. Une collecte interne reste rattachée à son organisation.

Dans l'onglet Collectes, le formulaire canonique d'action est embarqué : ses étapes et espaces restent dans le workspace, et la création actualise la projection d'organisation. Les vues À venir, Mes inscriptions et Historique réutilisent les mécanismes Actions existants. Les listes de participation et d'historique sont limitées côté serveur aux actions liées au workspace actif avant application de la limite; une organisation sans action reçoit une réponse vide autorisée. Trois modes restent distincts : `public` suit l'inscription publique existante; `invite_link` suit exclusivement le contrat d'invitation révocable existant; `internal` est réservé aux membres actifs et autorisés de l'organisation et de son site. Le runtime internal est publié dans `main`; la migration `20261129150000` est appliquée sur Supabase lié. Sur le SHA `85996ced7`, le pgTAP internal passe 26/26 assertions et les contrats fondation (83/83) et cycle Actions (58/58) passent au run SQL `46325383602`; la concurrence interne à deux sessions passe aussi. Le run complet reste en échec sur d'autres preuves, dont une fixture de concurrence entreprise corrigée ensuite : la lane PostgreSQL ciblée `46326341186` passe pour `enterprise-organization-concurrency.mjs` sur `e752c3323`. Le run Playwright `46325383715`, également sur `85996ced7`, a sélectionné le projet entreprise mais échoué au setup Clerk avant les scénarios : `/dashboard` a répondu HTTP 500 et le proxy Next a journalisé plusieurs `ECONNRESET`; 18 tests n'ont pas démarré. L'artefact public n'inclut pas les traces brutes et ne permet pas d'établir l'origine serveur du reset. La réception navigateur à deux comptes n'est donc pas démontrée; le nouveau sélecteur autorise désormais une dispatch manuelle DEVELOPMENT ciblant un fichier E2E actif, sans élargir le plan. Le dernier préflight lié lu est `BLOCKED`: 550 migrations locales contre 548 distantes, avec `20261129160000` (hors lot, Brigade Verte) et `20261129170000` (garde d'identité) en attente; aucune écriture distante ni application manuelle n'a été effectuée. La création interne exige un lien canonique de collecte organisationnelle. Chaque lecture organisationnelle et inscription revérifie l'adhésion active, le rôle/site autorisé et le rattachement; l'inscription et l'annulation sont atomiques avec révocation et détachement. Changer la visibilité ne supprime pas les inscriptions historiques, et un ancien inscrit actif peut annuler sa demande via le scope organisationnel. Le mode interne n'émet pas de lien, QR public ni route publique, et reste absent des cartes, recherches, rapports et exports publics. Une collecte `invite_link` n'est jamais convertie implicitement.

Le complément identité du LOT 02 est intégré et publié : le formulaire embarqué préremplit et verrouille l'identité d'entreprise vérifiée; la création serveur résout `organizer_type`, `organizer_id` et le nom depuis l'organisation et le site autorisés, sans faire confiance aux valeurs du client. Le RPC `link_organization_action` demeure le contrôle de cohérence canonique entre l'organisateur de l'Action et `organizations.organizer_ref`. La migration forward-only `20261129170000` ajoute le refus SQL de toute substitution ultérieure de l'organisateur d'une Action rattachée. Elle est publiée dans Git, mais reste en attente selon le dernier préflight Supabase lié; aucune application distante n'a été tentée. Les tests de falsification d'identifiants et de création depuis l'établissement autorisé sont inclus dans les 26 assertions pgTAP du run `46325383602`.

Les membres actifs autorisés voient le roster minimisé et la projection partagée en lecture seule des collectes liées, des établissements de leur périmètre, des campagnes actives ou terminées et du bilan agrégé autorisé. Les migrations `20261128000004` et `20261128000005` sont enregistrées dans l'historique Supabase lié. La RPC `read_organization_member_collections` vérifie l'adhésion active, limite la page à 100 lignes, exclut les actions privées, les brouillons de campagne et les identifiants Clerk bruts, et ne fournit aucun candidat de rattachement. Le scope `organization_report_action_ids` permet aux membres de résoudre les actions du périmètre; l'API ne livre qu'un résumé collectif aux membres et réserve le CSV ligne par ligne aux rôles responsables. Le paramètre `actionId` est rejeté afin d'empêcher la reconstruction d'une ligne privée par sélection d'une collecte. Les périodes comparatives sont personnalisées et doivent conserver le même périmètre organisation/site/campagne; le bilan expose également une consolidation annuelle. Les sommes portent le nombre d'observations connues, le total et la couverture. La masse déclarée et le champ d'impact historique sont exposés séparément; ce dernier reprend la masse déclarée et ne constitue pas une seconde mesure. Aucune masse calculée indépendante n'est disponible tant qu'une formule distincte n'est définie. Typologies, mégots, participations cumulées, collecteurs avec provenance et durées d'action restent des indicateurs distincts. Personnes uniques et heures individuelles démontrées restent `UNKNOWN` faute de données individuelles dans la projection. Les catégories et répartitions massiques sont couvertes par indicateur lorsqu'elles sont renseignées. Le modèle courant ne porte pas de destination finale des déchets; aucune destination n'est déduite d'une catégorie. Chaque réponse revalide adhésion, rôle et établissement avant restitution. La preuve SQL historique ne valide pas le schéma postérieur à `e0de306`. Les adhésions à un site restent limitées à ce site. Le owner voit aussi ses invitations non expirées. L'invitation part d'une adresse email vérifiée et est résolue côté serveur après vérification du rôle owner; le navigateur ne fournit jamais l'identifiant Clerk à la RPC. Un membre peut accepter/refuser sa propre invitation et quitter l'organisation. Le owner peut inviter/révoquer, transférer la responsabilité à un gestionnaire actif et gérer les sites/campagnes. Le dernier owner ne peut ni transférer sa responsabilité sans successeur valide ni quitter l'organisation.

L'onglet **Bilans RSE** charge son résumé uniquement lorsqu'il est activé. Les filtres site/campagne/période restent dans l'état du workspace; une modification de périmètre annule la requête précédente et efface les résultats devenus obsolètes. La vue expose les indicateurs avec couverture, une série annuelle accessible, une comparaison de périodes ou d'établissements (même campagne et mêmes dates pour cette dernière) et le CSV détaillé réservé aux responsables.

**Lot 03, runtime intégré :** le POST Reports canonique utilise les scopes et projections autorisés existants, le quota quotidien, le snapshot v2, la persistance `report_generations` et le renderer PDF officiel. Le panneau fournit génération privée, historique partagé selon adhésion/site, PDF et rejeu ; l'historique expose également le CSV du snapshot. Pendant une récupération ou un rendu, la route PDF revalide l'accès avant de poursuivre ; elle le revérifie encore avant et après l'audit final, juste avant de livrer les octets. Les générations et rejeux organisationnels (`POST /api/reports/generations` et `POST /api/reports/generations/[id]`) revalident le périmètre après réservation de quota (avec libération du quota sans persistance en cas de refus `403`/`409`), puis après l'audit final avant toute livraison de snapshot (sans remboursement de quota ni nouvelle génération si la persistance est déjà confirmée). Toutes les réponses (succès et erreurs) des routes `/api/reports/generations`, `/api/reports/generations/[id]`, `/csv`, `/json` et `/pdf` retournent `Cache-Control: private, no-store` et renvoient `403`/`409` en cas de révocation ou de changement de périmètre sans livrer de données. Les snapshots organisationnels restent exclus des routes publiques de partage, bibliothèque et publication. La migration stricte forward-only `20261129000001_reports_organization_metadata_strict.sql` et la migration `20261128000008_organization_private_report_history.sql` sont présentes dans l'historique Supabase lié ; ne pas les réappliquer. Le dossier temporaire `documentation/specs/entreprise-rse/` et ses manifestes consommés ont été supprimés après intégration du lot 03. Les épreuves SQL (`reports-persistent-contract.sql`) et E2E (`authenticated-enterprise-organization.test.ts`) restent rattachées au SHA exact publié (la campagne E2E étant `SUSPENDED / NOT_RUN` pendant la fenêtre de suspension du 13 décembre 2026 au 13 mars 2027 inclus).

Un gestionnaire de site reste limité à son site. Dans « Mes collectes », le formulaire Actions canonique s'intègre à l'espace organisation et transmet l'organisation et l'établissement explicitement sélectionnés; le RPC canonique crée l'action et la rattache dans la même transaction après les contrôles serveur du membre actif, du rôle, du site, de la référence exacte d'organisateur et des droits sur l'action. Les vues « À venir », « Mes inscriptions » et « Historique » réutilisent l'API et le contrôleur d'inscription Actions. Le bouton « Rejoindre » n'est disponible que pour les collectes renvoyées comme publiques et admissibles par l'API canonique; les collectes privées ou sur invitation n'exposent pas d'inscription publique. L'annulation suit le même contrôleur. « Gérer la collecte » ouvre son `actionId` directement dans le formulaire canonique de l'espace entreprise, dans la préparation ou le bilan selon sa phase; la duplication utilise `duplicateFrom` et le scope explicite, sans recopier inscriptions ni présence. Les invitations de membres réutilisent le parcours canonique Actions. Le détachement appelle le RPC audité `unlink_organization_action`; création, rattachement, rollback, détachement, audit et refus d’acteur non autorisé ont été exécutés dans la preuve PostgreSQL ciblée du run `46211910662` (24 assertions). Les campagnes référencent les actions existantes sans les copier. Les migrations `20261128000006`, `20261128000007` et `20261128000008` sont enregistrées dans l'historique Supabase lié; elles ne sont pas à réappliquer. Les PDFs et l'historique privés relèvent du panneau Bilans RSE décrit ci-dessus; ils ne sont pas exposés par l'onglet Collectes. Aucun certificat privé n’est disponible.

Dans le panneau, le formulaire embarqué conserve la route entreprise après publication et notifie le parent pour recharger les collectes. Les lignes d’inscription affichent les consignes et le nombre de personnes inscrites via la projection canonique; elles gardent les boutons rejoindre/annuler du contrôleur Actions. « Jour J » ouvre la vue canonique uniquement pour une action dont `can_manage` est vrai. Le contrat et les preuves actuels des modes `public`, `invite_link` et `internal`, ainsi que les limites de réception PostgreSQL et navigateur, sont consignés dans le paragraphe Collectes ci-dessus.

## Multisite, campagnes et vue d’ensemble

Les responsables owner et manager peuvent activer ou révoquer dans le profil
de la structure le consentement public aux contributions d'actions vérifiées.
Le choix est désactivé par défaut et la RPC vérifie le rôle côté serveur. La
fiche Annuaire publique consomme une projection paginée dédupliquée, qui ne
retient que les actions publiques, visibles, publiées, approuvées, terminées,
non annulées et de provenance réelle, reliées par l'organisateur canonique ou
`action_organizations`. Les totaux préservent `null` et zéro et indiquent la
couverture. Aucun champ personnel ou texte libre n'est projeté.

Le workspace présente Équipe, Collectes, Établissements, Campagnes et challenges, Bilans RSE,
Opportunités, Communication et Vue d’ensemble. Les panneaux métier ne sont montés qu’à l’ouverture de leur
onglet. La vue d’ensemble est le tableau de bord RSE de l’organisation. Elle
reprend la projection agrégée Reports sur une période sélectionnable, présente
les actions admissibles, participations, masses déclarées et calculées, mégots
et durées avec couverture et provenance lorsque disponibles, et conserve
« inconnu » distinct de zéro. Ses raccourcis ouvrent les bilans privés, les
établissements, les collectes, les campagnes et les opportunités publiques de
soutien. Elle ne recalcule pas les indicateurs métier dans le navigateur. Les
onglets utilisent la navigation clavier et gardent leurs états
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

Les campagnes et challenges réutilisent `organization_campaigns` et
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
manager. Les challenges d’engagement et le mécénat non financier utilisent ce
suivi de campagnes et leurs actions explicitement rattachées; la progression
ne compte que les Actions terminées et admissibles. Aucun versement, paiement,
abonnement, avantage financier ni intégration Stripe n’est modélisé ou déduit.

Les opportunités réutilisent le catalogue public canonique de l'annuaire et
la projection `registration_opportunities` de `/api/actions/group-join`. Cette
projection applique `isJoinableFuturePreAction` avant la limite et la
pagination; son curseur permet de parcourir les résultats admissibles et
`partialSource` signale qu'une tranche reste à scanner. Les demandes privées
et les collectes publiques sans inscription admissible n'y sont pas projetées.
Communication ne propose que les collectes que le compte peut gérer; ses
lectures, rapports et callbacks d'invitation restent liés à la collecte et au
périmètre organisation/site courant. Un changement de contexte invalide les
résultats tardifs. Les modes `public`, `invite_link` et `internal` restent
distincts; un mode inconnu ne fournit aucun lien. Pour une collecte publique,
le lien canonique d'inscription sert au partage et au QR téléchargeable; pour
une collecte `invite_link`, le lien, sa révocation, son expiration et son QR
continuent de passer par le propriétaire d'invitations Actions. Les ressources
de préparation sont dérivées des consignes renseignées. Après clôture, le
support est généré par Reports avec son périmètre et les valeurs réellement
disponibles; la vue Communication ne fabrique ni indicateur ni certification.

## Limites de cycle de vie et preuves

- Les comptes Clerk supprimés sont signalés comme indisponibles dans l’interface de revue du mandat et ne peuvent pas être activés. Les identités d’adhésions existantes qui changent après bootstrap ne sont pas encore réconciliées automatiquement; les propriétaires peuvent révoquer une adhésion affichée.
- Une organisation suspendue est refusée par les lectures et mutations métier; une surface administrateur pour visualiser l’état suspendu et réactiver une organisation n’est pas disponible.
- La création, le rattachement atomique et le détachement audité possèdent des preuves PostgreSQL ciblées. Pour Reports, la migration stricte est appliquée; la réception du contrat SQL enrichi et du parcours authentifié PDF/CSV/historique, y compris la révocation pendant une livraison partagée, reste `PENDING` sur le candidat du présent lot. Les assertions roster 59, 62 et 66 ainsi que les comparaisons d'ensemble 60, 64 et 69 sont corrigées; le contrat de fondation a passé 83/83 assertions PostgreSQL sur `bf7b599aa7917ade285d9c75ca5204edb14c10ee` (run `46280839816`). L'annulation d'un rattachement campagne-action reste indisponible dans l'interface.
- Les challenges d’engagement et le mécénat non financier sont `CURRENT` dans le suivi des campagnes et actions rattachées décrit ci-dessus. Les paiements, versements, abonnements, Stripe, extensions commerciales, certification ESG et reporting CSRD automatique restent `PLAN`.
- Les tests comportementaux locaux de pagination admissible, états d'opportunités, réponses désordonnées, PDF tardif, modes d'accès, révocation de lien et partage natif sont exécutés sur le candidat local du lot; ils ne valent ni preuve PostgreSQL, ni E2E authentifié. La campagne Clerk Development de réception de l'Annuaire, l'inscription, l'invitation/révocation, le QR et Reports reste `PENDING` jusqu'à son exécution sur le SHA publié. Les valeurs de couverture ciblée sont liées au SHA exact et aux fichiers instrumentés; elles ne valent ni couverture Web globale, ni preuve SQL, ni E2E. Les preuves PostgreSQL et navigateur doivent rester attribuées au SHA exact; une dispatch ciblée en cours ou une tentative échouée ne vaut pas réception navigateur.
- Aucun test mutatif n’est lancé sur la base liée ou en production. La vérification liée a été strictement en lecture seule (`REMOTE_WRITES: NONE`).

## Bilans environnementaux versionnés

La comparaison de périodes applique les dimensions strictes Q5 : indicateur,
unité, méthode/version, statut de mesure, durée, périmètre, catégorie,
agrégation, dénominateurs connus et positifs, couverture complète et
provenance. Une incompatibilité masque les valeurs comparées et affiche
« Comparaison non disponible » avec les raisons exactes; une comparaison
disponible restitue ses périodes, scopes, échantillons, couverture, provenance
et limites.

- L'activation administrative historique (`POST /api/admin/organizations/bootstrap`) utilise désormais la RPC atomique `bootstrap_organization_atomic(p_entry, p_ref, p_actor, p_request, p_founder)` : lorsque le fondateur CleanMyMap est explicitement attesté, la création de l'organisation, de l'adhésion `owner` et l'initialisation idempotente via `initialize_cleanmymap_environmental_report` s'exécutent dans une transaction unique (rollback complet sur refus `42501`, sans restauration d'une publication déjà révoquée). `list_organization_bootstrap_queue()` conserve dans la file administrative une organisation `CleanMyMap` déjà activée sans bilan `cleanmymap_2027` initialisé afin de permettre une reprise idempotente ; le parcours transactionnel de revendication (`review_organization_directory_claim`) reste préservé.

Les responsables owner et manager créent des versions privées depuis les déclarations IA partagées avec leur organisation ou le scénario documenté CleanMyMap 2027. La publication désigne explicitement une version. La révocation retire immédiatement cette version des lectures publiques sans supprimer son historique. Les RPC contrôlent l’adhésion active et les tables restent privées. Les agrégats issus de déclarations nécessitent au moins trois propriétaires distincts pour être publiés. Cette règle réduit le risque d’exposition individuelle sans garantir l’anonymat.

Le scénario 2027 est une hypothèse agrégée, sans création de déclarations personnelles. Son activation pour CleanMyMap dépend de la vérification administrative du mandat et du compte responsable. Les collectes, paiements et bénéfices non prouvés restent NA. Les bilans RSE existants conservent leur périmètre et leur historique.

Le bootstrap accepte les associations dont la demande et la fiche sont acceptées et dont la référence est vérifiée par l’administration. Une identité de collectif sans référence vérifiée nécessite un parcours d’admission distinct.

## Engagements et contributions des actions

Les responsables owner et manager ouvrent ou ferment les contributions d’un bilan.
Un bilan privé exige une invitation nominative. Une invitation et un engagement
ne créent aucune adhésion ni permission de gestion dans l’organisation. Le
compte rejoint volontairement le bilan et peut quitter son engagement. La
révocation d’une invitation ou le départ retire les contributions de la
projection et révoque leur consentement public. Rejoindre à nouveau ne restaure
pas ce consentement.

L’espace authentifié des rapports présente les engagements accessibles au compte,
y compris les invitations privées. Le destinataire peut rejoindre ou quitter un
engagement admissible. Le catalogue et les fiches publiques restent limités aux
projections publiées. Les quantités sont mobilisées par affectation volontaire
depuis le solde admissible, sans rattachement direct dans le formulaire Actions.
Une autorisation explicite reste nécessaire pour publier les agrégats.

La migration `20261226000004` conserve les invitations, engagements et liens historiques.
Les tables sont protégées par RLS et accessibles par RPC serveur contrôlées.
La création verrouille le bilan et vérifie l’engagement dans la transaction de
création idempotente. Le lien est unique par action et supprimé avec celle-ci.
Les lectures recalculent la projection depuis les actions admissibles, avec
contrôle de périmètre avant et après lecture. Seules les actions publiques
approuvées et publiées sont agrégées. Les actions internes et leurs données ne
figurent pas dans cette projection. La lecture est bornée à 500 actions par
réponse et échoue explicitement au-delà.
## Identité commune avec l’annuaire

`organizations.partner_entry_id` est obligatoire et unique. La fiche du bloc 4
reste la fiche partenaire canonique. Le bloc 1 ouvre cette fiche par son ID et
les responsables peuvent modifier sa description et son site public. Le nom,
la référence d’organisateur et les preuves de mandat restent contrôlés par le
parcours de vérification. La projection publique utilise
`CanonicalPublicEntityProjection`.

Une revendication d’une fiche acceptée crée une demande privée en attente.
L’administration vérifie le mandat et la référence dans le registre des
organisateurs avant de créer l’organisation et son responsable dans une
transaction. Une fiche déjà administrée suit le parcours d’invitation existant.
Une demande seule n’accorde aucun droit. La révocation de la fiche source
suspend l’accès à l’organisation. Le scénario CleanMyMap 2027 peut être
initialisé après attestation explicite du fondateur par l’administration.

Le propriétaire actif peut soumettre une version de branding (logo JPEG, PNG
ou WebP jusqu’à 128 Kio, site HTTPS, réseaux facultatifs et contact public
avec consentement explicite). Les logos sont décodés et conservés dans le
bucket privé. Seul un admin CleanMyMap valide ou révoque une version. Le
branding n’accorde aucun rôle et n’est projeté dans Actions que si la relation
d’organisateur ou de coorganisation et le mandat canonique sont vérifiés.

Les bilans restent privés par défaut. Chaque version publiée est sélectionnée
indépendamment et sa révocation la retire des lectures publiques. Un brouillon
d’impact agrégé peut être créé depuis le périmètre RSE autorisé avec au moins
trois actions admissibles. Il utilise la synthèse canonique et exclut les
identifiants, les lignes individuelles et les PDF privés. Les engagements et
les Cleanwalks associées suivent les règles de consentement et de visibilité
des contributions. Les informations des membres et les données administratives
restent privées.


L’onglet Engagements environnementaux réutilise les bilans et objectifs existants. Seuls les responsables de l’organisation entière accèdent à cet agrégat. Le périmètre d’un établissement ne permet aucune lecture des objectifs globaux.
