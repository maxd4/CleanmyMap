# Politique de confidentialité

**Dernière mise à jour : 31 décembre 2026**

Cette politique décrit les traitements de données personnelles mis en œuvre
par CleanMyMap au regard du code et de la configuration du service web. Les
champs effectivement demandés peuvent varier selon la fonctionnalité choisie.

## 1. Responsable et contact

Le responsable du traitement est **Maxence Deroome**, personne physique éditant
CleanMyMap à titre non professionnel dans le cadre d'un projet
étudiant. Aucune société, entreprise, association ou autre personne morale
n'exploite actuellement le service.

Pour toute question, demande de droit ou retrait d'un consentement, le point
de contact est <contact@cleanmymap.fr>. Le domicile et le téléphone personnels
de l'éditeur ne sont pas publiés. Aucun DPO n'est désigné à ce jour ; ce
contact est le référent RGPD. Pour les personnes résidant au Québec, il assure
aussi le rôle de responsable de la protection des renseignements personnels
(RPRP) au sens de la Loi 25.

Le service est actuellement ciblé en France. Il peut être consulté depuis
d'autres territoires, sans ciblage commercial actif au Royaume-Uni, aux
États-Unis ou au Maroc. Le seuil de 15 ans appliqué aux traitements concernés
correspond au cadre français ; le seuil de consentement numérique autonome
peut varier selon le pays, par exemple 16 ans au Luxembourg. La version
française de cette politique fait foi en cas de divergence avec un libellé
d'interface traduit, sous réserve des droits impératifs applicables localement.

## 2. Catégories de données traitées

Selon les parcours utilisés, CleanMyMap traite notamment :

- **Compte et profil** : identifiant Clerk, données d'identité fournies par
  Clerk, email, téléphone lorsqu'il est fourni, nom d'affichage, avatar, rôle,
  visibilité, badges, progression, préférence d'opt-in du classement public,
  arrondissement et rattachement de parrainage ;

Le prénom et le nom sont demandés pour relier les contributions au compte et
assurer les fonctions qui en dépendent. Leur stockage dans l'identité Clerk
reste distinct du label public choisi. Un nouveau compte sans préférence
enregistrée utilise le pseudonyme si un handle CleanMyMap valide existe, sinon
le libellé générique « Membre ». Le pseudonyme masque le nom dans les labels
qui appliquent cette préférence ; il ne rend pas anonymes toutes les
contributions ou les données accessibles aux équipes autorisées.
- **Déclarations personnelles Mon empreinte IA (facultatif après connexion)** :
  fournisseur, modèle et opérateur déclarés, région physique déclarée, période
  UTC, granularité, nombres de requêtes, catégories de tokens, multimodalité,
  frontière et preuve énergétique, ainsi qu'un snapshot scientifique
  versionné. Les prompts, conversations, factures, clés d'API, credentials et
  identifiants bruts de compte fournisseur ne sont ni demandés ni enregistrés ;
- **Tranche d'âge déclarée** : statut `under_15`, `15_or_over` ou `unknown`
  pour les traitements facultatifs. Il est conservé dans les métadonnées
  privées Clerk et, pour le contrôle analytique côté navigateur, dans le
  cookie dédié. Aucune date de naissance exacte ni pièce d'identité n'est
  collectée ;
- **Déclarations d'accessibilité et d'inclusion** : CleanMyMap ne demande et ne
  stocke actuellement aucune déclaration de handicap ou de parcours
  d'insertion. La rubrique correspondante des réglages indique que la collecte
  est désactivée pendant l'examen juridique et de confidentialité. Une
  éventuelle évolution est décrite comme projet non activé dans la
  [note de gouvernance dédiée](accessibility-inclusion-data-governance.md) ;
- **Authentification et sécurité** : données de session, identifiants
  techniques, données nécessaires à la prévention des abus et au diagnostic ;
- **Actions, lieux et médias** : dates, types, libellés, coordonnées, notes,
  mesures déclarées, tracés, statuts de modération et métadonnées de médias.
  Les fichiers sont stockés séparément de la table métier ;
