# Modes d’affichage CleanMyMap — contrat canonique

**Statut : `CURRENT`**

Ce contrat décrit les modes exposés par le runtime actuel. Les valeurs et leur
parsing appartiennent à `apps/web/src/lib/ui/preferences.ts`; les adaptations
communes sont dans `apps/web/src/styles/display-modes.css`. Les consommateurs
utilisent `data-display-mode` ou `useSitePreferences()`.

## Invariants communs

Les modes changent la présentation, jamais les routes, données, permissions,
fonctionnalités, validations, textes métier ou contrats d'accessibilité. Ils
ne créent pas de variantes fonctionnelles de page et ne masquent pas de donnée
utile pour obtenir un rendu plus léger. Le thème `mixed`/`dark` reste
indépendant du mode d'affichage.

Le runtime accepte exactement `exhaustif`, `minimaliste` et `sobre`. Toute
autre valeur revient à `exhaustif`, qui est le mode par défaut.

| Mode | Contrat actuel |
| --- | --- |
| `exhaustif` | Présentation complète avec couleurs décoratives de famille, enrichissements utiles et transitions proportionnées. Les couleurs métier restent indépendantes. |
| `minimaliste` | Surfaces décoratives noir/blanc/gris adaptées au thème, sans dégradé, ombre ni flou décoratif; transitions utiles courtes. |
| `sobre` | Palette décorative neutre, surfaces unies, police système et présentation statique. |

Les dimensions, composants, titres `PageHeader`, familles de couleur et
contrastes restent gouvernés par leurs contrats spécialisés. `minimaliste` et
`sobre` ne sont pas des modes de contenu réduit.

Le contenu immédiatement nécessaire à la compréhension et à l'action reste
visible dans les trois modes. Les explications secondaires peuvent utiliser
les disclosures natifs existants : ouverts par défaut en `exhaustif`, repliés
en `minimaliste` et `sobre`, avec une source de texte unique. Changer de mode
ne retire pas le contenu du document et ne réinitialise aucune saisie. Les
critères rédactionnels sont définis dans
[`UI_COPY_CONCISION.md`](./UI_COPY_CONCISION.md).

## Parité fonctionnelle et réglages

La navigation conserve, pour chaque profil, les mêmes destinations, actions et
leur ordre dans les trois modes. Recherche, menus, sommaires et actions
principales consomment les mêmes projections; le mode ne change ni leur
disponibilité ni les permissions serveur. Les paramètres proposent les trois
choix avec les libellés de `preferences.ts`. La préférence reste globale; la
bascule ne remplace ni les données ni le travail saisi.

## Motion et effets décoratifs

`prefers-reduced-motion` prime sur le mode d'affichage et supprime tout
mouvement non essentiel. Les consommateurs Framer Motion utilisent
`useReducedMotion()`. Le contrat détaillé est dans
[`MOTION_TRANSITIONS.md`](./MOTION_TRANSITIONS.md).

Les reveals automatiques et autres animations purement décoratives ne sont
pas lancés, quel que soit le mode. Les célébrations conservent leurs événements,
toasts, déduplication et durées; sons et confettis décoratifs sont supprimés.
L'export de carte d'impact conserve son téléchargement, son partage et leur
feedback fonctionnel. Le fond vibrant décoratif est importé seulement en mode
`exhaustif`, après restauration des préférences et au premier temps de repos.
L'initialiseur commun des palettes de page et des variables de boutons reste
commun aux modes. Les hôtes de toast, tooltips, analytics conditionnelles et
consentement restent chargés selon leurs responsabilités fonctionnelles.
Les couleurs métier, légendes, graphiques, alertes et repères nécessaires
restent colorés dans tous les modes.

Les liens ciblés de la homepage désactivent le prefetch spéculatif lorsque la
destination est rarement utilisée. Les actions métier, actualisations de
données, cache applicatif, consentement et contrôles de sécurité ne sont pas
suspendus pour réduire les ressources.

Ces conditions ciblent les moteurs et ornements concernés. Elles ne promettent
pas une réduction globale du JavaScript, des octets transférés, de la mémoire,
de l'énergie ou du CO₂ sur toutes les routes.

## Géométrie, visibilité et limites des preuves

Les modes conservent la géométrie commune et les contenus utiles; les
différences de surfaces et contrastes restent soumises aux owners spécialisés.
Clavier, focus, reflow et mouvement réduit s'appliquent à chaque mode. Le
contrôle navigateur mesure le contraste du rendu; les éléments dont le rendu
ne peut pas être échantillonné sont qualifiés, pas déclarés conformes par
supposition.

Aucun gain de ressources n'est contractuel. Toute comparaison des octets,
requêtes, stabilité et métriques de rendu doit rester liée au candidat, au
contenu, au navigateur, à l'état cache et aux conditions d'exécution; des
ressources servies depuis le cache ou sans taille mesurable restent qualifiées
comme telles. Aucune économie énergétique, amélioration cognitive ou réduction
d'empreinte carbone n'est revendiquée.

Les exécutions navigateur historiques (`8352ce94f` : `7 PASS / 15 FAIL`, `5206baaed` : `4 PASS / 6 FAIL`) et le benchmark `e039a5513` (écart isolé de `1 015` octets / `1` requête sur des routes de repli avec interception Playwright désactivant le cache HTTP, tailles média ambiguës, heap Chromium approximatif, RTT Playwright distinct de l'INP et absence de mesure CPU) restent des constats historiques non convertis en `PASS` : aucune conformité AA exhaustive ni économie énergétique n'est revendiquée, et les contrôles `DEVELOPMENT` (gouvernances `check:text-colors`, `check:page-header`, `check:motion`, `check:indicators`, `design-system:board` et tests comportementaux `49/49`) priment sans blocage E2E.
