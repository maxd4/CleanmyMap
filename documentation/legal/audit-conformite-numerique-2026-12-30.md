# Audit de conformité technique et juridique — CleanMyMap (13 axes)

- **Statut documentaire** : `AUDIT` (constat daté en lecture seule ; ne remplace pas les contrats `CURRENT` sous `documentation/legal/` ni un avis juridique d’avocat ou de DPO)
- **Date de l’audit** : `30/12/2026`
- **Modèle d’audit** : `Gemini 4 Helium avancé` (demande utilisateur — revue indépendante en lecture seule)
- **Périmètre examiné** : `apps/web/` (pages légales, footer, bandeau cookies, traceurs, stockages navigateur, formulaires, routes API, sécurité Next.js, UGC/uploads, médias `/public`, accessibilité statique), `apps/web/vercel.json`, `apps/web/next.config.ts` et documentation liée.
- **Périmètre non modifié** : aucun fichier source, schéma SQL, test ou contrat `CURRENT` n’a été modifié pendant l’audit.

> **Limites méthodologiques** : cet audit repose sur une lecture statique ciblée du dépôt courant. Il ne vaut ni validation juridique définitive, ni mesure des en-têtes HTTP réellement émis en production par Vercel, ni vérification exhaustive ligne à ligne des 286 routes API, ni calcul des ratios de contraste sur rendu navigateur réel (axe-core / DevTools requis), ni contrôle des paramètres de rétention distants chez Vercel, Clerk, Supabase, PostHog ou Sentry.

---

## Synthèse exécutive

| Axe | Référentiel | Verdict | Conforme | Écarts principaux | Prompt associé |
| --- | --- | --- | --- | --- | --- |
| 1. Identité, pages légales & parcours utilisateur | LCEN, RGPD, Code conso, Omnibus | **Partiel** | Footer desktop global, pages légales séparées, CGU sans clause abusive flagrante, 0 prix barré | Lien `/signaler-contenu-illicite` absent du menu mobile ; email direct absent de `/mentions-legales` ; téléphone Vercel absent ; `Upstash`, `OnParticipe` et API géo/cartes absents des textes ; contradiction UI (`OnParticipe`) / API (`POST /api/funding/checkout` Stripe) / CGU §6 ; mention DPO absente | `LEGAL-LCEN-RGPD-01` |
| 2. Cookies, traceurs & stockage local | CNIL, Next.js | **Partiel** | Zéro `<Script>`/`<iframe>` tiers ; blocage préalable PostHog & Vercel Analytics ; symétrie « Tout accepter » / « Tout refuser » ; révocation permanente ; conservation 6 mois | Cookie analytique potentiellement synchronisé à `1` pour un mineur bloqué côté serveur (`posthog-provider.tsx`) ; `flushQueuedPageviews` sans revérification de consentement avant envoi ; ARIA/hiérarchie titre du bandeau ; inventaire `/politique-cookies` incomplet et daté du 1 juin 2026 | `PRIVACY-COOKIES-CNIL-01` |
| 3. Collecte de données, formulaires & BDD | RGPD | **Partiel** | Zéro case pré-cochée sur 38 `<form>` ; opt-in newsletter `z.literal(true)` + garde d’âge ; minimisation globale ; job `action-retention` actif | Aucune désinscription (`unsubscribe`) newsletter ; liens `/politique-confidentialite` manquants sous 5 formulaires ; champ `usefulSkills` obligatoire (Spogomi) ; suppression de compte non automatisée (`assertDestructiveExecutionDisabled()`) ; aucune purge cron pour comptes inactifs (3 ans), logs IP (1 an), `contact_requests`, newsletter désinscrite et propositions bénévoles (24 mois annoncés) | `PRIVACY-FORMS-NEWSLETTER-01`, `PRIVACY-RETENTION-CRON-01` |
| 4. Sécurité applicative & Next.js | CNIL (art. 32/33), OWASP | **Partiel** | 17 `NEXT_PUBLIC_*` légitimes ; 0 secret hardcodé ; 0 Server Action ; auth déléguée Clerk ; 0 `eval`/`new Function` ; 3 `dangerouslySetInnerHTML` sûrs ; cookie session `team-access` exemplaire ; `X-Frame-Options`, `nosniff`, `Referrer-Policy`, `COOP`, `CORP`, `poweredByHeader: false` | `Strict-Transport-Security` (HSTS) absent de `next.config.ts` ; CSP en `Report-Only` uniquement ; `productionBrowserSourceMaps: true` ; flag `secure` manquant sur 2 cookies non-session (`age-band`, `display-name-mode`) ; `esc()` local sans `'` dans `export-form-pdf.ts` | `SEC-HEADERS-COOKIES-XSS-01` |
| 5. UGC & modération | LCEN, DSA art. 16 | **Partiel** | Formulaire `/signaler-contenu-illicite` complet ; validation upload exemplaire sur `media-storage-verification.ts` (magic bytes + `sharp`, sans SVG) ; blocage vidéo/SVG sur pièces jointes chat | Aucun lien contextuel « Signaler ce contenu » sur chaque UGC public ni pré-remplissage par query params ; `profile-avatar-storage.ts` accepte `svg` sans contrôle magic bytes ; logs LCEN 1 an (IP/timestamp) non stockés côté app ; licences des images externes (`learn-ressources-client.data.ts`) et des 15 fallbacks `/public/images/action-fallbacks/` non documentées | `DSA-UGC-REPORT-UPLOAD-01`, `ASSETS-COPYRIGHT-AUDIT-01` |
| 6. Accessibilité numérique | RGAA, Directive 2025 (EAA) | **Partiel (exempté EAA en l’état)** | `lang`, skip-link, `<main>`, `<footer>`, `<nav>`, 0 `<div onClick>` nu, 0 `<img>`/`<Image>` React sans `alt`, `prefers-reduced-motion` dans 7 feuilles CSS, `aria-live` (71 fichiers) / `role="alert"` (172 fichiers) | 2 `<img>` PDF sans `alt` dont un appel QR externe non déclaré (`api.qrserver.com`) avec mauvais domaine `cleanmymap.com` ; `global-search.tsx` `outline-none` sans focus parent ; erreur sans `role="alert"` dans `legal-content-report-form.tsx` ; pas de page `/accessibilite` (non obligatoire sous les seuils micro-entreprise) | `RGAA-PDF-QR-FOCUS-ALERT-01` |
| 7. Protection des mineurs (seuil 15 ans) | RGPD art. 8, LIL art. 45 | **Solide (1 arbitrage)** | Garde client/serveur actif sur `age-band`, analytics, newsletter, visibilité participant, classement public et légendes territoriales | `POST /api/gamification/referrals` ne vérifie pas l’éligibilité d’âge avant génération de lien de parrainage (à qualifier : traitement facultatif incitatif ou fonctionnalité de compte) | `PRIVACY-REFERRAL-MINOR-EMAIL-01` |
| 8. Mobile, GPS arrière-plan & Stores | Apple App Store / Google Play | **Partiel** | Permissions FR explicites (`expo-location`, `expo-image-picker`), confidentialité + demande de suppression présentes dans `account.tsx` | `ios.privacyManifests` absent d’`apps/mobile/app.json` ; liens CGU et signalement DSA absents de `account.tsx` ; suppression de compte non immédiate (exigence store 5.1.1(v) / Data Safety) | `MOBILE-STORES-LEGAL-01` |
| 9. IA & allégations environnementales | EU AI Act art. 50, Green Claims / L121-2 | **Conforme sur échantillon** | `0` allégation de greenwashing détectée (`neutre en carbone`, `100 % écologique`, `officiellement certifié`) hors négations explicites | Continuer à vérifier sur chaque nouvelle surface IA (`Mon empreinte IA`, assistants) la mention explicite « estimation non certifiée » et la nature automatisée | — |
| 10. Emails, webhooks & anti-abus | RFC 8058, OWASP | **Solide (1 écart anticipé)** | Webhook Stripe vérifié (`constructEvent`) ; `escapeHtml` présent dans les mailers métier ; `/api/send` et `/api/email/test` restreints admin | Aucun en-tête `List-Unsubscribe` / `List-Unsubscribe-Post` (requis dès envoi effectif de campagnes newsletter de masse) | `PRIVACY-REFERRAL-MINOR-EMAIL-01` |
| 11. Base de données Supabase (RLS / SQL) | RGPD art. 32, Postgres | **Conforme sur Git** | `user_roles` durci (`user_roles_service_only`, `revoke all` de `anon`/`authenticated`) ; 27 fonctions `SECURITY DEFINER` récentes avec `SET search_path` ; `0` politique d’écriture `USING (true)` non `service_role` sur les 25 dernières migrations | Convergence distante en production non attestée par lecture Git seule | — |
| 12. Open Source & attributions cartographiques | `AGPL-3.0-only`, `ODbL` | **Conforme (vigilance vendor)** | `LICENSE` présent à la racine, lien GitHub dans le footer, `CARTO_ATTRIBUTION` (`OpenStreetMap contributors` + `CARTO`) présent sur 23 fichiers carte | Vérifier les licences/notices des 5 paquets sous `apps/mobile/vendor/` (`braces`, `deepmerge`, `image-size`, `node-forge`, `stream-json`) | — |

