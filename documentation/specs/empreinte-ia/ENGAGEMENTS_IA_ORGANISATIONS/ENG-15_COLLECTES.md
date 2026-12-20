# ENG-15 : Affectation des contributions de collecte

**Contrat ENG-15.** Objectif : créditer les objectifs volontaires de collecte du bénéficiaire choisi à partir de la part réelle ou estimée admissible du participant, y compris les Actions externes à son organisation. Dépend de ENG-14.

Le lot de préparation distingue les structures contributives, sélectionnées
explicitement, des organisateurs et partenaires de soutien. La répartition
organisationnelle est égale à 1/N et reste indépendante du rattachement des
équipes. Le choix personnel après confirmation est conservé séparément, sans
adhésion ni droit de gestion. Le lot 2 projette les soldes attribués disponibles et ne crée aucune
affectation à un objectif IA.

## Source unique et éligibilité

Réutiliser `allocateActionParticipantImpact`, `individual-impact.ts`, `group-participation-impact-read.ts`, les participations finales et les mécanismes de revendication/validation existants. L'identité logique de la part est Action + participant + métrique, sa valeur effective dépend de la révision canonique ; conserver la provenance mesurée/estimée, version et référence. Ne pas persister de nouvelle valeur éditable de collecte. Les mesures de mégots et déchets hors mégots ne sont pas interchangeables ; une mesure inconnue reste NA. Ne pas présumer que le poids total exclut les mégots si le contrat source ne le garantit pas.

Seules les Actions réelles, finalisées et admissibles selon les contrats Actions, avec présence/participation et collecte effectives confirmées et part valide, peuvent alimenter la progression réalisée. Exclure les brouillons, actions refusées/annulées, demandes en attente et participants non collecteurs. Les Actions internes et sur invitation sont admissibles si leur visibilité et leurs droits l'autorisent ; ne pas rendre ces Actions publiques. Une inscription ou un rôle organisateur n'est pas une preuve de collecte. Une lecture tronquée, indisponible ou incohérente ne devient pas zéro ni un crédit.

## Rattachement et attribution

- Le participant choisit son bilan personnel ou une organisation active autorisée (site si nécessaire). Pas de crédit automatique lors de l'inscription, d'une invitation ou du rattachement d'une Action au workspace. Préselection personnelle possible, confirmation explicite requise ; les parts non affectées restent disponibles. La réclamation rétroactive d'une participation respecte les workflows de confirmation existants.
- Une part effective est affectée entièrement à un seul bénéficiaire à la fois (v1), sans fractionnement arbitraire entre organisations. Référence canonique unique, contrainte transactionnelle et requêtes idempotentes. Une affectation à un plan ou des objectifs compatibles ne peut jamais dépasser cette part ; pas de double emploi d'une même métrique entre plusieurs plans.
- Distinguer organisateur principal, coorganisateurs, participant, bénéficiaire, audience. Le total opérationnel de l'Action et ses observations restent inchangés, y compris le bilan privé de l'organisateur. Les bénéficiaires d'engagement ne reçoivent que les parts affectées, jamais le total événementiel en supplément. Un partage de preuve ne constitue pas un transfert. Aucun impact sur XP, badges, historique individuel, responsabilité ou droits de gestion des Actions.
- Gérer corrections de révision, retrait de confirmation, annulation et changement de bénéficiaire en transaction : réconcilier la valeur effective et tous les agrégats, conserver la trace des décisions, invalidation immédiate d'un crédit devenu inéligible. Un changement de révision ne crée pas une deuxième part. Les adhésions révoquées suivent ENG-14. Ne pas déplacer automatiquement les contributions historiques à l'occasion d'un changement d'employeur.
- Cas collectifs sans part personnelle démontrée : afficher l'événement comme mobilisation/total opérationnel séparé ; ne pas attribuer artificiellement sa totalité au plan IA. Les reliquats non attribués restent distincts.

## Distribution et soldes du lot 2

Le résultat physique reste unique. Les historiques personnels et organisationnels décrivent des activités qui peuvent porter sur les mêmes quantités. Ils ne s’additionnent pas. Les structures contributives reçoivent historiquement 1/N du résultat admissible, indépendamment des décisions ultérieures. Les partenaires non collecteurs gardent leur rôle sans quote-part.

Par métrique, les décisions personnelles ou les apports explicites retirent leur part du collectif. Le reliquat est réparti entre les structures contributives, ou reste non attribué en leur absence. Un apport s’ajoute à son bénéficiaire unique. Les parts réservées à une fiche d’annuaire restent liées à cette identité jusqu’à la vérification d’un espace. La récupération et l’apport ne changent ni les historiques, ni les mesures, ni les XP.

La projection réutilise `allocateActionParticipantImpact` et les mesures canoniques. Les kilogrammes sont répartis au millionième et les mégots en unités entières, par plus forts restes avec départage stable. Une précision incompatible ou une source incohérente ne donne pas de solde mobilisable. Les métriques inconnues restent NA. Les parts de participants non encore identifiés restent dans le reliquat admissible.

