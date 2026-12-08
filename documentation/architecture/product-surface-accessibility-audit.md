# Audit de surface produit et accessibilité des routes

<!-- PRODUCT_SURFACE_AUDIT:GENERATED:BEGIN -->
## En-tête

`AUDIT_REF=07077ee74ed065b560f1af24d5ccf7fb5c5a7809`
`AUDIT_GENERATED_AT=2026-12-08T00:27:13.296Z`
`AUDIT_STATUS=CURRENT_AT_GENERATION`

Commande :

`npm run audit:product-surface -- --ref=HEAD`

Le rapport est généré depuis les routes runtime, la navigation, le registre
de rubriques, l’index pages-site, l’indexabilité SEO, le proxy et le sitemap.
Il ne remplace aucune de ces sources et ne transforme pas l’absence de lien en
décision automatique de suppression.

## Résumé

| STATUS | COUNT |
| --- | ---: |
| PRIMARY_NAV | 20 |
| SECONDARY_NAV | 31 |
| DEEP_LINK | 1 |
| PROTECTED_TOOL | 12 |
| QA_TOOL | 1 |
| REDIRECT_COMPAT | 19 |
| ORPHAN_ROUTE | 2 |
| OBSOLETE | 0 |
| UNKNOWN | 6 |
| ROUTES_RUNTIME | 92 |
| REVIEW_FINDING | 0 |
| INVARIANT_ERROR | 0 |

## Table principale