---

## Axe 1 — Identité, pages légales & parcours utilisateur (LCEN, RGPD, Code de la consommation, Omnibus)

### Déjà conforme

- **Montage global du pied de page** : `HomeFooter` (`apps/web/src/components/accueil/accueil-footer.tsx`) est monté globalement via `RootLayoutProviders` (`apps/web/src/components/layout/root-layout-providers.tsx`, hors `/preview/actions/new`). En desktop, il expose : `Mentions légales`, `CGU`, `Confidentialité`, `Politique cookies`, `Notification de contenu illicite` et `Gérer mes cookies`.
- **Mentions légales** (`apps/web/src/app/mentions-legales/page.tsx`) : page dédiée indiquant l’éditeur personne physique et le directeur de la publication (`Maxence Deroome`), le régime non professionnel invoqué (LCEN art. 1-1 II, données transmises à l’hébergeur Vercel), l’adresse de Vercel Inc. (`440 N Barranca Avenue #4133, Covina, CA 91723, United States`) et la distinction entre hébergeur et prestataires techniques.
- **Politique de confidentialité** (`apps/web/src/app/politique-confidentialite/page.tsx` et `page.sections.tsx`) : page dédiée couvrant données traitées, tableau des finalités et bases légales, sous-traitants principaux (`Clerk`, `Supabase`, `Vercel`, `Resend`, `PostHog`, `Sentry`, `Stripe`), transferts hors EEE, durées/critères de conservation, droits RGPD, formulaire `RgpdRequestForm`, lien CNIL et traitement prudent des mineurs `< 15 ans`.
- **CGU** (`apps/web/src/app/conditions-generales-utilisation/page.tsx`) : aucune clause abusive flagrante identifiée ; §5 limite la licence sur les contributions utilisateur au fonctionnement du service (non exclusive, sans transfert de propriété) et §9 réserve expressément les droits impératifs.
- **Directive Omnibus (prix barrés)** : `0` occurrence de prix barré (`line-through`, `compareAtPrice`, `originalPrice`, `discountPrice`, `promoPrice`) dans `apps/web/src` et `apps/mobile`.
- **Code de la consommation (e-commerce / abonnements)** : aucun abonnement payant, vente ni contrepartie ; aucun bouton Checkout Stripe actif dans `funding-section.tsx` (donc pas de déclenchement légal actuel de la rétractation 14 jours, résiliation 3 clics, médiateur ou mention « Commander et payer »).

