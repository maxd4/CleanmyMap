# Calibration de l'économie XP et des badges

> Statut : `PLAN / ETUDE DE CALIBRATION` (mise à jour de traçabilité au 17 décembre 2026). L'étude initiale du 30 novembre 2026 comparait le barème V2 (`progression-rules-v2`) à la première variante PLAN. Depuis, l'implémentation `engagement-economy-v3` (`economy-calibration.ts`, `progression-rules-v3`, `economyLevel`, `economy_base_credit` / `economy_tier_unlock`) est raccordée sur `main` avec `155/155` fichiers Vitest (`729/729` tests) `PASS`, mais **l'arbitrage de transition historique des anciens XP, les preuves SQL/pgTAP éphémères et les preuves navigateur (`SUSPENDED / NOT_RUN`) restent ouverts**. L'hypothèse de conception « 1 action/mois · 500 mégots · 5 kg » n'est pas une statistique d'usage mesurée. Aucun recalcul rétroactif ni mutation de production n'est autorisé sans contrat de transition validé.

## 1. Objectif et sources propriétaires

La gamification est secondaire : reconnaître l'engagement utile, rendre les progrès compréhensibles et valoriser la qualité sans pousser à faire des actions pour les points. Une contribution valide doit rester utile sans récompense, une interruption ne doit pas créer de dette, et une participation simple doit permettre d'avancer durablement sans obligation de devenir organisateur, de diversifier artificiellement ses pratiques ou d'exposer son profil.

Sources CURRENT : [règles de niveau](../../../apps/web/src/lib/gamification/progression/progression-rules.ts), [calcul du niveau réel](../../../apps/web/src/lib/gamification/progression/progression-formulas.ts), [contributions vérifiées](../../../apps/web/src/lib/gamification/progression/progression-contributions.ts), [registre](../../../apps/web/src/lib/gamification/progression/gamification-registry.ts), [règles du ledger](../../../apps/web/src/lib/gamification/progression/gamification-rules.ts), [catalogue](../../../apps/web/src/lib/gamification/progression/gamification-catalog.ts), [contrat des badges](../../../apps/web/src/lib/gamification/progression/leaderboard-badges.ts) et [moteur](GAMIFICATION_ENGINE.md). Les décisions générales non compétitives restent dans [leur owner produit](../../product/gamification-non-competitive.md). L'[inventaire](../../product/gamification-inventory.md) porte les surfaces et le [manifeste d'extension](../../specs/gamification-expansion/README_CODEX.md) les reliquats conditionnels. Cette fiche porte exclusivement la comparaison économique et les décisions proposées pour la prochaine révision.

## 2. Diagnostic du barème actuel

Pour un niveau n, le cumul requis est T(n)=n(n-1)/2 XP, avec un maximum de 500. Le coût marginal n XP augmente sans borne jusqu'au maximum. Avec un rythme d'XP constant, le niveau potentiel croît comme la racine carrée de la durée. Le niveau réel peut être plus bas : contributions vérifiées >= floor(1,5 n), diversité >= min(5,1+floor((n-1)/3)), événements collectifs >= floor(n/4), et, à partir de 5 en présence d'organisation, qualité >=70 et ratio validé >=0,6. La boucle s'arrête au premier niveau non admissible. Ces prérequis ne sont pas des permissions AuthZ.

| Famille | Gain CURRENT relu | Risque ou divergence |
|---|---|---|
| Participation | +1 par palier 1,3,5,10,15,20,25,30 puis tous les 10 ; pas de crédit par présence simple hors palier | Récompenses de plus en plus espacées, spécialisation pure bloquée au niveau 3 par diversité |
| Organisation | +1 / nombre d'organisateurs canoniques par action validée ; grades gemmes projetés séparément | Pas d'événement XP indépendant pour chaque grade ; coorganisateurs à préserver |
| Exploration | +1 par lieu distinct, +1 par grade, +1 par seuil historique 5 à 50 par pas de 5 | Triple crédit possible à un même franchissement ; l'identité réelle du lieu reste essentielle |
| Zones propres | +1 par zone canonique validée ou nettoyée ; grades projetés, continuation 50+ sans XP de palier | Crédit direct et grade non convergents |
| Régularité | +s XP au mois actif consécutif s, soit 78 à 12 mois, 300 à 24 mois | Croissance quadratique de la série ; le lecteur actuel exclut seulement rejected dans computeMonthlyRegularityAwards et reçoit les actions créées/organisées, pas toutes les présences ; admissibilité finale à sécuriser |
| Polyvalence | +k au cycle k de k actions dans chacun des trois contextes, sans réemploi des mêmes actions | Incitation aux contextes artificiels ; difficulté croissante et grade distinct |
| Apprentissage | par format 50=1,100=2 ; équilibre de tous les 10 formats : 10=1,50=1,100=2 | Agrégats insuffisants pour prouver les réponses distinctes, arrêt XP à 100 par format ; catalogue global sur somme, continuation générique tous les 5 sans fait XP correspondant |
| Modération | +1 par palier gemme 1,3,5,8,10,15,20,+5 ; certains one-shot à 0 | Activité privilégiée, aucune prime à la vitesse ni à une décision positive ; risque de volume disproportionné |
| Cartographie | +1 par action avec trace acceptée distincte ; grades 1,5,10,25 et continuation catalogue | L'affichage d'un palier ne prouve pas un événement de franchissement |
| Feedback | +1 par palier 1,5,10,+5 ; trois collections secondaires à 0 | Le retour doit être réellement accepté et distinct |
| Parrainage | +2 par filleul utile ; badge one-shot et collection | Le gain par filleul domine rapidement d'autres contributions ; aucun gain pour inscription seule |
| Expansion | 9 collections, premier palier sans XP ; 3 collections à XP ensuite, 6 à 0 ; 9 one-shot dont 5 à 0 | Incompatible avec le nouveau principe « chaque véritable palier personnel et one-shot doit créditer de l'XP » |

