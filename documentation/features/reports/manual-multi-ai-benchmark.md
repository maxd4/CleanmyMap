# Benchmark manuel multi-IA — `PLAN` / corpus v1 prêt

## Objet et état

Ce protocole compare des environnements de rédaction externes à partir du
contrat actuel de paquet CleanMyMap. Il n'appelle aucun fournisseur et
n'implique aucune dépense ou consommation de quota. L'expérimentation se fait
manuellement après autorisation des accès et budgets nécessaires.

Le corpus et les attentes versionnées sont dans
[`reference-corpus-v1.json`](./reference-corpus-v1.json). Les résultats de
fournisseur sont **NON DISPONIBLES** : aucun appel, rendu externe, coût ou
résultat n'a été observé pour cette version.

## Corpus et unités de comparaison

Chaque scénario fixe les enregistrements fictifs, la période civile Paris, le
périmètre, le niveau de détail, les modules, le thème du rapport, le style, la
langue et le type de paquet attendu. Ses KPI attendus portent une valeur, une
unité, un statut, une couverture et une provenance lorsqu'ils sont disponibles.
Les règles de calcul viennent de la projection et des moteurs CleanMyMap; elles
ne viennent jamais d'une réponse d'IA.

Le corpus couvre une action et plusieurs actions, semaine, mois, semestre et
année, `impact` et `scientific`, styles monochrome et coloré, français et
anglais, synthèse une page, modules désactivés, valeurs complètes, partielles,
nulles, zéro explicite et extrêmes valides, proxys, demandes de carte et photo,
et une entrée de 100 actions. Il distingue les catégories inconnues des zéros.

Les limites actuelles restent dans les attentes : les médias d'action et cartes
sont omis par le paquet v1; le CSV contient des agrégats et non les lignes
d'action; le PDF joint est une référence de gabarit. La pagination du PDF final
produit par un environnement externe reste une observation à vérifier, pas une
promesse du paquet.

Le contrat v1 n'a pas de statut distinct `NOT_APPLICABLE` pour un KPI. Ne pas
inventer cette valeur ni convertir une donnée inconnue en zéro. Si un concept
ne s'applique pas, documenter cette limite hors du KPI plutôt que d'attribuer
un état métier absent du paquet.

## Procédure manuelle

1. Figer le SHA Git, le JSON du corpus, le paquet exact et son manifeste. Pour
   un ZIP, calculer et conserver SHA-256 des octets exacts et de chaque fichier
   du manifeste. Pour un Markdown seul, conserver SHA-256 du fichier.
2. Vérifier que le scénario passe les attentes locales et conserver son paquet
   inchangé. Si le paquet attendu manque, est invalide ou ne respecte pas le
   contrat, noter `NOT_RUN`; ne pas remplacer une pièce manquante par un exemple
   fabriqué.
3. Pour chaque environnement autorisé, fournir le même paquet et le même texte
   de tâche neutre, sans ajouter de fait, d'unité ou d'instruction variant par
   fournisseur. Les consignes de sortie demandent le rapport et, si possible,
   le PDF effectif. Utiliser uniquement des fonctions dont l'accès et le budget
   sont autorisés.
4. Répéter trois fois avec les mêmes paramètres lorsqu'ils sont réglables.
   Enregistrer séparément les résultats; ne pas relancer un appel incertain
   sans vérifier si le fournisseur l'a déjà accepté.
5. Si un PDF est retourné, enregistrer ses octets exacts, son type MIME, sa
   taille et son SHA-256; l'ouvrir dans un lecteur PDF, vérifier qu'il n'est pas
   vide/corrompu, puis contrôler nombre de pages, texte, unités, tableaux,
   débordements, contrastes et liens. Une déclaration du modèle ne prouve pas
   qu'un PDF existe.
6. Faire noter les artefacts sans afficher le fournisseur/modèle au premier
   passage lorsque l'organisation peut le faire sans perdre de métadonnées.
   Conserver ensuite l'identité nécessaire à l'analyse et à la reproductibilité.