### Problèmes et écarts constatés

1. **Lien légal manquant en mobile** (`apps/web/src/components/accueil/accueil-footer.tsx`, panneau `<details className="cmm-footer-information">`) : le menu mobile `Informations` omet le lien `/signaler-contenu-illicite` (`Notification de contenu illicite`), pourtant présent dans la barre desktop.
2. **Email de contact direct absent de `/mentions-legales`** (`apps/web/src/app/mentions-legales/page.tsx`) : contrairement à `/politique-confidentialite` et `/conditions-generales-utilisation`, la section « Édition et publication » n’expose pas `resolvePublicContactEmail()` en lien `mailto:`.
3. **Numéro de téléphone général de l’hébergeur absent** (`apps/web/src/app/mentions-legales/page.tsx`) : Vercel Inc. est listé avec son adresse mais sans téléphone (la page explique ne pas reprendre le numéro DMCA dédié). Risque résiduel LCEN à vérifier auprès des mentions officielles de Vercel.
4. **Prestataires techniques et sous-traitants incomplets** (`mentions-legales/page.tsx`, `politique-confidentialite/page.tsx` §6) : ne figurent ni **`Upstash`** (Redis / limitation de débit via `@upstash/redis` et `@upstash/ratelimit`), ni **`OnParticipe`** (cagnotte active sur `/sections/funding`), ni les services externes appelés depuis le navigateur (`apps/web/src/lib/security/csp.ts` : `OpenStreetMap`/`tile.openstreetmap.fr`, `CARTO`/`basemaps.cartocdn.com`, `Nominatim`, `Photon`, `routing.openstreetmap.de`, `geo.api.gouv.fr`, `Open-Meteo`, `challenges.cloudflare.com`).
5. **Mention DPO / référent RGPD ambiguë** (`politique-confidentialite/page.tsx`) : le responsable du traitement et l’email de contact sont indiqués, mais il n’est pas précisé explicitement qu’aucun DPO n’est désigné à ce jour.
6. **Contradiction UI / API / CGU sur les contributions financières** :
   - `apps/web/src/components/sections/rubriques/funding-section-cards.tsx` et `funding-section.tsx` redirigent uniquement vers **OnParticipe** en indiquant « CleanMyMap ne traite pas le paiement » ;
   - `apps/web/src/app/api/funding/checkout/route.ts` expose toujours **`POST /api/funding/checkout`** (création de sessions Stripe Checkout) ;
   - `apps/web/src/app/conditions-generales-utilisation/page.tsx` §6 ne décrit que **Stripe** et jamais **OnParticipe**.
7. **Absence de désinscription newsletter** (`politique-confidentialite/page.tsx` §8) : déjà reconnue textuellement, aucune page ni route publique de désinscription n’existe (cf. Axe 3).
8. **Point d’arbitrage avocat — statut non professionnel** : recevoir des soutiens financiers structurés (`Stripe` / `OnParticipe`) peut fragiliser l’invocation du régime d’anonymat non professionnel LCEN art. 1-1 II. Si l’activité était requalifiée en professionnelle, raison sociale, forme juridique, capital, SIRET/RCS, adresse, email et téléphone deviendraient obligatoires.

---

## Axe 2 — Cookies, traceurs & stockage local (CNIL & Next.js)

### Déjà conforme

- **Zéro script ou embed tiers non essentiel chargé sans consentement** : `0` balise `next/script`, `0` `<iframe>` (ni Google Analytics, Meta Pixel, Hotjar, Crisp, YouTube, Vimeo ni Google Maps). Les seuls `<script>` internes sont `json-ld-wrapper.tsx`, `capture-mode-initializer.tsx`, `display-mode-initializer.tsx` et des templates HTML d’export PDF.
- **Blocage préalable réel** :
  - `apps/web/src/components/ui/conditional-analytics.tsx` ne monte `ProjectPageviewTracker`, `@vercel/analytics/next` et `@vercel/speed-insights/next` que si `hasConsent && optionalAnalyticsAllowed`.
  - `apps/web/src/lib/posthog/client.ts` vérifie `hasAnalyticsConsent()` avant **et** après le chargement dynamique du chunk, initialise avec `opt_out_capturing_by_default: true`, `opt_out_persistence_by_default: true`, `autocapture: false`, `disable_session_recording: true`, `respect_dnt: true`, et appelle `stopSessionRecording()`, `reset(true)` puis `opt_out_capturing()` au retrait.
- **Symétrie du bandeau cookies** (`apps/web/src/components/ui/cookie-consent-banner.tsx`) : « Tout accepter » et « Tout refuser » partagent exactement la même classe `COOKIE_CONSENT_ACTION_CLASS_NAME` (même niveau, taille, contraste, bordure et visibilité). Prise en compte de la tranche d’âge (`under_15`, `15_or_over`, `unknown`) bloquante par prudence par défaut.
- **Révocation permanente** (`apps/web/src/components/accueil/cookie-preferences-button.tsx`) : bouton « Gérer mes cookies » présent en permanence dans le footer desktop et le menu mobile `Informations`.
- **Traçabilité et durée CNIL (6 mois)** (`apps/web/src/lib/storage/ui-state-storage.ts`, `apps/web/src/lib/analytics-consent.ts`) : stockage `{ choice, timestamp: Date.now(), analytics, ageBand }` avec `COOKIE_CONSENT_MAX_AGE_MS = 180 j` (~6 mois), suppression automatique si expiré/invalide (`removeWhenReadIsNull: true`), cookies synchronisés avec le même `Max-Age`, `SameSite=Lax` et `Secure` en HTTPS.
- **Absence d’identifiant publicitaire** : aucun identifiant publicitaire détecté dans `localStorage` ou `sessionStorage`.

### Problèmes et écarts constatés

