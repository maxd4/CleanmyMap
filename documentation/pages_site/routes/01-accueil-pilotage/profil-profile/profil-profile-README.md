# Profil détaillé

## Fiche canonique

```capture-plan
{"sessionProfile":"benevole","sessionRequirement":"authenticated active-role profile","businessAuthorization":"viewer may read only their own profile or an authorized active role profile","views":[{"id":"summary","kind":"tab","query":{"tab":"summary"},"expectedRole":"benevole","dom":{"selector":"nav[aria-label=\"Navigation du profil\"] a[aria-current=\"page\"]","attribute":{"attribute":"href","contains":"tab=summary"},"text":"Ma progression"}},{"id":"badges","kind":"tab","query":{"tab":"badges"},"expectedRole":"benevole","dom":{"selector":"nav[aria-label=\"Navigation du profil\"] a[aria-current=\"page\"]","attribute":{"attribute":"href","contains":"tab=badges"},"text":"Badges et distinctions"}},{"id":"referrals","kind":"tab","query":{"tab":"referrals"},"expectedRole":"benevole","dom":{"selector":"nav[aria-label=\"Navigation du profil\"] a[aria-current=\"page\"]","attribute":{"attribute":"href","contains":"tab=referrals"},"text":"Parrainage"}},{"id":"account","kind":"tab","query":{"tab":"account"},"expectedRole":"benevole","dom":{"selector":"nav[aria-label=\"Navigation du profil\"] a[aria-current=\"page\"]","attribute":{"attribute":"href","contains":"tab=account"},"text":"Compte et rôles"}}]}
```

- **Route** : `/profil/[profile]`
- **Fichier(s) source(s)** :
- `apps/web/src/app/(app)/profil/[profile]/page.tsx`
- **Type fonctionnel** : dynamique — profil
- **Famille / bloc fonctionnel** : Accueil & Pilotage (bloc)
- **Statut** : dynamique
- **Contexte nécessaire** : Paramètre `profile` valide et compte connecté ; un profil différent du rôle actif est redirigé, sauf sélection autorisée par l'accès administrateur.
- **Objectif utilisateur principal** : Consulter l'identité active, les actions prioritaires, la progression, les badges et le parrainage du profil actif.
- **Action principale attendue** : Consulter sa progression, ouvrir sa carte d’impact personnelle ou configurer son compte depuis la surface de profil.
- **Palette attendue** : amber / orange
- **Scope** : surface de profil dynamique avec actions par rôle, progression/badges, parrainage, sélection des profils explicitement autorisés et accès secondaire vers `/reglages` pour les préférences et paramètres de compte.
- **Terminée** : non
- **Couleurs actuellement détectées** : amber — canvas #fff2df, halo rgba(249, 115, 22, 0.26)
- **Incohérences de couleurs** : Aucune incohérence de couleur détectée avec la règle actuelle.
- **Risque de conflit avec les couleurs existantes** : moyen : la frontière rouge doit rester nette pour éviter la confusion avec les blocs d'impact et d'alerte.
- **Niveau de surcharge textuelle** : moyen
- **Textes à conserver** :
- Titre de page
- cartes métriques
- CTA de navigation
- Accès contextuel : le bloc « Progression & badges » expose « Voir ma carte d’impact » vers `/profil/impact`.
- Le bloc « Légendes territoriales » expose la projection personnelle des cinq grades, des territoires concernés, des titres confirmés, des rangs, des cleanwalks admissibles, de la fenêtre de 90 jours, des détentions et des récompenses ; il ne publie aucune donnée privée d’un tiers.
- Le consentement territorial et sa révocation restent gérés dans `/reglages`, sans bloquer la consultation privée de la progression.
- Configuration : le bloc « Configuration » expose « Ouvrir les réglages » vers `/reglages` ; la confidentialité, la suppression et les préférences ne sont pas dupliquées dans le profil.
- L'onglet `Compte et rôles` conserve un accès direct à `/reglages` après les informations de rôle attribué et de rôle actif.
- indicateurs prioritaires
- **Textes à réduire ou supprimer** :
- Rappels redondants
- badges de contexte répétés
- blocs d'aide trop verbeux
- **Bulles / cartes / contextes trop nombreux** : Le bloc mélange des cartes de lecture et des CTA, la densité doit rester maîtrisée.
- **Composants UI concernés** :
- Titre
- cards métriques
- CTA
- nav secondaire
- sidebar / ribbon
- **Captures attendues** : desktop, mobile, état paramétré
- **Priorité de correction** : moyenne
- **Exemple canonique** : `/profil/benevole`

## États à documenter

- **loading** : fond `slate`, skeletons sobres, loader discret, même largeur et mêmes espacements que les autres états.
- **empty state** : fond `slate` doux, ton encourageant, CTA utile unique.
- **access refused** : `slate` avec léger `red` / `orange`, ton neutre et professionnel, pas de dramatisation.
- **Architecture commune** : `SystemStateLayout`, `SystemStateIcon`, `SystemStateTitle`, `SystemStateDescription`, `SystemStateAction`, `SystemStateMeta`.
- **Variantes** : `variant="loading"`, `variant="empty"`, `variant="forbidden"`.
- **Règle** : aucune route de ce type ne doit avoir un état vide sans CTA utile.



## Références legacy

- Aucun fichier legacy dédié.

## Notes d'audit

- Cette fiche est la source de vérité canonique pour la page.
- Les dossiers legacy de `documentation/pages_site/` restent lisibles pour transition, mais ils ne sont plus la référence principale.

## Contrat cible de la refonte

Quatre vues (progression, badges, parrainage et compte) selon `profile-tabs.ts`. Chargements par vue, pas de zéros de substitution, accès depuis Mon espace vers profil, impact, dossier et évolution. Lien historique #parrainage préservé. Le rôle actif est contrôlé côté serveur ; aucun changement de niveau obtenu via le sélecteur.