Les décisions sont conservées dans `action_collection_part_decisions` sans quantité éditable. Le RPC serveur verrouille l’action et les participations, contrôle la révision source, la révision de décision, le bénéficiaire et l’identité de l’acteur. Une requête identique est idempotente. Une correction par responsable habilité ou administrateur exige un motif. Les organisations actives peuvent autoriser les apports externes. Une modification d’adhésion ne transfère aucune part existante. Les RPC sont réservés au serveur et les audits sont filtrés selon le périmètre.

Dans ce lot, aucune nouvelle affectation à un objectif IA n’est créée. Le mobilisé reste nul pour les nouvelles projections sans affectation active. Le lot 3 traite l’intégration des engagements et la migration des anciens liens directs. Les vues restent privées et ne publient aucun registre nominatif.
## Affectations du lot 3

Une affectation volontaire consomme le solde de son bénéficiaire et de sa
métrique. Le registre conserve la référence de l’action, les quantités en
unités entières, le motif, l’auteur et les corrections. Le serveur réutilise la
projection des quotes-parts. Les RPC vérifient les révisions et verrouillent les
sources avant toute affectation. Une révocation restitue uniquement la quantité
encore admissible. Les corrections retirent le déficit des affectations les plus
récentes de la source et notifient les responsables concernés.

Les anciens liens directs restent consultables comme historique. Ils ne créent
aucune affectation réalisée. Une modification de source est réconciliée à la
lecture et avant toute nouvelle affectation. Le changement de quote-part déclenche
également une tentative de réconciliation immédiate. En cas d’échec, la reprise
reste possible à la prochaine lecture. Une progression publique périmée est
masquée jusqu’à réconciliation.

Les responsables habilités révoquent une quantité depuis leur espace. Les
administrateurs autorisés disposent d’un audit ciblé par identifiant et peuvent
réduire une affectation avec motif. Cette opération ne leur permet pas de
mobiliser le solde d’autrui.

## Qualification scientifique

La collecte réalisée réduit un objectif de collecte (kg et mégots) et, si documenté, de temps effectivement consacré. La substitution carbone BNR nécessite matière qualifiée et incorporation/filière documentées, non seulement poids ramassé. Les 500 L/mégot sont un proxy de risque, jamais des litres consommés évités. Aucun crédit CO2e automatique par mégot ; scénario prestataire CO2 conditionnel seulement. Aucune conversion kWh fossile en kWh électriques compensés. Réutiliser le lot 13 et le registre scientifique. Un objectif de plan hypothétique reste distinct d'une mesure réalisée.

## STOP CONDITION

Un membre peut affecter sa part confirmée à un bilan personnel ou à son organisation, y compris après participation à une Action d'un organisateur externe ; aucune duplication, fuite privée, modification de mesure ni régression d'XP. Exécuter les cas ENG-15 dans [RECETTE](RECETTE.md), mettre à jour les owners CURRENT et publier conformément à AGENTS.md.

## Valorisation des contributions

Le maintien et l’apport explicitement confirmés d’une part positive peuvent
déclencher une seule reconnaissance personnelle Esprit collectif sans XP.
Les historiques de terrain restent inchangés. La reconnaissance
Coopération interstructures porte sur une action admissible et deux structures
contributives canoniques distinctes au minimum. Les comptes de contributeurs
uniques et de participations cumulées sont distincts.

Les jalons des objectifs sont recalculés depuis les affectations effectives.
Les seuils ne créent aucun crédit supplémentaire. Les projections, financements
et objectifs atteints ne constituent pas une preuve de compensation carbone.

## Ventilations et réconciliation des objectifs

La déclaration de collecte versionnée est l'unique source des catégories et
matières. Seul le mode actif est projeté après contrôle de cohérence avec la
masse totale. Les ventilations absentes ou incohérentes restent indisponibles.
Une ventilation personnelle ou organisationnelle est une estimation proportionnelle
de la part effective. Une mesure individuelle du poids conserve sa provenance,
sans établir à elle seule une composition personnelle mesurée.

Les unités de ventilation sont les millionièmes de kilogramme. Les plus forts
restes et l'identité stable départagent les arrondis. Chaque catégorie est
conservée entre bénéficiaires et reliquats, y compris les fiches d'annuaire sans
espace vérifié. Les affectations existantes aux objectifs consomment ces mêmes
unités de poids. Leurs ventilations sont dérivées dans l'ordre de création des
affectations et recalculées après correction ou révocation. Aucun solde de
matière indépendant ne permet de mobiliser une seconde fois le poids.

Les références d'affectation sont lues après autorisation du périmètre et leur
quantité est comparée à celle du bilan réconcilié. Une lecture concurrente
incompatible rend la ventilation indisponible. Les mégots conservent leur unité
entière et leur proxy hydrique pédagogique. Le moteur scientifique commun
projette les potentiels conditionnels uniquement avec les données et facteurs
compatibles. Une projection ne certifie aucun crédit carbone ou hydrique.

Les événements Mohs et XP restent fondés sur l'impact personnel historique
valide. Un changement de bénéficiaire ou une mobilisation ne change pas cette
preuve. Esprit collectif conserve sa reconnaissance unique sans XP, et
Coopération interstructures reste attachée à l'action. Première mobilisation et
Engagement réalisé sont des indications contextuelles recalculées depuis les
affectations effectives, sans nouveau badge ni XP. Les totaux bruts restent
`NON_GAMIFIED` pour toute conversion directe en XP ou progression.
