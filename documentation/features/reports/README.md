# Rapports d’impact — index documentaire

Le contrôle local facultatif d’un PDF généré par une IA externe, ses résultats
partiels et ses limites sont documentés dans
[`ai-pdf-audit.md`](./ai-pdf-audit.md).

Cette arborescence distingue l’implémentation livrée, le Master Pack et les
objectifs encore planifiés. Les formules, KPI et données générées appartiennent
au runtime et à ses tests, pas à une copie documentaire.

## `CURRENT`

- Les générations mono-action et multi-actions peuvent inclure le branding
  vérifié actif des organisateurs. Le multi-actions ne conserve que les
  structures présentes pour toutes les actions retenues. Le HTML/PDF et le
  brief Markdown réutilisent le snapshot de génération; les snapshots
  historiques ne sont pas modifiés et aucune valeur KPI ne vient du branding.

- Les rapports organisationnels restent privés et sont exclus de l'historique
  personnel. Leur historique dédié revalide les permissions organisationnelles
  courantes. Les PDF peuvent être repris par un gestionnaire actuellement
  autorisé après changement de gestionnaire sans modifier le propriétaire
  d'origine de l'artefact; révocation et perte de rôle bloquent les lectures.
  Les parcours de partage et de publication publique refusent les rapports
  organisationnels. La contrainte SQL vérifie la présence, le type et la
  cohérence des métadonnées de scope persistées.

- [`master-pack.md`](./master-pack.md) — référence courante bornée aux
  chapitres et constantes vérifiés.
- Le modèle et le moteur sont dans `apps/web/src/lib/reports/report-model/`
  et `apps/web/src/lib/reports/master-pack/`.
- Depuis `/actions/history`, une action approuvée, publiée et terminée expose
  côte à côte `Générer le PDF` et `Exporter les données`. Ce dernier ouvre un
  popover de confirmation avant tout téléchargement et appelle
  `POST /api/reports/ai-export`, le même endpoint que les configurations
  mono-action et multi-actions. Le serveur réutilise les schémas stricts,
  l'admissibilité et les builders canoniques, puis émet une projection
  allowlistée versionnée ; le payload PDF et ses lignes libres ne sont pas
  sérialisés. L'export est `no-store`, limité en taille avec refus sans
  troncature, et ne consomme ni quota PDF ni historique de génération.
- Dans Reports, les boutons `Générer le rapport PDF` et `Générer les consignes
  IA` restent côte à côte. Seuls les rôles serveur `admin` et `max` peuvent
  lancer le PDF dans cette interface; les autres rôles voient le contrôle
  verrouillé. Le renderer et les routes restent communs à tous les parcours.
  Les rôles `admin` et `max` disposent de compteurs séparés de 10 PDF et 10
  Markdown par personne et par jour civil `Europe/Paris`. Les autres rôles
  gardent le quota PDF d'un export quotidien et n'ont pas de quota journalier
  Markdown. Le rate limit serveur de 5 demandes par 60 secondes reste appliqué
  aux deux routes. Le CSV garde un compteur quotidien distinct, limité à un.
  Les confirmations
  montrent la page type synthétique partagée et l'estimation indicative; le
  Markdown estime le PDF associé.
- [`ai-markdown-export.md`](./ai-markdown-export.md) documente le contrat
  `CURRENT` du brief Markdown : configuration et composition effectives,
  données allowlistées, couverture, provenance et limites. Les valeurs
  inconnues restent `null`/`UNKNOWN`, distinctes de zéro. Le serveur ne divulgue
  pas d'identifiants privés et l'IA externe peut échouer à créer un PDF.