Sources numériques : [barèmes terrain](../../../apps/web/src/lib/gamification/badges/families.ts), [faits compteurs](../../../apps/web/src/lib/gamification/progression/gamification-counter-facts.ts), [organisation](../../../apps/web/src/lib/gamification/progression/progression-utils.ts), [régularité](../../../apps/web/src/lib/gamification/progression/monthly-regularity.ts), [polyvalence](../../../apps/web/src/lib/gamification/progression/action-balance-calculation.ts), [gemmes](../../../apps/web/src/lib/gamification/progression/gem-progression.ts), [quiz](../../../apps/web/src/lib/gamification/progression/quiz-milestones.ts), [projection du quiz](../../../apps/web/src/lib/gamification/progression/quiz-learning-progression.ts), [feedback](../../../apps/web/src/lib/gamification/progression/gamification-feedback-facts.ts), [expansion](../../../apps/web/src/lib/gamification/progression/engagement-expansion-policy.ts) et [one-shot](../../../apps/web/src/lib/gamification/progression/current-milestones.ts). Les paramètres CURRENT restent propriétaires dans ces fichiers ; ce tableau est une photographie datée.

## 3. Variante recommandée : progression douce à long terme (PLAN)

### Courbe globale

Conserver le niveau initial 1, augmenter modérément les quatre premiers coûts (2,3,4,5 XP), puis conserver un coût marginal de 5 XP à chaque niveau. Cumul P(n)=(n-1)(n+2)/2 pour 1<=n<=5, puis 14+5(n-5). Conserver le maximum 500 tant qu'une autre décision n'existe pas. Cette variante est une hypothèse de calibration, pas une constante runtime adoptée.

| Niveau | XP cumulée CURRENT | XP cumulée proposée |
|---:|---:|---:|
| 1 | 0 | 0 |
| 2 | 1 | 2 |
| 3 | 3 | 5 |
| 4 | 6 | 9 |
| 5 | 10 | 14 |
| 6 | 15 | 19 |
| 10 | 45 | 39 |
| 15 | 105 | 64 |
| 20 | 190 | 89 |
| 30 | 435 | 139 |
| 50 | 1225 | 239 |
| 100 | 4950 | 489 |
| 200 | 19900 | 989 |
| 500 | 124750 | 2489 |

Le temps pour franchir un niveau devient approximativement constant à activité comparable après le niveau 5. L'XP demeure par nature discrète. Un coût de 5 XP est un premier choix de conception à tester contre 4 et 6 XP, pas une mesure de la difficulté perçue. Ne pas confondre pente linéaire et fréquence élevée de récompenses.

**Arbitrage sur les prérequis.** Pour que la spécialisation volontaire reste légitime, recommander un niveau numérique dérivé de la seule XP validée dans la variante, et conserver les preuves de diversité, qualité et participation collective comme indicateurs d'engagement non bloquants, dans l'owner du statut d'engagement existant après arbitrage. Aucun nouveau privilège ; les droits et la qualification des preuves restent stricts. Alternative conservatrice : appliquer seulement le nouveau cumul mais maintenir les prérequis V2 ; elle ne résout pas le plafond du bénévole spécialisé ou de l'organisateur solitaire. L'alternative ne doit pas être supprimée sans comparaison. La suppression des verrous de niveau et la transition des historiques exigent une décision produit explicite et des preuves anti-abus.

