# Banque de quiz — Propositions produit (`PLAN`)

**Statut : `PLAN`.**

## 1. Contrat d'accès admin-only

```txt
anonyme → notFound
rôle non admin → notFound
admin → page rendue
```

Ne pas supposer que `max` est autorisé si le code ne le dit pas.

## 2. Couverture des sources

Pour chaque question nécessitant une preuve : source présente, URL valide si applicable, statut de vérification explicite, aucune source inventée.

## 3. Pagination conditionnelle

Ne paginer ou virtualiser que si le nombre de questions, la taille du snapshot, le temps serveur ou le temps de rendu le justifient.