- **Registre privé de présence** : libellé minimal choisi par l’organisateur,
  statut de pointage observé, éventuel identifiant de compte associé, équipe
  facultative et chef d’équipe. Ces données servent uniquement à préparer,
  organiser et rapprocher le déroulement d’une action ; aucune donnée médicale,
  coordonnée, date de naissance ou séparation nom/prénom n’est requise. Les
  organisateurs autorisés et les administrateurs habilités y accèdent par les
  surfaces privées. Les identités, équipes et chefs ne sont pas diffusés dans
  les projections publiques, exports ou briefings partageables ; les erreurs
  API et journaux de maintenance sont expurgés ou agrégés ;
- **Communauté** : événements, organisateurs, RSVP, messages, destinataires,
  zones et pièces jointes lorsqu'elles sont utilisées ;
- **Demandes et communication** : feedback, demandes de support, promotion,
  onboarding partenaire et demandes RGPD, notamment l'email, le type de
  demande, le message, la page d'origine, l'identifiant de compte lorsqu'il
  est disponible et l'état de notification ;
- **Proposition d'aide SPOGOMI** : nom, prénom, e-mail ou téléphone, type d'aide,
  motivations, compétences utiles et expérience en cleanwalks lorsqu'un compte
  authentifié propose son aide à l'organisation d'une édition. Ces données sont
  visibles uniquement par le demandeur et l'organisation habilitée de cette
  édition ; elles ne créent pas une participation sportive.
- **Notifications de contenu** : URL exacte, motif circonstancié, type ou
  identifiant technique facultatif, nom/email lorsqu'ils sont fournis, motif
  d'exception d'identité, identifiant de suivi et états de traitement. Le
  contenu tiers lui-même n'est pas copié ;
- **Newsletter** : email, état d'inscription, source, consentement et dates
  associées lorsque l'inscription est proposée ;
- **Notifications, progression et audit** : identifiant utilisateur, contenu
  et statut de notification, événements de progression, identifiant
  d'opération, acteur administratif, résultat et détails techniques bornés ;
- **Opérations financières Stripe historiques** : identifiant de session
  Checkout et de PaymentIntent,
  identifiant de PaymentIntent, catégorie choisie, montant total en centimes,
  montant remboursé en centimes, devise, statut, dates de paiement et de mise
  à jour ; identifiant d'événement webhook, type, identifiant d'objet et date
  de traitement ; agrégats publics par catégorie. CleanMyMap ne stocke pas le
  numéro de carte, sa date d'expiration ni son cryptogramme. Stripe Checkout et
  OnParticipe sont désactivés pour toute nouvelle collecte ; le webhook signé
  reste disponible pour des événements ou remboursements historiques tardifs ;
- **Analytics** : après consentement, identifiant de session, étape ou mode de
  parcours, identifiant Clerk éventuel et métadonnées nécessaires à la mesure.

Des données peuvent être reçues indirectement lorsqu'un autre utilisateur vous
associe à un événement, une participation, une action, un message, un
parrainage ou un contenu.

## 3. Finalités et bases légales