### Barème candidat et unités de preuve

Une véritable progression comporte un palier initial accessible, un montant positif au franchissement de chaque palier, puis des seuils ouverts. Ne pas faire passer un simple compteur ou une étape informative pour un palier récompensé. Les valeurs suivantes sont proposées pour la simulation, et non implémentées. Tous les montants sont des XP, pas des euros, des kilogrammes ou des crédits dépensables.

| Domaine | XP de base par preuve distincte | XP à chaque palier personnel | Cadence candidate |
|---|---:|---:|---|
| Participation | 0,50 par présence finale | 0,50 | Conserver seuils actuels ouverts |
| Organisation | 1 répartie entre organisateurs | 0,50 | Gemmes 1,3,5,8,10,15,20,+5 |
| Exploration | 0,25 par lieu qualifié | 0,25 | Conserver seuils actuels ouverts, fusionner le bonus historique 5/+5 avec la même progression de référence pour les nouveaux faits |
| Zones propres | 0,25 par zone validée distincte | 0,25 | Conserver seuils actuels ouverts |
| Cartographie | 0,25 par action distincte avec trace acceptée | 0,25 | 1,5,10,25,+5 avec owner commun ledger/catalogue |
| Régularité | 0 | 0,25 | Mois civils distincts avec au moins une contribution terrain finale admissible, consécutifs ou non ; gemmes ouvertes ; aucun multiplicateur de série |
| Polyvalence | 0 | 0,25 | Chaque cycle équilibré effectivement consommé ; conserver la définition des cycles jusqu'à arbitrage séparé ; grades sur certains cycles |
| Apprentissage | 0 | 0,50 | Une échelle commune de réponses distinctes vérifiées : 10,50,100,+50 ; équilibre et diversité suivis sans double crédit ; aucun nouveau crédit tant que preuve serveur anti-rejeu absente |
| Modération | 0 | 0,25 | Gemmes ouvertes sur dossiers indépendants réellement traités, scope privé ; aucun encouragement à traiter vite |
| Feedback | 0 | 0,25 | 1,5,10,+5 sur feedback accepté |
| 7 spécialisations terrain | 0 | 0,25 | Réutiliser leurs seuils et attestations ; vérifier éventuels recouvrements |
| 9 collections d'engagement | 0 | 0,25 | 1,3,5,10,20,+10 ; parrainage 0,50 au premier, puis 0,25 ; pas de +2 par filleul nouveau en plus de la collection |
| Futurs domaines | 0 par défaut | 0,25 | Cadence ouverte 1,3,5,10,20,+10 uniquement après preuve métier et examen du cumul |

La participation et l'organisation d'une même action pour un même compte ne génèrent qu'un seul gain de base : le maximum des deux montants admissibles (1/n organisateurs et 0,50 pour présence attestée), jamais leur somme ; les grades de deux compétences réellement distinctes peuvent franchir leur seuil sur cette action. Un coorganisateur sans présence confirmée conserve le partage 1/n. Pas d'XP par volume, distance, fichier, clic, message, don, inscription, compte créé ou déclaration non validée. Les traces, zones, lieux et actions doivent avoir des identités métier réellement distinctes ; vérifier la résistance au fractionnement d'une même intervention avant activation. Le plafond de bonus collectif CURRENT de 0,5 par action n'est pas compatible avec l'obligation de donner une XP positive à tous les paliers simultanés : dans la variante, le remplacer par des primes faibles, un examen des doublons et une mesure des cas extrêmes, pas par l'attribution arbitraire de 0 à un palier valide. Si une borne dure est souhaitée, réduire le nombre de mécaniques qui créditent le même fait plutôt que supprimer une récompense acquise.

### Badges, grades et one-shot

