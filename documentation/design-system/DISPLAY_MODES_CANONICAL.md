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
| `exhaustif` | Présentation complète; les enrichissements visuels restent bornés par les primitives et les règles Motion. |
| `minimaliste` | Même produit et mêmes composants; fond et surfaces simplifiés, textures, flou décoratif et transformations de cartes limités selon les tokens CSS. |
| `sobre` | Même produit; police système, surfaces unies, sans ombre décorative, motion neutralisée par les règles CSS du mode. |

Les dimensions, composants, titres `PageHeader`, familles de couleur et
contrastes restent gouvernés par leurs contrats spécialisés. `minimaliste` et
`sobre` ne sont pas des modes de contenu réduit.

## Parité fonctionnelle et réglages

La navigation conserve, pour chaque profil, les mêmes destinations, actions et
leur ordre dans les trois modes. Recherche, menus, sommaires et actions
principales consomment les mêmes projections; le mode ne change ni leur
disponibilité ni les permissions serveur. Les paramètres proposent les trois
choix avec les libellés de `preferences.ts`. La préférence reste globale; la
bascule ne remplace ni les données ni le travail saisi.

## Motion et effets décoratifs

`prefers-reduced-motion` prime sur le mode d'affichage. Les consommateurs
Framer Motion utilisent `useReducedMotion()`. Le contrat détaillé est dans
[`MOTION_TRANSITIONS.md`](./MOTION_TRANSITIONS.md).

Le hook GSAP ne charge ni n'enregistre ses moteurs avant la restauration des
préférences. Il ne lance les reveals qu'en mode `exhaustif`, quand
`prefers-reduced-motion` ne s'applique pas; le contenu reste visible en cas
d'échec ou d'annulation. Les célébrations gardent leur toast et leur durée,
tandis que son et confettis sont réservés au mode `exhaustif` sans mouvement
réduit; le module de confettis est importé à la demande. L'export de carte
d'impact garde son téléchargement et son partage; ses confettis sont différés
et ne se déclenchent qu'après restauration en mode exhaustif. Les couches
décoratives legacy de `VibrantBackground` ne sont montées qu'après restauration
des préférences en mode exhaustif; les variables de palette et de boutons
restent communes.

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

Les comparaisons de ressources exécutées sur un même build, contenu, navigateur
et conditions montrent des transferts JavaScript et nombres de requêtes
équivalents entre modes sur `/`, `/actions/map`, `/actions/new` et `/reports`.
Elles ont été réalisées dans un environnement anonyme sans configuration
Clerk ou Supabase : elles n'établissent ni un gain de ressources par mode ni
une réception authentifiée ou une équivalence avec la production. Aucune
économie énergétique, amélioration cognitive ou réduction d'empreinte carbone
n'est revendiquée.
