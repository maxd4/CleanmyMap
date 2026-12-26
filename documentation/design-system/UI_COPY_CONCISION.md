# Concision des textes d’interface — contrat `CURRENT`

Ce contrat s’applique à tout texte visible dans CleanMyMap Web et Mobile, pour
toute nouvelle interface et toute modification de texte. Il complète les
contrats de composants, de contenu métier et d’accessibilité sans les remplacer.

## Règle de rédaction

Afficher le minimum nécessaire pour comprendre la situation et agir : un titre
court, la donnée utile, un état compréhensible et une action claire. Privilégier
les valeurs réelles avec leurs unités, les pictogrammes compréhensibles, les
statuts courts et une hiérarchie visuelle nette plutôt que des paragraphes.

Supprimer les introductions, répétitions, explications du fonctionnement,
justifications techniques et précautions génériques qui n’aident pas à prendre
une décision. Ne pas exposer aux utilisateurs ordinaires les notions internes
comme API, contrat, provenance, persistance, projection ou hypothèse technique.

Une information secondaire peut être placée dans un détail accessible à la
demande. Les explications méthodologiques relèvent de la documentation ou de
`/methodologie`. La concision ne doit toutefois pas effacer une incertitude
matérielle, inventer une valeur, ni présenter une estimation comme une mesure.

## Copy bénévole et sobriété

CleanMyMap est un outil gratuit pensé pour des bénévoles. Dans l'interface
courante, ne pas afficher le jargon interne ou scientifique : `snapshot`,
`provenance`, `proxy`, `projection`, `contrat`, `non qualifié`, `clean_place`,
`version de modèle`, `ne constitue pas`, `ne mesure pas`, `hypothèse` et
`audit`. Les noms de données et termes métier nécessaires pour agir ou
comprendre une donnée réelle restent permis.

Déplacer les explications, hypothèses et limites vers `/methodologie` ou
`/open-data`. Un détail secondaire utile peut rester dans un
`<CmmDisclosure>` fermé par défaut et ouvert à la demande. Pour une valeur
estimée, écrire simplement `Environ` ou `Estimation`; conserver la nuance
nécessaire à l'exactitude sans répéter des réserves scientifiques génériques.

Dans le code, ne pas ajouter de jargon officiel ou scientifique, ni
d'abstractions de qualification, tant qu'un besoin bénévole concret ne les
exige pas. Le contrôle `npm run check:ui-copy-jargon` signale de façon bornée
les termes repérés dans le texte JSX visible; il est non bloquant sur la dette
historique et fournit `--json` pour un résultat complet exploitable.
Le corps d'un `CmmDisclosure` n'est pas analysé; son résumé reste contrôlé.

## Présentation progressive par mode

Dans tous les modes, retirer les formulations répétées et garder près de
l'action les informations qui permettent de la comprendre et de la réaliser.
En modes `minimaliste` et `sobre`, les explications secondaires peuvent être
placées dans un seul disclosure pertinent par sujet, avec un résumé explicite
et le composant natif accessible existant. En mode `exhaustif`, ce même
contenu peut rester ouvert par défaut. Réutiliser exactement la même source de
texte; ne pas maintenir des variantes rédactionnelles par mode.

Ne jamais placer dans un disclosure les valeurs saisies, consignes nécessaires,
erreurs utiles, incertitudes matérielles, avertissements, informations légales,
ni les contenus pédagogiques nécessaires à la décision. Changer de préférence
peut ouvrir ou fermer un détail de présentation, mais ne doit pas démonter le
contenu ni réinitialiser une saisie.

## Informations à conserver

La brièveté ne justifie jamais de supprimer :

- les instructions nécessaires pour réaliser correctement une action ;
- les erreurs utiles, avec une correction ou une reprise compréhensible ;
- les avertissements de sécurité et obligations légales applicables ;
- les contenus pédagogiques indispensables à la compréhension ou à la décision ;
- les noms accessibles des icônes et contrôles pour les technologies d’assistance.

Ne pas remplacer des paragraphes par une accumulation de badges, infobulles ou
accordéons. Le contenu essentiel et l’action attendue doivent rester repérables
et accessibles au clavier, au lecteur d’écran et sur petit écran.

## Termes techniques justifiés

Les termes techniques restent visibles lorsqu’ils désignent directement une
capacité ou un format que la personne doit choisir ou utiliser. Cela inclut les
formats d’export `CSV` et `JSON`, le champ d’administration `JSON` qui attend
une géométrie structurée, et les méthodes HTTP, routes et formats de réponse
documentés dans l’espace de données ouvertes destiné aux chercheurs. Garder
ces mentions au plus près de l’action ou du contrat concerné; ne pas exposer
des routes de supervision dans les interfaces d’administration ordinaires.
Le relevé d’usage IA conserve aussi les noms de fournisseurs, modèles, tokens,
périodes UTC et scénarios bas/central/haut parce qu’ils déterminent les données
saisies et l’interprétation des résultats; ses limites sur l’usage physique,
la facturation et l’exhaustivité restent affichées.

## Maquettes et revue

Une maquette explicite fournie pour le lot gouverne la composition et le texte
dans les limites de la sécurité, de l’exactitude et de l’accessibilité.

Lorsqu'une page est créée ou retravaillée, auditer le texte dans le périmètre
touché. L'organisation de l'interface et du parcours doit expliquer leur usage.
Ne pas ajouter une phrase pour justifier un bouton, une étape ou un choix dont
le libellé et le placement rendent déjà la fonction compréhensible.

Chaque texte visible doit avoir une utilité distincte et immédiate pour
orienter, comprendre une information, faire un choix ou terminer une action.
Supprimer les phrases qui répètent un titre, un libellé, une valeur sélectionnée
ou l'étape visible. Garder les titres et labels nécessaires à l'orientation et
à l'accessibilité. Limiter une description à une phrase seulement si elle
apporte une information utile à la décision.

Une explication secondaire peut rejoindre une aide contextuelle discrète,
ouvrable par une icône « i » ou « ? », avec une primitive existante adaptée à
sa longueur. L'aide doit être utilisable au clavier, annoncée correctement aux
lecteurs d'écran et utilisable sur mobile. Les détails de primitive et de
comportement restent définis par [`DISCLOSURE_ACCORDIONS.md`](./DISCLOSURE_ACCORDIONS.md)
et [`OVERLAYS_DIALOGS.md`](./OVERLAYS_DIALOGS.md) ; ne pas créer un contrôle
local parallèle.

Ne jamais cacher dans cette aide une consigne obligatoire, une erreur, une
condition bloquante ou une information légale ou de sécurité. Préserver aussi
les autres informations nécessaires listées ci-dessus. Si l'utilité distincte
d'un texte visible n'est pas claire, le supprimer ou déplacer son explication
secondaire dans l'aide contextuelle. Vérifier enfin qu'aucune donnée manquante
ou estimée n'est présentée comme un fait mesuré.

## Frontières

Ce contrat gouverne le choix et la quantité de texte. Les sources spécialisées
restent propriétaires de la géométrie des titres (`PAGE_HEADER.md`), des états
et erreurs (`STATES_FEEDBACK.md`), des formulaires (`FORMS_CONTROLS.md`), des
noms accessibles (`ICONS.md`) et des contenus métiers ou légaux concernés.
