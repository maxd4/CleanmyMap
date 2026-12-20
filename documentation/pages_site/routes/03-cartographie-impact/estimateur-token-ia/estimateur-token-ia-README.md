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
# Composition UX commune

La route et Reports réutilisent `PersonalAiFootprintContent` avec deux onglets
principaux, « Estimer mon empreinte » et « Comprendre la démarche ». Le panneau
d’estimation reste monté lors du changement d’onglet pour conserver la saisie.

Seul le mode « Nombre de tokens » est disponible. Les choix hebdomadaire et
facture restent visibles et désactivés. Leurs formulaires ne sont pas montés et
leurs calculs ne sont pas déclenchés. Les importeurs et historiques existants
restent conservés dans leurs propriétaires respectifs.

Le formulaire tokens et les résultats occupent chacun une moitié de la largeur
sur ordinateur et sont empilés sur mobile. Les volumes, unités, pourcentages
et ventilations facultatives utilisent les contrôles existants. Une modification
valide actualise automatiquement l’aperçu local. L’enregistrement reste une
action volontaire soumise à authentification. Les paramètres secondaires et
les traces scientifiques sont repliés par défaut.

Le schéma complet est visible dès l’ouverture. Une donnée attendue affiche
« En attente de saisie », une valeur non calculable affiche NA et un zéro
calculé reste affiché comme tel. La modification d’une entrée invalide
immédiatement l’aperçu précédent. Une ventilation incomplète peut afficher
un aperçu du total déclaré, sans autoriser son enregistrement. Sur mobile,
le questionnaire précède le schéma et les deux boutons de navigation dorés.

Le schéma utilise la provenance effective de chaque indicateur. Le vert
identifie EcoLogits et le bleu CleanMyMap, y compris son scénario générique
explicitement qualifié. Les mesures directes, valeurs indisponibles et
provenances mixtes restent neutres. La carte rouge locale identifie la
comparaison de collecte issue du solveur V2. Elle ne constitue pas une
compensation environnementale. Les erreurs et avertissements conservent leurs
couleurs sémantiques. Les valeurs inconnues et les contraintes de collecte non
établies restent qualifiées et accessibles dans les détails.

La projection initiale de collecte utilise le mélange illustratif central et
les rendements hypothétiques du catalogue. Aucun crédit mégots fournisseur
n’est activé implicitement. La disponibilité et la sécurité locales restent
inconnues. La modification des paramètres ouvre le scénario local du même
solveur, avec ses contrôles de qualification.

### Passage à l’action et rattachement IA

La composition commune propose un plan compact après calcul, avec financement
indicatif, Cleanwalk préremplie depuis la projection V2 et conseils du catalogue.
La comparaison ne constitue pas une compensation. Les objectifs restent
prévisionnels et leur publication exige un partage explicite dans le formulaire
d’action. Aucun résultat de collecte ou récompense n’est créé à ce stade.

L’enregistrement volontaire demande une période si nécessaire. Après connexion,
l’utilisateur choisit son espace personnel, une entreprise autorisée, ou les
deux. Un bilan canonique porte les rattachements privés, contrôlés à chaque
lecture et écriture. Le serveur vérifie la concordance du snapshot affiché.
Les bilans d’entreprise sont accessibles dans la section dédiée des rapports
pour les responsables autorisés. Voir le protocole scientifique pour les
qualifications et les limites.

La création d’une Action liée compare le snapshot et ses versions scientifiques
sous verrou avec la déclaration active du propriétaire. Une divergence refuse
la transaction entière. Une répétition identique conserve le lien historique.
La révalidation d’accès aux bilans d’organisation efface la projection affichée
et ignore les réponses antérieures à la revalidation ou au changement de périmètre.

La carte « Équivalent API » suit les résultats environnementaux et précède les équivalences de collecte. Ses détails restent repliés par défaut. Les paramètres tarifaires avancés et les qualifications sont partagés avec Reports. Voir le [protocole tarifaire](../../../../product/AI_API_PRICING.md).

### Convergence méthodologique

Le formulaire partagé privilégie EcoLogits lorsque les données et l’architecture
le permettent. « Affiner l’estimation » propose l’extension physique cache-aware
CleanMyMap avec les consentements nécessaires. Ouvrir les détails ou renseigner
le prix API ne change pas la méthode. Désactiver l’extension rétablit la référence.
Les incompatibilités et les sensibilités restent qualifiées. Les résultats
environnementaux, la collecte V2, le plan d’action et l’enregistrement utilisent
la même estimation. Voir [le protocole scientifique](../../../../product/SCIENTIFIC_PROTOCOL.md).