- Le constructeur du payload PDF et le paquet Markdown/ZIP partagent le
  contrat de sélection des parties et de rattachement aux modules dans
  `apps/web/src/lib/reports/report-composition-contract.ts`. Les parties cœur
  restent obligatoires; les parties optionnelles suivent les modules effectifs.
  Les deux modes gardent des producteurs distincts et dérivent leurs chiffres
  des builders canoniques. Les références `single-action`, `multi-action` et
  `one-page-summary` restent propres au paquet externe; le renderer natif ne
  propose pas encore le mode `one_page`. Le bouton PDF intégré du parcours
  Reports reste désactivé jusqu'à une décision produit explicite.
- [`ai-report-package-plan.md`](./ai-report-package-plan.md) documente le
  contrat `CURRENT` du paquet v1 : lorsque des parties/modules retiennent du
  contenu, le serveur choisit un seul gabarit parmi les six selon le périmètre,
  le mode et le style effectifs, puis joint le PDF, les sources, le manifeste
  et le brief. Sans pièce utile, il livre le Markdown autonome. Le CSV agrégé
  reste conditionnel aux parties, modules et données disponibles. Cartes et photos restent omises
  tant que géométrie, droits et provenance ne sont pas vérifiables. Le PDF
  final produit depuis ces gabarits demeure `PLAN`.
- Le rapport mono-action réutilise le renderer PDF et l’historique existants.
  Le navigateur envoie seulement le type de périmètre, l’identifiant de
  l’action, le niveau de détail et les modules ; le payload final est celui
  résolu et renvoyé par le serveur. Les nouvelles générations portent
  `snapshotSchemaVersion: 2` et un `snapshotMetadata` complet : identifiant de
  génération, éventuelle lignée `sourceGenerationId`, template, renderer HTML
  officiel, `filtersVersion`, `generatedAt`, période et timezone UTC, scope,
  niveau, modules, provenance, versions proxy/règles qualité et disponibilité
  des sources. Les snapshots historiques sans version ou en v1 restent
  compatibles à la lecture ; ils ne sont pas silencieusement mis à niveau.
  La consultation et le réexport historiques relisent le snapshot immuable
  sans recalcul ni quota. « Créer une nouvelle version » est une opération
  distincte : elle est autorisée seulement pour un snapshot complet compatible,
  consomme le quota existant et crée une nouvelle ligne liée à sa source.

- Depuis `Mes fichiers`, « Reprendre la configuration » charge la ligne
  historique owner-scoped côté serveur et préremplit le générateur existant
  avec les paramètres réellement conservés. Les bornes absolues d'une période
  relative sont affichées comme dates d'origine, mais une nouvelle génération
  relative utilise la période courante ; une période personnalisée conserve ses
  deux bornes. Les champs inconnus des snapshots legacy, v1 ou v2 incomplets
  restent signalés et ne sont jamais inventés. Une nouvelle génération repasse
  par les validations, les sources canoniques et le quota normal, et crée un
  snapshot indépendant sans modifier l'original.

- Après « Créer une nouvelle version », `Mes fichiers` recharge la page
  historique depuis le serveur en conservant la recherche, les filtres, le
  tri, la pagination et le total courant. Une génération dérivée n'est donc
  jamais ajoutée localement à une page qui pourrait ne pas la contenir.
- La lecture filtrée de `Mes fichiers` est annulable et séquencée : lorsqu'une
  nouvelle soumission démarre, la réponse précédente ne peut pas écraser la
  page demandée en dernier. Une erreur ou une indisponibilité reste exposée
  comme état explicite, sans présenter une page obsolète comme confirmée.

- `Tous les fichiers` est une bibliothèque communautaire distincte de
  l'historique privé. Seul le propriétaire peut demander une prévisualisation,
  publier ou retirer une génération ; ces actions vérifient côté serveur
  l'ownership, l'artefact PDF prêt et une projection sûre qui exclut les
  identifiants internes, PII, coordonnées, médias et données brutes. La table
  `report_generation_publications` ne duplique pas le snapshot immuable : elle
  conserve uniquement les métadonnées publiques autorisées et l'état de
  révocation. Les routes publiques listent et servent uniquement les lignes
  non révoquées via le serveur et le bucket Storage privé, sans quota de
  génération. Ces réponses sont `no-store` et chaque lecture revalide la
  publication active côté serveur ; une révocation bloque donc les nouveaux
  accès CleanMyMap, sans pouvoir annuler un fichier déjà téléchargé ou une
  réponse déjà délivrée. Ces lectures publiques ne dépendent pas de la
  disponibilité d'une session Clerk, mais les mutations restent owner-scoped.

