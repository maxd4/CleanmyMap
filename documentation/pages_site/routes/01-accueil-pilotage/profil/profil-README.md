# Profil

```capture-plan
{"reuse":"../dashboard/dashboard-README.md"}
```

## Fiche canonique

- **Route** : `/profil`
- **Fichier(s) source(s)** :
- `apps/web/src/app/(app)/profil/page.tsx`
- **Type fonctionnel** : `COMPATIBILITY_RENDER` de `/dashboard` (pas de redirection HTTP)
- **Famille / bloc fonctionnel** : Accueil & Pilotage (bloc)
- **Statut** : protégé
- **Contexte nécessaire** : Compte connecté, parfois rôle ou profil spécifique
- **Objectif utilisateur principal** : Ouvrir l'espace personnel avec le résumé du compte, les notifications, l'action prioritaire et les raccourcis adaptés au rôle actif.
- **Action principale attendue** : Consulter son espace puis ouvrir le formulaire d'action ou un raccourci métier.
- **Palette attendue** : amber / orange
- **Scope** : alias fonctionnel du dashboard personnel, avec rappel de complétion non bloquant, résumé, notifications, parrainage et actions rapides.
- **Terminée** : non
- **Couleurs actuellement détectées** : amber — canvas #fff2df, halo rgba(249, 115, 22, 0.26)
- **Incohérences de couleurs** : Aucune incohérence de couleur détectée avec la règle actuelle.
- **Risque de conflit avec les couleurs existantes** : moyen : la frontière rouge doit rester nette pour éviter la confusion avec les blocs d'impact et d'alerte.
- **Niveau de surcharge textuelle** : fort
- **Textes à conserver** :
- Titre de page
- cartes métriques
- CTA de navigation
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
- **Captures attendues** : utiliser les captures du [Dashboard](../dashboard/dashboard-README.md) lorsque le rendu est identique ; capturer uniquement une différence réellement observée.
- **Priorité de correction** : moyenne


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

- Cette fiche documente uniquement la compatibilité de l'URL `/profil`. Le fichier `profil/page.tsx` rend `DashboardPage` avec les mêmes `searchParams.tab` et déclare `/dashboard` comme canonical dans ses métadonnées. Le [Dashboard](../dashboard/dashboard-README.md) porte le contrat fonctionnel du rendu partagé ; les anciennes observations UI de cette fiche ne constituent pas une seconde évaluation actuelle.
- Les dossiers legacy de `documentation/pages_site/` restent lisibles pour transition, mais ils ne sont plus la référence principale.