1. **Synchronisation cookie analytique / blocage mineur serveur** (`apps/web/src/components/posthog-provider.tsx`, L81–L95) : appelle `syncAnalyticsConsentCookie(consentDecision)` avec le seul booléen local au lieu de `optionalAnalyticsAllowed` (et de `serverEligibility.ageBand` lorsque l’utilisateur connecté est chargé). Si le local indique `15_or_over` mais le serveur indique `under_15`, le cookie `cleanmymap_analytics_consent=1` peut être écrit malgré le blocage effectif de PostHog.
2. **Envoi différé `funnel_events` après retrait de consentement** (`apps/web/src/lib/analytics/funnel-client.ts`, L207–L225) : `flushQueuedPageviews` ne revérifie pas `hasAnalyticsConsent()` avant de transmettre la file `sessionStorage` (`sendBeacon` / `fetch`) à l’expiration du délai de `10 s` ou lors de `pagehide`.
3. **Sémantique ARIA et hiérarchie de titres du bandeau** (`apps/web/src/components/ui/cookie-consent-banner.tsx`, L70–L83) : conteneur `[data-cmm-cookie-consent-banner]` dépourvu de `role="region"` (ou `role="dialog"`) et `aria-labelledby`, et titre en `<h3>` sans `<h2>` parent direct.
4. **Politique cookies incomplète et datée** (`apps/web/src/app/politique-cookies/page.tsx`) : date figée au `1 juin 2026` ; omet plusieurs stockages réellement utilisés dans le code : `cleanmymap.theme`, `cmm.weather.selected-location` (`weather-location-storage.ts`), `cmm_dashboard_days`, `cleanmymap.guide.checklist`, brouillons de déclaration/signalement (`draft-storage.ts` pouvant contenir `actorName`, `associationName`, `organizerName`, `latitude` ; `quick-signalement-form.tsx`), historique local d’exports PDF, progression locale de quiz SRS, `cleanmymap.funnel.session_id` / `cleanmymap.funnel.pageview_queue` (soumis au consentement) et handoffs temporaires (`route-action-handoff.ts`, `personal-ai-post-estimate-actions.tsx`).

---

## Axe 3 — Collecte de données, formulaires & base de données (RGPD)

### Déjà conforme

- **Opt-in actif** : `0` case pré-cochée (`defaultChecked={true}` ou `checked={true}`) détectée sur les 38 fichiers contenant `<form>`.
- **Validation stricte de l’inscription newsletter** (`apps/web/src/app/api/newsletter/subscribe/route.ts`) : `gdprConsent: z.literal(true)`, validation email Zod, rate limiting, protection BotID, contrôle serveur de tranche d’âge (`isOptionalConsentTreatmentAllowedForUser`), réponse neutre anti-énumération.
- **Minimisation sur les parcours sensibles** : pas de date de naissance exacte ni de pièce d’identité demandée pour les mineurs ou les signalements de contenu illicite ; exception d’identité prévue pour la directive 2011/93/UE.
- **Mentions présentes sur les formulaires principaux** : `contact/page.tsx`, `rgpd-request-form.tsx`, `account-settings-editor.view.tsx` et `signaler-contenu-illicite/page.tsx` renvoient vers `/politique-confidentialite`.
- **Purge quotidienne partielle déjà en place** (`apps/web/vercel.json`, `20 3 * * *` -> `/api/cron/maintenance` -> `apps/web/src/lib/periodic/action-retention-job.ts`) : purge des actions inactives, demandes d’accessibilité privées expirées et registre de présence privé expiré (avec dry-run préalable).

### Problèmes et écarts constatés

1. **Absence de désinscription newsletter (RGPD art. 7.3)** : `POST /api/newsletter/subscribe` existe, mais aucune route API (`unsubscribe`) ni interface publique de retrait n’est disponible.
2. **Mentions RGPD / liens `/politique-confidentialite` manquants sous des formulaires** :
   - `apps/web/src/components/spogomi/spogomi-volunteer-help-proposal-form.tsx` (L120) : affiche une durée de 24 mois et un lien `/contact`, mais **aucun** lien direct vers `/politique-confidentialite`.
   - `apps/web/src/components/partners/partner-onboarding-form.tsx`, `apps/web/src/components/sections/rubriques/promotion-request-form.tsx`, `apps/web/src/components/pilotage/organization-team-panel.tsx` (invitations email) et `apps/web/src/components/pilotage/enterprise-organization-workspace.tsx` (collecte email) : aucune mention RGPD / lien `/politique-confidentialite`.
3. **Minimisation à vérifier sur Spogomi** (`spogomi-volunteer-help-proposal-form.tsx`) : `usefulSkills` (« Compétences utiles ») est obligatoire (`required`) en plus de `motivation` (`required`) ; à évaluer en champ facultatif.
4. **Droit à l’oubli / suppression de compte non automatisé** :
   - Un socle d’orchestration existe en local non suivi (`apps/web/src/lib/account-erasure/server.ts` + migration locale `account_erasure_orchestration`), mais `assertDestructiveExecutionDisabled()` bloque encore toute exécution destructive (« disabled until all domain handlers are received »).
   - `apps/web/src/app/api/mobile/account/deletion-request/route.ts` enregistre la demande dans `contact_requests` et `account_erasure_requests` puis renvoie explicitement `deletionProcessed: false`. Aucune suppression/anonymisation automatique en cascade (Supabase + Clerk) n’est encore active.
5. **Trous de purge automatique (cron)** (`apps/web/src/lib/periodic/maintenance-job-registry.ts`) : aucun job planifié ne purge :
   - les **comptes inactifs** (ex. après 3 ans) ;
   - les **logs techniques / IP** (ex. après 1 an) ;
   - **`contact_requests`** (mentionné à 120 jours via script manuel sous `scripts/cleanup/` non planifié dans `vercel.json`) ;
   - les **propositions bénévoles Spogomi** (alors que le formulaire annonce **24 mois maximum après décision**) ;
   - les abonnements **`newsletter_subscriptions`** désinscrits.

