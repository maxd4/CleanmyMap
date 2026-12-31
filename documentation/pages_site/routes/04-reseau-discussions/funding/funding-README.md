# Soutenir CleanMyMap

## Fiche canonique

- **Route** : `/sections/funding`
- **Fichier(s) source(s)** :
  - `apps/web/src/lib/sections-registry/config.ts`
  - `apps/web/src/app/(app)/sections/[sectionId]/page.tsx`
  - `apps/web/src/components/sections/rubriques/funding-section.tsx`
  - `apps/web/src/app/api/funding/checkout/route.ts` (désactivé, répond 410)
  - `apps/web/src/components/sections/rubriques/use-funding-public-summary.ts`
  - `apps/web/src/lib/funding/public-aggregate.ts`
  - `apps/web/src/app/api/funding/aggregate/route.ts`
  - `apps/web/src/app/api/funding/checkout-status/route.ts` (désactivé, répond 410)
  - `apps/web/src/app/api/stripe/webhook/route.ts` (événements et remboursements historiques uniquement)
- **Type fonctionnel** : section de réseau
- **Famille / bloc fonctionnel** : Réseau & Discussions (bloc)
- **Accès runtime** : `public-visible` ; la présentation du modèle économique est consultable sans compte. Les éventuels parcours partenaire ou de financement restent séparés et conservent leurs propres contrôles.
- **Objectif utilisateur principal** : Comprendre les deux familles de besoins soutenues, la stratégie de financement et la séparation entre contributions, transparence et indépendance de la modération.
- **Action principale attendue** : Consulter les besoins, les agrégats financiers historiques et les formes d'aide non financières.
- **Palette attendue** : surfaces neutres du design system, accents de famille
- **Scope réel** : présentation publique des deux catégories, des agrégats nets des opérations Stripe historiques encore suivies (horodatage technique `updatedAt` issu de `funding_public_aggregates.updated_at`, sans période comptable découpée ni date d'arrêté) et des formes d'aide non financières. Stripe Checkout et OnParticipe sont désactivés pour toute nouvelle collecte ; leurs montants ne sont pas fusionnés.
- **Terminée** : oui
- **Captures attendues** : desktop, mobile
- **État du backend Stripe** : Checkout et consultation de statut répondent `410 Gone`, le webhook signé traite uniquement les événements et remboursements historiques tardifs, et les tables/RPC/agrégats sont conservés. Les agrégats restent accessibles sans PII. Le statut et les limites des fournisseurs sont détaillés dans [la stratégie de financement](./funding-presentation-detaillee.md).

## Stratégie de financement — CURRENT et TARGET

- **CURRENT — portage par une personne physique** : CleanMyMap est actuellement porté par une personne physique. Aucune collecte financière en ligne n'est actuellement proposée sur le site. Stripe Checkout et la cagnotte OnParticipe sont désactivés ; aucune variable d'environnement ne réactive leur CTA.
- Les agrégats affichés ne portent que sur des opérations historiques Stripe encore suivies. Ils n'établissent ni trésorerie disponible, ni affectation des fonds, ni collecte OnParticipe. Les besoins affichés ne sont pas un appel au paiement.
- **Stripe — `HISTORICAL PROCESSING ONLY`** : les routes Checkout et statut répondent `410 Gone`. Le webhook signé conserve le traitement des événements historiques tardifs, dont les remboursements. Les tables/RPC et les agrégats historiques restent présents.
- **TARGET — HelloAsso via association partenaire** : aucune association porteuse n'est actuellement configurée. L'activation exige une association réelle et consentante, une campagne créée sous son compte, sa vérification par HelloAsso, un RIB au nom de l'association et un accord explicite d'affectation des fonds au projet CleanMyMap. L'association peut ajouter un administrateur de campagne CleanMyMap avec les droits adaptés. Les fonds restent versés à l'association. Aucun runtime HelloAsso ne doit être créé avant réunion des conditions et décision distincte.
- Les états conceptuels HelloAsso `not_available_no_associative_host` et `available_via_associative_host` restent documentaires tant qu'aucun consommateur runtime ne les exige. Une future intégration séparera le nom public de l'association, l'URL réelle de campagne et le statut d'activation ; aucune de ces valeurs n'est inventée ou configurée maintenant.
- Les formes d'aide proposées sont non financières : participer sur le terrain, proposer du matériel ou des compétences et coopérer avec une structure. Aucun virement ou parcours bancaire n'est proposé depuis cette page.
- PayPal et Leetchi ne sont pas retenus comme solutions canoniques actuelles.
- **Collecte Stripe** : inactive comme parcours proposé aux utilisateurs ; le backend `IMPLEMENTED / NOT EXPOSED` n'implique pas que la collecte soit active.

Le lien OnParticipe est direct et uniquement activé par la configuration facultative de son URL réelle. Aucun avantage ou traitement fiscal particulier n'est annoncé. Stripe n'est actuellement pas une voie de contribution proposée aux utilisateurs depuis cette page.

## Transparence financière

Les besoins sont séparés de la collecte et des dépenses. La page affiche le total net Stripe et sa ventilation uniquement si les deux agrégats EUR sont valides ; une lecture manquante, incomplète, incohérente ou hors précision sûre renvoie 503 et n'est jamais convertie en zéro. Un zéro explicitement enregistré reste valable. Les remboursements enregistrés sont déduits ; frais, dépenses et OnParticipe ne le sont pas. Ce total ne constitue ni le financement global ni le solde de trésorerie. Aucun objectif chiffré ni montant de dépense n'est inventé.

Les voies non financières utilisent les parcours existants : rejoindre une action, contact et onboarding partenaire. Aucun nouveau paiement, compte ou registre comptable n'est créé.

## États à documenter

- **loading** : les totaux affichent `Chargement…` pendant la lecture de l'agrégat public.
- **error** : les totaux Stripe indiquent leur indisponibilité et proposent une nouvelle tentative ; l'état du lien OnParticipe reste gouverné séparément par sa configuration.
- **availability** : Stripe Checkout et OnParticipe affichent un état désactivé ; les formes d'aide non financières restent disponibles.
- **historical payment state** : aucun retour `success` ou `cancelled` n'est interprété par l'interface. Les endpoints Checkout et statut répondent `410`; seuls les agrégats historiques restent lus.
- **access refused** : non applicable à cette présentation publique.
- **Architecture commune** : `SectionShell`/`PageHeader`, `CmmCard` et `CmmButton` ; famille Réseau & Discussions.
- **Variantes** : français/anglais, mobile/desktop, deux catégories `equipment` et `development`.
- **Règle** : le financement n'accorde aucun pouvoir de modération ; les totaux affichés sont explicitement des totaux nets Stripe confirmés moins les remboursements enregistrés. Ils ne sont pas le total global si des contributions OnParticipe existent et ne contiennent aucune PII.
- **Information juridique** : la page parle de contribution et de soutien volontaire. Les confirmations de paiement attestent uniquement du traitement technique de la transaction ; aucune qualification ou promesse fiscale n'est formulée.
- **Remboursement** : aucun paiement nouveau n'est initié sur le site. Le webhook conserve la mise à jour des remboursements historiques vérifiés, après signature et validation.

## Références legacy

- Aucun fichier legacy dédié.

## Notes d'audit

- Cette fiche est la source de vérité canonique pour le comportement actuel de la page.
- Les routes de nouvelle collecte et de vérification de session sont désactivées. Le webhook et la lecture d'agrégats existent uniquement pour le suivi des opérations historiques.

## Fichiers associés

- [Présentation détaillée](./funding-presentation-detaillee.md)