| ROUTE | STATUS | IN_RIBBON | INBOUND | ACCESS | CANONICAL | RATIONALE |
| --- | --- | --- | --- | --- | --- | --- |
| `/` | SECONDARY_NAV | NO | 6 — apps/web/src/app/admin/organizations/page.tsx, apps/web/src/app/admin/relations-institutionnelles/page.tsx, apps/web/src/app/contact/page.tsx (+3) | public-visible | CURRENT | consumer runtime hors ruban principal |
| `/actions/history` | PROTECTED_TOOL | NO | 14 — apps/web/src/app/(app)/reports/page-content.tsx, apps/web/src/components/accueil/accueil-community-activity-panel.tsx, apps/web/src/components/actions/action-declaration/ui/action-declaration-form-feedback-success.tsx (+9) | protected | CURRENT | surface interne protégée ; absence du ruban non probante |
| `/actions/invite/[token]` | UNKNOWN | NO | — | runtime=public-visible; documenté=clerk-context | CURRENT | pattern dynamique ; les consumers concrets doivent être résolus séparément |
| `/actions/map` | PRIMARY_NAV | YES | 23 — apps/web/src/app/(app)/prints/report/page.tsx, apps/web/src/components/accueil/accueil-community-activity-panel.tsx, apps/web/src/components/accueil/accueil-community-credibility-panel.tsx (+17) | public-visible | CURRENT | entrée visible du registre/navigation |
| `/actions/new` | PRIMARY_NAV | YES | 30 — apps/web/src/app/(app)/actions/history/page.tsx, apps/web/src/app/(app)/actions/map/page.tsx, apps/web/src/components/accueil/accueil-community-activity-panel.tsx (+26) | clerk-context | CURRENT | entrée visible du registre/navigation |
| `/admin` | PROTECTED_TOOL | YES | 4 — apps/web/src/components/admin/admin-creator-console.tsx, apps/web/src/components/admin/admin-max-tools.tsx, apps/web/src/lib/admin/admin-dashboard-contract.ts | protected | CURRENT | surface interne protégée ; absence du ruban non probante |
| `/admin/brigade-verte` | PROTECTED_TOOL | NO | 4 — apps/web/src/app/admin/brigade-verte/[actionId]/page.tsx, apps/web/src/app/admin/brigade-verte/page.tsx, apps/web/src/components/admin/admin-max-tools.tsx | protected | CURRENT | surface interne protégée ; absence du ruban non probante |
| `/admin/brigade-verte/[actionId]` | PROTECTED_TOOL | NO | 1 — apps/web/src/app/admin/brigade-verte/page.tsx | protected | CURRENT | surface interne protégée ; absence du ruban non probante |
| `/admin/forms` | PROTECTED_TOOL | NO | 1 — apps/web/src/app/(app)/admin/admin-page-content.tsx | protected | CURRENT | surface interne protégée ; absence du ruban non probante |
| `/admin/gamification/xp-audit` | PROTECTED_TOOL | NO | 1 — apps/web/src/app/(app)/admin/admin-page-content.tsx | protected | CURRENT | surface interne protégée ; absence du ruban non probante |
| `/admin/godmode` | UNKNOWN | NO | — | protected | CURRENT | route protégée sans consumer, navigation ou usage interne démontré |
| `/admin/organizations` | PROTECTED_TOOL | NO | 1 — apps/web/src/app/admin/relations-institutionnelles/page.tsx | protected | CURRENT | surface interne protégée ; absence du ruban non probante |
| `/admin/quiz-bank` | PROTECTED_TOOL | NO | 4 — apps/web/src/app/(app)/admin/admin-page-content.tsx, apps/web/src/components/admin/quiz-pedagogical-metrics-panel.tsx | protected | CURRENT | surface interne protégée ; absence du ruban non probante |
| `/admin/relations-institutionnelles` | PROTECTED_TOOL | NO | 1 — apps/web/src/app/(app)/admin/admin-page-content.tsx | protected | CURRENT | surface interne protégée ; absence du ruban non probante |
| `/admin/services` | PROTECTED_TOOL | NO | 4 — apps/web/src/app/(app)/admin/admin-page-content.tsx, apps/web/src/components/admin/admin-max-tools.tsx, apps/web/src/components/pilotage/access-screen/views/pilotage-restricted-page.model.ts (+1) | protected | CURRENT | surface interne protégée ; absence du ruban non probante |
| `/community` | REDIRECT_COMPAT | NO | 2 — apps/web/src/lib/governance/governance-monthly-report-high-risk.fixtures.ts, apps/web/src/lib/governance/governance-monthly-report.fixtures.ts | UNKNOWN | REDIRECT_COMPAT | alias ou redirect déclaré ; utilité externe à réexaminer |
| `/compte/evolution` | SECONDARY_NAV | NO | 6 — apps/web/src/app/(app)/profil/[profile]/page.tsx, apps/web/src/components/account/account-setup-form.tsx, apps/web/src/components/dashboard/dashboard-home-panel.tsx (+2) | protected | CURRENT | consumer runtime hors ruban principal |
| `/conditions-generales-utilisation` | SECONDARY_NAV | NO | 9 — apps/web/src/app/mentions-legales/page.tsx, apps/web/src/app/politique-confidentialite/page.sections.tsx, apps/web/src/app/politique-cookies/page.tsx (+5) | public-visible | CURRENT | consumer runtime hors ruban principal |
| `/conditions-utilisation` | REDIRECT_COMPAT | NO | — | UNKNOWN | REDIRECT_COMPAT | alias ou redirect déclaré ; utilité externe à réexaminer |
| `/contact` | SECONDARY_NAV | NO | 14 — apps/web/src/app/conditions-generales-utilisation/page.tsx, apps/web/src/app/mentions-legales/page.tsx, apps/web/src/app/politique-confidentialite/page.tsx (+7) | public-visible | CURRENT | consumer runtime hors ruban principal |
| `/dashboard` | PRIMARY_NAV | YES | 4 — apps/web/src/app/(app)/profil/[profile]/page.tsx, apps/web/src/components/account/account-evolution-panel.tsx, apps/web/src/components/pilotage/decision-cluster-section.tsx (+1) | protected | CURRENT | entrée visible du registre/navigation |
| `/dashboard/spogomi` | REDIRECT_COMPAT | NO | — | protected | REDIRECT_COMPAT | alias ou redirect déclaré ; utilité externe à réexaminer |
| `/en` | REDIRECT_COMPAT | NO | — | UNKNOWN | REDIRECT_COMPAT | alias ou redirect déclaré ; utilité externe à réexaminer |
| `/error/429` | UNKNOWN | NO | — | public-visible | CURRENT | preuve de reachability insuffisante |
| `/explorer` | PRIMARY_NAV | YES | — | public-visible | CURRENT | entrée visible du registre/navigation |
| `/gamification` | REDIRECT_COMPAT | NO | — | UNKNOWN | REDIRECT_COMPAT | alias ou redirect déclaré ; utilité externe à réexaminer |
| `/learn/bonnes-pratiques` | PRIMARY_NAV | YES | 6 — apps/web/src/components/pilotage/enterprise-communication-panel.tsx, apps/web/src/components/sections/rubriques/feedback/feedback-section.shared.ts, apps/web/src/components/sections/rubriques/recycling-question-assistant.tsx (+3) | public-visible | CURRENT | entrée visible du registre/navigation |
| `/learn/comprendre` | PRIMARY_NAV | YES | 11 — apps/web/src/app/learn/ressources/learn-ressources-client.data.ts, apps/web/src/app/learn/ressources/learn-ressources-client.tsx, apps/web/src/components/learn/ai-collection-scenario-panel.tsx (+6) | public-visible | CURRENT | entrée visible du registre/navigation |
| `/learn/ecole` | PRIMARY_NAV | YES | 4 — apps/web/src/components/accueil/accueil-navigation-schema.tsx, apps/web/src/components/actions/action-declaration/steps/action-step-identity.participants.tsx, apps/web/src/components/learn/quiz/quiz-access-picker.tsx (+1) | public-visible | CURRENT | entrée visible du registre/navigation |
| `/learn/empreinte-ia` | REDIRECT_COMPAT | NO | — | public-visible | REDIRECT_COMPAT | alias ou redirect déclaré ; utilité externe à réexaminer |
| `/learn/sentrainer` | PRIMARY_NAV | YES | 5 — apps/web/src/app/learn/comprendre/client.tsx, apps/web/src/components/learn/quiz/school/quiz-school-level-launcher.tsx, apps/web/src/components/sections/rubriques/gamification/index.tsx (+2) | public-visible | CURRENT | entrée visible du registre/navigation |
| `/mentions-legales` | SECONDARY_NAV | NO | 5 — apps/web/src/app/politique-confidentialite/page.sections.tsx, apps/web/src/app/signaler-contenu-illicite/page.tsx, apps/web/src/components/accueil/accueil-footer.tsx (+1) | public-visible | CURRENT | consumer runtime hors ruban principal |
| `/messagerie` | REDIRECT_COMPAT | NO | — | UNKNOWN | REDIRECT_COMPAT | alias ou redirect déclaré ; utilité externe à réexaminer |
| `/methodologie` | PRIMARY_NAV | YES | 25 — apps/web/src/app/(app)/actions/map/page.tsx, apps/web/src/app/(app)/prints/report/page.tsx, apps/web/src/app/learn/comprendre/learn-comprendre-sections.tsx (+21) | public-visible | CURRENT | entrée visible du registre/navigation |
| `/missions/[id]` | SECONDARY_NAV | NO | 1 — apps/web/src/components/dashboard/dashboard-engagement-panel.tsx | protected | CURRENT | consumer runtime hors ruban principal |
| `/onboarding` | SECONDARY_NAV | NO | 1 — apps/web/src/components/account/account-completion-gate.tsx | protected | CURRENT | consumer runtime hors ruban principal |
| `/onboarding/localisation` | REDIRECT_COMPAT | NO | — | protected | REDIRECT_COMPAT | alias ou redirect déclaré ; utilité externe à réexaminer |
| `/open-data` | REDIRECT_COMPAT | NO | — | UNKNOWN | REDIRECT_COMPAT | alias ou redirect déclaré ; utilité externe à réexaminer |
| `/parcours` | UNKNOWN | NO | — | protected | CURRENT | preuve de reachability insuffisante |
| `/parcours/[profile]` | UNKNOWN | NO | — | protected | CURRENT | pattern dynamique ; les consumers concrets doivent être résolus séparément |
| `/partners/dashboard` | SECONDARY_NAV | NO | 1 — apps/web/src/app/(app)/admin/admin-page-content.tsx | protected | CURRENT | consumer runtime hors ruban principal |
| `/partners/network` | REDIRECT_COMPAT | NO | — | UNKNOWN | REDIRECT_COMPAT | alias ou redirect déclaré ; utilité externe à réexaminer |
| `/partners/network/pepite` | REDIRECT_COMPAT | NO | — | UNKNOWN | REDIRECT_COMPAT | alias ou redirect déclaré ; utilité externe à réexaminer |
| `/partners/onboarding` | SECONDARY_NAV | NO | 4 — apps/web/src/components/pilotage/enterprise-organization-workspace.tsx, apps/web/src/components/sections/rubriques/annuaire/annuaire-filters-card.tsx, apps/web/src/components/sections/rubriques/annuaire/annuaire-section.tsx (+1) | protected | CURRENT | consumer runtime hors ruban principal |
| `/pilotage` | PRIMARY_NAV | YES | 4 — apps/web/src/app/(app)/sponsor-portal/page.tsx, apps/web/src/components/pilotage/access-screen/views/pilotage-overview-content.tsx, apps/web/src/components/pilotage/decision-cluster-section.tsx | clerk-context | CURRENT | entrée visible du registre/navigation |
| `/politique-confidentialite` | SECONDARY_NAV | NO | 12 — apps/web/src/app/conditions-generales-utilisation/page.tsx, apps/web/src/app/mentions-legales/page.tsx, apps/web/src/app/politique-cookies/page.tsx (+8) | public-visible | CURRENT | consumer runtime hors ruban principal |
| `/politique-cookies` | SECONDARY_NAV | NO | 7 — apps/web/src/app/conditions-generales-utilisation/page.tsx, apps/web/src/app/mentions-legales/page.tsx, apps/web/src/app/politique-confidentialite/page.sections.tsx (+3) | public-visible | CURRENT | consumer runtime hors ruban principal |
| `/preview/actions/new` | QA_TOOL | NO | — | public-visible | CURRENT | outil QA/support identifié |
| `/prints/brigade-verte` | PROTECTED_TOOL | NO | 1 — apps/web/src/components/sections/rubriques/gamification/gamification-brigade-verte-panel.tsx | runtime=public-visible; documenté=protected | CURRENT | surface interne protégée ; absence du ruban non probante |
| `/prints/report` | PROTECTED_TOOL | NO | 4 — apps/web/src/components/reports/page-sections/reports-page-v2-layout.tsx, apps/web/src/lib/profiles-cta.ts | protected | CURRENT | surface interne protégée ; absence du ruban non probante |
| `/profil` | SECONDARY_NAV | NO | 1 — apps/web/src/components/accueil/accueil-community-activity-panel.tsx | protected | CURRENT | consumer runtime hors ruban principal |
| `/profil/[profile]` | SECONDARY_NAV | NO | 14 — apps/web/src/app/(app)/profil/[profile]/page.tsx, apps/web/src/components/account/account-settings-editor.view.tsx, apps/web/src/components/dashboard/dashboard-engagement-panel.tsx (+7) | protected | CURRENT | consumer runtime hors ruban principal |
| `/profil/engagement` | SECONDARY_NAV | NO | 7 — apps/web/src/app/(app)/profil/[profile]/page.tsx, apps/web/src/components/account/account-settings-editor.view.tsx, apps/web/src/components/dashboard/dashboard-engagement-panel.tsx (+4) | protected | CURRENT | consumer runtime hors ruban principal |
| `/profil/impact` | SECONDARY_NAV | NO | 6 — apps/web/src/app/(app)/profil/[profile]/page.tsx, apps/web/src/components/account/account-settings-editor.view.tsx, apps/web/src/components/dashboard/dashboard-engagement-panel.tsx (+3) | protected | CURRENT | consumer runtime hors ruban principal |
| `/reglages` | SECONDARY_NAV | NO | 6 — apps/web/src/app/(app)/profil/[profile]/page.tsx, apps/web/src/components/account/account-identity-chip.tsx, apps/web/src/components/account/account-settings-section.tsx (+3) | protected | CURRENT | consumer runtime hors ruban principal |
| `/reports` | PRIMARY_NAV | YES | 29 — apps/web/src/app/(app)/actions/history/page.tsx, apps/web/src/app/(app)/actions/map/page-client.tsx, apps/web/src/app/(app)/prints/report/page.tsx (+20) | clerk-context | CURRENT | entrée visible du registre/navigation |
| `/sections/[sectionId]` | DEEP_LINK | NO | 76 — apps/web/src/app/(app)/actions/map/page.tsx, apps/web/src/app/(app)/prints/brigade-verte/page.tsx, apps/web/src/app/(app)/signalement/page.tsx (+51) | public-visible | CURRENT | consumer de deep-link démontré |
| `/sections/actors` | REDIRECT_COMPAT | NO | — | UNKNOWN | REDIRECT_COMPAT | alias ou redirect déclaré ; utilité externe à réexaminer |
| `/sections/annuaire` | PRIMARY_NAV | YES | 2 — apps/web/src/components/accueil/accueil-community-credibility-panel.tsx, apps/web/src/lib/profiles-cta.ts | public-visible | CURRENT | entrée visible du registre/navigation |
| `/sections/climate` | SECONDARY_NAV | NO | 3 — apps/web/src/app/learn/comprendre/learn-comprendre-sections.tsx, apps/web/src/components/learn/learn-vulgarisation-path-section.tsx, apps/web/src/components/reports/page-sections/reports-page-v2-layout.tsx | public-visible | CURRENT | consumer runtime hors ruban principal |
| `/sections/community` | REDIRECT_COMPAT | NO | — | UNKNOWN | REDIRECT_COMPAT | alias ou redirect déclaré ; utilité externe à réexaminer |
| `/sections/compost` | SECONDARY_NAV | NO | 4 — apps/web/src/app/learn/ressources/learn-ressources-client.data.ts, apps/web/src/components/learn/learn-practice-theme-tabs.data.ts, apps/web/src/components/learn/learn-tri-context-section.tsx (+1) | public-visible | CURRENT | consumer runtime hors ruban principal |
| `/sections/dm` | REDIRECT_COMPAT | NO | — | UNKNOWN | REDIRECT_COMPAT | alias ou redirect déclaré ; utilité externe à réexaminer |
| `/sections/elus` | PRIMARY_NAV | YES | 7 — apps/web/src/app/(app)/sponsor-portal/page.tsx, apps/web/src/components/pilotage/access-screen/views/pilotage-overview-support-sections.tsx, apps/web/src/components/pilotage/access-screen/views/pilotage-restricted-page.model.ts (+4) | auth-disabled-gate | CURRENT | entrée visible du registre/navigation |
| `/sections/feedback` | SECONDARY_NAV | NO | 8 — apps/web/src/components/navigation/app-navigation-ribbon-menus.tsx, apps/web/src/components/sections/rubriques/feedback/questionnaire-card-form.tsx, apps/web/src/components/sections/rubriques/feedback/questionnaire-card-status.tsx (+3) | public-visible | CURRENT | consumer runtime hors ruban principal |
| `/sections/funding` | PRIMARY_NAV | YES | 4 — apps/web/src/components/navigation/app-navigation-ribbon-menus.tsx, apps/web/src/components/sections/rubriques/feedback/feedback-section.shared.ts, apps/web/src/components/sections/rubriques/section-renderer.tsx (+1) | public-visible | CURRENT | entrée visible du registre/navigation |
| `/sections/gamification` | PRIMARY_NAV | YES | 9 — apps/web/src/app/(app)/prints/brigade-verte/page.tsx, apps/web/src/components/gamification/profile-gamification-summary.tsx, apps/web/src/components/gamification/profile-spogomi-summary.tsx (+5) | auth-disabled-gate | CURRENT | entrée visible du registre/navigation |
| `/sections/guide` | REDIRECT_COMPAT | NO | — | UNKNOWN | REDIRECT_COMPAT | alias ou redirect déclaré ; utilité externe à réexaminer |
| `/sections/leaderboard` | SECONDARY_NAV | NO | 2 — apps/web/src/components/sections/rubriques/gamification/gamification-recognition.tsx, apps/web/src/components/sections/rubriques/rejoindre-une-action/rejoindre-un-formulaire-section.explorer.content.tsx | public-visible | CURRENT | consumer runtime hors ruban principal |
| `/sections/messagerie` | PRIMARY_NAV | YES | 11 — apps/web/src/app/(app)/spogomi/[eventSlug]/page.tsx, apps/web/src/components/accueil/accueil-community-credibility-panel.tsx, apps/web/src/components/admin/creator-inbox/inbox-item-contextual-actions.tsx (+7) | auth-blur-gate | CURRENT | entrée visible du registre/navigation |
| `/sections/open-data` | PRIMARY_NAV | YES | 1 — apps/web/src/lib/profiles-cta.ts | public-visible | CURRENT | entrée visible du registre/navigation |
| `/sections/recycling` | SECONDARY_NAV | NO | 10 — apps/web/src/app/learn/ressources/learn-ressources-client.data.ts, apps/web/src/components/learn/learn-practice-theme-tabs.data.ts, apps/web/src/components/learn/learn-tri-context-section.tsx (+3) | public-visible | CURRENT | consumer runtime hors ruban principal |
| `/sections/rejoindre-un-formulaire` | REDIRECT_COMPAT | NO | — | clerk-context | REDIRECT_COMPAT | alias ou redirect déclaré ; utilité externe à réexaminer |
| `/sections/rejoindre-une-action` | PRIMARY_NAV | YES | 12 — apps/web/src/components/accueil/accueil-community-activity-panel.tsx, apps/web/src/components/accueil/accueil-hero.tsx, apps/web/src/components/actions/action-declaration/before/form-status-views.tsx (+8) | public-visible | CURRENT | entrée visible du registre/navigation |
| `/sections/route` | REDIRECT_COMPAT | NO | — | UNKNOWN | REDIRECT_COMPAT | alias ou redirect déclaré ; utilité externe à réexaminer |
| `/sections/trash-spotter` | SECONDARY_NAV | NO | 2 — apps/web/src/app/(app)/actions/map/page.tsx, apps/web/src/app/(app)/signalement/page.tsx | auth-blur-gate | CURRENT | consumer runtime hors ruban principal |
| `/sections/weather` | REDIRECT_COMPAT | NO | — | UNKNOWN | REDIRECT_COMPAT | alias ou redirect déclaré ; utilité externe à réexaminer |
| `/sign-in` | SECONDARY_NAV | NO | 5 — apps/web/src/app/sign-in/[[...sign-in]]/page.tsx, apps/web/src/components/actions/private-action-code-join-dialog.tsx, apps/web/src/components/reports/personal-ai-declaration-client.tsx (+2) | public-visible | CURRENT | consumer runtime hors ruban principal |
| `/sign-up` | SECONDARY_NAV | NO | 1 — apps/web/src/app/sign-up/[[...sign-up]]/page.tsx | public-visible | CURRENT | consumer runtime hors ruban principal |
| `/signalement` | PRIMARY_NAV | YES | 9 — apps/web/src/components/actions/action-declaration/before/action-type-choices.tsx, apps/web/src/components/learn/learn-gestes-propres-collective-action-section.tsx, apps/web/src/components/learn/learn-national-context-section.tsx (+5) | clerk-context | CURRENT | entrée visible du registre/navigation |
| `/signaler-contenu-illicite` | SECONDARY_NAV | NO | 5 — apps/web/src/app/conditions-generales-utilisation/page.tsx, apps/web/src/app/mentions-legales/page.tsx, apps/web/src/app/politique-confidentialite/page.sections.tsx (+2) | public-visible | CURRENT | consumer runtime hors ruban principal |
| `/spogomi` | SECONDARY_NAV | NO | 10 — apps/web/src/app/(app)/spogomi/[eventSlug]/espace/page.tsx, apps/web/src/app/(app)/spogomi/[eventSlug]/page.tsx, apps/web/src/app/(app)/spogomi/assistance/page.tsx (+6) | runtime=clerk-context; documenté=public-visible | CURRENT | consumer runtime hors ruban principal |
| `/spogomi/[eventSlug]` | SECONDARY_NAV | NO | 26 — apps/web/src/app/(app)/dashboard/spogomi/page.tsx, apps/web/src/app/(app)/spogomi/[eventSlug]/equipe/page.tsx, apps/web/src/app/(app)/spogomi/[eventSlug]/espace/page.tsx (+12) | runtime=clerk-context; documenté=public-visible | CURRENT | consumer runtime hors ruban principal |
| `/spogomi/[eventSlug]/equipe` | UNKNOWN | NO | — | clerk-context | CURRENT | pattern dynamique ; les consumers concrets doivent être résolus séparément |
| `/spogomi/[eventSlug]/espace` | SECONDARY_NAV | NO | 3 — apps/web/src/app/(app)/spogomi/[eventSlug]/gestion/page.tsx, apps/web/src/components/spogomi/spogomi-organizer-dashboard.tsx | runtime=clerk-context; documenté=protected | CURRENT | consumer runtime hors ruban principal |
| `/spogomi/[eventSlug]/gestion` | REDIRECT_COMPAT | NO | — | clerk-context | REDIRECT_COMPAT | alias ou redirect déclaré ; utilité externe à réexaminer |
| `/spogomi/assistance` | ORPHAN_ROUTE | NO | — | clerk-context | CURRENT | aucun consumer runtime, redirect ou usage interne démontré |
| `/spogomi/demonstration/cachan` | ORPHAN_ROUTE | NO | — | runtime=clerk-context; documenté=public-visible | CURRENT | aucun consumer runtime, redirect ou usage interne démontré |
| `/spogomi/mes-evenements` | SECONDARY_NAV | NO | 5 — apps/web/src/app/(app)/dashboard/spogomi/page.tsx, apps/web/src/app/(app)/spogomi/[eventSlug]/espace/page.tsx, apps/web/src/components/dashboard/dashboard-engagement-panel.tsx (+2) | runtime=clerk-context; documenté=protected | CURRENT | consumer runtime hors ruban principal |
| `/spogomi/nouveau` | SECONDARY_NAV | NO | 6 — apps/web/src/app/(app)/spogomi/[eventSlug]/espace/page.tsx, apps/web/src/components/spogomi/spogomi-index-sections.tsx, apps/web/src/components/spogomi/spogomi-organizer-dashboard.tsx (+1) | runtime=clerk-context; documenté=protected | CURRENT | consumer runtime hors ruban principal |
| `/spogomi/reglements-documents` | SECONDARY_NAV | NO | 7 — apps/web/src/app/(app)/spogomi/[eventSlug]/page.tsx, apps/web/src/components/spogomi/spogomi-quiz-inspection-panel.tsx, apps/web/src/components/spogomi/spogomi-registration-quiz.tsx (+1) | runtime=clerk-context; documenté=public-visible | CURRENT | consumer runtime hors ruban principal |
| `/sponsor-portal` | PRIMARY_NAV | YES | 6 — apps/web/src/app/(app)/dashboard/page.tsx, apps/web/src/app/(app)/sponsor-portal/page.tsx, apps/web/src/components/pilotage/access-screen/views/pilotage-restricted-page.model.ts (+2) | protected | CURRENT | entrée visible du registre/navigation |