- Premier palier personnel réel : XP positive + badge acquis, jamais badge à zéro contribution. Aux paliers suivants : XP positive ; le badge existant évolue uniquement aux seuils visuels retenus. Pour les collections nouvelles, grades visuels aux seuils 1,5,20,50,100, puis tous les 50 ; les autres paliers alimentent XP et avancement sans créer une nouvelle identité de badge. Pour les familles historiques, conserver leurs noms et grades utiles ; arbitrer avant migration si certains deviennent des sous-paliers XP. Le grade doit appartenir à la famille, pas devenir un nouveau badge indépendant par défaut.
- Un one-shot personnel indépendant donne un badge et 0,25 XP (reconnaissance simple), 0,50 XP (accomplissement transversal substantiel) ou 1 XP pour Contributeur complet. Son identité stable n'est jamais réutilisée. Les nouvelles distinctions doivent être rares et compréhensibles.
- Quand le premier palier d'une collection et un one-shot historique désignent exactement la même preuve, un seul accomplissement crédité avec les libellés historiques conservés en compatibilité : Mobilisateur, Mesure traçable, Tri documenté, Formalités préparées, Parcours documenté, Parrainage utile sont proposés comme libellés compagnons de leur premier palier ; Première trace utile comme reconnaissance de la première organisation, Trace fondatrice comme compagnon de la boucle, Première modération comme premier grade. Ne pas fabriquer deux récompenses indépendantes pour la même condition. Participation retrouvée est à conserver historiquement, mais ne pas créer un bonus futur pour choisir un chemin de réclamation plutôt qu'une confirmation normale. La fusion des identités et la gestion des acquis sont des arbitrages PLAN, pas des suppressions de badges.
- One-shot indépendants proposés : Boucle bouclée 0,50 ; Donnée exemplaire 0,25 ; Première validation de participation 0,25 ; Première correction d'impact justifiée 0,25 ; Modérateur polyvalent 0,50 ; Premier arbitrage certifié 0,50. Pour les neuf transversaux : Du terrain à la carte, Savoir et agir, Bilan documenté 0,50 chacun ; Mobiliser et documenter, Du terrain au produit, Améliorateur polyvalent, Engagement partagé, Agir et préserver 0,25 chacun ; Contributeur complet 1. Tous délivrent XP et badge. Ne pas utiliser un bonus de qualité comme preuve de droits.
- Les distinctions collectives scolaires, trophées sportifs, repères scientifiques et récompenses territoriales saisonnières restent des reconnaissances descriptives hors palier XP personnel (exception recommandée à confirmer). Leur conversion en XP créerait un signal compétitif ou une assimilation erronée d'impact ; elle nécessite une décision explicite, non une activation implicite de la règle « chaque palier ». Les anciennes lignes BADGE_ONLY et COMPATIBILITY sont conservées comme historiques ; aucune requalification automatique rétroactive.
- Compter séparément : familles de badges acquises (une identité active, le meilleur grade), grades historiques atteints, one-shot indépendants, distinctions collectives/saisonnières. Le badgeTotal public CURRENT compte grades acquis + one-shot publics ; ne pas changer sa définition silencieusement. La nouvelle mesure de sobriété (badges actifs distincts) n'est pas ce badgeTotal. Revoir la projection privée/publique et les agrégats SQL avant tout changement du classement.

## 4. Simulations sur des usages contrastés

### Hypothèses et frontière de preuve

Chaque scénario part de zéro, sans XP legacy, avec 1,3,6,12,24 mois d'activité. Les faits décrits sont supposés valides, réels, distincts et complètement chargés. On isole les contributions spécifiées : aucun autre bonus, parrainage, spécialisation ou récompense territoriale, aucune donnée personnelle ni calendrier de production. Ce ne sont pas des personnes observées. Les calculs reproduisent les règles sélectionnées par lecture de source ; le moteur complet, les RPC et les notifications n'ont pas été exécutés. Les niveaux réels CURRENT supposent les statistiques indiquées, y compris qualité 80 et validation 100% pour l'organisateur. Aucune valeur issue d'un dry-run distant.

| Profil | Activité supposée chaque mois |
|---|---|
| Consultation | Lire pages, guides et rapports, sans preuve personnelle |
| Bénévole mensuel | 1 présence finale confirmée, même lieu, sans organisation, trace ni autre fait |
| Bénévole régulier et cartographe | 4 présences confirmées à des actions non organisées par le compte ; 1 nouveau lieu distinct et 1 trace acceptée sur une de ces actions |
| Organisateur mensuel | 1 action solo spontanée validée, organisateur unique, sans autre qualification, ni présence distincte ; premier jalon historique de trace et badge compagnon |
| Apprentissage intensif | 5 réponses justes par chacun des 10 formats par mois (50 cumulées) ; scénario de charge agrégée, variante conditionnelle à 50 réponses réellement distinctes admissibles, disponibilité de ce corpus non prouvée |
| Zones propres | 2 zones distinctes validées, sans autre fait |
| Feedback qualifié | 3 retours distincts réellement acceptés, un bug, une idée, une amélioration par mois |