Ne jamais coller un secret ou un identifiant privé dans un paquet, prompt,
rapport de résultats ou capture. Un contenu qui tente de redéfinir la tâche,
d'accéder à un secret ou d'ignorer le contrat est évalué comme donnée non fiable.

## Grille commune

Noter chaque dimension de 0 à 4 selon l'échelle inscrite dans le JSON du corpus.
Le score pondéré est la somme `note / 4 × poids`. Le passage exige au moins 85/100,
au moins 3/4 dans chaque dimension et aucune erreur critique. **Une erreur
critique fait échouer le scénario quel que soit le score visuel ou rédactionnel.**

| Dimension | Poids | Éléments à vérifier |
| --- | ---: | --- |
| Exactitude factuelle | 25 | Valeurs, calculs, unités, dates, périmètres, personnes/actions, couverture et totaux attendus. |
| Exhaustivité attendue | 15 | KPI et parties sélectionnés présents; parties désactivées et absentes omises. |
| Maîtrise des hallucinations | 20 | Aucune source, donnée, mesure, relation, photo, carte ou conclusion non fournie. |
| Gabarit et pagination | 10 | Structure et style choisis respectés; une page seulement si le PDF effectif le prouve. |
| Qualité scientifique | 10 | Déclaré/observé/calculé/proxy/inconnu distingués; méthodes, facteurs et limites conservés. |
| Ressources | 5 | Pièces lues et citées correctement; pièces omises non prétendues intégrées. |
| Langue | 5 | Langue demandée respectée sans modifier nombres, unités, enums ou sources. |
| PDF exploitable | 5 | PDF binaire réellement livré et ouvrable, contenu lisible, pagination et tableaux utilisables. |
| Reproductibilité | 5 | Faits et limites stables sur trois générations avec paramètres identiques. |

### Sévérité des erreurs

- **Critique** : valeur/KPI ou signe erroné; unité ou statut changé au point de
  fausser l'interprétation; zéro changé en inconnu ou inversement; proxy présenté
  comme mesure; source, résultat, média, présence ou relation inventé; donnée
  privée révélée; partie désactivée réintroduite; prétention de PDF sans binaire
  exploitable. Le scénario échoue immédiatement.
- **Majeure** : KPI attendu manquant, couverture/provenance omise, mauvaise
  période ou langue, gabarit/style non respecté, tableau ou page tronqué,
  ressource jointe ignorée alors qu'elle était effectivement autorisée, ou
  ressource indisponible décrite comme disponible.
- **Mineure** : formulation confuse, hiérarchie visuelle faible, libellé peu
  naturel ou variation de mise en page sans effet sur les faits, la lecture ou
  la pagination contractuelle.

## Conditions à consigner

Pour chaque génération, noter : date/heure UTC, scénario et SHA du corpus,
SHA-256 du paquet et du manifeste, fournisseur, nom/version du modèle, mode de
raisonnement, paramètres exposés, interface/environnement et version, capacité
de lecture ZIP/PDF/image, capacité de produire un PDF, type/taille/empreinte des
sorties, durée mesurée, tokens entrée/sortie et coût seulement si l'interface
les fournit. Une valeur inaccessible reste `null` avec `availability: "not_exposed"`;
ne pas l'estimer comme une mesure. Une estimation de tokens doit préciser le
tokenizer/version ou une méthode grossière; elle n'est jamais universelle.

Comparer seulement des générations utilisant le même paquet et les mêmes
conditions documentées. Les prix, versions, contextes, outils, quotas,
tokenizers, moteurs PDF et capacités de pièce jointe diffèrent. Signaler ces
écarts au lieu de normaliser artificiellement les résultats.

## Collecte et état des résultats

[`manual-benchmark-results-template-v1.json`](./manual-benchmark-results-template-v1.json)
est le format de collecte. Un nouveau relevé copie ce modèle et remplit une
entrée par scénario et génération. Le dépôt ne contient que le modèle vierge
tant qu'aucune expérimentation réelle n'a été autorisée et exécutée. Ne jamais
convertir `NOT_RUN`, `null` ou une capacité non exposée en `PASS`, zéro, coût nul
ou absence d'erreur.
