# Onboarding

```capture-plan
{"sessionProfile":"benevole","sessionRequirement":"authenticated","businessAuthorization":"authenticated account identity required before rendering the three setup steps","views":[
  {"id":"identity","kind":"local-step","sessionProfile":"benevole","expectedRole":"authenticated","expectedAccess":"authenticated","dom":{"selector":"nav[aria-label=\"Progression de la configuration\"] li[aria-current=\"step\"]","text":"Identité"}},
  {"id":"usage","kind":"local-step","sessionProfile":"benevole","expectedRole":"authenticated","expectedAccess":"authenticated","actions":[{"type":"click","role":"button","name":"Suivant"}],"dom":{"selector":"nav[aria-label=\"Progression de la configuration\"] li[aria-current=\"step\"]","text":"Utilisation"}},
  {"id":"location","kind":"local-step","sessionProfile":"benevole","expectedRole":"authenticated","expectedAccess":"authenticated","actions":[{"type":"click","role":"button","name":"Suivant"},{"type":"click","role":"button","name":"Suivant"}],"dom":{"selector":"nav[aria-label=\"Progression de la configuration\"] li[aria-current=\"step\"]","text":"Localisation"}}
]}
```

## Fiche canonique

- **Route** : `/onboarding`
- **Fichier(s) source(s)** :
- `apps/web/src/app/onboarding/page.tsx`
- **Type fonctionnel** : onboarding
- **Famille / bloc fonctionnel** : Auth & Onboarding (hors bloc)
- **Statut** : auth
- **Contexte nécessaire** : Compte authentifié ; redirection vers `/sign-in` avec
  une destination interne sûre vers `/onboarding` si la session ou l'identité
  n'est pas disponible.
- **Objectif utilisateur principal** : Compléter progressivement l'identité publique, le parcours actif et les localisations facultatives du compte.
- **Action principale attendue** : Parcourir les étapes Identité, Utilisation et Localisation, enregistrer la configuration puis reprendre la route demandée avec ses paramètres et son hash, ou revenir au profil par défaut si la destination est invalide.
- **Palette attendue** : surface claire lavande/menthe, panneaux slate/indigo
- **Scope** : parcours authentifié de complétion initiale, prise en compte d'un code de parrainage et redirection sûre vers la destination après enregistrement. L'espace Compte mobile peut compléter les informations Clerk et les préférences de localisation via `/api/mobile/account`, sans créer un second onboarding métier.
- **Terminée** : oui pour le parcours actuellement livré
- **Couleurs actuellement détectées** : surface lavande/menthe avec panneaux slate/indigo et accents émeraude du shell partagé.
- **Incohérences de couleurs** : Aucune incohérence de couleur détectée avec le rendu runtime actuel.
- **Risque de conflit avec les couleurs existantes** : moyen : éviter une dérive vers une esthétique admin ou cartographique.
- **Niveau de surcharge textuelle** : moyen
- **Textes à conserver** :
- Formulaire
- CTA principal
- validation
- progression en trois étapes et navigation Précédent/Suivant
- liens de bascule auth
- dans l'étape Utilisation, lien « Demander l'accès à un autre parcours » vers `/compte/evolution`
- CTA secondaire « Configurer plus tard » ou « Plus tard, sans enregistrer » selon
  l'état de la tentative
- **Textes à réduire ou supprimer** :
- Marketing de contexte
- explications répétées
- bandeaux auxiliaires
- **Bulles / cartes / contextes trop nombreux** : L'auth doit rester focalisée sur l'action et éviter les panneaux multiples.
- **Composants UI concernés** :
- Formulaire auth
- inputs
- CTA
- helpers
- progression onboarding
- **Captures attendues** : desktop, mobile
- **Priorité de correction** : moyenne

## Contrat de chrome global

`/onboarding` est une page du site et non un overlay plein viewport.

Le ruban supérieur de navigation et le ruban inférieur global sont obligatoires
et restent visibles pendant toute la configuration du compte. Le contenu
d'onboarding s'insère entre ces deux rubans et ne doit jamais les recouvrir.

Le chrome est fourni exclusivement par le layout racine. La page onboarding ne
doit pas dupliquer localement le header ou le footer.

## Entrée tutoriel — `CURRENT`

Le titre « Configurez votre profil » (ou « Configure your profile » selon la
préférence `locale` partagée) expose le CTA vert canonique « Découvrir le
ruban » (ou « Discover the ribbon ») pendant les trois étapes. Il utilise
`RibbonTutorial` avec la même copie FR/EN et les mêmes six étapes que l'entrée
homepage ; seule la présentation du déclencheur change. Le contrôle est `type="button"` et ne
soumet pas le formulaire, ne réinitialise pas les saisies et n'est pas rendu
par `AccountCompletionGate`.

La visite reste non modale : le panneau pédagogique se place sous le ruban,
les contrôles ciblés et leurs vrais dropdowns restent utilisables, et les zones
hors cible sont bloquées par un flou réel d'environ 12 px. Un lien réel ferme
la visite avant sa navigation ; `Escape`, le focus, la fermeture et la
réouverture conservent leur contrat.