---

## Axe 4 — Sécurité applicative & Next.js

### Déjà conforme

- **Variables d’environnement** : les 17 variables `NEXT_PUBLIC_*` détectées dans `apps/web/src` sont toutes légitimement publiques (`NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_POSTHOG_*`, `NEXT_PUBLIC_SENTRY_*`, `NEXT_PUBLIC_CARTO_BASEMAP_KEY`, `NEXT_PUBLIC_CONTACT_EMAIL`, etc.). Zéro secret privé préfixé `NEXT_PUBLIC_`.
- **Secrets hardcodés** : `0` occurrence des motifs analysés (`sk_live/test`, `ghp/gho/github_pat`, `re_`, JWT service role, bloc `PRIVATE KEY`) dans `apps/web/src`.
- **Server Actions** : `0` fichier `"use server"`.
- **Contrôle d’accès (sur échantillon)** : les routes sensibles repérées par le scan heuristique initial emploient toutes des gardes dédiés (`resolveRideAuth`, `auth()`, `getCurrentUserIdentity` + `isImuOwnerIdentity` sur `/api/admin/promotion-requests`).
- **XSS / injections** : `0` `eval(` / `new Function`. Les 3 `dangerouslySetInnerHTML` sont sûrs (`json-ld-wrapper.tsx` échappe `<`, `>`, `&`, `\u2028`, `\u2029` ; `capture-mode-initializer.tsx` et `display-mode-initializer.tsx` sont des scripts statiques). `generate-pdf-html.ts` applique `escapeHtml` et ses sanitizers (`sanitizeExecutiveNarrative`, `sanitizeReportForPdfHtml`).
- **En-têtes HTTP présents** (`apps/web/next.config.ts`) : `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(), microphone=(), geolocation=(self)`, `X-DNS-Prefetch-Control: off`, `X-Download-Options: noopen`, `X-Permitted-Cross-Domain-Policies: none`, `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Resource-Policy: same-origin`, `poweredByHeader: false`.
- **Mots de passe & session** : authentification et mots de passe délégués à **Clerk** (aucun hachage ni mot de passe stocké localement). Le cookie de session `SPOGOMI_TEAM_SESSION_COOKIE` (`apps/web/src/app/api/spogomi/team-access/route.ts`) définit `httpOnly: true`, `sameSite: "lax"`, `secure: process.env.NODE_ENV === "production"` et `Referrer-Policy: no-referrer`.

### Problèmes et écarts constatés

1. **En-tête `Strict-Transport-Security` (HSTS) absent** de `apps/web/next.config.ts` (défense en profondeur absente hors défaut éventuel de Vercel).
2. **CSP uniquement en `Report-Only`** (`apps/web/next.config.ts`, `apps/web/src/lib/security/csp.ts`) : `Content-Security-Policy-Report-Only` ne bloque aucune injection de script et contient `'unsafe-inline'` sur `script-src`/`style-src`. *(La bascule en mode bloquant exige un lot dédié après analyse des rapports CSP.)*
3. **Source maps navigateur activées en production** (`apps/web/next.config.ts`, L28 : `productionBrowserSourceMaps: true`) : risque d’exposition publique du code source client si les `.map` ne sont pas retirées/protégées après upload Sentry.
4. **Flag `secure` manquant sur 2 cookies serveur non-session** : `apps/web/src/app/api/account/age-band/route.ts` (L36, `AGE_BAND_COOKIE_NAME`) et `apps/web/src/app/api/users/profile/display-name-mode/route.ts` (L64, `DISPLAY_NAME_MODE_COOKIE`) omettent `secure: process.env.NODE_ENV === "production"` (`httpOnly: false` reste intentionnel car lus par le client).
5. **Échappement HTML dupliqué et incomplet** (`apps/web/src/lib/actions/exports/export-form-pdf.ts`) : helper local `esc()` qui n’échappe pas l’apostrophe `'` avant `win.document.write(html)` (remplacer par `escapeHtml` de `@/lib/security/html-escape`).
6. **Limite de revue exhaustive API** : sur `286` routes API, `59` n’avaient pas de mot-clé regex d’auth évident (endpoints publics légitimes ou helpers centralisés) et `58` mutations n’affichaient pas directement `z.`/`safeParse` dans `route.ts` (validation souvent déléguée) ; une revue ligne à ligne des 58 mutations reste à programmer si souhaité.

---

## Axe 5 — Contenus générés par les utilisateurs (UGC) & modération (LCEN / DSA)

### Déjà conforme

- **Dispositif de notification circonstanciée** (`apps/web/src/app/signaler-contenu-illicite/page.tsx`, `apps/web/src/components/sections/rubriques/legal-content-report-form.tsx`) : accessible sans compte, exige URL exacte, motif détaillé et bonne foi, intègre l’exception directive 2011/93/UE et retourne un identifiant de suivi.
- **Validation des uploads média d’actions/signalements** (`apps/web/src/lib/actions/media/media-storage-verification.ts`) : taille max 5 Mio, 100 MP max, allowlist stricte `image/jpeg`, `image/png`, `image/webp` (pas de SVG), contrôle magic bytes en-tête et fin de fichier, décodage réel et redimensionnement via `sharp`.
- **Pièces jointes chat** (`apps/web/src/lib/chat/chat-attachments.ts`) : vidéos et SVG exclus, taille max 8 Mio, URLs signées limitées à 1 h, contrôle d’ownership sur le préfixe de chemin (`isChatAttachmentPathOwnedByUser`).
- **Polices locales** : `0` fichier `.woff`/`.woff2`/`.ttf`/`.otf` dans `apps/web/public/`.

### Problèmes et écarts constatés