| Traitement | Finalité | Base légale |
| --- | --- | --- |
| Compte, profil et authentification | Créer le compte, authentifier la personne et fournir les fonctions choisies | Exécution du service ou mesures précontractuelles pertinentes ; intérêt légitime de sécurité |
| Actions, lieux, événements et messagerie | Enregistrer les contributions et fournir les fonctions communautaires demandées | Exécution du service |
| Déclarations personnelles Mon empreinte IA | Calculer anonymement puis, au choix, sauvegarder et gérer les déclarations privées | Exécution de la fonctionnalité expressément demandée |
| Support et demandes RGPD | Répondre, instruire une demande et en suivre le traitement | Intérêt légitime pour le support ; obligation légale pour les droits RGPD |
| Notification de contenu | Recevoir, examiner et suivre une notification concernant un contenu potentiellement illicite | Intérêt légitime ; obligation légale lorsque le traitement l'impose |
| Newsletter | Envoyer les communications demandées | Consentement |
| Analytics et mesure d'audience | Mesurer les parcours après accord | Consentement |
| Sentry | Détecter, diagnostiquer et prévenir les erreurs, abus et incidents | Intérêt légitime de sécurité et de fonctionnement |
| Création facultative d'un lien de parrainage | Générer et permettre le partage d'une invitation vers le service | Consentement ; pour les moins de 15 ans, consentement conjoint vérifié de l'enfant et du titulaire de l'autorité parentale |
| Attribution de parrainage et progression | Relier une invitation utilisée et fournir les éléments de progression | Exécution du service ; intérêt légitime d'animation |
| Proposition d'aide SPOGOMI | Recevoir, examiner et suivre une proposition privée pour une édition choisie | Mesures précontractuelles et exécution du service demandées ; intérêt légitime de sécurité |
| Classement public sur opt-in | Afficher une projection publique limitée du profil lorsque la personne active son choix | Consentement ou choix explicite de la personne ; retrait possible depuis `/reglages` |
| Page de membre publique facultative | Afficher les seuls éléments choisis séparément dans `/reglages` | Choix explicite indépendant du classement ; désactivation depuis `/reglages` |

Les traitements facultatifs reposant sur le consentement, notamment analytics,
newsletter, classement public et création d'un lien de parrainage, restent désactivés pour une personne déclarée
âgée de moins de 15 ans sans consentement parental conjoint vérifiable. Le
statut inconnu est traité avec la même prudence. Ce contrôle ne bloque pas la
consultation publique. La migration SEC-002 révoque les opt-ins de classement
antérieurs dont l'âge et le consentement parental n'étaient pas vérifiables ;
les personnes admissibles peuvent réactiver ce choix depuis `/reglages` après
la vérification serveur.

La consultation personnelle du résumé de parrainage reste disponible en
lecture seule. La création du lien d'invitation est une option distincte : le
serveur la refuse lorsque l'âge est `under_15` sans consentement parental
vérifié, ou lorsque l'âge est `unknown`.

La page de membre publique est un traitement facultatif indépendant du
classement public. Elle est désactivée par défaut et n'est publiée qu'après
activation explicite depuis les réglages. La personne peut choisir séparément
sa présentation (500 caractères au maximum), sa progression validée, son
activité confirmée et son territoire à l'échelle de la ville. Le consentement
au classement ne vaut pas consentement à cette page. Les affiliations ne sont
pas projetées tant qu'une source publique autorisée n'existe pas. La page est
indisponible lorsque l'éligibilité facultative ne peut pas être vérifiée;
aucun parcours de vérification parentale n'est actuellement proposé.

Lorsque le choix est activé, la projection du classement public peut contenir
uniquement un label public autorisé, le niveau, l'XP validée et les compteurs de
badges. Elle ne contient pas les identifiants Clerk, l'email, les metadata, le rôle,
l'XP pending, les contributions détaillées, l'impact personnel, l'historique ou
les données de modération ou la mécanique de modération ; le retrait du choix rend le profil absent de cette
projection.
| Opérations financières Stripe historiques | Conserver la traçabilité applicable et traiter des événements ou remboursements historiques tardifs vérifiés ; aucune nouvelle session Checkout n'est créée | Intérêt légitime de sécurité et de traçabilité ; obligation légale lorsqu'elle s'applique |

Les champs nécessaires à la fonction choisie sont obligatoires lorsqu'ils sont
signalés comme tels dans le parcours. Les champs complémentaires sont
facultatifs lorsqu'ils ne sont pas nécessaires à cette fonction.

## 4. Cookies, analytics et observabilité

Le choix cookies est conservé dans `localStorage` sous
`cleanmymap_cookie_consent` et dans le cookie
`cleanmymap_analytics_consent`, ainsi que la tranche minimale dans
`cleanmymap_age_band`. L'acceptation comme le refus sont mémorisés
pendant six mois ; une décision expirée est nettoyée et le choix est reproposé.

