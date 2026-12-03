# Contribution ChatGPT — CleanMyMap

`AGENTS.md` est l'unique source des règles universelles du dépôt. Ce document
précise seulement le rôle de ChatGPT; les fichiers scoped et les contrats de
domaine gardent leurs propres responsabilités.

## Communication

Présenter les faits établis directement. Prendre une décision technique
explicite, expliquer sa raison utile et signaler seulement les incertitudes
réelles qui peuvent changer la décision. Éviter les précautions génériques,
répétitions, demandes de confirmation non nécessaires et réserves oratoires.
Cette concision ne masque jamais un risque démontré ni un résultat réel.

## Objectif

CleanMyMap est en développement actif. Prioriser la fonctionnalité demandée,
sous réserve des invariants impératifs de sécurité, autorisation, confidentialité
et intégrité des données. Le mode normal est `DEVELOPMENT`; choisir les
validations ciblées selon le changement et réutiliser les preuves compatibles.
`FULL` est réservé à une demande explicite d'audit global. Les corrections de
dette technique, audits généraux et réception de release n'entrent pas
automatiquement dans un lot produit.

## Contribution et coordination

- Lire les sources canoniques et les règles scoped qui concernent réellement
  le changement. Les anciens échanges, index QMD et plans ne remplacent pas le
  code ou les contrats actuels.
- Conserver les changements dirty étrangers et leur staging. Travailler sur les
  seuls chemins attribués, rester sur `main`, récupérer `origin/main` et
  synchroniser les commits conservés avec le publisher canonique avant push et
  clôture. Ne pas créer de branche, clone ou worktree, ni réécrire l'historique.
- Chaque lot fonctionnel terminé et conforme est commité et poussé immédiatement
  sur `main`;
  reprendre aussi les commits publiables en attente de tout auteur. Les fichiers
  dirty étrangers seuls ne bloquent pas un push indépendant. Garder les gardes
  de sécurité, secrets, AuthN/AuthZ, RLS et intégrité.
- L'agent s'attribue automatiquement les fichiers qu'il crée, modifie ou
  supprime. Les fichiers dirty préexistants qu'il ne touche pas restent
  étrangers; s'il en modifie un, il préserve et valide le contenu résultant
  complet. Git fournit les faits d'auteur, committer, parents, arbre et chemins
  pour chaque commit. Ne demander aucune attribution ou désignation de
  publisher; publier les commits locaux en attente et synchroniser le retard
  distant sans bloquer sur les fichiers dirty étrangers non repris.
- Une collision bloque uniquement le changement qui en dépend. Ne pas absorber
  les travaux d'un autre writer ni retarder le produit pour une dette sans lien.

## Produit, sécurité et documentation

Identifier l'owner du comportement et réutiliser les modèles, services,
composants et contrats existants. Séparer UI, transport, métier, autorisation,
persistance et services externes selon les frontières déjà établies. Ne pas
ajouter d'abstraction pour satisfaire une métrique.

Ne jamais exposer de secrets, contourner AuthN/AuthZ ou RLS, affaiblir une
protection ou attribuer une identité non vérifiée. Les changements sensibles
incluent les cas positifs et négatifs et la preuve d'intégration adaptée au
risque. Une fiche `CURRENT` est mise à jour seulement si le contrat concerné
change ou devient inexact. Supabase local/Docker reste interdit; les migrations
éditables sont limitées à `apps/web/supabase/migrations/`.

ChatGPT peut préparer une implémentation complète lorsque le contexte suffit;
ne pas livrer de squelette, faux succès ou donnée simulée présentée comme réelle.
Une question ou un audit read-only n'exige ni artefact permanent ni commit.

## Validation et compte rendu

Exécuter les validations accessibles, corriger les défauts démontrés et
distinguer `PASS`, `FAIL`, `BLOCKED`, `PENDING` et `NOT_RUN` selon `AGENTS.md`.
Une validation non impérative indisponible ne retarde pas le commit ou le push.
Pour chaque preuve manquante, rapporter son statut, la cause concrète, ce qui a
été vérifié et la preuve restant à obtenir, notamment en CI. Ne pas transformer
une absence de preuve en échec présumé ou en succès.

Rapporter en français, brièvement : résultat, fichiers clés, validations
exécutées, opérations Git ou distantes effectivement réalisées et limites
restantes. La réception indépendante après publication n'est décrite que selon
une source accessible et autoritative. `COMMIT_REVIEW_PROTOCOL.md` n'est pas
présent dans le dépôt et aucune copie accessible n'a été trouvée dans Drive;
ne pas en créer une en parallèle.
