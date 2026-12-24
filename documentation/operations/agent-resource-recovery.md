# Récupération autonome des ressources et accès agents

**Statut : `CURRENT`.** Ce runbook complète les règles universelles de
[`AGENTS.md`](../../AGENTS.md). Les contrats spécialisés gardent la priorité
pour les mutations, les permissions et les preuves propres à chaque service.

## Principe

L'échec d'une interface établit seulement l'échec de cette tentative. Un refus
depuis un compte ou un profil n'établit ni l'absence de permission partout ni
l'indisponibilité du service. L'agent poursuit avec les ressources locales,
applications, sessions et intégrations déjà accessibles, si elles sont
pertinentes et autorisées.

L'accès technique à une session ne donne pas une autorisation générale sur les
données du compte. Utiliser uniquement les profils, comptes et projets déjà
autorisés pour la mission. Ne jamais extraire ou afficher cookies, mots de passe,
tokens, clés, exports secrets ou variables d'environnement secrètes. Ne pas
ajouter de scope OAuth, demander une permission distante, changer de compte,
utiliser un compte ou une session non préautorisés, modifier des paramètres ou
créer une session persistante sans autorisation applicable.

## Séquence de récupération

1. Reproduire une seule fois l'action pertinente et relever son message exact,
   la surface, le compte/propriété affiché lorsqu'il est non sensible, et la
   preuve attendue. Ne pas répéter une erreur déterministe sans changement.
2. Examiner les ressources existantes et pertinentes : fichiers, rapports et
   exports locaux; commande ou script équivalent; applications ouvertes;
   navigateurs et profils autorisés; connecteurs/MCP, API et CLI déjà
   configurés. Vérifier la disponibilité d'un outil sans afficher ses secrets.
3. Essayer l'alternative qui peut réellement fournir la même preuve. Une
   interface graphique peut remplacer une API indisponible; une CLI ou un
   connecteur autorisé peut remplacer un navigateur bloqué. Respecter les
   autorisations, les limites et le contrat du service.
4. Reprendre les tâches dépendantes de la preuve obtenue. Garder les autres
   tâches indépendantes en cours.
5. Déclarer `BLOCKED` uniquement si toutes les alternatives pertinentes sont
   indisponibles, refusées ou non autorisées. Indiquer l'interface et l'action
   minimale qui reste nécessaires; ne pas généraliser à tout le service.

## Exécution locale des outils

Pour une commande qui échoue au démarrage, lire l'erreur avant de choisir une
alternative. Vérifier l'OS, le shell, le `cwd`, les arguments et la capacité
réelle de l'exécutable; ne pas supposer qu'un alias du PATH ou un lanceur de
scripts (`.cmd`) est exécutable directement. Les runners Node passent les
arguments dans un tableau, fixent leur répertoire de travail et évitent le
shell sauf contrat explicite. Sous Windows, préférer le CLI npm lancé par Node
si l'adaptateur `.cmd` ne peut pas être appelé sans shell. Une commande Bash,
CMD ou PowerShell ne se transpose pas par simple changement de guillemets.

Dans CleanMyMap, `scripts/ci/python-executable.mjs` est le résolveur partagé
des interpréteurs Python : il privilégie le venv du dépôt, sonde la version,
puis essaie les candidats de la plateforme avec des arguments séparés. Le
runner de maintenance exige Python 3.14+, tandis que l'analyse AST
`identical-tests` requiert 3.9+. Une commande utilisant explicitement un
interpréteur personnalisé peut le conserver. `session:bootstrap` signale la
disponibilité de Python 3.14+ sans afficher de chemin local. Si un défaut
reproductible vient d'un script canonique, corriger son mécanisme propriétaire
et ajouter un test du cas défaillant et de l'alternative compatible; ne garder
aucune adaptation locale comme solution durable.