PostHog, Vercel Analytics et Vercel Speed Insights ne sont rendus ou activés
qu'après consentement analytics. Le contrôle permanent **Gérer mes cookies**
permet de rouvrir les choix. Le retrait arrête la capture PostHog et empêche le
rendu des intégrations Vercel conditionnelles ; un nouveau consentement peut
les réactiver. PostHog ne conserve que les événements explicites de navigation
et de parcours métier autorisés : aucune autocapture d'interaction ni session
replay n'est activée, et les payloads sont filtrés pour exclure les valeurs de
formulaires, frappes clavier, emails, identités nominatives, coordonnées
précises et données privées.
Les chemins, URL, liens, référents et métadonnées de tunnel sont normalisés
vers des catégories de routes connues ; les segments dynamiques, paramètres et
fragments privés ne sont pas conservés.

La consultation publique n'est pas conditionnée à une déclaration d'âge. Le
statut `under_15` ou `unknown` bloque toutefois l'activation des traitements
facultatifs concernés côté navigateur et côté serveur tant qu'aucun
consentement parental conjoint vérifiable n'est disponible.

Sentry n'est pas présenté comme un outil d'analytics soumis au consentement.
Lorsqu'une DSN est configurée, il sert à l'observabilité, au diagnostic et à la
sécurité. Les données techniques envoyées peuvent contenir des traces, des
messages d'erreur et des métadonnées utiles. Le runtime configure explicitement
la collecte Sentry pour conserver la baseline restrictive du SDK précédent :
les informations utilisateur, cookies, corps HTTP, données de requête de base
de données, files d'attente, variables et documents GraphQL, ainsi que les
entrées/sorties GenAI, sont désactivés ; les en-têtes et paramètres d'URL
identifiants sont filtrés. Cette configuration ne constitue pas une preuve de
la rétention ou du traitement ultérieur appliqué par Sentry, qui dépendent aussi
du compte et des paramètres du fournisseur.

## 5. Destinataires et prestataires

- **Clerk** : identité, authentification et métadonnées de compte ;
- **Supabase** : base de données, stockage et synchronisation métier ;
- **Vercel** : hébergement et exécution du site ; Analytics et Speed Insights
  seulement après consentement ;
- **Resend** : emails transactionnels, de support et de notification lorsque
  cet envoi est utilisé ;
- **PostHog** : analytics et mesure d'audience seulement après consentement,
  limités aux événements explicites autorisés et sans autocapture ni session
  replay ;
- **Sentry** : observabilité et sécurité lorsque la DSN est configurée ;
- **Stripe** : traitement technique limité aux opérations historiques persistées
  et aux événements ou remboursements tardifs vérifiés. Aucune nouvelle session
  Checkout n'est créée et OnParticipe n'est plus lié depuis le site ;
- **autorités compétentes** lorsque la loi l'exige ou l'autorise.

Ces prestataires sont distincts les uns des autres et ne sont pas tous
l'hébergeur du site.

## 6. Transferts hors EEE, du Québec et de Suisse

Le dépôt ne permet pas de vérifier de manière exhaustive la localisation
effective de chaque fournisseur, de chaque environnement ou de chaque flux.
Il ne publie donc pas de liste de pays, de décision d'adéquation ou de garantie
contractuelle précise non vérifiée. Lorsqu'un transfert hors EEE intervient,
il doit être encadré par le mécanisme légal et les garanties applicables au
fournisseur et à la configuration concernés. Selon les prestataires et leur
configuration, des données peuvent aussi être traitées ou transférées hors de
l'EEE, du Québec ou de la Suisse ; leur localisation effective n'est pas
exhaustivement vérifiable depuis le dépôt. Une évaluation formelle des facteurs
relatifs à la vie privée (EFVP) pour les transferts hors Québec reste à réaliser
avant tout ciblage actif du Québec. Au vu du périmètre et des traitements
actuellement établis, aucun représentant en Suisse n'est requis à ce jour au
titre de l'article 14 nLPD ; cette appréciation devra être réexaminée si la
situation change.