## Routes orphelines candidates

### Candidats

- `/spogomi/assistance` — ORPHAN_ROUTE — aucun consumer runtime, redirect ou usage interne démontré.
- `/spogomi/demonstration/cachan` — ORPHAN_ROUTE — aucun consumer runtime, redirect ou usage interne démontré.

## Legacy et redirects à réexaminer

### Compatibilités

- `/community` — REDIRECT_COMPAT — alias ou redirect déclaré ; utilité externe à réexaminer.
- `/conditions-utilisation` — REDIRECT_COMPAT — alias ou redirect déclaré ; utilité externe à réexaminer.
- `/dashboard/spogomi` — REDIRECT_COMPAT — alias ou redirect déclaré ; utilité externe à réexaminer.
- `/en` — REDIRECT_COMPAT — alias ou redirect déclaré ; utilité externe à réexaminer.
- `/gamification` — REDIRECT_COMPAT — alias ou redirect déclaré ; utilité externe à réexaminer.
- `/learn/empreinte-ia` — REDIRECT_COMPAT — alias ou redirect déclaré ; utilité externe à réexaminer.
- `/messagerie` — REDIRECT_COMPAT — alias ou redirect déclaré ; utilité externe à réexaminer.
- `/onboarding/localisation` — REDIRECT_COMPAT — alias ou redirect déclaré ; utilité externe à réexaminer.
- `/open-data` — REDIRECT_COMPAT — alias ou redirect déclaré ; utilité externe à réexaminer.
- `/partners/network` — REDIRECT_COMPAT — alias ou redirect déclaré ; utilité externe à réexaminer.
- `/partners/network/pepite` — REDIRECT_COMPAT — alias ou redirect déclaré ; utilité externe à réexaminer.
- `/sections/actors` — REDIRECT_COMPAT — alias ou redirect déclaré ; utilité externe à réexaminer.
- `/sections/community` — REDIRECT_COMPAT — alias ou redirect déclaré ; utilité externe à réexaminer.
- `/sections/dm` — REDIRECT_COMPAT — alias ou redirect déclaré ; utilité externe à réexaminer.
- `/sections/guide` — REDIRECT_COMPAT — alias ou redirect déclaré ; utilité externe à réexaminer.
- `/sections/rejoindre-un-formulaire` — REDIRECT_COMPAT — alias ou redirect déclaré ; utilité externe à réexaminer.
- `/sections/route` — REDIRECT_COMPAT — alias ou redirect déclaré ; utilité externe à réexaminer.
- `/sections/weather` — REDIRECT_COMPAT — alias ou redirect déclaré ; utilité externe à réexaminer.
- `/spogomi/[eventSlug]/gestion` — REDIRECT_COMPAT — alias ou redirect déclaré ; utilité externe à réexaminer.