- La reproductibilité livrée est sémantique : les mêmes données, libellés,
  unités, limites et date de génération sont relus depuis le snapshot. Le PDF
  binaire n’est pas conservé ; une identité octet pour octet n’est donc pas
  garantie lorsque le renderer ou l’environnement évolue.
- Les thèmes PDF `Impact` et `Scientifique` sont CURRENT dans le générateur :
  le sélecteur ne modifie que le CSS du renderer HTML officiel. La composition,
  les données, les KPI, les modules et les niveaux de détail restent identiques.
  Le thème n'est pas une donnée métier du snapshot, mais le choix explicite est
  conservé dans la métadonnée de la ligne d'historique. La reprise restitue ce
  choix lorsqu'il existe ; une ligne legacy sans thème reste explicitement
  `Non enregistré` et n'invente aucune provenance. Changer de thème lors de la
  consultation ou du réexport ne refait pas la génération et ne consomme pas de
  quota.
- Le renderer historique vérifie la paire de versions enregistrée. Une paire
  incompatible est refusée explicitement ; le système ne promet pas une
  identité binaire entre deux versions de renderer et ne stocke pas de PDF
  binaire comme substitut du snapshot.
- [`report-pdf-themes-and-reuse.md`](./report-pdf-themes-and-reuse.md) — contrat
  CURRENT des deux habillages et de leur réutilisation sur les snapshots ; les
  capacités de citabilité, Tagged PDF et export machine restent PLAN.

## `PLAN`

- [`ai-report-package-plan.md`](./ai-report-package-plan.md) décrit les
  fichiers de référence existants pour les trois structures et deux styles,
  leur inventaire versionné et leur contrat de composition. Leur intégration
  dans le paquet IA et les rapports finaux reste planifiée; le ZIP actuel et le
  bouton PDF ne les utilisent pas.

- [`reports-generation-parameters.md`](./reports-generation-parameters.md)
  — contrat CURRENT des paramètres et filtres effectivement acceptés par le
  générateur multi-actions ; les extensions avancées restent planifiées.
- [`impact-goals-and-progression.md`](./impact-goals-and-progression.md)
  — futurs objectifs configurables, distincts du moteur de génération.

## `COMPATIBILITY`

- [`reports-parameters-and-objectives.md`](./reports-parameters-and-objectives.md)
  — ancienne façade documentaire conservée pour compatibilité, sans seconde
  source de vérité ; les paramètres actuels sont décrits dans
  `reports-generation-parameters.md` et les objectifs dans leur fiche PLAN.

Le statut `PLAN` ne doit pas être interprété comme une description du rapport
effectivement généré. Pour les fiches de pages et le contexte produit, suivre
les documents canoniques de `documentation/pages_site/` et `documentation/product/`.

Les informations d'accueil/accessibilité sont présentées comme déclarées, avec leur état de vérification et les limites connues. Une demande individuelle de soutien ou un suivi consenti n'est jamais projeté dans les rapports, exports ou statistiques publiques. Aucun agrégat ne doit permettre d'identifier une personne ou d'être interprété comme certification, résultat de financeur ou partenariat.

Le bilan privé d'organisation est un endpoint d'agrégation distinct du générateur PDF et de son historique : il applique un scope organisation/site/campagne résolu côté serveur, plafonne à 500 actions et propose un CSV minimal. Il ne crée pas de fichier PDF, de snapshot ni d'historique privé. Voir [Organisations entreprise — CURRENT](../enterprise-organizations-CURRENT.md) pour ses limites et preuves.