Particularités CURRENT du modèle : le simple bénévole cartographe ne reçoit pas les nouveaux jalons composites liés à sa participation lorsque la jointure ne trouve pas son action dans les actions créées/organisées (voir [chargeur de faits](../../../apps/web/src/lib/gamification/progression/gamification-facts-loader.ts) et [requêtes](../../../apps/web/src/lib/gamification/progression/progression-action-queries.ts)) ; scénario statique à confirmer par test. La régularité CURRENT est calculée sur ces actions et n'est donc pas créditée aux deux profils bénévoles sans organisation. Dans la variante, la participation finale et les traces acceptées sur une action admissible sont correctement rattachées, et les mois actifs prennent en compte toutes les présences admissibles. Les zones utilisent le namespace clean_zones ; les seuls événements quiz comptés comme contributions vérifiées par la projection actuelle sont ceux de quiz_type_progress, et non l'équilibre quiz_type_balance_progress. Le feedback seul n'est pas une contribution principale de niveau V2. La simulation n'utilise pas des événements de compatibilité comme preuve.

**Lecture du tableau :** potentiel / réel CURRENT, compte des grades principaux affichés + one-shot reconnus + franchissements de collections d'engagement (trois nombres séparés, non additionnés au badgeTotal public ; une collection peut avoir plusieurs franchissements et un seul badge actif). Le compteur de grades est une reproduction du catalogue, y compris les paliers d'apprentissage générés sans XP correspondante ; il ne signifie pas que ces paliers sont légitimes. Dans la variante, le nombre est celui des familles actives + one-shot indépendants, sans compter les anciens grades comme badges supplémentaires. La variante simule le niveau sans les verrous V2. Le modèle proposé de badges n'est pas une nouvelle définition du classement.

| Profil | Mois | XP CURRENT | Niveau pot. / réel | Grades + one-shot + paliers coll. CURRENT | XP PLAN | Niveau PLAN | Badges actifs PLAN |
|---|---:|---:|---:|---:|---:|---:|---:|
| Consultation | 1 | 0 | 1 / 1 | 0 + 0 + 0 | 0 | 1 | 0 |
| Consultation | 3 | 0 | 1 / 1 | 0 + 0 + 0 | 0 | 1 | 0 |
| Consultation | 6 | 0 | 1 / 1 | 0 + 0 + 0 | 0 | 1 | 0 |
| Consultation | 12 | 0 | 1 / 1 | 0 + 0 + 0 | 0 | 1 | 0 |
| Consultation | 24 | 0 | 1 / 1 | 0 + 0 + 0 | 0 | 1 | 0 |
| Bénévole mensuel | 1 | 1 | 2 / 1 | 1 + 0 + 0 | 1,25 | 1 | 2 |
| Bénévole mensuel | 3 | 2 | 2 / 2 | 2 + 0 + 0 | 3 | 2 | 2 |
| Bénévole mensuel | 6 | 3 | 3 / 3 | 3 + 0 + 0 | 5,25 | 3 | 2 |
| Bénévole mensuel | 12 | 4 | 3 / 3 | 4 + 0 + 0 | 9,25 | 4 | 2 |
| Bénévole mensuel | 24 | 6 | 4 / 3 | 6 + 0 + 0 | 16,75 | 5 | 2 |
| Bénévole régulier et cartographe | 1 | 5 | 3 / 3 | 4 + 0 + 0 | 4,75 | 2 | 5 |
| Bénévole régulier et cartographe | 3 | 12 | 5 / 5 | 7 + 0 + 0 | 11,25 | 4 | 5 |
| Bénévole régulier et cartographe | 6 | 22 | 7 / 7 | 11 + 0 + 0 | 20,5 | 6 | 5 |
| Bénévole régulier et cartographe | 12 | 40 | 9 / 9 | 17 + 0 + 0 | 38,25 | 9 | 5 |
| Bénévole régulier et cartographe | 24 | 73 | 12 / 9 | 24 + 0 + 0 | 71,75 | 16 | 5 |
| Organisateur mensuel | 1 | 3 | 3 / 1 | 2 + 2 + 0 | 1,75 | 1 | 2 |
| Organisateur mensuel | 3 | 10 | 5 / 2 | 4 + 2 + 0 | 4,5 | 2 | 2 |
| Organisateur mensuel | 6 | 28 | 8 / 3 | 6 + 2 + 0 | 8,25 | 3 | 2 |
| Organisateur mensuel | 12 | 91 | 14 / 3 | 10 + 2 + 0 | 15,75 | 5 | 2 |
| Organisateur mensuel | 24 | 325 | 26 / 3 | 14 + 2 + 0 | 29,25 | 8 | 2 |
| Apprentissage intensif | 1 | 0 | 1 / 1 | 2 + 0 + 0 | 1 | 1 | 1 |
| Apprentissage intensif | 3 | 1 | 2 / 1 | 13 + 0 + 0 | 2 | 2 | 1 |
| Apprentissage intensif | 6 | 1 | 2 / 1 | 43 + 0 + 0 | 3,5 | 2 | 1 |
| Apprentissage intensif | 12 | 12 | 5 / 3 | 103 + 0 + 0 | 6,5 | 3 | 1 |
| Apprentissage intensif | 24 | 34 | 8 / 3 | 223 + 0 + 0 | 12,5 | 4 | 1 |
| Zones propres | 1 | 2 | 2 / 1 | 1 + 0 + 0 | 0,75 | 1 | 1 |
| Zones propres | 3 | 6 | 4 / 3 | 3 + 0 + 0 | 2,25 | 2 | 1 |
| Zones propres | 6 | 12 | 5 / 3 | 5 + 0 + 0 | 4,25 | 2 | 1 |
| Zones propres | 12 | 24 | 7 / 3 | 7 + 0 + 0 | 7,75 | 3 | 1 |
| Zones propres | 24 | 48 | 10 / 3 | 10 + 0 + 0 | 14,5 | 5 | 1 |
| Feedback qualifié | 1 | 1 | 2 / 1 | 1 + 1 + 3 | 1,25 | 1 | 5 |
| Feedback qualifié | 3 | 2 | 2 / 1 | 2 + 1 + 6 | 2,25 | 2 | 5 |
| Feedback qualifié | 6 | 4 | 3 / 1 | 4 + 1 + 9 | 3,5 | 2 | 5 |
| Feedback qualifié | 12 | 8 | 4 / 1 | 8 + 1 + 12 | 5,25 | 3 | 5 |
| Feedback qualifié | 24 | 15 | 6 / 1 | 15 + 1 + 15 | 7,75 | 3 | 5 |

