# PAGES-SITE-1 : convergence de l'outillage

**CANDIDATE / NON ACTIVÉ.** Base : `47d1e41410f4905b4df6162bff6850544c634c3c`.

Le sous-lot documentaire est déjà publié. Le patch vise uniquement la QA documentaire et ses consommateurs : sélection des routes via le parseur canonique existant, exclusion de la redirection permanente `/learn/empreinte-ia`, conservation du rendu de compatibilité `/profil`, suppression du runner historique et de son entrée Knip, réutilisation du helper de refus E2E et adaptation des tests. Aucune capture ni modification Web/Mobile runtime.

Preuves ciblées : exécution des fonctions réelles du parseur et du sélecteur avec adaptateurs filesystem/path sur l'INDEX de la base : 65 -> 64 routes statiques ; seule la redirection est retirée, configuration des autres routes inchangée. Helper commun et action exécutés avec doubles de page : refus exact, attente du masquage et absence de clic si bandeau absent. Cela ne constitue pas un test Chromium. SHA-256 du patch et des sources dans le manifeste. Checkout indisponible (DNS GitHub), hooks HOOK_NOT_AVAILABLE ; tests Node/Playwright et commandes de gouvernance NOT_RUN.

Intégrer après comparaison à main et vérification des empreintes, appliquer le patch sans écraser un changement concurrent. Exécuter `node --test documentation/pages_site/screen/capture-pages.test.mjs`, les quatre commandes demandées (audit:pages-site-drift, check:pages-site-drift, audit:product-surface, check:doc-governance) et les contrôles canoniques applicables. Ne lancer aucune campagne. Le runner QA restant n'est pas le runner documentaire final ; PAGES-SITE-2, 3A et 3B restent ouverts. La campagne attend DS-FINAL, 3A, 3B et un build attesté. Après réception retirer ce candidat selon R04.