## Outils internes et QA

### Surfaces internes

- `/actions/history` — PROTECTED_TOOL — surface interne protégée ; absence du ruban non probante.
- `/admin` — PROTECTED_TOOL — surface interne protégée ; absence du ruban non probante.
- `/admin/brigade-verte` — PROTECTED_TOOL — surface interne protégée ; absence du ruban non probante.
- `/admin/brigade-verte/[actionId]` — PROTECTED_TOOL — surface interne protégée ; absence du ruban non probante.
- `/admin/forms` — PROTECTED_TOOL — surface interne protégée ; absence du ruban non probante.
- `/admin/gamification/xp-audit` — PROTECTED_TOOL — surface interne protégée ; absence du ruban non probante.
- `/admin/organizations` — PROTECTED_TOOL — surface interne protégée ; absence du ruban non probante.
- `/admin/quiz-bank` — PROTECTED_TOOL — surface interne protégée ; absence du ruban non probante.
- `/admin/relations-institutionnelles` — PROTECTED_TOOL — surface interne protégée ; absence du ruban non probante.
- `/admin/services` — PROTECTED_TOOL — surface interne protégée ; absence du ruban non probante.
- `/preview/actions/new` — QA_TOOL — outil QA/support identifié.
- `/prints/brigade-verte` — PROTECTED_TOOL — surface interne protégée ; absence du ruban non probante.
- `/prints/report` — PROTECTED_TOOL — surface interne protégée ; absence du ruban non probante.

## Routes protégées à revoir

### Protection sans entrée démontrée

- `/admin/godmode` — UNKNOWN — route protégée sans consumer, navigation ou usage interne démontré.

## Deep-links légitimes

### Deep-links

- `/sections/[sectionId]` — DEEP_LINK — consumer de deep-link démontré.

## Divergences documentation/runtime

### Références documentation-only

_Aucune route dans cette catégorie._

### Routes runtime absentes de l’index

_Aucune route dans cette catégorie._

### Findings à revoir

Aucun.

### Invariants certains

Aucun.

## Graphe détaillé

