# Stratégie de financement de CleanMyMap

## Statut et portée

Cette page détaille la décision CURRENT et le contrat TARGET de financement. La fiche canonique de la route [`/sections/funding`](./funding-README.md) décrit séparément le runtime réellement présent.

## CURRENT — portage par une personne physique

CleanMyMap est actuellement porté par une personne physique. Aucune collecte financière en ligne n'est actuellement proposée sur le site. Stripe Checkout et la cagnotte OnParticipe sont désactivés ; leur disponibilité ne dépend plus d'une variable d'environnement.

Le webhook signé Stripe reste présent pour les événements et remboursements historiques tardifs. Les tables/RPC et les agrégats sont conservés pour leur traçabilité ; les routes Checkout et de statut répondent `410 Gone`.

## Solutions retenues ou écartées

### OnParticipe — désactivé

La cagnotte externe ne peut plus être ouverte depuis le site et aucune variable d'environnement ne réactive son lien. Aucun montant OnParticipe n'est importé aux agrégats historiques. La page conserve seulement une mention de désactivation et les alternatives non financières.

## TARGET — HelloAsso via une association partenaire

HelloAsso est une cible conditionnelle, uniquement via une association partenaire réelle et consentante. CleanMyMap n'a actuellement aucune association partenaire configurée. L'activation nécessitera que toutes les conditions suivantes soient réunies :

- l'association porteuse réelle accepte explicitement ce rôle ;
- la campagne HelloAsso est créée sous le compte de cette association ;
- HelloAsso a vérifié l'association ;
- le RIB de versement est au nom de l'association ;
- l'association et CleanMyMap s'accordent explicitement sur l'affectation des fonds au projet CleanMyMap ;
- l'association peut, si elle le souhaite, ajouter une personne administratrice de campagne côté CleanMyMap avec les droits adaptés.

Les fonds restent versés à l'association porteuse. CleanMyMap peut gérer la campagne uniquement si l'association lui accorde les droits adaptés. Aucune collecte, campagne, association ou URL HelloAsso n'est configurée maintenant ; aucun client API, Checkout, route, variable d'environnement ni autre runtime HelloAsso ne doit être créé avant satisfaction de ces conditions et décision distincte.

Les états métier `not_available_no_associative_host` et `available_via_associative_host` sont conceptuels et documentaires uniquement. Aucun état runtime n'est nécessaire tant qu'aucun consommateur réel ne le requiert. Une future intégration devra conserver séparément le nom public de l'association porteuse, l'URL réelle de sa campagne HelloAsso et le statut d'activation. Aucune de ces trois valeurs n'est configurée ou inventée aujourd'hui.

### Stripe — intégration existante conservée, usage non privilégié pour 1 €

L'intégration Stripe existante est conservée techniquement. Une composante fixe de frais pèse proportionnellement davantage sur une contribution de 1 €, ce qui rend Stripe moins adapté aux micro-dons de ce montant. Stripe peut rester utile pour d'autres paiements ou des montants plus élevés.

Aucun tarif n'est figé dans cette décision : les frais dépendent de l'offre, du pays, du moyen de paiement et des conditions du fournisseur. Ils doivent être vérifiés auprès de Stripe au moment d'une décision opérationnelle.

Le backend Checkout n'accepte plus de nouvelle session : les routes d'ouverture Checkout et de consultation du statut répondent `410 Gone`. Le webhook signé, les RPC/tables et les agrégats restent utilisés uniquement pour les événements historiques tardifs et leur traçabilité. Les agrégats publics sont libellés comme historiques et ne représentent pas un total global.

### Virement bancaire — possibilité manuelle

Un virement peut constituer une possibilité manuelle à très faible coût. Aucun IBAN, coordonnées ou autre donnée bancaire ne doit être stocké dans le dépôt. Aucun parcours automatisé n'est défini par cette décision.

### PayPal et Leetchi — non retenus

PayPal et Leetchi ne sont pas retenus comme solutions canoniques actuelles. Une éventuelle réévaluation nécessiterait une nouvelle décision documentée ; aucun lien ou parcours n'est ajouté.

## Règles durables

- Séparer la présentation publique du financement de toute collecte hébergée par un tiers.
- Ne pas supposer une intégration API pour un fournisseur dont le rôle retenu est la collecte hébergée.
- Ne créer aucun runtime HelloAsso avant qu'une structure éligible existe et qu'une décision distincte l'autorise.
- Ne pas présenter des frais fournisseur comme des constantes durables ; dater et sourcer toute donnée chiffrée si elle est ajoutée ultérieurement.
- Ne jamais versionner de secret, d'identifiant de compte, d'IBAN ou de donnée bancaire.
- Ne pas annoncer d'avantage ou de traitement fiscal particulier sans validation juridique et confirmation de l'éligibilité réelle.