## 7. Conservation et critères

Les règles suivantes sont celles qui peuvent être établies à partir du
runtime :

- le consentement cookies et le refus sont conservés six mois ;
- les déclarations Mon empreinte IA restent dans l'espace privé owner-scoped
  jusqu'à leur suppression par l'utilisateur ou au traitement d'une demande de
  droits. Elles peuvent être modifiées, exclues, réactivées ou supprimées depuis
  leur page. Aucun délai automatique d'expiration ni purge périodique n'est
  configuré pour ces déclarations ;
- `contact_requests` a une cible de 120 jours après clôture ou envoi. Le schéma
  distant observé ne fournit pas d'horodatage d'envoi et aucune RPC de purge
  sûre n'est déployée. Le job quotidien de maintenance fonctionne en dry-run et
  renvoie `deferred` tant que cette dépendance manque. Le script manuel
  générique a un seuil par défaut de 120 jours, mais ne prouve pas une
  exécution planifiée ni ne distingue toutes les demandes encore actives ;
- le nettoyage générique traite aussi, selon sa configuration, des données de
  messages, événements, feedback, demandes de promotion et onboarding, ainsi
  que certains objets de stockage. Les archives qu'il produit sont des
  manifestes de comptage et de run, pas une copie des données personnelles ;
- les notifications `legal_content_reports` et les décisions associées sont
  conservées aussi longtemps que nécessaire à l'examen, au suivi, à la
  traçabilité et au respect des obligations applicables. Aucun délai fixe
  supplémentaire n'est configuré par le dépôt ;
- les reçus structurés de réconciliation de gamification sont conservés au
  plus 120 jours lorsque le cleanup explicite prévu par le dépôt est exécuté.
  Ils contiennent des deltas nécessaires à l'historique utilisateur, pas un
  snapshot exhaustif du compte ; le dépôt ne prouve ni une exécution planifiée
  ni une purge automatique hors de ce cleanup ;
- les identités opérationnelles du registre privé, y compris celles retirées
  logiquement, les équipes, leurs membres et chefs ainsi que les snapshots
  nominatifs d’audit sont éligibles à l’effacement définitif 90 jours après la
  fin de l’action. Pour les actions historiques sans heure de fin enregistrée,
  l’échéance est calculée depuis la fin du jour local de l’action dans son
  fuseau, afin de ne pas effacer trop tôt. Le job quotidien existant vérifie
  d’abord les candidats en dry-run, puis purge atomiquement ces seules données
  privées après revalidation. Le dry-run et les logs de maintenance ne
  contiennent aucun libellé ni composition d’équipe. La synchronisation
  d’inscriptions confirmées ne recrée pas une identité opérationnelle après
  l’échéance ; les durées des
  sauvegardes et fournisseurs restent soumises à leurs configurations propres ;
- les profils, actions, lieux, médias, rapports, notifications, progression et
  audits suivent le besoin du service, les paramètres de publication et les
  nécessités de sécurité ou de preuve. Aucune durée générique non vérifiée
  n'est annoncée ;
- les propositions d'aide SPOGOMI portent une borne `retention_until` de 24 mois
  après leur création, prolongée de 24 mois après une décision. Cette borne
  rend la suppression éligible et vérifiable. Le job quotidien de contrôle est
  enregistré, mais reste en dry-run et renvoie `deferred` tant que la RPC de
  purge revue n'est pas déployée ; aucune suppression automatique n'est
  démontrée. L'accès, la rectification et l'effacement peuvent être demandés
  via le contact RGPD ; aucune coordonnée n'est publiée ;
- les faits de paiement et événements Stripe historiques persistés dans les
  tables serveur suivent les besoins de traçabilité et de traitement de
  remboursements tardifs. Aucun mécanisme de purge ni délai fixe propre à ces
  tables n'est démontré par le dépôt ; aucune collecte nouvelle n'est proposée.
  Les agrégats publics restent des projections de montants sans données de carte
  ni PII ;