| ROUTE | SOURCE | IN_REGISTRY | IN_SITEMAP | DEEP_LINK_CONSUMERS | INBOUND_REDIRECTS | DYNAMIC_ROUTE | QA_OR_INTERNAL_USAGE | DOCUMENTATION_STATUS | REACHABILITY_STATUS |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `/` | `apps/web/src/app/page.tsx` | NO | NO | — | /en | NO | NONE_DEMONSTRATED | CURRENT_INDEX | REACHABLE |
| `/actions/history` | `apps/web/src/app/(app)/actions/history/page.tsx` | YES | NO | — | — | NO | PROTECTED_TOOL | CURRENT_INDEX | INTERNAL_OR_QA |
| `/actions/invite/[token]` | `apps/web/src/app/(app)/actions/invite/[token]/page.tsx` | NO | NO | — | — | YES | NONE_DEMONSTRATED | CURRENT_INDEX | UNKNOWN |
| `/actions/map` | `apps/web/src/app/(app)/actions/map/page.tsx` | YES | YES | apps/web/src/components/actions/private-action-invite-page.tsx | — | NO | NONE_DEMONSTRATED | CURRENT_INDEX | REACHABLE |
| `/actions/new` | `apps/web/src/app/(app)/actions/new/page.tsx` | YES | YES | — | /sections/guide, /sections/route, /sections/weather | NO | NONE_DEMONSTRATED | CURRENT_INDEX | REACHABLE |
| `/admin` | `apps/web/src/app/(app)/admin/page.tsx` | YES | NO | — | — | NO | PROTECTED_TOOL | CURRENT_INDEX | INTERNAL_OR_QA |
| `/admin/brigade-verte` | `apps/web/src/app/admin/brigade-verte/page.tsx` | NO | NO | — | — | NO | PROTECTED_TOOL | CURRENT_INDEX | INTERNAL_OR_QA |
| `/admin/brigade-verte/[actionId]` | `apps/web/src/app/admin/brigade-verte/[actionId]/page.tsx` | NO | NO | — | — | YES | PROTECTED_TOOL | CURRENT_INDEX | INTERNAL_OR_QA |
| `/admin/forms` | `apps/web/src/app/(app)/admin/forms/page.tsx` | NO | NO | — | — | NO | PROTECTED_TOOL | CURRENT_INDEX | INTERNAL_OR_QA |
| `/admin/gamification/xp-audit` | `apps/web/src/app/admin/gamification/xp-audit/page.tsx` | NO | NO | — | — | NO | PROTECTED_TOOL | CURRENT_INDEX | INTERNAL_OR_QA |
| `/admin/godmode` | `apps/web/src/app/(app)/admin/godmode/page.tsx` | YES | NO | — | — | NO | PROTECTED_REVIEW | CURRENT_INDEX | UNKNOWN |
| `/admin/organizations` | `apps/web/src/app/admin/organizations/page.tsx` | NO | NO | — | — | NO | PROTECTED_TOOL | CURRENT_INDEX | INTERNAL_OR_QA |
| `/admin/quiz-bank` | `apps/web/src/app/(app)/admin/quiz-bank/page.tsx` | NO | NO | — | — | NO | PROTECTED_TOOL | CURRENT_INDEX | INTERNAL_OR_QA |
| `/admin/relations-institutionnelles` | `apps/web/src/app/admin/relations-institutionnelles/page.tsx` | NO | NO | — | — | NO | PROTECTED_TOOL | CURRENT_INDEX | INTERNAL_OR_QA |
| `/admin/services` | `apps/web/src/app/(app)/admin/services/page.tsx` | NO | NO | — | — | NO | PROTECTED_TOOL | CURRENT_INDEX | INTERNAL_OR_QA |
| `/community` | `apps/web/src/app/(app)/community/page.tsx` | NO | NO | — | — | NO | NONE_DEMONSTRATED | INDEX_SANS_FICHE | REDIRECT_ONLY |
| `/compte/evolution` | `apps/web/src/app/(app)/compte/evolution/page.tsx` | NO | NO | — | — | NO | NONE_DEMONSTRATED | CURRENT_INDEX | REACHABLE |
| `/conditions-generales-utilisation` | `apps/web/src/app/conditions-generales-utilisation/page.tsx` | NO | YES | — | /conditions-utilisation | NO | NONE_DEMONSTRATED | CURRENT_INDEX | REACHABLE |
| `/conditions-utilisation` | `apps/web/src/app/conditions-utilisation/page.tsx` | NO | NO | — | — | NO | NONE_DEMONSTRATED | INDEX_SANS_FICHE | REDIRECT_ONLY |
| `/contact` | `apps/web/src/app/contact/page.tsx` | NO | YES | — | — | NO | NONE_DEMONSTRATED | CURRENT_INDEX | REACHABLE |
| `/dashboard` | `apps/web/src/app/(app)/dashboard/page.tsx` | YES | NO | — | — | NO | NONE_DEMONSTRATED | CURRENT_INDEX | REACHABLE |
| `/dashboard/spogomi` | `apps/web/src/app/(app)/dashboard/spogomi/page.tsx` | NO | NO | — | — | NO | NONE_DEMONSTRATED | INDEX_SANS_FICHE | REDIRECT_ONLY |
| `/en` | `apps/web/src/app/en/page.tsx` | NO | NO | — | — | NO | NONE_DEMONSTRATED | INDEX_SANS_FICHE | REDIRECT_ONLY |
| `/error/429` | `apps/web/src/app/error/429/page.tsx` | NO | NO | — | — | NO | SPECIAL_ROUTE | CURRENT_INDEX | UNKNOWN |
| `/explorer` | `apps/web/src/app/(app)/explorer/page.tsx` | YES | NO | — | — | NO | NONE_DEMONSTRATED | CURRENT_INDEX | REACHABLE |
| `/gamification` | `apps/web/src/app/(app)/gamification/page.tsx` | NO | NO | — | — | NO | NONE_DEMONSTRATED | INDEX_SANS_FICHE | REDIRECT_ONLY |
| `/learn/bonnes-pratiques` | `apps/web/src/app/learn/bonnes-pratiques/page.tsx` | YES | YES | apps/web/src/components/sections/rubriques/feedback/feedback-section.shared.ts | — | NO | NONE_DEMONSTRATED | CURRENT_INDEX | REACHABLE |
| `/learn/comprendre` | `apps/web/src/app/learn/comprendre/page.tsx` | YES | YES | apps/web/src/components/sections/rubriques/feedback/feedback-section.shared.ts | — | NO | NONE_DEMONSTRATED | CURRENT_INDEX | REACHABLE |
| `/learn/ecole` | `apps/web/src/app/learn/ecole/page.tsx` | YES | YES | — | — | NO | NONE_DEMONSTRATED | CURRENT_INDEX | REACHABLE |
| `/learn/empreinte-ia` | `apps/web/src/app/learn/empreinte-ia/page.tsx` | NO | NO | — | — | NO | NONE_DEMONSTRATED | CURRENT_INDEX | REDIRECT_ONLY |
| `/learn/sentrainer` | `apps/web/src/app/learn/sentrainer/page.tsx` | YES | YES | — | — | NO | NONE_DEMONSTRATED | CURRENT_INDEX | REACHABLE |
| `/mentions-legales` | `apps/web/src/app/mentions-legales/page.tsx` | NO | YES | — | — | NO | NONE_DEMONSTRATED | CURRENT_INDEX | REACHABLE |
| `/messagerie` | `apps/web/src/app/(app)/messagerie/page.tsx` | NO | NO | — | — | NO | NONE_DEMONSTRATED | INDEX_SANS_FICHE | REDIRECT_ONLY |
| `/methodologie` | `apps/web/src/app/(app)/methodologie/page.tsx` | YES | YES | — | — | NO | NONE_DEMONSTRATED | CURRENT_INDEX | REACHABLE |
| `/missions/[id]` | `apps/web/src/app/(app)/missions/[id]/page.tsx` | NO | NO | — | — | YES | NONE_DEMONSTRATED | CURRENT_INDEX | REACHABLE |
| `/onboarding` | `apps/web/src/app/onboarding/page.tsx` | NO | NO | — | /onboarding/localisation | NO | NONE_DEMONSTRATED | CURRENT_INDEX | REACHABLE |
| `/onboarding/localisation` | `apps/web/src/app/onboarding/localisation/page.tsx` | NO | NO | — | — | NO | NONE_DEMONSTRATED | INDEX_SANS_FICHE | REDIRECT_ONLY |
| `/open-data` | `apps/web/src/app/(app)/open-data/page.tsx` | NO | NO | — | — | NO | NONE_DEMONSTRATED | INDEX_SANS_FICHE | REDIRECT_ONLY |
| `/parcours` | `apps/web/src/app/(app)/parcours/page.tsx` | NO | NO | — | — | NO | NONE_DEMONSTRATED | CURRENT_INDEX | UNKNOWN |
| `/parcours/[profile]` | `apps/web/src/app/(app)/parcours/[profile]/page.tsx` | NO | NO | — | — | YES | NONE_DEMONSTRATED | CURRENT_INDEX | UNKNOWN |
| `/partners/dashboard` | `apps/web/src/app/(app)/partners/dashboard/page.tsx` | NO | NO | — | — | NO | NONE_DEMONSTRATED | CURRENT_INDEX | REACHABLE |
| `/partners/network` | `apps/web/src/app/(app)/partners/network/page.tsx` | NO | NO | — | — | NO | NONE_DEMONSTRATED | INDEX_SANS_FICHE | REDIRECT_ONLY |
| `/partners/network/pepite` | `apps/web/src/app/(app)/partners/network/pepite/page.tsx` | NO | NO | — | — | NO | NONE_DEMONSTRATED | INDEX_SANS_FICHE | REDIRECT_ONLY |
| `/partners/onboarding` | `apps/web/src/app/(app)/partners/onboarding/page.tsx` | NO | NO | — | — | NO | NONE_DEMONSTRATED | CURRENT_INDEX | REACHABLE |
| `/pilotage` | `apps/web/src/app/(app)/pilotage/page.tsx` | YES | NO | — | — | NO | NONE_DEMONSTRATED | CURRENT_INDEX | REACHABLE |
| `/politique-confidentialite` | `apps/web/src/app/politique-confidentialite/page.tsx` | NO | YES | — | — | NO | NONE_DEMONSTRATED | CURRENT_INDEX | REACHABLE |
| `/politique-cookies` | `apps/web/src/app/politique-cookies/page.tsx` | NO | YES | — | — | NO | NONE_DEMONSTRATED | CURRENT_INDEX | REACHABLE |
| `/preview/actions/new` | `apps/web/src/app/preview/actions/new/page.tsx` | NO | NO | — | — | NO | QA_TOOL | CURRENT_INDEX | INTERNAL_OR_QA |
| `/prints/brigade-verte` | `apps/web/src/app/(app)/prints/brigade-verte/page.tsx` | NO | NO | — | — | NO | PROTECTED_TOOL | CURRENT_INDEX | INTERNAL_OR_QA |
| `/prints/report` | `apps/web/src/app/(app)/prints/report/page.tsx` | NO | NO | — | — | NO | PROTECTED_TOOL | CURRENT_INDEX | INTERNAL_OR_QA |
| `/profil` | `apps/web/src/app/(app)/profil/page.tsx` | YES | NO | — | — | NO | NONE_DEMONSTRATED | CURRENT_INDEX | REACHABLE |
| `/profil/[profile]` | `apps/web/src/app/(app)/profil/[profile]/page.tsx` | NO | NO | — | — | YES | NONE_DEMONSTRATED | CURRENT_INDEX | REACHABLE |
| `/profil/engagement` | `apps/web/src/app/(app)/profil/engagement/page.tsx` | NO | NO | — | — | NO | NONE_DEMONSTRATED | CURRENT_INDEX | REACHABLE |
| `/profil/impact` | `apps/web/src/app/(app)/profil/impact/page.tsx` | NO | NO | — | — | NO | NONE_DEMONSTRATED | CURRENT_INDEX | REACHABLE |
| `/reglages` | `apps/web/src/app/reglages/page.tsx` | NO | NO | — | — | NO | NONE_DEMONSTRATED | CURRENT_INDEX | REACHABLE |
| `/reports` | `apps/web/src/app/(app)/reports/page.tsx` | YES | YES | — | /learn/empreinte-ia | NO | NONE_DEMONSTRATED | CURRENT_INDEX | REACHABLE |
| `/sections/[sectionId]` | `apps/web/src/app/(app)/sections/[sectionId]/page.tsx` | YES | YES | apps/web/src/components/sections/rubriques/feedback/feedback-section.shared.ts, apps/web/src/lib/actions/action-participant-impact-notifications.ts | /community, /gamification, /messagerie (+7) | YES | NONE_DEMONSTRATED | INDEX_SANS_FICHE | DEEP_LINK_ONLY |
| `/sections/actors` | `apps/web/src/lib/seo/indexability.ts` | NO | NO | — | — | NO | NONE_DEMONSTRATED | INDEX_SANS_FICHE | REDIRECT_ONLY |
| `/sections/annuaire` | `apps/web/src/lib/sections-registry/config.ts` | YES | YES | — | /partners/network, /partners/network/pepite, /sections/actors | NO | NONE_DEMONSTRATED | CURRENT_INDEX | REACHABLE |
| `/sections/climate` | `apps/web/src/lib/sections-registry/config.ts` | YES | YES | — | — | NO | NONE_DEMONSTRATED | CURRENT_INDEX | REACHABLE |
| `/sections/community` | `apps/web/src/lib/seo/indexability.ts` | NO | NO | — | — | NO | NONE_DEMONSTRATED | INDEX_SANS_FICHE | REDIRECT_ONLY |
| `/sections/compost` | `apps/web/src/lib/sections-registry/config.ts` | YES | YES | — | — | NO | NONE_DEMONSTRATED | CURRENT_INDEX | REACHABLE |
| `/sections/dm` | `apps/web/src/lib/seo/indexability.ts` | NO | NO | — | — | NO | NONE_DEMONSTRATED | INDEX_SANS_FICHE | REDIRECT_ONLY |
| `/sections/elus` | `apps/web/src/lib/sections-registry/config.ts` | YES | YES | — | — | NO | NONE_DEMONSTRATED | CURRENT_INDEX | REACHABLE |
| `/sections/feedback` | `apps/web/src/lib/sections-registry/config.ts` | YES | YES | — | — | NO | NONE_DEMONSTRATED | CURRENT_INDEX | REACHABLE |
| `/sections/funding` | `apps/web/src/lib/sections-registry/config.ts` | YES | YES | apps/web/src/components/sections/rubriques/feedback/feedback-section.shared.ts | — | NO | NONE_DEMONSTRATED | CURRENT_INDEX | REACHABLE |
| `/sections/gamification` | `apps/web/src/lib/sections-registry/config.ts` | YES | YES | — | /gamification | NO | NONE_DEMONSTRATED | CURRENT_INDEX | REACHABLE |
| `/sections/guide` | `apps/web/src/lib/seo/indexability.ts` | NO | NO | — | — | NO | NONE_DEMONSTRATED | INDEX_SANS_FICHE | REDIRECT_ONLY |
| `/sections/leaderboard` | `apps/web/src/lib/sections-registry/config.ts` | YES | YES | — | — | NO | NONE_DEMONSTRATED | CURRENT_INDEX | REACHABLE |
| `/sections/messagerie` | `apps/web/src/lib/sections-registry/config.ts` | YES | YES | — | /messagerie, /sections/dm | NO | NONE_DEMONSTRATED | CURRENT_INDEX | REACHABLE |
| `/sections/open-data` | `apps/web/src/lib/sections-registry/config.ts` | YES | YES | — | /open-data | NO | NONE_DEMONSTRATED | CURRENT_INDEX | REACHABLE |
| `/sections/recycling` | `apps/web/src/lib/sections-registry/config.ts` | YES | YES | — | — | NO | NONE_DEMONSTRATED | CURRENT_INDEX | REACHABLE |
| `/sections/rejoindre-un-formulaire` | `apps/web/src/lib/seo/indexability.ts` | NO | NO | — | — | NO | NONE_DEMONSTRATED | NOT_APPLICABLE | REDIRECT_ONLY |
| `/sections/rejoindre-une-action` | `apps/web/src/lib/sections-registry/config.ts` | YES | YES | apps/web/src/lib/actions/action-participant-impact-notifications.ts | /community, /sections/community, /sections/rejoindre-un-formulaire | NO | NONE_DEMONSTRATED | CURRENT_INDEX | REACHABLE |
| `/sections/route` | `apps/web/src/app/(app)/sections/route/page.tsx` | NO | NO | — | — | NO | NONE_DEMONSTRATED | INDEX_SANS_FICHE | REDIRECT_ONLY |
| `/sections/trash-spotter` | `apps/web/src/lib/sections-registry/config.ts` | YES | YES | — | — | NO | NONE_DEMONSTRATED | CURRENT_INDEX | REACHABLE |
| `/sections/weather` | `apps/web/src/lib/seo/indexability.ts` | NO | NO | — | — | NO | NONE_DEMONSTRATED | INDEX_SANS_FICHE | REDIRECT_ONLY |
| `/sign-in` | `apps/web/src/app/sign-in/[[...sign-in]]/page.tsx` | NO | NO | — | — | NO | NONE_DEMONSTRATED | CURRENT_INDEX | REACHABLE |
| `/sign-up` | `apps/web/src/app/sign-up/[[...sign-up]]/page.tsx` | NO | NO | — | — | NO | NONE_DEMONSTRATED | CURRENT_INDEX | REACHABLE |
| `/signalement` | `apps/web/src/app/(app)/signalement/page.tsx` | YES | YES | — | — | NO | NONE_DEMONSTRATED | CURRENT_INDEX | REACHABLE |
| `/signaler-contenu-illicite` | `apps/web/src/app/signaler-contenu-illicite/page.tsx` | NO | YES | — | — | NO | NONE_DEMONSTRATED | CURRENT_INDEX | REACHABLE |
| `/spogomi` | `apps/web/src/app/(app)/spogomi/page.tsx` | NO | YES | — | — | NO | NONE_DEMONSTRATED | CURRENT_INDEX | REACHABLE |
| `/spogomi/[eventSlug]` | `apps/web/src/app/(app)/spogomi/[eventSlug]/page.tsx` | NO | YES | — | /dashboard/spogomi | YES | NONE_DEMONSTRATED | CURRENT_INDEX | REACHABLE |
| `/spogomi/[eventSlug]/equipe` | `apps/web/src/app/(app)/spogomi/[eventSlug]/equipe/page.tsx` | NO | NO | — | — | YES | NONE_DEMONSTRATED | CURRENT_INDEX | UNKNOWN |
| `/spogomi/[eventSlug]/espace` | `apps/web/src/app/(app)/spogomi/[eventSlug]/espace/page.tsx` | NO | NO | — | /spogomi/[eventSlug]/gestion | YES | NONE_DEMONSTRATED | CURRENT_INDEX | REACHABLE |
| `/spogomi/[eventSlug]/gestion` | `apps/web/src/app/(app)/spogomi/[eventSlug]/gestion/page.tsx` | NO | NO | — | — | YES | NONE_DEMONSTRATED | INDEX_SANS_FICHE | REDIRECT_ONLY |
| `/spogomi/assistance` | `apps/web/src/app/(app)/spogomi/assistance/page.tsx` | NO | NO | — | — | NO | NONE_DEMONSTRATED | CURRENT_INDEX | ORPHAN_CANDIDATE |
| `/spogomi/demonstration/cachan` | `apps/web/src/app/(app)/spogomi/demonstration/cachan/page.tsx` | NO | NO | — | — | NO | NONE_DEMONSTRATED | CURRENT_INDEX | ORPHAN_CANDIDATE |
| `/spogomi/mes-evenements` | `apps/web/src/app/(app)/spogomi/mes-evenements/page.tsx` | NO | NO | — | /dashboard/spogomi | NO | NONE_DEMONSTRATED | CURRENT_INDEX | REACHABLE |
| `/spogomi/nouveau` | `apps/web/src/app/(app)/spogomi/nouveau/page.tsx` | NO | NO | — | — | NO | NONE_DEMONSTRATED | CURRENT_INDEX | REACHABLE |
| `/spogomi/reglements-documents` | `apps/web/src/app/(app)/spogomi/reglements-documents/page.tsx` | NO | YES | — | — | NO | NONE_DEMONSTRATED | CURRENT_INDEX | REACHABLE |
| `/sponsor-portal` | `apps/web/src/app/(app)/sponsor-portal/page.tsx` | YES | NO | — | — | NO | NONE_DEMONSTRATED | CURRENT_INDEX | REACHABLE |

