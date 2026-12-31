# Gouvernance locale — `apps/mobile`

Appliquer le [contrat de défaillance bornée](../../documentation/operations/platform-cost-governance.md#défaillance-bornée-et-maîtrise-des-ressources) aux synchronisations, buffers et reprises hors ligne. Préserver les données et l'identité lors de l'annulation ou de l'épuisement du budget.

Concevoir dès l’écriture des fonctions courtes, cohésives et strictement typées, avec marge sous les cibles de la [règle qualité canonique](../../documentation/development/quality-fix-rigor.md).

Héritage : gouvernance racine → ce périmètre mobile. `apps/mobile` est
`CURRENT / ACTIVE DEVELOPMENT`, pas `LEGACY` : c'est une application
déployable distincte du web, officiellement rouverte par le lot M0, mais
`NOT_PRODUCTION_READY`. La baseline mobile reste minimale et n'ajoute pas de
fonctionnalité métier profonde ni de parité avec le web.

## Périmètre V1

La V1 mobile est destinée aux bénévoles terrain et reste volontairement petite.
Le site web demeure la surface complète du produit et évolue indépendamment.
Le frontend mobile ne cherche pas à reproduire le site ; la V1 couvre le mode
activité GPS live avec carte et tracé temps réel, la reprise/offline, la
finalisation serveur, les contacts d'urgence et les trois parcours métier
natifs du bloc Agir. E/G/H sont décrits dans le README, sans réception
Android/iOS établie.

Les interfaces suivent le contrat canonique partagé :
[`documentation/design-system/UI_COPY_CONCISION.md`](../../documentation/design-system/UI_COPY_CONCISION.md).

Le mobile possède son runtime, son UI native et ses modules métier :
shell/navigation, mission/GPS et reprise locale, participation/création d'action,
signalement/média, compte/identité et contact d'urgence. Il réutilise les
owners backend et les contrats partagés nécessaires, sans transférer la
propriété de son lifecycle ou de son UI au web. Les adaptations Android et iOS
restent à valider par plateforme selon leurs permissions, cycles de vie,
background GPS, builds et exigences de distribution. macOS est une cible
distincte non engagée ; aucune compatibilité desktop ou Catalyst ne doit être
déduite de ce workspace.

Les autres capacités mobiles doivent réutiliser les contrats, données et
services communs existants. Aucun package partagé générique, second modèle
métier mobile ou système de gamification parallèle ne doit être créé pour la
V1.

## Shell V1

Le shell mobile expose cinq destinations persistantes et accessibles
dans une barre inférieure native unique : `Accueil`, `Carte`, `Agir`, `Réseau`
et `Compte`. Accueil, Carte publique, Réseau public et l'historique Compte
réutilisent les DTO et lectures serveur existants. Les icônes
de cette barre viennent exclusivement de `lucide-react-native`, avec la version
Expo-compatible de `react-native-svg`, et l'inset de la `SafeAreaView` protège
les appareils à zone sûre. Le registre explicite
`MOBILE_DESTINATION_REGISTRY` conserve `Apprendre` comme destination planifiée ;
Réseau ouvre la messagerie textuelle native et garde l'annuaire complet, les
médias, sondages, nouveaux contacts et fils spécialisés sur des ponts Web
identifiés. La navigation primaire reste plafonnée à cinq destinations. Aucune
réponse de test renderer ne vaut preuve de rendu Android/iOS sur appareil.

`Agir` présente les entrées terrain `Démarrer une action`, `Rejoindre une
action`, `Créer une action` et `Signaler un déchet`.
Le parcours `Rejoindre une action` est natif : liste des actions futures
publiées, recherche, détail, inscription, suivi, annulation, invitations,
actions passées éligibles et demande de rattachement. `Créer une action` reprend
les quatre sections du contrat web et confirme chaque mutation par le serveur.
Le bilan quantitatif natif et le retour d'expérience réutilisent les lectures,
écritures et RPC Actions canoniques. Les masses gardent `collectionDeclaration`
version 1, sa ventilation simple ou détaillée, la méthode et la différence
entre inconnue et zéro. Le client transmet la révision lue et n'active la
finalisation que selon `finalizationEligible` calculé côté serveur. Les mises
à jour omettent les mégots, photos et géométrie non édités. Le retour reste
privé jusqu'à publication explicite; toute modification publique demande aussi
un geste confirmé. Les refus d'inscription exigent un motif et l'ouverture
d'une fiche ou d'un pont Web ne crée pas une inscription.
La méthode de mesure transmet les valeurs du contrat Web (`balance_suspendue`,
`balance_au_sol`, `estimation_visuelle`, `autre`, `inconnue`). La révision
`updated_at` des mises à jour d'action est vérifiée aussi au CAS de persistance.
Le retour d'expérience compare `updatedAt` avant sa RPC existante; ce contrôle
n'est pas atomique avec l'écriture et ne garantit pas l'absence de course entre
les deux opérations.
La première section doit laisser choisir explicitement le type d'organisateur
du contrat Actions ; aucun type ne doit être injecté pour compléter un
brouillon. Les anciens noms d'association peuvent être relus comme noms, mais
ne constituent pas une preuve de type. L'accès `Préparer / Jour J` ne peut
annoncer une ouverture qu'après avoir chargé et présenté la réponse autorisée
de `/api/actions/:actionId/day`.
Une mission GPS terminée et liée ouvre le bilan de cette action après
confirmation serveur ; elle ne crée pas d'inscription et le bilan garde ses
contrôles d'accès Actions.
`Signaler un déchet` utilise `trash_spotter_spots`, les catégories, la position
actuelle ou manuelle, `Mes observations` et les intents média canoniques. Une
réponse partielle reste reprenable et ne devient jamais un succès métier local.

`Démarrer une action` vérifie les permissions GPS, crée une mission `pending`
owner-scoped avec le `sub` Clerk via le Bearer Clerk et la route canonique
`POST /api/missions`, puis réutilise `startTracking` pour passer la mission à
`tracking` et afficher l'écran mission active. Une action sélectionnée et
confirmée transmet son `actionId` à ce même contrôleur ; le même identifiant de
mission est suivi jusqu'à la finalisation puis la réconciliation
`/api/missions/:id/reconcile`. La clé `Idempotency-Key` de création est
owner-scoped et conservée pour les reprises réseau ambiguës, ce qui empêche une
seconde mission pour la même tentative ; elle est supprimée après démarrage ou
annulation serveur. Le
grant INSERT et la policy RLS limitent l'écriture mobile à `volunteer_id` et
`label` ; le client ne contrôle donc ni l'identité effective ni les métriques
  dérivées. La carte live restaure les points `gps_points` owner-scoped, fusionne
  le tracé UX local et reprend le suivi foreground ; ce suivi ne persiste ni
  points ni métriques dans Supabase. Le compte est natif et consomme la
  projection privée `/api/mobile/account`, tandis que les surfaces web
  `/actions/map`, `/politique-confidentialite`, `/mentions-legales` et `/contact`
  restent des ponts ciblés lorsque le contrat canonique le demande ;
  la messagerie textuelle native réutilise les routes Chat/RLS Web et le
  contrat partagé, sans second modèle métier. Les médias, sondages et fils
  spécialisés restent des ponts Web. Les
trois parcours Agir sont des sous-vues : un changement d'onglet ou un retour
arrière conserve les composants montés, leurs états et les brouillons locaux.
Compte est un hub de sections pour le profil, l'activité, les notifications et
la projection de progression serveur,
les préférences, la recherche, l'aide/feedback et les informations légales ; un
lien vers une surface web est explicitement présenté comme tel et ne devient
pas un faux réglage natif.
Avant les dialogues système, le suivi GPS présente une rationale native
décrivant la collecte, l'arrière-plan, l'usage serveur, la transmission Clerk
et la reprise hors ligne. Les clés locales de mission, buffer, tracé,
réconciliation et brouillon de création d'action sont owner-scoped par
`userId` Clerk ; une identité différente ne peut ni lire, réutiliser, muter ni
synchroniser les données persistées d'une autre identité. Un ancien brouillon
global n'est migré que si son `ownerId` Clerk exact est établi ; sans
propriétaire vérifiable, il reste ignoré.
Compte expose aussi la demande de suppression via
`/api/mobile/account/deletion-request`, qui réutilise `contact_requests` et
retourne séparément l'identifiant, l'état de notification et le traitement
effectif. La page publique `/contact` reste le relais après désinstallation.

Le workspace `apps/mobile`, son `package.json`, cet `AGENTS.md` et ses contrats
essentiels restent présents tant qu'une décision d'architecture explicite ne
les retire pas simultanément avec les contrats, la documentation et les
consommateurs concernés. Tout refactoring mobile préserve les clés owner-scoped,
RLS, l'idempotence, les retries, la reprise hors ligne, les états
intermédiaires/annulations asynchrones et les contrats partagés, avec tests de
caractérisation proportionnés avant changement à risque et sans casts non
démontrés, assertions non-null injustifiées ni `catch` silencieux. Pour
l'interface mobile, ne pas supprimer fonctionnalité, information utile, aide
contextuelle ou avertissement pour réduire la densité, préserver parcours,
permissions, états (vide, chargement, erreur, confirmation), accessibilité,
dimensions responsive et interactions natives, et vérifier le rendu mobile des
changements visuels significatifs.

## Découverte et frontière de travail

Pour une tâche mobile, commencer par `apps/mobile/`, ce fichier, son README,
`architecture_gps_companion.md` et les contrats mobiles directement concernés.
Consulter `apps/web` ou le reste du dépôt seulement lorsqu'une dépendance, un
contrat partagé, un consommateur, un test ou un impact transversal est
effectivement identifié. Les écritures suivent cette frontière ; elles peuvent
atteindre l'owner web, Supabase ou la documentation partagée lorsque le
changement le nécessite réellement, sans créer de copie locale concurrente.

Les métriques et audits mobiles utilisent le scope canonique `mobile` :
`node scripts/checks/check-complexity-policy.mjs --scope=mobile`,
`node scripts/checks/check-maintainability.mjs --scope=mobile`,
`node scripts/checks/check-type-safety.mjs --scope=mobile`,
`node scripts/checks/check-top-heavy-files.mjs --scope=mobile --enforce` et
`npm run audit:quality -- all --scope=mobile`. Un contrôle `all` reste le
verdict monorepo ; scripts, E2E, documentation, vendor, workflows et contrats
partagés restent transversaux et ne sont pas ajoutés aux compteurs Mobile.
Une modification limitée à `apps/mobile/` doit privilégier les validations
mobiles ; elle conserve toutefois les contrôles de dépendances et contrats
partagés réellement concernés.

## Modularité préventive mobile

Avant d'ajouter une fonctionnalité substantielle, décider `EXTEND_EXISTING`,
`CREATE_MODULE` ou `RESTRUCTURE_FIRST` après avoir distingué l'écran, la
navigation, l'état et le lifecycle, l'accès natif, la synchronisation et la
logique métier. Vérifier la taille et la croissance du fichier cible, ainsi
que les invariants, effets, consommateurs et tests propres à la responsabilité
nouvelle. Une responsabilité autonome rejoint son owner définitif ; elle ne
doit pas grossir un écran ou un store historique par commodité.

Les modèles, services et contrats web/backend canoniques restent les owners
préférés. Ne pas créer un second modèle mobile ou une abstraction générique
pour obtenir une séparation de fichiers artificielle. Après l'implémentation,
relire les tailles avant/après, les composants, hooks, services et effets
touchés, puis vérifier qu'aucune responsabilité autonome n'a été oubliée ni
qu'un monolithe n'a simplement été déplacé dans un helper.

## Identité et accès

- Clerk est l'identité canonique web et mobile ;
- conserver `ClerkProvider`, `useAuth`, l'authentification hébergée Clerk et
  le `tokenCache` sécurisé ;
- transmettre le token Clerk à Supabase via Third-Party Auth ;
- fonder les RLS `missions` / GPS sur le `sub` Clerk ;
- ne pas réintroduire Supabase Auth ou une identité anonyme comme fournisseur
  d'identité ;
- ne jamais embarquer `service_role` dans l'application mobile.

Les appels natifs de participation passent par `/api/mobile/actions` et ses
sous-routes. Les mutations de création/édition/publication Actions et de
signalement réutilisent la passerelle bornée partagée des routes `/api/actions`
et `/api/spots`, ainsi que les routes de lecture et d'intents `/api/signalements`.
Cette frontière vérifie explicitement le JWT Clerk de session
porté par `Authorization: Bearer` avec `clerkClient().authenticateRequest`,
puis réutilise les services métier et les décisions AuthZ serveur existants.
`auth()` de Next et un Bearer mobile ne sont donc pas considérés comme
interchangeables par hypothèse. Les tests de frontière couvrent l'absence de
token, l'expiration, l'utilisateur différent et les rôles autorisé/interdit.

## Contrats finalisés et invariants

L'identité Clerk, les RLS et la finalisation de `distance_m` et `duration_s`
par le trigger serveur courant sont finalisées et restent invariantes pendant le
développement actif. Le client mobile ne doit pas reprendre le calcul ou
l'écriture directe de ces métriques.

## Capacités encore ouvertes et limites de production

À valider avant évolution :

- background headless ;
- pause/reprise métier, feed personnalisé, push et partage avancé restent
  `PLAN` ; buffer/reprise technique, accueil public, notifications inbox et
  partage de lien ne prouvent pas ces fonctionnalités ;
- `mission_actions` reste hors runtime : une mission GPS liée n'est jamais une
  participation confirmée. Les photos de signalement sont prises en charge via
  le contrat média existant ; aucune photo de mission ni table `mission_actions`
  n'est réintroduite ;
- lifecycle, permissions, background, interruption et reprise réels sur
  Android/iOS ;

Le socle de release courant est Expo SDK 57 avec React Native 0.86.3,
React 19.2.3, TypeScript 6.0.3 et AsyncStorage 2.2.0. Une release native exige
un contrôle `npx expo-doctor` à 21/21, un projet EAS réel, les credentials
autorisés, la clé Google Maps fournie par l'environnement et un artefact signé
vérifié. Un `projectId` EAS explicitement fourni et vérifié peut être conservé
dans la configuration ; aucun certificat, résultat de build ou statut store ne
doit être inventé ou déduit de la seule configuration du dépôt.

Les permissions restent minimales : la preuve photo n'active pas le
microphone et `RECORD_AUDIO` est bloqué dans la configuration Expo résolue.
La localisation background reste soumise à la déclaration Play, à la
confidentialité et à une validation sur appareil réel.

Une évolution sur ces sujets doit d'abord recevoir une décision explicite et
réaligner les contrats, tests et documentation concernés. Ne pas transformer
une capacité ouverte en fonctionnalité finalisée par simple modification de ce
fichier.

Avant toute publication d'un lot qui modifie du code ou des tests sous
`apps/mobile/`, exécuter depuis la racine `npm run mobile:coverage` et
`npm run mobile:typecheck`. Les tests isolés ne remplacent pas la couverture
complète. Si `mobile:coverage` échoue, établir la cause racine, corriger les
défauts imputables au lot sans affaiblir les assertions ni masquer de défaut,
puis relancer jusqu'au `PASS`. Seul un échec démontré strictement étranger et
préexistant peut rester non corrigé ; le consigner précisément dans
`LIMITES / ATTENTION_REVUE`.

Commandes de validation mobile complémentaires :

```bash
npm run mobile:typecheck
npm run mobile:test -- <fichier-ou-motif>
npm run mobile:security
npm run mobile:lint
```

Appliquer `AGENTS.md` R03 : sélectionner les contrôles selon le périmètre et les
consommateurs, commencer ciblé et élargir selon le risque. Les preuves AuthZ,
sécurité et intégrité restent obligatoires si le changement les touche.

Vitest avec un environnement simulé prouve uniquement le comportement du code
dans ce harness ; il ne valide pas les permissions GPS, les insets Safe Area
ou le rendu de carte sur un appareil réel. Pour tout flux dépendant de
l'identité, tester le changement de `userId` Clerk et vérifier que les
requêtes, abonnements et données de l'ancien propriétaire sont nettoyés avant
que le nouvel utilisateur reçoive son état.

`npm run mobile:coverage` aligne la validation locale obligatoire sur la suite
Mobile de la CI ; typecheck, sécurité et lint restent des preuves distinctes.
Le producteur V8 détaillé est disponible sur demande :

```bash
npm run quality:mobile-coverage
```

Les audits de complexité, longueur et top-heavy réutilisent les moteurs communs
définis dans [`scripts/AGENTS.md`](../../scripts/AGENTS.md); ne pas les cloner
dans `apps/mobile`.

## Skills applicables

Charger `.agents/skills/cleanmymap-mobile/SKILL.md`, et selon le besoin `cleanmymap-authz-roles`, `cleanmymap-supabase`, `cleanmymap-maps-geo` ou `zod-validation`.