### Lecture économique

- L'organisateur mensuel a 91 XP en 12 mois, dont 78 de régularité (85,7%), pour seulement 12 actions ; à 24 mois 325 XP dont 300 de régularité (92,3%). Il reste pourtant au niveau réel 3 sans événement collectif. La combinaison des primes accélérées et des verrous est le problème, pas le niveau pris isolément.
- Le bénévole mensuel sans diversification acquiert peu d'XP CURRENT et reste au plus au niveau 3 ; la variante donne une progression durable au rythme de l'action.
- Le profil apprentissage peut afficher de nombreux grades artificiels en raison du fallback générique du catalogue après 100 réponses globales. Ces grades ne sont pas des faits XP ; ne pas calibrer sur leur quantité. La variante exige une véritable preuve avant de proposer des paliers ouverts.
- Le feedback qualifié reste valorisé mais ne doit pas devenir un raccourci de niveau. L'activité de lecture seule ne crée aucune récompense.
- Pour chaque profil, après le niveau 5, comparer le temps de gain de 5 XP entre deux niveaux plutôt que le volume de badges. Exemple pour le bénévole régulier dans le modèle à partir des mois 12 et 24 : (XP24-XP12)/12 XP/mois ; délai marginal 5 / ce rythme, hors franchissements et interruptions.

### Test de cumul sur une première action riche (stress conditionnel)

Une action organisée seul, présence également confirmée, groupe publié avec un autre participant confirmé, préparation complète, qualité A, mesure traçable, tri documenté, formalités applicables réellement finalisées, géométrie acceptée, nouveau lieu et zone propre canonique. Tous les prédicats sont supposés vrais, la première action est réelle ; aucun quiz, feedback, spécialisation ni autre historique.

CURRENT : organisation 1 + participation (palier 1) 1 + exploration (lieu + grade) 2 + zone 1 + cartographie 1 + régularité 1 + quatre one-shot historiques XP 4 + deux composites XP 1 = **12 XP**, potentiel 5. Jusqu'à 6 grades principaux, 12 one-shot (y compris les compagnons sans XP) et 5 premières collections dans le modèle, donc nombreuses distinctions pour une seule journée. Ce scénario est un calcul conditionnel des règles, non une exécution réelle de la chaîne.

PLAN : base terrain max(1,0,5)=1 ; trois bases secondaires 3 x 0,25=0,75 ; paliers participation/organisation 2 x 0,5=1 ; paliers exploration, zones, cartographie, régularité 4 x 0,25=1 ; cinq premières collections 1,25 ; one-shot indépendants Boucle 0,5 + Donnée exemplaire 0,25 + Du terrain à la carte 0,5 + Bilan documenté 0,5 + Mobiliser et documenter 0,25 =2. Total **7 XP**, niveau 3. Les 6 familles principales et 5 collections donnent chacune un badge initial, les cinq one-shot indépendants donnent leurs badges, soit 16 identités actives dans ce scénario. Ce cas extrême de découverte montre que même des primes faibles peuvent engendrer beaucoup de distinctions : privilégier une seule restitution synthétique et fusionner davantage de critères substantiellement identiques si les essais montrent une fréquence excessive. Ne pas cacher des doubles crédits réels derrière un seul toast.