1. **Absence de signalement contextuel par contenu public (DSA art. 16)** : `/signaler-contenu-illicite` n’est lié que dans le footer desktop (absent du menu mobile) et les pages légales. Aucun bouton/lien « Signaler ce contenu » n’est affiché sur les popups/détails d’actions, pages Spogomi publiques, événements ou fiches partenaires. De plus, `LegalContentReportForm` ne lit pas de query params (`contentUrl`, `contentType`, `contentId`) pour pré-remplir le formulaire.
2. **SVG autorisé sans magic bytes dans les avatars** (`apps/web/src/lib/supabase/profile-avatar-storage.ts`, L68–L70 et L84) : `resolveAvatarExtension` accepte `svg` et `loadTrustedClerkAvatar` ne vérifie que `contentType?.startsWith("image/")` avant upload vers le bucket public `avatars` (risque XSS stocké si un SVG est servi directement).
3. **Logs techniques d’identification 1 an absents côté applicatif (LCEN art. 6 II / décret 2011-219)** : les seules lectures d’IP du code sont `rate-limit/utils.ts` (éphémère) et `qa-preview-policy.ts` (loopback). La conservation dépend des journaux de `Vercel`, `Clerk` et `Supabase`, dont la rétention n’est pas configurée dans le dépôt (à arbitrer entre obligation LCEN et minimisation RGPD).
4. **Provenance et licences des médias non documentées (droit d’auteur)** :
   - `apps/web/public/` contient `51` fichiers (`17` `.webp`, `4` `.png`, `7` `.svg`, `9` `.pdf`, `4` `.html`, `3` `.css`, `2` `.json`, `2` `.txt`, `1` `.md`, `2` sans extension). Aucune source/licence documentée n’a été trouvée pour les **15 visuels** de `apps/web/public/images/action-fallbacks/*.webp`.
   - `apps/web/src/app/learn/ressources/learn-ressources-client.data.ts` charge des images externes depuis des domaines potentiellement protégés (`www.artchive.com`, `www.veronikarichterova.com`, `media.wired.com`, `images.squarespace-cdn.com`, `ocean.si.edu`, `i0.wp.com`, également listés dans `apps/web/src/lib/security/csp.ts`).

---

## Axe 6 — Accessibilité numérique (RGAA / Directive Européenne 2025)

### Déjà conforme

- **Structure et landmarks** : `lang={DEFAULT_LOCALE}`, lien d’évitement « Aller au contenu principal », `<main id="main-content" tabIndex={-1}>` (`root-layout-providers.tsx`), `<footer>` et `<nav aria-label="...">` (`accueil-footer.tsx`).
- **Composants interactifs** : `0` `<div onClick>` ou `<span onClick>` sans `role`/`tabIndex`/gestion clavier détecté.
- **Images React** : `0` `<img>` ou `<Image>` sans attribut `alt` dans les composants React de `apps/web/src`.
- **Préférence de mouvement réduit** : `prefers-reduced-motion` est géré dans **7 feuilles CSS** (`disclosure.css`, `display-modes.css`, `methodologie.css`, `motion.css`, `overlays.css`, `states-feedback.css`, `surfaces.css`).
- **Annonces ARIA** : `71` fichiers utilisent `aria-live` et `172` fichiers utilisent `role="alert"`.
- **Focus géré sur la plupart des champs** : ex. `actions-map-filter-controls.tsx` compense bien `outline-none` par `focus-within:border-sky-400 focus-within:ring-4` ; `planetary-radar-chart.tsx` utilise `focus-visible:[&>path]:stroke-*`.

### Problèmes et écarts constatés

1. **Images PDF sans `alt` + fuite QR externe + domaine erroné** :
   - `apps/web/src/lib/pdf-export/generate-pdf-html.chapters.ts` (L154) : `<img src="${p.url}" ... />` sans attribut `alt`.
   - `apps/web/src/lib/pdf-export/generate-pdf-html.cover.ts` (L32) : `<img>` sans `alt` **et** appel tiers non déclaré vers `https://api.qrserver.com/v1/create-qr-code/` (transmet `selectedOrg` et l’IP à un tiers hors `csp.ts` `img-src`) avec le domaine erroné `https://cleanmymap.com/reports`.
2. **Focus clavier supprimé sans alternative** (`apps/web/src/components/navigation/global-search.tsx`, L141) : `outline-none` sur l’`<input>` sans classe `focus-visible` ni `focus-within` sur le conteneur parent.
3. **Erreur de formulaire non annoncée** (`apps/web/src/components/sections/rubriques/legal-content-report-form.tsx`, L157) : `<p className="text-sm font-medium text-rose-700">{error}</p>` sans `role="alert"` (et confirmation L64 sans `role="status"`).
4. **Bandeau cookies** (rappel Axe 2) : `role="region"`, `aria-labelledby` et niveau de titre `<h2>` manquants (`cookie-consent-banner.tsx`).
5. **Contraste visuel non vérifié** : les ratios de contraste WCAG/RGAA des pages rendues ne sont pas mesurés par cet audit statique ; une vérification navigateur (axe-core / DevTools) reste nécessaire.
6. **Déclaration d’accessibilité (`/accessibilite`) absente** : non obligatoire légalement tant que CleanMyMap demeure un projet étudiant non professionnel (sous les seuils micro-entreprise `< 10` salariés et `< 2 M€` de CA) ; recommandée à titre volontaire avant toute bascule commerciale.

---

## Axe 7 — Protection des mineurs & consentement parental (RGPD art. 8 / LIL art. 45)

### Déjà conforme

- Contrôle client et serveur actif (`isOptionalConsentTreatmentAllowed` / `minor-consent-server.ts`) sur : `api/account/age-band`, `api/actions/[actionId]/participant-visibility`, `api/analytics/funnel`, `api/newsletter/subscribe`, `api/users/profile/leaderboard-opt-in`, `api/users/profile/territorial-legend-consent`, `onboarding`, `reglages`, `cookie-consent-banner` et `posthog-provider`.

