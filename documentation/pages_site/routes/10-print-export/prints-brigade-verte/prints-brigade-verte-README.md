# Relevé imprimable Brigade Verte

```capture-plan
{"sessionProfile":"benevole","sessionRequirement":"authenticated","businessAuthorization":"authenticated owner plus two verified active Brigade Verte action proofs","businessRequirements":["authenticatedOwner","twoVerifiedActiveActions"],"views":[{"id":"verified-record","kind":"business-precondition","sessionProfile":"benevole","expectedAccess":"authorized role","dom":{"selector":"main","text":"Relevé Personnel de Participations"}}]}
```

**Statut documentaire :** CURRENT

## Fiche canonique

- **Route** : `/impressions/brigade-verte`
- **Compatibilité** : `/prints/brigade-verte` redirige en `308` vers cette route. La cible reste protégée par session Clerk, éligibilité et `noindex`.
- **Famille documentaire** : `10-print-export`
- **Famille visuelle** : impression
- **Accès runtime** : `protected` par le Proxy Clerk et la page serveur ;
  deux preuves vérifiées requises, `X-Robots-Tag: noindex, nofollow, noarchive`
- **Source principale** : `apps/web/src/app/(app)/impressions/brigade-verte/page.tsx`
- **Preuve** : lecture statique du runtime publié au SHA `d205aff9f34c99a10969ee64fff5e7fcff47e098`, 29 novembre 2026 ; rendu navigateur non exécuté.

## Utilité et accès

Produire un relevé personnel informatif A4 de deux opérations « Quartier Propre » vérifiées par CleanMyMap. Le Proxy exige une session Clerk et ajoute `X-Robots-Tag: noindex, nofollow, noarchive`; la page recalcule les preuves du compte courant côté serveur via `computeBrigadeVerteProgress(userId)`.

## Points d'entrée et vues

- CTA du panneau Brigade Verte dans [Progression & badges](../../03-cartographie-impact/gamification/gamification-README.md), lorsque les conditions sont réunies.
- URL directe avec vérification de session et d'éligibilité ; retour vers la progression.
- Une vue imprimable et des états de refus, sans onglet.

## Contenu et interactions

Sans session, le Proxy redirige vers l'authentification ; le garde de la page conserve un état de refus si la page lui parvient sans identité. Avec moins de deux preuves ou un calcul indisponible, elle affiche un justificatif indisponible. Si les conditions sont réunies, le relevé affiche deux opérations, la date d'édition, les lieux et références, la date de qualification et les démarches externes restantes. Le champ bénéficiaire facultatif est local, sans transmission URL. Le bouton d'impression utilise le navigateur.

Le relevé n'est ni un diplôme ni une attestation officielle de Brigade Verte Paris. Une invalidation bloque les nouvelles éditions ; une copie imprimée est historique. Contrat détaillé : [projection personnelle Brigade Verte](../../01-accueil-pilotage/parcours/parcours-brigade-verte-CURRENT.md). Capture avec deux preuves synthétiques et aucun nom réel.

## Maturité et captures

- Évaluation fonctionnelle chiffrée : non établie ; ne pas déduire une note des seules sources.
- Évaluation UI : non observée.
- Captures desktop et mobile via le runner documentaire Playwright : NOT_RUN. Voir les conventions du [registre](../../../README.md).
