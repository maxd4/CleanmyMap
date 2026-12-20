# ENG-17 : Parcours personnel, espace entreprise et rapports

**CURRENT — intégration Web, réception partielle.** Objectif : intégrer le suivi des engagements aux surfaces existantes une fois ENG-14 à ENG-16 reçus. Web en priorité ; contrats métier partagés, aucune implémentation Expo parallèle non demandée. Utiliser le design system, modes d'affichage et composants existants.

## Parcours

1. Depuis `/reports?tab=empreinte-ia`, calculer sans obligation de compte ; présenter les résultats et recommandations qualifiées, période de consommation et horizon d'action. L'enregistrement est volontaire. Proposer « Mon bilan personnel » et les organisations effectivement autorisées, avec site explicite si applicable. Indiquer les données partagées (agrégats et périmètre) avant confirmation. Réutiliser le calculateur et les imports, aucun second moteur. Le calcul seul ne crée aucune ligne.
2. Depuis `/dashboard` et/ou le profil existant, ouvrir le suivi personnel privé ; lien retour vers le calculateur. Afficher déclarations, plans acceptés, progression, réalisations, historique, exclusions/corrections, filtres temporels et preuves. Ne pas créer une nouvelle route si un onglet existant convient.
3. Ajouter « Engagements environnementaux » à `EnterpriseOrganizationWorkspace` dans l'espace entreprise accessible depuis `/dashboard` et `/sponsor-portal` selon le contrat actuel. Au changement d'organisation/site, annuler les requêtes obsolètes et vider les données du scope précédent. Réutiliser les huit vues existantes sans modifier leur comportement ; le nouvel onglet ne remplace ni Bilans RSE ni Collectes. Charger à l'activation, avec états vide, partiel, erreur, accès révoqué et pagination. Une invitation en attente ne donne pas accès au bilan.
4. Permettre l'organisation d'une collecte via le formulaire Actions embarqué canonique, inscription via parcours existant, action individuelle réelle et sélection d'une participation externe confirmée. Affecter la part au bilan choisi avec aperçu, provenance, et confirmation ; aucune double attribution ni sélection d'une quantité arbitraire. Ne pas lier automatiquement l'Action externe à l'organisation et ne pas changer sa visibilité ou son organisateur. Les membres voient uniquement les options admissibles.
5. Déclarer une contribution complémentaire avec champs adaptés au type, montant et devise, temps, date, démarches, projet, preuve facultative et statut. Permettre correction et annulation selon les droits ; distinguer prévu et réalisé. Afficher l'absence de preuve ou résultat inconnu ; pas de bouton de paiement.

## Vue de synthèse

- Empreinte IA cumulée brute, ventilation compatible et couverture ; eau, énergie, carbone et autres dimensions séparées, résultats mesurés/estimés distincts. Equivalences pédagogiques uniquement si référence reçue. Aucune carte « empreinte nette » obtenue par soustraction des collectes ou dons.
- Objectifs acceptés par plan, bénéficiaire, horizon et métrique ; réalisés, restant, surplus, provenance et statut de preuve. Pour une quantité sans cible, présenter le réalisé sans pourcentage inventé. Les contributions à une période historique restent datées correctement.
- Déchets et mégots attribués, temps indicatif et observé distincts, nombre d'Actions/participations et organisateurs. Ne pas présenter le total de l'Action comme une part. Les montants financiers sont séparés par devise et statut, les démarches par jalons. Les comparaisons de bénéfices restent qualifiées et non compensables entre dimensions.
- Historique chronologique de sources, corrections et réaffectations ; agrégats partagés sans classement de salariés, identifiants bruts ou détails IA de tiers. Les scopes RLS et minimisation restent valables sur graphiques, filtres, exports et liens profonds. Pas de polling ou de chargements non bornés inutiles.

## Rapports

Étendre les services de rapports existants et l'onglet Bilans RSE avec section engagements optionnelle, PDF et CSV privés selon droits existants. Trois ensembles non additionnables : total physique des événements organisés/coorganisés, mobilisation et parts affectées, déclarations IA/engagements. Respecter organisation, établissement, période, campagne (uniquement si association explicite), couverture et provenance. Ne jamais affecter automatiquement toutes les contributions d'un site à une campagne. Les anciennes générations conservent leurs snapshots et sont présentées comme historiques ; les nouvelles reflètent les corrections. Pas de publication dans bibliothèque publique, lien de partage non autorisé, conformité CSRD/BEGES, avantage fiscal ou certification implicite. Ne pas élargir les droits CSV aux membres ordinaires si le contrat les réserve aux responsables.

## Réception

FR/EN, desktop et mobile responsive, navigation clavier, accessibilité, états de session et d'organisation, erreurs, concurrents et mise à jour des données sans fuite de scope. Utiliser les fiches CURRENT route-first des surfaces effectivement modifiées sans restructuration ni régénération d'assets. Exécuter les cas ENG-17 de [RECETTE](RECETTE.md) avec deux comptes et organisations distinctes, preuve PostgreSQL/RLS et preuves ciblées dans les lanes autorisées. Les campagnes E2E restent suspendues selon la politique du dépôt. La réception complète exige les preuves obligatoires compatibles, notamment les frontières d’accès et de rendu.

## STOP CONDITION

Un particulier ou membre autorisé peut enregistrer son bilan IA dans la bonne destination, adopter un plan, effectuer des collectes et contributions complémentaires, suivre les objectifs et exporter selon ses droits, sans fausse compensation ni double comptage. Publier selon AGENTS.md.

## État du périmètre intégré

Le parcours Web réutilise le calculateur, le suivi personnel et les vues organisationnelles. L’onglet engagements expose le bilan de l’organisation entière aux responsables habilités. Les mandats limités à un établissement ne donnent pas accès à cet agrégat. Les nouveaux rapports privés incluent une projection des objectifs pour le seul périmètre organisationnel sans filtre d’établissement ni de campagne. Les générations précédentes restent inchangées.