## Persistance séquentielle et reprise

Le formulaire est organisé en trois étapes conservant les saisies en mémoire
pendant la navigation. L'en-tête place l'introduction sous le titre et garde
« Découvrir le ruban » à droite lorsque l'espace le permet. Le suivi indique
séparément l'étape courante (`aria-current="step"`), les étapes visitées et
celles dont les écritures correspondantes sont présentes dans le ledger réel.
Le passage à l'étape suivante ne constitue pas une sauvegarde et ne produit
aucune coche de réussite anticipée.

- `Identité` exige le prénom et le nom, propose le nom complet ou le pseudonyme,
  et prévisualise l'identité publique. L'introduction explique pourquoi le prénom
  et le nom sont demandés, ce qui est public et les limites du pseudonyme.
  Le pseudonyme s'appuie sur le `handle`
  canonique de `public.profiles`, jamais sur le username Clerk ; il ne rend pas
  automatiquement anonymes les autres contributions. La préférence séparée
  d'affichage du site n'est pas montrée dans cette étape, mais reste chargée et
  persistée sans changement ; son réglage demeure accessible dans Préférences.
- `Utilisation` présente les parcours ouverts bénévole, coordinateur,
  scientifique et entreprise. Les parcours `elu`, `admin` et `max` sont
  affichés uniquement lorsque le rôle correspondant est réellement attribué
  par Clerk. La sélection ne modifie que `ACTIVE_ROLE`.
- `Localisation` permet de renseigner indépendamment une ville de résidence et
  une ville de travail, éventuellement les deux, ou de sélectionner l'absence
  de lieu comme choix distinct et exclusif. Aucune adresse précise n'est
  demandée.
- L'étape Utilisation explique que le parcours peut être changé plus tard et
  que certaines fonctions demandent des autorisations particulières. Son texte
  principal est : « Choisissez l'espace CleanMyMap qui correspond à votre
  utilisation. Vous pourrez changer de parcours plus tard. Certaines fonctions
  nécessitent des autorisations particulières. » La demande d'accès à un autre
  parcours est proposée à cet endroit uniquement.
- Les recherches de territoire sont débouncées et annulables. Le formulaire
  enregistre un code pays ISO 3166-1 alpha-2 (`FR` par défaut) et accepte les
  niveaux administratifs propres au pays choisi dans le sélecteur général. Le
  sélecteur compact d'onboarding ne retient que les communes françaises et les
  arrondissements municipaux issus de `geo.api.gouv.fr/communes` et munis d'un
  code INSEE, d'un code de département et d'un libellé non vide ; le code
  postal s'affiche lorsqu'il existe. La sélection revérifie cette provenance
  et ces attributs, sans convertir un libellé en commune. Un POI, une rue ou
  un code postal partagé ne suffit pas à créer un choix. La France conserve ses
  compatibilités historiques (`France`, départements et arrondissements), mais ces champs ne
  sont pas imposés aux autres pays ; leurs identifiants administratifs restent
  optionnels. Lorsqu'une saisie est remplacée, les suggestions précédentes
  sont retirées pendant la recherche et une réponse obsolète ne peut pas
  réécrire la saisie courante ; un échec réseau reste signalé sans inventer de
  résultat.

`/onboarding/localisation` reste une route historique sécurisée qui redirige
vers `/onboarding` ; l'étape Localisation est désormais intégrée à ce parcours
progressif et réutilise le même modèle `territoryPreferences`.

La validation persiste les étapes nécessaires dans un ordre déterministe :

`identity` → `displayMode` → `metadata/completion` → `activeProfile` → `ageBand`

Chaque étape est ajoutée au ledger uniquement après son succès. Une erreur
reprend au retry à l'étape échouée et réutilise les succès déjà enregistrés,
sans rejouer les étapes complétées. Les métadonnées Clerk sont envoyées par
patch ciblé afin de préserver les clés sans rapport. `activeProfile` est la
requête terminale : elle confirme la projection Clerk → Supabase, même lorsque
le profil actif est inchangé. `profileSetupCompleted=true`,
`profileSetupVersion` et `profileSetupSchemaVersion` ne sont persistés qu'après
la réussite des écritures requises. Ce marqueur final ne constitue donc jamais
la preuve d'une configuration complète avant la fin de la séquence.

Les systèmes d'identité, de profil actif, de préférences d'affichage et de
métadonnées restent distincts. Il n'existe pas de transaction ni de rollback
cross-system : une étape déjà réussie reste enregistrée si une étape suivante
échoue.

## Configuration différée

La configuration initiale peut être différée.

À côté du CTA principal `Suivant` (ou `Terminer la configuration` à la dernière
étape), l'interface expose un CTA secondaire explicite. `Précédent` est placé
immédiatement à gauche du CTA principal lorsqu'il est disponible :

