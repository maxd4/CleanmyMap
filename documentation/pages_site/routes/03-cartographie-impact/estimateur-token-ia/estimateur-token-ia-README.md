# Estimateur token IA

## CURRENT

- **Route canonique** : `/estimateur-token-ia`.
- **Bloc et style** : Cartographie & Impact, variante rouge `reports-impact`.
- **Accès** : estimation et lecture publiques ; déclarations, imports confirmés et historique conservent les AuthN/AuthZ et les règles de persistance déjà portées par les composants et API existants.
- **SEO** : `HYBRID / INDEX / SITEMAP / SELF`.
- **Composition** : `apps/web/src/components/reports/personal-ai-footprint-content.tsx`, partagée avec `/reports?tab=empreinte-ia`.

Cette page ajoute un accès direct à la vue « Mon empreinte IA » sans créer de moteur, de stockage, de contrat scientifique ou de permission parallèle. Le formulaire commun propose trois entrées : connaître son utilisation sans tokens, connaître ses tokens, ou disposer d’un fichier de consommation. Les formulaires rapides, déclaratifs et les importeurs existants restent les owners des calculs et données. Les modes restent montés pendant les transitions pour préserver les saisies non enregistrées. L’accès historique `/reports?tab=empreinte-ia` et les autres liens vers cet onglet sont conservés.

Le sélecteur commun garde les identités prioritaires, alias et créateurs du catalogue canonique. Les références EcoLogits utilisent le paquet installé; une absence ou un avertissement conserve sa qualification et peut laisser un indicateur à `NA`. Les modèles propriétaires restent cloud-only. Une exécution locale sélectionnée exige des poids explicitement ouverts. Les architectures sparse, hybrides et LatentMoE ne sont jamais ramenées à une géométrie GQA globale. GPT-6.3 Astra et les modèles sans architecture exploitable restent sélectionnables avec repli générique, sans chiffre présenté comme propre au modèle. Les contrôles d'effort natifs n'apparaissent que pour les modèles et niveaux documentés.

Le filtre de créateur ne vaut pas déclaration de fournisseur. Lorsqu'un modèle exact est effacé, la déclaration détaillée revient au fournisseur `MANUAL`; le scénario rapide revient au fournisseur associé au chatbot déclaré, ou `OTHER` si celui-ci est inconnu. La sélection d'un autre modèle exact rétablit le fournisseur compatible avec son créateur. Les déclarations historiques non modifiées restent intactes.

Une estimation reste une estimation, pas une mesure électrique validée. Aucun résultat n’est enregistré sans l’action et les protections déjà prévues pour cette capacité.

Le moteur hybride distingue les limites versionnées du modèle/API des
restrictions de l'application et de la configuration effective. Les longueurs
par requête et distributions observées sont prioritaires; volume d'entrée et
nombre de requêtes seuls donnent une moyenne reconstruite, explicitement
qualifiée de proxy agrégé uniforme. Si seule la fenêtre effective est connue,
les sensibilités modifiables à 25 %, 50 % et 90 % sont des hypothèses et non
des statistiques d'usage. Les limites combinées et distinctes, ainsi que la
capacité mémoire du scénario, sont contrôlées lorsqu'elles sont documentées.
Une limite API n'est pas appliquée à Codex, Claude Code ou Antigravity sans
source liée à cette application. Une hypothèse générique reste clairement
générique; aucune architecture inconnue ni longueur de contexte selon le
profil professionnel n'est inventée.

La veille hebdomadaire OpenRouter est un mécanisme de réception : elle peut
signaler une identité absente ou une version nouvelle, sans modifier la
sélection ni activer un moteur. Une issue déclenche la vérification des alias,
du créateur et de l'hébergeur, des sources officielles, de la référence
EcoLogits exacte et des limites scientifiques. L'intégration éventuelle passe
ensuite par le catalogue canonique, les tests des deux parcours de déclaration,
des moteurs et de la sauvegarde/restauration, puis par la documentation
scientifique. Voir la [procédure et configuration de la veille GitHub](../../../../operations/github-governance.md#veille-du-catalogue-ia).
# Composition UX commune (mise à jour 2026-12-14)

La route partage avec Reports le composant `PersonalAiFootprintContent` : deux onglets principaux (« Estimer mon empreinte » et « Comprendre la démarche ») dont les panneaux restent montés pour conserver la saisie. Dans l’estimation, les trois modes d’entrée précèdent le formulaire, le calcul, les trois indicateurs environnementaux et l’équivalence de collecte. Les détails et hypothèses restent consultables dans les sections dépliables.

La couleur des cartes de résultats indique uniquement la provenance effective : vert pour EcoLogits, bleu pour CleanMyMap. Les mesures directes, scénarios génériques et résultats mixtes restent neutres; avertissements et erreurs conservent leurs couleurs sémantiques. Cette exception locale est une indication de provenance, pas une qualification de qualité, de précision ou de performance. La comparaison de collecte n’est pas une compensation environnementale.

## Parcours de saisie et de résultats

`PersonalAiEstimatorWorkspace` affiche une question avec trois modes « Nombre de tokens », « Utilisation hebdomadaire » et « Import d’une facture ». Les panneaux restent montés pendant les changements de mode et d’onglet. Sur grand écran, le formulaire et les résultats occupent chacun une moitié de la largeur. Sur mobile, ils se suivent verticalement. Le bouton « Calculer » déclenche le calcul du mode actif sans exiger de connexion.

Le dépôt de fichier détecte localement les exports de fournisseurs, les relevés ccusage et les traces d’inférences explicites. Les importeurs existants valident les données et demandent les confirmations nécessaires. Un format ccusage sans application identifiable demande ce renseignement. Les options spécialisées restent accessibles dans les paramètres avancés. L’enregistrement et la confirmation d’import conservent leurs contrôles d’accès.

Le schéma présente les indicateurs du calcul actif et préserve les valeurs indisponibles. Les contributions, sources, sensibilités et traces sont repliées par défaut. L’équivalence utilise le solveur de collecte existant et conserve les objectifs, contraintes et qualifications dans ses détails.