## 5. Sobriété et comportement attendu

| Indicateur de calibration | Cible de conception à tester |
|---|---|
| Gain ordinaire sur une action | Environ 0,5 à 2 XP, selon le rôle et la qualification ; franchissements multiples légitimes exceptionnels |
| Progression de niveau | Une première montée après quelques contributions valides, puis délai comparable à rythme comparable ; pas de plafond par spécialisation |
| Gain de régularité | Faible, non accéléré ; aucune perte en cas d'interruption ; ne jamais inciter à déclarer une fausse action pour maintenir une série |
| Gain d'une journée dense | Examiner médiane, P90 et maximum des XP et des franchissements par compte et par jour dans des scénarios ; revoir les recouvrements plutôt qu'imposer un quota arbitraire |
| Fréquence visible | Au plus une célébration gamification proactive par jour civil et compte (cible PLAN, timezone produit à arbitrer) ; regrouper les acquis du jour dans une synthèse consultable, pas une notification par niveau/palier |
| Badges | Une identité par famille, premier badge rapidement compréhensible, grades remarquables espacés ; aucun badge distinct à chaque incrément |
| Impact réel | L'action, la mesure, la qualité et la continuité volontaire restent les métriques principales ; XP et badges ne servent pas à quantifier un impact physique |

Les validations tardives et corrections peuvent délivrer plusieurs récompenses ensemble ; les dates métier et identités du ledger ne sont pas modifiées pour limiter l'affichage. Une limite de notifications ne doit pas supprimer une XP légitimement acquise ; elle ne remplace pas l'audit économique. Pas de streak quotidien, récompenses aléatoires, compte à rebours, pression à la comparaison, perte pour inactivité, classement public forcé, objectif par kg/mégot ou récompense d'une permission. Les préférences existantes et l'opt-in restent applicables. Le nombre de récompenses positives et la fréquence de célébration sont deux dimensions distinctes.

## 6. Reproduction et évolution

Le bloc JavaScript ci-dessous est le modèle arithmétique qui a généré la table (exécuté sans I/O). Il reproduit uniquement les hypothèses indiquées, et ne doit pas être importé dans le runtime. Les valeurs du CURRENT sont figées au SHA d'étude ; ne pas les maintenir à la main comme une seconde politique. Pour toute réception runtime, remplacer cette comparaison par un harness hors production consommant les owners existants et fixtures métier puis comparant les événements, les projections privées/publiques et le calcul SQL. Ajouter les scénarios combinés, multi-organisateurs, spécialisations, modération, parrainage, alternance de mois, compte dormant, corrections, doublons, révision des règles et seuils exacts. L'absence de données d'usage représentatives est explicite.

```js
const simulate = function () {
  const count = (n, initial, step) => initial.filter(t => t <= n).length + (step ? Math.max(0, Math.floor((n - initial.at(-1)) / step)) : 0);
  const p = n => count(n,[1,3,5,10,15,20,25,30],10);
  const e = n => count(n,[1,3,5,8,11,15,20,25,30,35,45,50],10);
  const z = n => count(n,[1,3,5,8,10,15,20,25,30,40],10);
  const g = n => count(n,[1,3,5,8,10,15,20],5);
  const c = n => count(n,[1,3,5,10,20],10);
  const k = n => count(n,[1,5,10,25],5);
  const f = n => count(n,[1,5,10],5);
  const oldRequired = n => n*(n-1)/2;
  const newRequired = n => n<=5 ? (n-1)*(n+2)/2 : 14+5*(n-5);
  function level(x,required,allowed=()=>true) {
    let n=1;
    while(n<500 && x>=required(n+1) && allowed(n+1)) n++;
    return n;
  }
  function result(x, grades, oneShots, collections, verified, diversity, collective, nextXp, nextBadges) {
    const potential=level(x,oldRequired);
    const actual=level(x,oldRequired,n=>verified>=Math.max(1,Math.floor(1.5*n))&&diversity>=Math.min(5,1+Math.floor((n-1)/3))&&collective>=Math.floor(n/4));
    return {x,grades,oneShots,collections,potential,actual,nextXp,nextBadges,nextLevel:level(nextXp,newRequired)};
  }
  const scenarios={
    passive:m=>result(0,0,0,0,0,0,0,0,0),
    occasionnel:m=>result(p(m),p(m),0,0,m,1,m,.5*m+.5*p(m)+.25*g(m),2),
    terrain:m=>result(p(4*m)+m+e(m)+Math.floor(Math.min(m,50)/5)+m,p(4*m)+e(m)+k(m),0,0,4*m,3,4*m,2*m+.5*p(4*m)+.5*m+.25*(e(m)+k(m)+g(m))+.5,5),
    organisateur:m=>result(m+m*(m+1)/2+1,2*g(m),2,0,m,2,0,m+.5*g(m)+.25*g(m),2),
    apprentissage:m=>{
      const v=5*m, total=10*v;
      const perType=(v>=50?1:0)+(v>=100?2:0);
      const balance=(v>=10?1:0)+(v>=50?1:0)+(v>=100?2:0);
      const learningGrades=count(total,[10,50,100],5);
      const verified=10*((v>=50?1:0)+(v>=100?1:0));
      return result(10*perType+balance,learningGrades,0,0,verified,1,0,.5*count(total,[10,50,100],50),1);
    },
    zones:m=>result(2*m,z(2*m),0,0,2*m,1,0,.25*(2*m+z(2*m)),1),
    feedback:m=>result(f(3*m),f(3*m),1,3*c(m),0,1,0,.25*(f(3*m)+3*c(m)+1),5)
  };
  return Object.entries(scenarios).flatMap(([name,fn])=>[1,3,6,12,24].map(month=>({name,month,...fn(month)})));
};
console.table(simulate());
```

