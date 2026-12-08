# Prévisualisation QA du formulaire canonique

## Fiche canonique

- **Route** : `/preview/actions/new`
- **Fichier(s) source(s)** :
- `apps/web/src/app/preview/actions/new/page.tsx`
- `apps/web/src/lib/security/qa-preview-policy.ts`
- `apps/web/src/components/layout/root-layout-providers.tsx`
- `apps/web/src/components/layout/root-layout-head.tsx`
- `apps/web/src/proxy.ts`
- **Type fonctionnel** : outil QA
- **Famille / bloc fonctionnel** : Système & Utilitaires (hors bloc)
- **Statut** : QA uniquement
- **Contrat SEO** : `ACCESS=LOCAL_QA`, `SEARCH=NOINDEX`, `DISCOVERY=INTERNAL_ONLY`, `CANONICAL=NONE`. La prévisualisation n'est accessible que par lancement local dédié et reste non indexable.
- **Contexte nécessaire** : `npm run qa:preview` (développement) ou `npm run qa:preview:start` (build local), opt-in `CMM_QA_PREVIEWS=1` et `CMM_QA_BIND_HOST=127.0.0.1` dans le processus enfant, écoute exclusivement sur `127.0.0.1`. Les environnements déployés et les requêtes proxifiées sont refusés ; `NODE_ENV=production` seul n'interdit pas le `next start` local.
- **Objectif utilisateur principal** : Vérifier le rendu et le comportement du formulaire canonique dans un contexte isolé.
- **Action principale attendue** : Parcourir la revue QA sans présenter cette surface comme un second parcours de création.
- **Palette attendue** : emerald / slate
- **Scope** : formulaire canonique avec fixtures synthétiques. Le shell QA ne monte ni Clerk, ni analytics, ni préférences navigateur. Stockage de brouillon et d'historique d'export, télémétrie, géolocalisation, suggestions distantes, upload, partage et soumission métier sont désactivés.
- **Terminée** : oui pour le périmètre actuellement livré
- **Couleurs actuellement détectées** : emerald / slate — en-tête et contrôles de la prévisualisation.
- **Incohérences de couleurs** : Aucune incohérence de couleur détectée avec le rendu runtime actuel.
- **Risque de conflit avec les couleurs existantes** : moyen : garder une mood layer autonome et éviter tout retour aux couleurs de bloc principales.
- **Niveau de surcharge textuelle** : moyen
- **Textes à conserver** :
- Contrôles
- résultats
- messages système
- CTA utilitaires
- **Textes à réduire ou supprimer** :
- Explications longues
- duplication d'état
- cartes de contexte inutiles
- **Bulles / cartes / contextes trop nombreux** : Les outils peuvent accumuler des états et des micro-interfaces.
- **Composants UI concernés** :
- Outils
- tableaux de bord
- panneaux système
- prévisualisations
- contrôles
- **Captures attendues** : desktop, mobile
- **Priorité de correction** : critique




## Références legacy

- Aucun fichier legacy dédié.

## Notes d'audit

- Cette fiche est la source de vérité canonique pour la page.
- Les dossiers legacy de `documentation/pages_site/` restent lisibles pour transition, mais ils ne sont plus la référence principale.