Pour les commandes longues, suivre leur processus/session jusqu'au code de
sortie terminal et conserver le `cwd`, les arguments utiles et le diagnostic,
sans exposer l'environnement complet. Ne pas relancer un processus encore actif
ni considérer un délai d'attente comme son résultat. Comparer les versions,
dépendances et variables non sensibles aux contrats CI avant d'attribuer un
échec au code.

## Services CleanMyMap

| Service | Alternatives à vérifier | Contrat à respecter |
| --- | --- | --- |
| Google Search Console | Compte actif, propriété sélectionnée et sélecteur de propriétés; profils Chrome déjà autorisés; intégration API en lecture ou CLI si déjà configurée. | Lire seulement. Ne pas ajouter de permissions/scopes ni confondre refus d'un compte avec panne de Google. Voir [SEO et Search Console](../seo/ACTIONS_MANUELLES_RESTANTES.md). |
| GitHub | Connecteur GitHub/MCP disponible, `gh` déjà authentifié, navigateur déjà connecté; comparer les sources uniquement sur le dépôt et la référence demandés. | Publication et changements distants suivent [`github-governance.md`](./github-governance.md) et R05 de la gouvernance racine. Une interface alternative n'autorise pas une mutation. |
| Supabase | Connecteur/MCP disponible, CLI déjà authentifiée, API/documentation locale pertinente; les authentifications CLI et MCP sont indépendantes. | Utiliser les contrôles du [runbook de convergence](./runbook-supabase-convergence.md). Supabase local/Docker reste interdit; ne pas élargir les permissions. |
| Vercel | CLI déjà authentifiée, navigateur/dashboard existant, API/intégration déjà configurée; distinguer les métadonnées du dépôt de l'état distant observé. | Le [runbook de déploiement](./runbook-deploiement.md) gouverne les opérations. Inspecter une production est distinct d'un déploiement; aucune publication Git n'autorise un déploiement. |
| Autres services Google et fournisseurs | Outils réellement présents dans la session, navigateur/profil déjà autorisé, API/CLI ou rapport local identifié dans le contrat du service. | Consulter la source propriétaire. Une capacité seulement possible ou mentionnée dans un fichier de configuration n'est pas une intégration active. |

Pour examiner les capacités, utiliser l'inventaire d'outils réellement fourni
par l'environnement et les applications/navigateurs qu'il expose; pour une CLI,
vérifier le binaire, l'aide et l'état d'authentification sans afficher de
credentials. Ne pas parcourir d'autres profils, dossiers privés ou historiques
sans lien nécessaire avec la mission.

## Intervention humaine

Demander une intervention uniquement lorsque le parcours normal exige une
action que l'agent ne peut pas effectuer lui-même : saisie MFA, résolution d'un
CAPTCHA, authentification interactive non disponible, consentement explicite ou
permission réellement absente après vérification des autres sessions et
intégrations autorisées. Ne jamais contourner ces contrôles. Expliquer le
blocage observé, les alternatives pertinentes essayées et l'action minimale
nécessaire. Continuer les lots indépendants.

## Cas de vérification

| Situation | Conduite attendue |
| --- | --- |
| Mauvais compte Google actif dans Chrome | Lire le compte affiché et examiner les profils/sessions déjà autorisés et le sélecteur de propriété; ne pas conclure à l'indisponibilité générale. |
| API indisponible mais interface graphique accessible | Continuer en lecture via l'interface, en notant la portée et les dimensions qu'elle expose. |
| Connecteur indisponible mais CLI fonctionnelle | Vérifier l'authentification CLI séparément et utiliser seulement les commandes autorisées par le runbook. |
| Commande échouée mais alternative locale disponible | Identifier l'erreur, vérifier script/application/rapport local équivalent et reprendre sur cette preuve. |
| Service exigeant une intervention humaine | Arrêter à MFA/CAPTCHA/consentement, demander l'action minimale et reprendre ensuite sans contourner le contrôle. |
| Obstacle localisé, autres tâches réalisables | Qualifier seulement la dépendance bloquée et poursuivre les tâches indépendantes. |
