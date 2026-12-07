# Homepage — présentation détaillée

**Statut : CURRENT pour les sections et parcours observables ; les améliorations visuelles non exécutées restent PLAN.** Route canonique publique : `/`. La [fiche de la homepage](./homepage-README.md) et le code de `apps/web/src/app/page.tsx` font foi pour les données effectivement exposées.

## Composition et orientation

La page présente CleanMyMap comme un projet environnemental et pédagogique à deux volets complémentaires : cleanmymap.fr, plateforme numérique open source pour organiser, rejoindre et valoriser les cleanwalks, et des ateliers scolaires de sensibilisation en cours de conception. Les cleanwalks restent les actions de terrain ; la plateforme est un outil du projet global.

- **Hero** : conserve le slogan officiel « Agir · Cartographier · Impacter · Sensibiliser » et présente la mission environnementale globale sans détailler les deux piliers. Le résumé est localisé selon `locale` (`fr`/`en`). La colonne textuelle reste centrée et propose « Consulter la carte » et « Rejoindre une action » ; les autres contrôles et états restent gouvernés par le composant existant.
- **Footer** : conserve le slogan secondaire canonique comme signature, selon la source produit.
- **Preview cartographique** : aperçu public des Actions via `ActionsMapFeed`, avec politique d'actions `approved`, période `current_year` et références de pollution V6 de la carte canonique. Sur desktop, sa hauteur visuelle s'étend vers la rangée KPI sans déplacer cette rangée ; sur tablette et mobile, elle conserve une hauteur bornée. La homepage peut limiter la quantité, adapter le viewport et masquer des contrôles, mais ne calcule ni score ni règle de couleur autonome.
- **Origine, terrain et crédibilité** : explique l'origine au DU Engagement de Sorbonne Université, les actions cartographiées, la méthodologie publiée et le code open source. Les cartes de preuve et leurs destinations restent celles de leurs sources canoniques ; cette section ne reprend pas les piliers ni leur CTA scolaire.
- **Apprendre** : le bloc du ruban donne accès à Comprendre, Bonnes pratiques, S'entraîner et École et ateliers pédagogiques. La page `/learn/ecole` est également accessible depuis la carte pédagogique de « L'union fait la force » ; elle présente les ressources numériques et le dispositif pédagogique en conception.
- **KPI Impact terrain** : les six KPI, leurs équivalences et leurs bulles d'explication proviennent exclusivement du dernier snapshot mensuel public persisté par le cron Impact terrain. Le chemin KPI de la homepage ne lance aucun agrégat, scan d'actions ou recalcul lors d'une visite ; le flux d'activité communautaire indépendant reste borné à trois actions récentes. La date `generatedAt` et la mention de mise à jour mensuelle sont affichées lorsque le snapshot est disponible ; son absence produit « Données d’impact indisponibles » plutôt qu'un zéro.
- **L'union fait la force** : présente les deux piliers avec deux cartes, leurs illustrations, trois apports synthétiques et un CTA par carte. « Découvrir la plateforme » mène à `/actions/map`; « Découvrir les ateliers » mène à `/learn/ecole` et porte la mention « Une vingtaine d'ateliers en cours de conception ». Engagement citoyen, sciences participatives et open source sont des dimensions transversales. Les parcours auparavant montrés dans cette section restent accessibles par le ruban global et les pages propriétaires; ils ne sont plus dupliqués ici.
- **Points d'entrée des anciens parcours** : Visualiser et Méthodologie sont dans Cartographie & Impact; Agir et Rejoindre une action dans Agir; Comprendre et École et ateliers dans Apprendre; Groupes locaux et Open Data dans Réseau & Discussions. La planification d'itinéraire reste ouverte depuis la page Méthodologie et sa route `/actions/new?panel=itineraire`; la page Rejoindre expose l'action de partage lorsqu'elle est applicable. Fédérer (`/sections/actors`) reste une entrée du bloc Réseau & Discussions pour les profils Coordinateur et Entreprise. Feedback est accessible par le bouton/menu Feedback et le sommaire; GitHub reste dans le footer et les preuves de crédibilité.
- **Navigation et approfondissement** : les CTA délèguent les éventuels contrôles AuthN/AuthZ à la page, au handler et au domaine propriétaire. Les interactions de partage restent contrôlées par les permissions de l'action.