### Écart / point à arbitrer

1. **Parrainage** (`apps/web/src/app/api/gamification/referrals/route.ts`, `POST`) : génère un lien d’invitation sans appel à `isOptionalConsentTreatmentAllowedForUser`. À qualifier juridiquement et, si traité comme dispositif facultatif incitatif, bloquer pour `under_15`/`unknown` sans consentement parental vérifié.

---

## Axe 8 — Application mobile, géolocalisation arrière-plan & Stores (Apple / Google Play)

### Déjà conforme

- **Rationales de permissions en français** (`apps/mobile/app.json`) : `expo-image-picker` (`photosPermission`, `microphonePermission: false`) et `expo-location` (`locationWhenInUsePermission`, `locationAlwaysAndWhenInUsePermission`, arrière-plan explicitement documenté).
- **Confidentialité & demande de suppression in-app** (`apps/mobile/features/account/account.tsx`, `mobile-account-service.ts`) : la section « À propos et informations légales » relie la politique de confidentialité et expose le parcours de demande de suppression.

### Problèmes et écarts constatés

1. **`ios.privacyManifests` absent** (`apps/mobile/app.json`) : aucun manifeste de confidentialité Apple (`NSPrivacyTracking`, `NSPrivacyAccessedAPITypes`, `NSPrivacyCollectedDataTypes`) déclaré dans la configuration Expo.
2. **Liens légaux incomplets dans l’app mobile** (`apps/mobile/features/account/account.tsx`) : la section légale n’affiche pas de lien vers les **CGU** (`/conditions-generales-utilisation`) ni vers le **signalement de contenu illicite** (`/signaler-contenu-illicite`).
3. **Suppression effective exigée par les Stores** (rappel Axe 3) : Apple App Store Guideline 5.1.1(v) et Google Play Data Safety imposent une suppression effective (pas seulement l’envoi d’une demande manuelle avec `deletionProcessed: false`).

---

## Axe 9 — IA, transparence algorithmique & allégations environnementales (EU AI Act art. 50 / Green Claims)

### Déjà conforme

- `0` occurrence non niée d’allégations de greenwashing (`neutre en carbone`, `neutralité carbone`, `100 % écologique`, `zéro déchet garanti`, `zéro impact`, `compense votre empreinte`, `officiellement certifié`) dans `apps/web/src` (hors quiz/seed/fixtures/négations).

### Vigilance continue

- Maintenir sur toutes les surfaces IA (`Mon empreinte IA`, `recycling-question-assistant`, `/api/chat`) une mention visible précisant la nature estimative/non certifiée et l’usage éventuel de traitements automatisés.

---

## Axe 10 — Emails transactionnels, webhooks & anti-abus

### Déjà conforme

- **Signature webhook Stripe** (`apps/web/src/app/api/stripe/webhook/route.ts`) : vérification via `constructEvent`.
- **Échappement HTML des emails** : `creator-inbox-email.ts`, `legal-content-report-service.ts` et `partners/onboarding-requests/route.ts` utilisent `escapeHtml`.
- **Routes d’envoi admin** : `apps/web/src/app/api/send/route.ts` et `apps/web/src/app/api/email/test/route.ts` sont gardées par `requireAdminAccess()` (le jeton local de test n’est actif qu’en `development`/`test`).

### Écart anticipé

1. **En-têtes `List-Unsubscribe` / `List-Unsubscribe-Post` (RFC 8058) absents** : obligatoires pour les envois newsletter en masse (et exigés par Gmail/Yahoo) dès que le site enverra des campagnes périodiques.

---

## Axe 11 — Base de données Supabase (RLS & `SECURITY DEFINER`)

### Déjà conforme (sur les migrations Git)

- La politique historique `system_can_manage_roles` (`20260529000000_add_user_roles.sql`) a bien été supprimée et remplacée par `user_roles_service_only` + `revoke all on table public.user_roles from anon, authenticated` dans `20260603000001_harden_user_roles_rls.sql`.
- Les `27` fonctions `SECURITY DEFINER` de `20261225000001_business_conflicts_http_409.sql` positionnent toutes `SET search_path TO 'pg_catalog', 'public'`.
- `0` politique d’écriture `USING (true)` / `WITH CHECK (true)` non restreinte à `service_role` détectée dans les `25` dernières migrations.

### Limite

- La convergence effective des migrations et politiques RLS sur la base distante de production n’est pas attestée par la seule lecture du dépôt Git.

---

## Axe 12 — Open Source (`AGPL-3.0-only`) & attributions cartographiques (`ODbL`)

### Déjà conforme

- Fichier `LICENSE` présent à la racine du dépôt et lien GitHub affiché dans le footer global (obligation de mise à disposition des sources modifiées `AGPL-3.0-only`).
- `CARTO_ATTRIBUTION` (`apps/web/src/components/maps/basemaps.ts`) crédite `OpenStreetMap contributors` (lien `openstreetmap.org/copyright`) et `CARTO` (`carto.com/attributions`), utilisé sur `23` fichiers cartographiques.

### Vigilance

- Documenter/vérifier les licences et notices d’attribution des 5 paquets vendored sous `apps/mobile/vendor/` (`braces`, `deepmerge`, `image-size`, `node-forge`, `stream-json`).

---

## Axe 13 — Portée linguistique et territoires francophones (Loi Toubon, Loi 25, nLPD, UE et international)

### État documenté

