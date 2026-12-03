# Contact

## Fiche canonique

- **Route** : `/contact`
- **Fichier(s) source(s)** :
- `apps/web/src/app/contact/page.tsx`
- **Type fonctionnel** : légale
- **Famille / bloc fonctionnel** : Institutionnel & Légal (hors bloc)
- **Statut** : légal
- **Contexte nécessaire** : Aucun, page institutionnelle
- **Objectif utilisateur principal** : Permettre une demande générale, juridique, RGPD ou de support depuis une page publique sobre.
- **Points d'entrée runtime** : lien « Contact » du pied de page global, liens de contact des pages légales et URL directe ; retour à l’accueil depuis la page.
- **Action principale attendue** : Utiliser l'adresse officielle ou remplir le formulaire public de contact.
- **Palette attendue** : slate / gris clair
- **Scope** : adresse officielle, lien mailto et formulaire public pour les demandes RGPD, support et questions générales, avec choix du mode d'envoi.
- **Interactions et états du formulaire** : choix du type de demande (effacement par défaut), saisie email/message et choix d’envoi automatique vers `/api/contact` ou manuel par `mailto`. Les champs vides et erreurs serveur/réseau sont signalés ; pendant l’envoi le bouton passe en état occupé ; succès et ouverture du brouillon mail ont un écran de confirmation distinct. Le formulaire ne requiert pas de compte.
- **Limites** : le mode manuel ouvre le client mail et ne prouve pas l’envoi ; le succès automatique correspond à la réponse positive de l’API, pas à une réponse humaine.
- **Terminée** : non
- **Couleurs actuellement détectées** : legal — canvas #f8fafc, halo rgba(148, 163, 184, 0.18)
- **Incohérences de couleurs** : Aucune incohérence de couleur détectée avec la règle actuelle.
- **Risque de conflit avec les couleurs existantes** : faible : la palette doit rester slate / gris clair / blanc, sans gradients visibles ni effets marketing.
- **Niveau de surcharge textuelle** : fort
- **Textes à conserver** :
- Titres légaux
- sections obligatoires
- liens de contact
- mentions réglementaires
- structures de lecture
- ancres utiles
- **Textes à réduire ou supprimer** :
- Décorations inutiles
- phrases promotionnelles
- blocs redondants
- callouts d'ambiance
- **Bulles / cartes / contextes trop nombreux** : Le contenu réglementaire doit rester sobre, compact et cohérent d'une page à l'autre.
- **Composants UI concernés** :
- LegalSection
- LegalLayout
- Article
- listes
- footer
- liens
- tableaux légaux
- **Captures attendues** : desktop, mobile
- **Priorité de correction** : moyenne

## Références legacy

- Aucun fichier legacy dédié.

## Notes d'audit

- Cette fiche est la source de vérité canonique pour la page.
- Les dossiers legacy de `documentation/pages_site/` restent lisibles pour transition, mais ils ne sont plus la référence principale.