## Parcours de découverte — `CURRENT`

La première partie du hero propose une micro-zone d’aide aux visiteurs qui
découvrent CleanMyMap : « Nouveau sur CleanMyMap ? Découvrez le ruban en 1
minute. » en français, ou son équivalent anglais, et le bouton doré plein
« Découvrir le ruban » (ou « Ribbon tutorial »). Les deux paragraphes sont
centrés dans la partie gauche de l’encadré avec un espacement vertical accru.
Cette entrée reste secondaire par rapport aux CTA métier, mais elle est visible
sans ouvrir le menu du header.

Le bouton ouvre le même tutoriel guidé que le ruban global : six étapes courtes
dans l'ordre d'apparition du ruban, spotlight de la cible, `Quitter` à gauche
et actions `Précédent`/`Suivant` groupées à droite. Aucun compteur d'étape
n'est affiché. La fermeture par `Escape` et la restitution du focus restent
prises en charge. La visite est non modale : les
cibles et leurs vrais menus restent interactifs, tandis que les zones non
ciblées sont bloquées et floutées à environ 12 px. Le parcours est manuel et
relançable ; aucun déclenchement automatique ni état de masquage persistant
n'est activé. L'implémentation réutilise le composant `RibbonTutorial` et ne
duplique pas le contenu pédagogique.

## Preuves et limites de présentation

- Les actions réelles représentées renvoient à `/methodologie#indicateurs-impact-terrain` pour les méthodes et limites.
- Le caractère open source peut être relié au dépôt public `https://github.com/maxd4/CleanmyMap`.
- La mention DU Engagement de Sorbonne Université reste du contexte éditorial : ne pas ajouter de lien ni de validation officielle sans source vérifiée.
- La couleur verte est réservée aux `clean_place`, le gris correspond à une indisponibilité réelle du score ; les états de chargement ou de donnée absente doivent conserver leur sens distinct. Les données de la preview sont celles de la carte, pas un inventaire homepage parallèle.

## États, accessibilité et vérification

Le shell doit rester lisible lorsque les signaux cartographiques sont en chargement, indisponibles ou vides. Toute évolution de l'interface doit vérifier les vrais CTA, les sources des données, l'ordre de lecture, les titres, le clavier, le responsive et le `prefers-reduced-motion` pertinent, sans fabriquer de résultat de test ou de capture.

Aucune mesure de conversion, vérification navigateur, capture ou résultat de test n'est revendiqué par cette fiche. Pour une modification, confronter les composants du hero et de la preview aux tests, au design system et à l'INDEX maître.

## Concision progressive

Le bloc « Origine, terrain et crédibilité » conserve les preuves dans un seul disclosure. Il est ouvert
en mode exhaustif et replié en modes minimaliste et sobre ; les CTA et les
actions vérifiées restent visibles. En absence de données récentes, Communauté
affiche un état compact unique, sans cartes d'action vides. Les panneaux
s'étirent ensemble en affichage côte à côte sans hauteur minimale artificielle.
Le slogan redondant de la navigation et
les phrases de remplissage sous la communauté ont été retirés. Les valeurs et
les faits de preuve ne sont pas supprimés.

Le reveal décoratif différé du bloc communauté est supprimé; seule la
revalidation de l'activité métier reste déclenchée près du viewport. Les liens
internes de contexte vers des destinations à faible usage ne préchargent pas
leurs routes spéculativement. Aucun gain réseau ou mémoire propre à ce
changement n'est encore mesuré.