- Les pages légales restent publiées en français. Elles précisent désormais que la version française fait foi en cas de divergence avec des libellés anglais, sous réserve des droits impératifs locaux.
- Le périmètre opérationnel déclaré est un ciblage actuel en France, avec accès possible depuis d'autres territoires mais sans ciblage commercial actif au Royaume-Uni, aux États-Unis ou au Maroc. Cette déclaration devra être réévaluée avant une campagne ou une offre ciblant un autre territoire.
- Le contact RGPD est aussi identifié comme RPRP pour les demandes des personnes résidant au Québec. Une EFVP formelle relative aux transferts hors Québec reste à produire avant tout ciblage actif du Québec ; aucune EFVP terminée ni conformité marocaine CNDP n'est affirmée.
- Le seuil de 15 ans décrit les traitements concernés dans le cadre français. Les règles liées au consentement numérique autonome varient selon les pays ; le seuil français ne constitue pas un seuil universel.
- Aucun représentant suisse n'est requis à ce jour selon l'appréciation documentée au regard des conditions de l'article 14 nLPD. Cette conclusion dépend des traitements et du ciblage réels et doit être revue si ceux-ci changent.
- Un gabarit vide de registre des incidents et de checklist EFVP est référencé dans `documentation/security/incident-and-transfer-register.md`. Il ne contient aucun incident réel ni donnée personnelle.

### Limites et suites

- L'absence de ciblage commercial actif hors de France et la non-application actuelle de l'article 14 nLPD sont des constats de périmètre à confirmer lors de toute évolution du produit, de son audience ou de ses campagnes ; ils ne valent pas certification de conformité territoriale.
- Avant toute activité visant le Québec, compléter et valider l'EFVP de transfert et confirmer les obligations locales applicables. Pour tout incident réel, appliquer les règles de qualification et de notification pertinentes : RGPD/CNIL lorsque requis, et Loi 25/CAI selon le cas.
- Les seuils d'âge, exigences linguistiques et règles locales doivent être revérifiés avant tout ciblage territorial actif. Aucune conclusion de conformité au Maroc n'est établie.

---

## Plan d’actions consolidé (prompts Codex émis dans la session)

| Priorité | ID de lot | Périmètre principal |
| --- | --- | --- |
| P1 | `SEC-HEADERS-COOKIES-XSS-01` | HSTS dans `next.config.ts`, audit `productionBrowserSourceMaps`, flag `secure` sur 2 cookies serveur, `escapeHtml` dans `export-form-pdf.ts` |
| P1 | `PRIVACY-COOKIES-CNIL-01` | Sync cookie mineur (`posthog-provider.tsx`), revérification consentement avant flush (`funnel-client.ts`), ARIA/titre du bandeau cookies, mise à jour `/politique-cookies` |
| P1 | `DSA-UGC-REPORT-UPLOAD-01` | Lien contextuel « Signaler ce contenu » sur UGC publics + pré-remplissage query params, blocage SVG + magic bytes dans `profile-avatar-storage.ts` |
| P2 | `LEGAL-LCEN-RGPD-01` | Lien mobile `/signaler-contenu-illicite`, `mailto:` dans `/mentions-legales`, ajout `Upstash` / `OnParticipe` / services géo-cartes + mention DPO + alignement CGU §6 |
| P2 | `PRIVACY-FORMS-NEWSLETTER-01` | Mentions RGPD / liens `/politique-confidentialite` sous 5 formulaires, `usefulSkills` facultatif, route `POST /api/newsletter/unsubscribe` |
| P2 | `RGAA-PDF-QR-FOCUS-ALERT-01` | Suppression `api.qrserver.com` + `cleanmymap.com`, `alt` sur les 2 `<img>` PDF, focus clavier `global-search.tsx`, `role="alert"`/`role="status"` dans `legal-content-report-form.tsx` |
| P2 | `PRIVACY-RETENTION-CRON-01` | Jobs bornés de rétention (`contact_requests` 120 j, propositions bénévoles 24 mois, newsletter désinscrite) + transparence comptes inactifs (3 ans) / logs IP (1 an) |
| P3 | `ASSETS-COPYRIGHT-AUDIT-01` | Inventaire complet de provenance/licence des 15 fallbacks `/public/images/action-fallbacks/` et des URLs d’images externes de `learn-ressources-client.data.ts` |
| P2 | `MOBILE-STORES-LEGAL-01` | Déclaration `ios.privacyManifests` dans `apps/mobile/app.json` + liens CGU et signalement DSA dans `apps/mobile/features/account/account.tsx` |
| P3 | `PRIVACY-REFERRAL-MINOR-EMAIL-01` | Garde d’âge optionnel sur `POST /api/gamification/referrals` (selon arbitrage juridique) + support d’en-têtes `List-Unsubscribe` (RFC 8058) pour futurs envois newsletter |

## Décisions humaines et validations externes requises

1. **Qualification LCEN non professionnelle** : confirmer avec un avocat si l’encaissement de soutiens financiers (`Stripe` et/ou `OnParticipe`) permet de conserver le régime d’anonymat non professionnel (LCEN art. 1-1 II).
2. **Téléphone officiel Vercel Inc.** : vérifier si un numéro général officiel (hors numéro DMCA) doit être publié dans `/mentions-legales`.
3. **Route `POST /api/funding/checkout` (Stripe)** : décider de son maintien ou de sa désactivation maintenant que l’interface pointe uniquement vers `OnParticipe`.
4. **Logs d’identification LCEN (1 an)** : confirmer avec le conseil juridique si la rétention des logs hébergeurs (`Vercel`, `Clerk`, `Supabase`) suffit sans stockage d’IP supplémentaire côté applicatif.
5. **Passage de la CSP en mode bloquant** : planifier un lot dédié après observation des rapports `Content-Security-Policy-Report-Only` en production.
6. **Contrôle visuel de contrastes RGAA** : exécuter un audit axe-core / DevTools sur les pages clés rendues (clair, sombre et modes d’affichage).
7. **Licences des médias** : arbitrer le remplacement ou la régularisation des visuels `UNKNOWN_TO_VERIFY` issus de l’inventaire `ASSETS-COPYRIGHT-AUDIT-01`.