`Configurer plus tard` lorsque la tentative n'a encore persisté aucune étape.
Après une modification locale non enregistrée, le libellé devient `Plus tard,
sans enregistrer`.

Ce CTA :

- ne déclenche pas la validation des champs du formulaire ;
- ne modifie ni le rôle réel, ni le profil actif, ni le pseudo, ni le nom, ni
  le prénom, ni les préférences de localisation ou d'affichage ;
- enregistre uniquement la déférence de la version courante de la configuration ;
- ne doit jamais être traité comme une configuration terminée ;
- désactive le gate bloquant pour la version courante de l'onboarding ;
- laisse les réglages accessibles ultérieurement depuis les préférences du compte ;
- sur `/onboarding`, continue vers la destination `next` sécurisée ou vers
  `/profil` par défaut ;
- lorsqu'il est déclenché depuis un `AccountCompletionGate`, rafraîchit le gate
  et rend le contenu initialement demandé.

Si aucune étape de persistance n'a réussi, la déférence suit le contrat normal :
`Configurer plus tard` ou `Plus tard, sans enregistrer` selon que le formulaire
a été modifié. Si une ou plusieurs étapes du ledger ont déjà réussi, l'interface
affiche `Quitter, modifications conservées` et confirme brièvement que
certaines modifications sont déjà enregistrées et que quitter ne les annulera
pas. Cette déférence ne déclenche aucun rollback.

Contrat de persistance actuel dans `unsafeMetadata` :

- `profileSetupDeferred: true`
- `profileSetupDeferredVersion: ACCOUNT_SETUP_SCHEMA_VERSION`
- `profileSetupDeferredAt: ISO timestamp`

Une déférence dont la version est égale ou supérieure à la version canonique
courante rend le gate non bloquant tout en conservant `setupCompleted: false`.

Une évolution ultérieure de `ACCOUNT_SETUP_SCHEMA_VERSION` peut reproposer la
configuration lorsqu'une déférence enregistrée porte une version plus ancienne.

Lors d'une validation complète réussie :

- `profileSetupCompleted` devient `true` en dernier, après toutes les autres
  étapes de persistance ;
- les métadonnées de déférence sont supprimées ;
- les préférences réellement choisies sont persistées selon leur contrat propre.

Une réponse `503` avec un état de synchronisation partielle signifie que Clerk
a pu être mis à jour mais que la projection Supabase reste à confirmer. Le
formulaire conserve les étapes réussies pour permettre une reprise idempotente ;
il n'effectue pas de rollback fictif et l'utilisateur peut toujours différer ou
reprendre la configuration depuis les réglages du compte.

`territoryPreferences` dans les métadonnées Clerk reste la source canonique des
choix de résidence et de travail. La projection de compatibilité Supabase est
recalculée depuis sa dernière valeur, y compris lors d'un changement ou d'une
suppression ; les anciens champs territoriaux ne peuvent donc pas réintroduire
un arrondissement parisien devenu invalide. Les comptes français historiques
sans préférence canonique restent lisibles par compatibilité. Dans le PATCH
mobile, un changement de pays doit être accompagné d'un nouveau libellé de lieu
afin de ne pas conserver silencieusement les attributs administratifs du pays
précédent.

## Références legacy

- Aucun fichier legacy dédié.

## Contrat d'identité initiale

La configuration initiale exige un prénom et un nom. Le mode d'identité
publique est facultatif : sans préférence enregistrée, un nouveau compte
démarre en `pseudo`; le mode `full_name` combine les deux champs lorsqu'il est
choisi, tandis que le mode `pseudo` utilise le `handle` CleanMyMap projeté par
Supabase. Une absence de handle dans le résolveur de nom d'affichage en mode `pseudo`
ne donne pas lieu à une nouvelle source de données ni à une invention de
pseudonyme : le libellé générique « Membre » remplace le nom réel et
l'identifiant Clerk. Les pseudos historiques sont conservés tels quels.

Lorsque Clerk fournit une identité Google, les champs `firstName` et `lastName`
de l'utilisateur Clerk sont prioritaires. À défaut, les mêmes champs du compte
Google lié servent de valeurs initiales. Ces valeurs restent éditables, une
modification manuelle n'est pas écrasée lors de la réhydratation, et aucune
partie du nom n'est déduite de l'adresse email.

La configuration Dashboard Clerk doit être vérifiée séparément pour les
instances de développement et de production afin que le username soit
facultatif à l'inscription et que les noms soient compatibles avec ce contrat.
Cette configuration d'instance n'est pas versionnée dans le dépôt et aucune
modification distante n'est incluse dans ce lot.

## Notes d'audit

- Cette fiche est la source de vérité canonique pour la page.
- Les dossiers legacy de `documentation/pages_site/` restent lisibles pour transition, mais ils ne sont plus la référence principale.
- Le contrat transversal de présence du chrome global est défini dans
  `documentation/design-system/LAYOUT_SPACING.md`.
