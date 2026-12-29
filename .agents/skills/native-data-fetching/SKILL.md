---
name: native-data-fetching
description: Review native mobile requests, loading states, cancellation, retries, and offline behavior using Expo guidance within CleanMyMap's Clerk and service contracts.
category: external-reference
risk: high
source: https://github.com/expo/skills/tree/759923e0f388/plugins/expo/skills/expo-data-fetching
---

> Provenance: adapted excerpt from Expo `expo/skills` at revision `759923e0f388` + `dbdab41d014a` + `47fbf87a74bf6621` (segments concatenate to the exact 40-character commit; 2026-12-17), upstream skill `expo-data-fetching`. The requested legacy name `native-data-fetching` maps to that current upstream folder. This is a selected, explicitly adapted subset, not a verbatim copy. Its pinned upstream skill and [offline/cancellation reference](https://github.com/expo/skills/blob/759923e0f388/plugins/expo/skills/expo-data-fetching/references/offline-and-cancellation.md) remain available for context.

## Priorité locale et limites

- `.agents/skills/cleanmymap-mobile/SKILL.md` et `apps/mobile/AGENTS.md` restent les owners : préserver Clerk `sub`, Third-Party Auth Supabase, les droits serveur, les données owner-scoped, les reprises hors ligne et le français côté interface.
- Ne pas introduire TanStack Query, SWR, NetInfo, Expo Router loaders ni une autre bibliothèque ou architecture de requête. Elles ne sont pas déclarées comme dépendances applicatives mobiles. Réutiliser le `fetch` et les services déjà présents.
- Ne pas mettre de secret ou de jeton Clerk dans une variable `EXPO_PUBLIC_*`, un log ou un exemple client. Obtenir et transmettre le jeton selon le contrat Clerk local.
- Cette fiche ne demande ni changement du runtime, ni validation E2E, ni évolution de roadmap.

## Revue des parcours de données

1. Distinguer quatre états de l’interface : chargement initial, erreur, résultat vide et contenu. « Vide » signifie que la requête autorisée a réussi avec zéro résultat; ne pas le déduire d’une requête encore en cours ou en échec.
2. Pendant un rafraîchissement, conserver les données existantes seulement si le contrat du parcours le permet. Présenter l’échec ou l’activité de mise à jour sans déclarer la mutation réussie avant la réponse serveur attendue.
3. Traiter séparément absence de réseau, refus AuthZ, réponse HTTP en échec et réponse illisible. Garder les messages affichés en français et ne pas convertir un échec en liste vide ou succès local.
4. Annuler les requêtes devenues inutiles si le service existant prend en charge `AbortSignal`; sinon ignorer explicitement une réponse périmée après démontage ou changement d’identité. Une réponse de l’ancien `userId` Clerk ne doit jamais alimenter le nouvel état utilisateur.
5. Pour une mutation, préserver le brouillon et l’état d’attente après échec; réessayer seulement selon l’idempotence et le contrat du serveur. Ne pas ajouter de file offline ou de politique de cache nouvelle pour appliquer cette fiche.

## Source amont détaillée

La version complète du guide Expo et ses références sont accessibles dans le [dossier amont épinglé](https://github.com/expo/skills/tree/759923e0f388/plugins/expo/skills/expo-data-fetching). Les conseils dépendant d’Expo Router, TanStack Query, SWR ou NetInfo ne sont pas adoptés pour cette application.