- après confirmation d'un retrait de newsletter, le statut devient
  `unsubscribed`, mais l'adresse reste en base. Le schéma ne porte pas de date
  de désinscription et aucune RPC de purge n'est déployée ; le job quotidien
  enregistré reste en dry-run et renvoie `deferred`. Aucune durée de purge
  après retrait n'est donc actuellement appliquée ;
- aucune purge automatique des comptes inactifs après trois ans n'est
  démontrée. Le verrou `assertDestructiveExecutionDisabled()` reste actif ;
  une demande de suppression de compte nécessite encore le workflow de demande
  et un suivi manuel, car la suppression destructive n'est pas exécutée ;
- aucune purge à un an des journaux techniques ou empreintes IP n'est
  démontrée dans le dépôt, et les paramètres effectifs des prestataires ne
  sont pas vérifiés ici ;
- les durées de conservation appliquées directement par Clerk, Supabase,
  Vercel, Resend, PostHog et Sentry dépendent de leurs configurations et
  conditions propres et ne sont pas fixées par ce dépôt.

« Retirer de la liste » masque l’entrée du registre actif mais constitue une
suppression logique auditée, pas l’effacement définitif. Une demande d’accès,
de rectification ou d’effacement du registre est examinée au regard des
données concernées, des droits des tiers, des obligations de conservation et
des nécessités de preuve ou de sécurité. Si une conservation légale s’applique,
seules les données nécessaires à cette obligation peuvent être conservées dans
le contrat de preuve concerné ; la purge du registre ne modifie pas les
actions, inscriptions, participations finales ni statistiques collectives.
Aucune suppression globale de toutes les données n'est promise. Les durées
spécifiques sont définies par la présente politique et les règles CNIL
applicables ; le délai de 90 jours est une cible produit pour ce registre, pas
une durée universelle applicable aux autres traitements. Voir [l’article 5 du
RGPD](https://eur-lex.europa.eu/eli/reg/2016/679/oj/fra) et les repères CNIL
sur les [durées de conservation](https://www.cnil.fr/fr/passer-laction/les-durees-de-conservation-des-donnees).

## 8. Droits et demandes

Selon le traitement, vous pouvez exercer les droits suivants : accès,
rectification, effacement, limitation, opposition, portabilité lorsque
applicable et retrait du consentement. Le retrait n'affecte pas les traitements
réalisés avant celui-ci.

Utilisez le [contact](https://cleanmymap.fr/contact) ou le formulaire RGPD
présent sur cette page publique. Une vérification raisonnable peut être
demandée lorsqu'elle est nécessaire pour protéger les données d'une autre
personne.

Le formulaire [Signaler un contenu potentiellement illicite](https://cleanmymap.fr/signaler-contenu-illicite)
répond à une finalité distincte et ne remplace pas une demande RGPD.

La demande est traitée dans un délai d'un mois à compter de sa réception. Ce
délai peut être prolongé de deux mois lorsque la complexité ou le nombre de
demandes le justifie ; la personne en est informée dans le premier mois.

## 9. Réclamation auprès de la CNIL

Après ou parallèlement à votre demande, vous pouvez saisir la CNIL via son site
officiel : <https://www.cnil.fr/fr/adresser-une-plainte>.

## 10. Décision automatisée et sécurité

Aucune fonctionnalité identifiée ne prend actuellement une décision
exclusivement automatisée produisant des effets juridiques ou un effet
significatif similaire à l'égard d'une personne.

Les mesures visibles comprennent les contrôles d'accès administrateur, les
restrictions d'accès aux données, la validation des entrées, la limitation des
abus, la journalisation de certaines opérations et la minimisation des champs.
Cette description ne constitue pas une promesse de chiffrement des sauvegardes,
de localisation européenne des serveurs ou de masquage non configuré.

## 11. Mise à jour

Cette politique est révisée lorsqu'un traitement, un fournisseur, une base
légale ou un mécanisme effectif de conservation change.