## Taxonomie et limites

- `PRIMARY_NAV` : route visible dans la navigation principale issue du registre.
- `SECONDARY_NAV` : consumer runtime utilisateur démontré hors ruban principal.
- `DEEP_LINK` : consumer de contexte, email, notification ou workflow démontré.
- `PROTECTED_TOOL` : surface interne protégée ; l’absence du ruban n’est pas un finding.
- `PROTECTED_REVIEW` : route protégée sans consumer, navigation ou usage interne démontré ; elle reste à revoir humainement.
- `QA_TOOL` : preview ou outil de contrôle identifié.
- `REDIRECT_COMPAT` : alias/redirect déclaré, dont l’utilité externe reste une décision humaine.
- `ORPHAN_ROUTE` : aucun consumer runtime, redirect, deep-link ou usage interne démontré ; candidat d’audit, jamais suppression automatique.
- `OBSOLETE` : réservé à une décision humaine confirmée ; le générateur ne l’infère pas.
- `UNKNOWN` : preuve insuffisante, notamment pour les routes dynamiques, auth/callback et erreurs.
- `REVIEW_FINDING` : cible non résolue statiquement ou attribution insuffisante ; nécessite un audit, sans preuve de casse.
- `INVARIANT_ERROR` : lien utilisateur statique vers une route inexistante, registry/runtime incohérent, redirect cassé ou fiche CURRENT réellement absente.

