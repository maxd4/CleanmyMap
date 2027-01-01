# Idées et problèmes

## Fiche canonique

- **Route** : `/sections/feedback`
- **Fichier(s) source(s)** :
- `apps/web/src/app/(app)/sections/[sectionId]/page.tsx`
- `apps/web/src/components/sections/rubriques/feedback-section.tsx`
- **Type fonctionnel** : rubrique cliquable — feedback
- **Famille / bloc fonctionnel** : Réseau & Discussions (bloc)
- **Statut** : public
- **Contrat SEO** : `ACCESS=PUBLIC`, `SEARCH=NOINDEX`, `DISCOVERY=INTERNAL_ONLY`, `CANONICAL=NONE`. Le feedback reste accessible par les parcours du produit, sans devenir une page de recherche autonome.
- **Contexte nécessaire** : Aucun
- **Objectif utilisateur principal** : Partager un bug, une idée, une amélioration ou une proposition de collaboration, puis retrouver ses propres retours.
- **Action principale attendue** : Ouvrir la rubrique, choisir l'un des quatre questionnaires puis envoyer le retour.
- **Contrat de saisie court** : le bug demande l'action effectuée, ce qui s'est produit et le résultat attendu ; l'idée ou l'amélioration demande le besoin/problème et la proposition, avec l'utilité facultative. Le titre est proposé depuis les réponses lorsqu'il est laissé vide et reste éditable.
- **Dictée facultative** : les champs longs des questionnaires Bug, Idée et Amélioration proposent la reconnaissance vocale native du navigateur lorsqu'elle est disponible. La langue suit le site (`fr-FR` ou `en-US`), la saisie clavier reste disponible, et aucun audio n'est persisté par CleanMyMap ; selon le navigateur, la reconnaissance peut employer un fournisseur externe.
- **Collaboration** : les champs métier de structure, objet, contribution et prochaine étape sont conservés.
- **Capture Bug facultative** : un utilisateur connecté peut joindre une image JPEG, PNG ou WebP de 5 Mo maximum. L'aperçu est local avant l'envoi ; la capture est stockée dans le bucket privé existant et n'est lisible que par son propriétaire ou un administrateur autorisé, via une URL signée à durée limitée.
- **Boucle propriétaire** : Le bloc `Mes retours` est visible dans la page Feedback ; après connexion, il lit uniquement les retours du compte Clerk courant via `GET /api/community/bug-reports`, avec une projection minimale et une pagination stable. Les anciennes lignes locales dont `createdAt` est malformé restent parcourables via une continuation historique versionnée ; les curseurs SQL valides et les autres sources du creator inbox conservent leur validation stricte.
- **Contexte de page** : un retour peut être relié à une cible de Feedback contrôlée (`page_id`) et à la révision de la liste de cibles. Le serveur valide l'identifiant et la révision, puis dérive le chemin depuis sa propre allowlist ; une révision obsolète exige une confirmation par renvoi. L'identifiant de page peut être conservé dans le retour de connexion, mais reste une sélection d'interface et n'est jamais une preuve d'autorité.
- **Évaluations communautaires** : elles sont distinctes des propositions et notes de direction. Une seule évaluation modifiable par compte/page contient l'utilité nullable de 0 à 10, la priorité demandée et la fréquence déclarée ; le retrait supprime la ligne. Les agrégats sont calculés côté serveur avec un dénominateur par métrique et restent masqués sous cinq comptes distincts. Aucune valeur individuelle, identité ou commentaire n'est exposé. La table et les nouveaux champs Feedback requièrent la migration `20270111000000_feedback_context_and_page_evaluations.sql`; tant que la convergence protégée n'est pas prouvée, leur disponibilité distante reste non établie.
- **Statuts affichés** : `new`, `pending`, `responded`, `treated` et `archived` sont lus depuis l'état persistant du retour. Le contenu d'une réponse privée reste dans la messagerie existante.
- **Qualification canonique** : le compte `max` configuré peut qualifier un feedback en `pending`, `needs_info`, `accepted`, `duplicate` ou `rejected`, avec un motif et, pour un doublon, une référence. Cette qualification est séparée du statut technique de traitement ; `accepted` ne signifie ni corrigé ni livré. L'historique personnel expose uniquement le résultat public compatible avec le compte propriétaire.
- **Suivi de réalisation** : le compte `max` canonique peut définir séparément `not_planned`, `under_study`, `planned`, `in_progress` ou `shipped`. Une livraison exige un résumé public et une date réellement confirmée ; une référence de version, publication ou commit n'est affichée que lorsqu'elle est renseignée. Ce suivi ne modifie ni la qualification ni les XP.
- **File administrateur commune** : les comptes `admin` et `max` autorisés lisent les mêmes feedbacks dans la creator-inbox. Chaque retour porte une priorité persistante `critical`, `high` ou `normal`, affichée et ordonnée côté serveur par priorité, date de création croissante puis identifiant stable. Les changements de statut et de priorité exigent un motif borné ; chaque mutation de statut est atomique avec son unique audit transactionnel.
- **Retrait de la file active** : l'action administrative libellée « Supprimer » retire logiquement le feedback de la file active ; elle conserve la date, l'identifiant de l'administrateur et le motif. Ce retrait est distinct des états `treated`, `archived` et de la qualification `rejected`, et ne constitue pas une suppression légale de données.
- **Notification de livraison** : la première transition persistée vers `shipped` notifie le propriétaire dans `app_notifications` avec un lien vers `Mes retours`. La transition et la notification sont idempotentes ; une simple relecture ou correction de texte ne réémet pas l'événement.
- **Doublons assistés** : avant l'envoi, le propriétaire peut voir des retours personnels potentiellement proches selon une recherche bornée de termes normalisés. Dans la boîte créateur, `max` dispose de la même aide sur les feedbacks visibles. Ces suggestions n'entraînent jamais de rejet ou de qualification automatique.
- **Précisions demandées** : lorsque la qualification est `needs_info`, l'historique conserve le lien DM vers le compte décideur `max`. La réponse suit le DM standard, sans appel à la mutation administrative et sans créer de nouveau feedback.
- **Reconnaissance produit** : les formulaires Bug, Idée et Amélioration informent qu'un retour utile et suffisamment précis peut contribuer à la progression `Amélioration du produit` après validation `accepted` par `max`. Les doublons et propositions non retenues ne comptent pas ; l'envoi seul ne garantit ni badge ni XP. La Collaboration n'affiche pas cette promesse.
- **Point d'entrée** : menu utilitaire Feedback du ruban : « Signaler un problème technique » (`#bug`), « Proposer une idée ou suggestion » (`#improvement`), « Nous contacter » (`#collaboration`), ainsi que les liens contextuels et l'URL directe. Le registre la rend disponible par catégorie, mais le bloc `network` et le Sommaire fondé sur les espaces de navigation ne l'incluent pas comme entrée primaire.
- **Export administrateur** : depuis la boîte créateur, un administrateur peut copier un Markdown structuré ou un dossier d'analyse IA dans le presse-papiers local. L'export exclut les emails, identifiants de session, query strings privées, tokens et médias ; le contenu utilisateur y est cité comme donnée non fiable.
- **Palette attendue** : pink
- **Scope** : terminé
- **Terminée** : oui
- **Couleurs actuellement détectées** : pink / rose — accent de formulaire et CTA de contact.
- **Incohérences de couleurs** : Aucune incohérence structurelle détectée avec le bloc 04; la section reste lisible comme rubrique réseau.
- **Risque de conflit avec les couleurs existantes** : moyen : la rubrique doit rester distincte des autres entrées de discussion sans dériver vers les couleurs d'accueil.
- **Niveau de surcharge textuelle** : moyen
- **Textes à conserver** :
- intitulé de la rubrique
- choix du questionnaire
- libellés de formulaire
- messages de confirmation
- contact direct
- **Textes à réduire ou supprimer** :
- rappels redondants
- explications longues sur les contrôles déjà visibles
- doublons entre questionnaires et aide générale
- **Bulles / cartes / contextes trop nombreux** : La page combine plusieurs canaux de retour, des cartes de questionnaires et un contact direct. La hiérarchie doit rester très lisible.
- **Accès bloc** : la page appartient à la famille Réseau & Discussions sans devenir une cinquième entrée du bloc. Préserver le menu utilitaire et les liens contextuels.
- **Composants UI concernés** :
- hero de section
- sélection de quatre questionnaires et formulaire canonique
- cartes de retour
- CTA contact
- barre de navigation
- sommaire du site
- **Captures attendues** : desktop, mobile ; menu utilitaire et états des formulaires à distinguer.
- **Priorité de correction** : moyenne

## Références legacy

- Aucun fichier legacy dédié.

## Notes d'audit

- Cette fiche est la source de vérité canonique pour la rubrique feedback.
- Le rendu est assuré par la route dynamique `/sections/[sectionId]` avec `sectionId = feedback`.
- Les autres chemins de rappel vers la rubrique doivent converger vers cette fiche sans recréer une entrée séparée dans un autre bloc.
- Une pièce jointe en échec ne transforme pas l'envoi du feedback en faux succès silencieux : la référence du feedback reste disponible et l'interface indique que la capture n'a pas été jointe.

## Fichiers associés

- [Présentation détaillée](./feedback-presentation-detaillee.md)