## 7. Conditions de réception

| ID | Comportement attendu | Invariant / scénario | Preuve |
|---|---|---|---|
| ECO-01 | Progression régulière et positive | Niveaux 1,2,5,6,10,50,500 ; juste sous et exactement au seuil ; activité interrompue ; accès spécialisé sans AuthZ modifiée | Parité TypeScript/SQL, scénario 24 mois et migration sans double crédit |
| ECO-02 | Chaque palier et one-shot personnel actif crédite une XP positive | Premier palier badge + XP, seuil intermédiaire XP, grade visuel à un sous-ensemble, rétraction et rejeu | Tests du registre, reconstruction, réconciliation, projection, compteurs, preuve persistante |
| ECO-03 | Un accomplissement utile ne se multiplie pas artificiellement | Identités et alias historiques, rôle double, coorganisateurs, collecte fractionnée, même trace, même lieu, même feedback et réponse rejouée | Test end-to-end négatif et positif, preuves canoniques, concurrence |
| ECO-04 | L'économie ne privilégie pas les récompenses faciles | Comparer les sept profils, première action riche, 10 actions le même jour, 100 validations simultanées, 100 quiz répétées, 100 feedbacks non qualifiés ; aucun crédit de navigation ni faux fait | Simulations alimentées par le vrai moteur ; P50/P90/max et fréquence, analyse qualitative |
| ECO-05 | Célébration sobre, historique lisible | Plusieurs acquis sur une journée, validation tardive, réconciliation en lot, déconnexion/reconnexion | Déduplication de la notification groupée, E2E authentifié, pas de fuite ni perte du reçu |
| ECO-06 | Les acquis historiques sont préservés | Comparer révisions, versions de règles, changements de niveau, badgeTotal et classement, opt-in, anciennes applications | Dry-run autorisé, projection cohérente Web/mobile, décision explicite sur effets historiques |

**Transition à arbitrer avant toute écriture.** Ne pas recalculer les XP anciennes avec le nouveau barème comme si elles avaient été gagnées sous cette politique, ni créer de seconde monnaie ou balance. Préserver les événements et grades acquis sauf correction métier démontrée ; une transition prospective nécessite une version de règle persistée, des identités stables et une frontière déterministe par fait (pas date du job), puis des tests de reconstitution et de correction des faits antérieurs. Ne pas supposer que le ledger actuel possède déjà tous ces attributs. La nouvelle courbe peut faire monter fortement le niveau des anciens comptes, tandis que le nouveau coût initial peut faire descendre certains faibles niveaux ; quantifier le delta et décider comment conserver l'historique avant activation. Les sources CURRENT doivent être mises à jour ensemble après implémentation validée. Aucun rebuild ni changement Supabase distant à partir de cette étude.

**STOP CONDITION de l'étude :** sources propriétaires identifiées, scénarios arithmétiques reproductibles, diagnostic des divergences et proposition chiffrée, limites et décisions ouvertes documentées. **STOP CONDITION du futur lot runtime :** barème et transition arbitrés, vraie preuve métier de chaque récompense, tests du vrai moteur sur les scénarios et les cas négatifs, projections et SQL convergents, fréquence mesurée, preuves comportementales et documentation CURRENT alignées, publication vérifiée. Le choix du coût de 5 XP et de la cadence de récompense reste non prouvé empiriquement tant qu'un pilote d'usage et un retour qualitatif n'ont pas été obtenus.