Les URLs dynamiques non résolues restent `UNKNOWN`. Les tests, les références
documentaires et les listes de dead-code ne sont pas des consumers runtime.
Les routes d’erreur, auth/callback, exports et pages protégées ne sont pas
classées orphelines uniquement parce qu’elles ne figurent pas dans le ruban.

## Reproductibilité

Régénérer avec `--ref=HEAD`. Le mode `--strict` bloque seulement les liens
runtime inexistants, les fiches CURRENT sans route, les cibles de redirect
inexistantes et les incohérences certaines du registre. Une décision
`ORPHAN_ROUTE`, `OBSOLETE` ou de suppression reste hors du garde automatique.
La génération normale est read-only ; utiliser `--write` explicitement pour
actualiser ce fichier généré.
<!-- PRODUCT_SURFACE_AUDIT:GENERATED:END -->


<!-- PRODUCT_SURFACE_AUDIT:HUMAN_DECISIONS:BEGIN -->
## Décisions humaines

Ces décisions complètent le snapshot machine ci-dessus. Elles ne modifient ni
les sources SEO, ni les redirects, ni les baselines des contrôles qualité.

### Réconciliation ciblée des constats runtime au SHA `7543b734d51b8bc59fa4db274cf6ae6ef61f106f`

Le bloc machine GENERATED ci-dessus reste le snapshot produit à sa référence
indiquée; les précisions suivantes confrontent uniquement les deux contrats
documentés au runtime courant, sans retoucher les résultats générés.

| ÉLÉMENT | CONSTAT CURRENT | OWNER / DÉPENDANCES | QA / PLAN |
| --- | --- | --- | --- |
| `/sections/climate` | La rubrique est inscrite dans le registre et servie par `/sections/[sectionId]`. Des entrées contextuelles CURRENT existent depuis `/learn/comprendre`, le parcours de vulgarisation et les rapports. Le lien depuis `/methodologie` n'est pas démontré. | `apps/web/src/lib/sections-registry/config.ts`, `learn-comprendre-sections.tsx`, `learn-vulgarisation-path-section.tsx` et `reports-page-v2-layout.tsx`. | Conserver la fiche et la famille visuelle actuelle; la décision P0 de famille reste distincte. |
| `/spogomi/assistance` | Ce n'est pas une route de découverte générale : l'API d'invitation construit le lien privé contextualisé avec `eventId` et `token`. L'absence de caller dans le rapport est un faux négatif dû à l'URL construite côté serveur. | `apps/web/src/app/(app)/spogomi/assistance/page.tsx`, `SpogomiIdentityAssistanceInvitation` et `apps/web/src/app/api/spogomi/events/[eventId]/identity-assistance/invitation/route.ts`. | Prévisualiser uniquement avec des fixtures synthétiques ; ne jamais publier ou réutiliser un vrai token d'invitation. |
| `/spogomi/demonstration/cachan` | Page accessible directement et depuis le catalogue, en lecture seule sur des données synthétiques. `buildPageMetadata(SPOGOMI_CACHAN_DEMO_ROUTE, …)` produit un canonical SELF; `robots` conserve `NOINDEX`. Elle reste `INTERNAL_ONLY` et exclue du sitemap. | `page.tsx`, `apps/web/src/lib/metadata.ts`, `SPOGOMI_CACHAN_DEMO_ROUTE`, fiche route et assertion ciblée des métadonnées exportées. | Conserver les signaux SEO runtime; le constat machine de référence antérieure n'est pas réécrit. |
| CTA actions CleanMyMap de la carte Brigade Verte | Résolu : le CTA utilise `buildJoinActionHref()` et ouvre l'entrée runtime canonique `/sections/rejoindre-une-action`. | `apps/web/src/components/sections/rubriques/gamification/gamification-brigade-verte-panel.tsx`; `apps/web/src/lib/sections/join-action-routes.ts`. | Test comportemental `gamification-brigade-verte-panel.test.tsx` vérifie le href rendu ; l'audit courant rapporte `INVARIANT_ERROR=0`. |

### Candidats audités

| ROUTE | REACHABILITY_STATUS | DECISION | RATIONALE | MAIN_ENTRY_POINT | NEXT_ACTION |
| --- | --- | --- | --- | --- | --- |
| /actions/invite/[token] | PRIVATE_INVITATION_DEEP_LINK | KEEP | Fonctionnalité présente : l’organisateur crée le lien opaque depuis le workflow de partage privé ; le destinataire ouvre la route et les mutations restent authentifiées et validées côté serveur. | Workspace de l’action → création du lien privé → `/actions/invite/<token>` | Conserver le parcours par invitation ; ne jamais ajouter le token à une entrée publique ou au sitemap. |
| /admin/godmode | PROTECTED_TOOL | KEEP | Outil `max` existant ; l’analyse statique manque ses href construits depuis `ADMIN_GODMODE_ROUTE`. Les tests de `AdminMaxTools` et des CTA de profil confirment l’entrée soumise au contrôle de rôle. | `/admin` (AdminMaxTools) ou CTA du profil `max` | Conserver AuthZ `max-only` et les entrées réservées. |
| /error/429 | INTERNAL_OR_QA | KEEP | Route système réelle, publique et noindex. Aucun caller runtime actuel n’est démontré dans les sources relues ; cette absence d’entrée ne signifie pas que la page ou une fonctionnalité de limitation est absente. | Accès direct à la page d’état ; aucun caller prouvé | Ne pas ajouter au ruban ni au sitemap ; rattacher un caller seulement s’il existe. |
| /parcours | DIRECT_WORKFLOW | KEEP | Route existante : aperçu public verrouillé, puis validation du rôle actif et redirection vers le profil canonique. Aucun CTA interne stable n’a été démontré ; l’URL reste un workflow direct. | Accès direct `/parcours` | Conserver la fiche et les états d’accès ; ne pas conclure à une fonctionnalité absente. |
| /parcours/[profile] | VALIDATED_DYNAMIC_WORKFLOW | KEEP | Pattern dynamique existant ; `/parcours` construit sa cible avec `buildParcoursRoute(profile)`, puis la page revalide le profil actif avant de rediriger vers `/profil/[profile]`. | `/parcours` → `buildParcoursRoute(profile)` | Conserver la validation serveur et le parcours de repli. |
| /spogomi/[eventSlug]/equipe | PARTNER_SESSION_DEEP_LINK | KEEP | Formulaire existant par équipe ; son lien est généré par `SpogomiTeamAccessLinks` via l’API dédiée, opaque, limité à l’événement/équipe, expirant et révocable. L’absence de lien générique est intentionnelle. | Espace organisateur → lien de saisie d’une équipe | Garder `NOINDEX` et le contrôle de session partenaire. |
| /sections/trash-spotter | REACHABLE | ADD_ENTRY_POINT | Surface réelle de consultation : registre, renderer, hook de données, tests et fiche canonique concordent. Elle ne crée pas d’observation et ne doit pas rejoindre le ruban principal ; son absence de consumer était un défaut de découverte, corrigé par le CTA contextuel de /signalement. | /signalement → « Consulter les signalements » | Mesurer l’usage du CTA ; conserver la surface en monitoring secondaire. |
| /missions/[id] | DEEP_LINK_ONLY | DOCUMENT_AS_DEEP_LINK | Route dynamique protégée de workflow ; les invitations et partages d’événements construisent des URLs /missions/<id>. L’absence d’entrée primaire est intentionnelle. | Partage ou invitation d’une mission | Conserver la fiche et vérifier périodiquement les callers de génération d’URL. |
| /profil/[profile] | UNKNOWN | KEEP | Surface de profil réelle, consommée par les builders de routes et le dashboard ; le pattern dynamique ne doit pas être traité comme orphelin. | Dashboard / sélection de profil | Ajouter une preuve de consumer dynamique au générateur si elle reste nécessaire. |
| /profil/impact | SECONDARY_NAV | KEEP | Carte d’impact personnelle protégée, distincte des rapports collectifs ; le bloc « Progression & badges » du profil actif expose désormais un CTA contextuel dédié. | /profil/[profile] → « Progression & badges » → « Voir ma carte d’impact » | Conserver le CTA unique et vérifier périodiquement son usage. |
| /reglages | SECONDARY_NAV | KEEP | Surface protégée canonique des préférences et paramètres de compte : contrôles de langue/mode d’affichage, nom affiché, localisation, confidentialité et demande de suppression. Les surfaces profil et dashboard exposent désormais un CTA vers cette page ; les notifications restent sur /dashboard#notifications. | /profil/[profile] ou /dashboard → « Ouvrir les réglages » | Conserver les deux CTA secondaires et le workflow de localisation compatible. |

