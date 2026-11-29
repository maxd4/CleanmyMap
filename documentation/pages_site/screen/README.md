# Captures screen

> **Statut du dossier : `TOOLING`.** Les scripts de ce dossier orchestrent la
> capture ; ils ne constituent pas une source fonctionnelle `CURRENT`. Les
> sorties produites sont des `SNAPSHOT` conservés dans le périmètre d'artefacts
> prévu par le pipeline.

Ce dossier contient des outils de QA automatisée, distincts de la campagne documentaire demandée. Les références documentaires sont décrites dans [le contrat de captures](./CAPTURES_SCREENSHOTS.md) et [les conventions pages_site](../README.md). GoFullPage (desktop) et Chrome DevTools (mobile) sont requis pour la campagne réelle ; une sortie Playwright ne peut pas s'y substituer.

## Commande QA historique (à réparer avant exécution)

```bash
npm run screenshots:screen
```

## Ce que fait la commande

- charge les routes canoniques de `INDEX.md` via le parseur commun de dérive
  depuis [`capture-routes.mjs`](./capture-routes.mjs)
- ouvre chaque route dans Playwright
- attend le chargement, fait un auto-scroll et laisse la page se stabiliser
- exécute les actions de pré-capture déclarées dans la configuration
- capture un PNG desktop full page
- écrit l'image dans `artifacts/screenshots/pages-site/<family>/<slug>/desktop.png`

## Contrôle sémantique complémentaire

La capture écran ne suffit pas pour valider une page CleanMyMap.

Pour chaque route modifiée, compléter la capture par un export manuel `.MD this page` dans Chrome via `Alt+M`, puis comparer l'extraction Markdown avec le PNG desktop.

Ce contrôle sert à vérifier :

- la hiérarchie des titres
- les statistiques et leurs libellés
- les CTA et cartes d'action
- les sources ou statuts affichés
- l'ordre de lecture DOM par rapport à l'ordre visuel
- les `aria-label` et le texte accessible

## Actions avant capture

Les captures locales seedent le refus des cookies et la désactivation analytics
avant la première navigation. Un `storageState` fourni reste chargé pour les
sessions authentifiées ; seul le choix cookies est remplacé par le refus local.

La configuration supporte des actions optionnelles avant capture :

- refuser les cookies si le bandeau est présent
- ouvrir un menu de bloc
- ouvrir le menu de préférences
- cliquer le menu profil
- cliquer un sélecteur arbitraire
- attendre quelques millisecondes

Si l'une de ces routes doit être validée pour merge, refaire ensuite l'export `.MD this page` afin de comparer la version finale avec la capture.

## Authentification

Pour la photothèque documentaire, utiliser des comptes de test et données synthétiques autorisés dans Chrome ; aucun bypass de droits. Pour la QA automatisée locale, le paramètre `SCREENSHOT_STORAGE_STATE` désigne une session de test Playwright. Ne jamais versionner cet état ni le présenter comme une preuve de capture GoFullPage/DevTools.

Le script historique `capture-routes.mjs` importe encore un export `entries` supprimé du générateur ; il doit être raccordé au parseur existant de INDEX avant de réutiliser la commande. L'ancien `capture-canonical-pages.mjs` lit un index obsolète et modifie des styles de visibilité : ne pas utiliser ses sorties comme preuve de rendu réel.

## Notes

- les captures sont desktop uniquement

## Mode de capture déterministe

Le pipeline ouvre chaque route avec le paramètre explicite `?cmmCapture=1`.
Ce contrat active l'attribut `data-cmm-capture-mode="true"` sur la racine du
document. Les composants de chrome qui portent `data-cmm-capture-sticky`
restent alors dans le flux normal du document et les transitions marquées sont
désactivées pendant la capture.

En navigation normale, sans ce paramètre, le ruban global conserve son
comportement `sticky`. Le même attribut permet d'intégrer d'autres surfaces
sticky au pipeline sans leur imposer un comportement statique en production.
- le format de sortie est PNG uniquement
- l'ancien producteur `capture-pages2.mjs` n'alimente plus `artifacts/screenshots/legacy/`; les fichiers historiques de `documentation/liberte-UX-UI/` ne sont pas réécrits