### Audit des compatibilités

| ROUTE | REACHABILITY_STATUS | DECISION | RATIONALE | MAIN_ENTRY_POINT | NEXT_ACTION |
| --- | --- | --- | --- | --- | --- |
| /community | REDIRECT_ONLY | DEFER_EXTERNAL_EVIDENCE | Aucun caller runtime, email ou notification CURRENT n’est démontré. La recherche publique ciblée du 25/09/2026 ne fournit pas de backlink exploitable ; aucune donnée analytics/Vercel des chemins historiques n’est disponible localement. | /sections/community | Obtenir une fenêtre analytics ou un inventaire backlinks avant retrait. |
| /conditions-utilisation | REDIRECT_ONLY | DEFER_EXTERNAL_EVIDENCE | Aucun caller CURRENT local ; il s’agit d’un ancien chemin juridique public dont l’usage externe ne peut pas être déduit de l’absence de références internes. | /conditions-generales-utilisation | Obtenir une preuve de trafic/backlinks avant retrait. |
| /en | REDIRECT_ONLY | DEFER_EXTERNAL_EVIDENCE | Aucun caller CURRENT et aucune page anglaise canonique ; l’alias public peut toutefois rester dans des favoris ou backlinks non mesurés. | / | Obtenir une preuve de trafic/backlinks avant retrait. |
| /gamification | REDIRECT_ONLY | DEFER_EXTERNAL_EVIDENCE | Aucun caller CURRENT ; la cible `/sections/gamification` reste une surface de progression active, donc la perte d’un ancien deep-link n’est pas démontrée sans mesure externe. | /sections/gamification | Obtenir une preuve de trafic/backlinks avant retrait. |
| /messagerie | REDIRECT_ONLY | DEFER_EXTERNAL_EVIDENCE | Aucun caller CURRENT vers l’alias ; la messagerie canonique reste active et un ancien favori peut encore exister. | /sections/messagerie | Obtenir une preuve de trafic/backlinks avant retrait. |
| /open-data | REDIRECT_ONLY | DEFER_EXTERNAL_EVIDENCE | Aucun caller CURRENT vers l’alias ; la cible reste publique et navigable. L’audit local ne mesure pas les entrées externes. | /sections/open-data | Obtenir une preuve de trafic/backlinks avant retrait. |
| /partners/network | REDIRECT_ONLY | DEFER_EXTERNAL_EVIDENCE | Aucun caller CURRENT ; l’alias conserve une query `tab=partners` vers une surface communautaire active et des références historiques existent. | /sections/community?tab=partners | Vérifier trafic/backlinks et l’usage du paramètre avant retrait. |
| /partners/network/pepite | REDIRECT_ONLY | DEFER_EXTERNAL_EVIDENCE | Aucun caller CURRENT ; variante historique partenaire sans preuve locale d’un trafic externe nul. | /sections/community?tab=partners | Vérifier trafic/backlinks et les liens partenaires avant retrait. |
| /sections/dm | REDIRECT_ONLY | KEEP_ACTIVE_COMPAT | Aucun caller interne restant, mais le deep-link `/sections/messagerie?tab=dm` porte une intention précise et le paramètre reste sémantiquement utile. | /sections/messagerie?tab=dm | Conserver jusqu’à une revue externe des accès directs et backlinks. |
| /sections/guide | REDIRECT_ONLY | DEFER_EXTERNAL_EVIDENCE | Aucun caller runtime CURRENT restant ; l’ancien libellé redirige vers le panneau météo, mais l’usage externe et la valeur distincte du nom ne sont pas mesurés. | /actions/new?panel=meteo | Vérifier trafic/backlinks avant retrait. |
| /sections/rejoindre-un-formulaire | REDIRECT_ONLY | DEFER_EXTERNAL_EVIDENCE | Aucun caller CURRENT ; la cible canonique est stable, mais l’ancien libellé peut subsister dans des liens externes. | /sections/rejoindre-une-action | Obtenir une preuve de trafic/backlinks avant retrait. |
| /sections/route | REDIRECT_ONLY | KEEP_ACTIVE_COMPAT | Les callers internes ont été migrés vers `/actions/new?panel=itineraire`. L’alias conserve toutefois un deep-link direct, ses paramètres utiles et une cible stable. | /actions/new?panel=itineraire | Conserver jusqu’à une revue externe des accès directs et backlinks. |
| /sections/weather | REDIRECT_ONLY | KEEP_ACTIVE_COMPAT | Les callers internes ont été migrés vers `/actions/new?panel=meteo`. L’alias conserve un deep-link direct vers une fonction terrain toujours active. | /actions/new?panel=meteo | Conserver jusqu’à une revue externe des accès directs et backlinks. |
| /onboarding/localisation | REDIRECT_ONLY | KEEP_ACTIVE_COMPAT | Compatibilité active : fallback Clerk, inscription et réglages la construisent encore ; `next`, referral et autres paramètres sont conservés avant `/onboarding`. | Inscription, layout Clerk, réglages | Aucun retrait tant que ces callers existent. |

### Outils internes et QA légitimes

| ROUTE | REACHABILITY_STATUS | DECISION | RATIONALE | MAIN_ENTRY_POINT | NEXT_ACTION |
| --- | --- | --- | --- | --- | --- |
| /preview/actions/new | INTERNAL_OR_QA | DOCUMENT_AS_INTERNAL_TOOL | Charge le vrai ActionDeclarationForm pour le contrôle QA ; ce n’est pas un second parcours métier et NOINDEX/INTERNAL_ONLY est approprié. | Lien/outillage QA explicite | Garder la page et son contrat de preview. |
| /actions/history | INTERNAL_OR_QA | DOCUMENT_AS_INTERNAL_TOOL | Historique protégé, appelé par plusieurs surfaces utilisateur et nécessaire au suivi des actions. | Dashboard, carte, formulaires | Aucun. |
| /prints/report | INTERNAL_OR_QA | DOCUMENT_AS_INTERNAL_TOOL | Export imprimable protégé, appelé par profiles-cta ; son absence du ruban est cohérente avec une action secondaire. | CTA de profil selon rôle | Aucun. |
| /admin, /admin/* | INTERNAL_OR_QA | DOCUMENT_AS_INTERNAL_TOOL | Surfaces d’administration protégées, documentées et gouvernées par les contrôles de rôle. | Cockpit admin / liens opérateur | Aucun. |

### Résumé des décisions

- **À supprimer** : aucune route ; aucune suppression n’est démontrée par le
  dépôt et les recherches publiques disponibles.
- **Callers internes migrés** : les entrées UI et recommandations quiz qui
  pointaient vers `/sections/route` ou
  `/sections/weather` utilisent désormais directement les panneaux canoniques
  de `/actions/new` ; les redirects restent disponibles pour les accès externes.
- **Compatibilités à retirer** : aucune à ce stade ; 10 cas sont
  `DEFER_EXTERNAL_EVIDENCE` et 4 restent `KEEP_ACTIVE_COMPAT` pour leur
  sémantique de deep-link ou leurs callers actifs.
- **Entrées utilisateur améliorées** : /sections/trash-spotter, depuis
  /signalement, /profil/impact depuis le bloc « Progression & badges », et
  /reglages depuis la configuration du profil et du dashboard, par des CTA
  secondaires contextuels.
- **Routes secondaires/deep-links légitimes** : /missions/[id],
  /sections/dm, /sections/route et /sections/weather.
- **Outils internes légitimes** : /preview/actions/new, /actions/history,
  /prints/report et les routes /admin.
- **Indécis** : les compatibilités marquées `DEFER_EXTERNAL_EVIDENCE` ci-dessus,
  faute de fenêtre analytics/backlinks exploitable.

<!-- PRODUCT_SURFACE_AUDIT:HUMAN_DECISIONS:END -->
