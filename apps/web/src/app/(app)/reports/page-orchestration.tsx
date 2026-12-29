import { AccountCompletionGate } from "@/components/account/account-completion-gate";
import { ReportsFiles } from "@/components/reports/reports-files";
import { ReportsLibrary } from "@/components/reports/reports-library";
import { PersonalAiFootprintContent } from "@/components/reports/personal-ai-footprint-content";
import { ReportsServiceQuotas } from "@/components/reports/reports-service-quotas";
import { DeferredReportPdfAudit } from "@/components/reports/deferred-report-pdf-audit";
import { ReportsPageV2Layout } from "@/components/reports/page-sections/reports-page-v2-layout";
import { getCurrentUserIdentity, getCurrentUserRoleLabel } from "@/lib/authz";
import { getSafeAuthSession } from "@/lib/auth/safe-session";
import { loadAccountCompletionGateState } from "@/lib/auth/account-completion-gate";
import { getServerLocale } from "@/lib/server-preferences";
import { getProfileLabel, getProfilePrimaryAction, getProfileSecondaryAction, toProfile } from "@/lib/profiles";
import { buildReportsSummaryKpis } from "@/lib/reports/page-data";
import { loadReportsQuotaProjection } from "./reports-quota-projection";
import {
  buildAnonymousGenerationContent,
  buildReportsAnalysisContent,
  buildReportsAnalysisUnavailableContent,
  buildReportsGenerationContent,
  buildReportsPublicSummaryContent,
} from "./page-content";
import { resolveReportsGenerationContext } from "./page-generation-context";
import {
  loadReportsAnalysisPage,
  loadReportsExportAvailability,
  loadReportsFilesPage,
  loadReportsGenerationPage,
  loadReportsLibraryPage,
  loadReportsPublicSummaryPage,
} from "./page-loaders";
import type { ReportsResumeStatus } from "@/components/reports/web-document/reports-web-document.types";
import type { Locale } from "@/lib/ui/preferences";

export type ReportsPageSearchParams = {
  tab?: string;
  section?: string;
  files?: string;
  library?: string;
  actionId?: string;
  resumeId?: string;
  detail?: string;
};

type ReportsPageContext = {
  userId: string | null;
  clerkReachable: boolean;
  locale: Locale;
  accountCompletion: Awaited<ReturnType<typeof loadAccountCompletionGateState>> | null;
  role: Awaited<ReturnType<typeof getCurrentUserRoleLabel>> | "anonymous";
  identity: Awaited<ReturnType<typeof getCurrentUserIdentity>> | null;
};

type ReportsAuthenticatedTabParams = {
  tab: "generation" | "analysis" | "empreinte-ia" | "quotas" | "pdf-audit";
  section?: string;
  files?: string;
  library?: string;
  detail: boolean;
  actionId?: string;
  resumeId?: string;
  userId: string;
  accountCompletion: ReportsPageContext["accountCompletion"];
  clerkReachable: boolean;
  locale: Locale;
  role: ReportsPageContext["role"];
  identity: ReportsPageContext["identity"];
};

export async function loadReportsPageContext(): Promise<ReportsPageContext> {
  const [{ userId, clerkReachable }, locale] = await Promise.all([getSafeAuthSession(), getServerLocale()]);
  const accountCompletion = userId
    ? await loadAccountCompletionGateState({ userId, clerkReachable }).catch(() => null)
    : null;
  const role = userId && clerkReachable ? await getCurrentUserRoleLabel().catch(() => "anonymous" as const) : "anonymous" as const;
  const identity = accountCompletion || !userId ? null : await getCurrentUserIdentity({ userId }).catch(() => null);
  return { userId, clerkReachable, locale, accountCompletion, role, identity };
}

export async function renderReportsAnonymousTab(tab: "generation" | "analysis" | "empreinte-ia" | "quotas" | "pdf-audit", clerkReachable: boolean, section?: string, locale: Locale = "fr", filesParam?: string, libraryParam?: string) {
  if (tab === "pdf-audit") {
    return <ReportsPageV2Layout activeTab={tab} locale={locale} pdfAuditContent={<DeferredReportPdfAudit locale={locale} />} />;
  }
  if (tab === "empreinte-ia") return <ReportsPageV2Layout activeTab={tab} locale={locale} aiFootprintContent={<PersonalAiFootprintContent locale={locale} />} />;
  if (tab === "quotas") return <ReportsPageV2Layout activeTab={tab} locale={locale} quotasContent={<ReportsServiceQuotas data={await loadReportsQuotaProjection()} isFrench={locale === "fr"} />} />;
  if (tab === "generation") {
    const lockedContent = buildAnonymousGenerationContent(clerkReachable);
    const filesOpen = filesParam === "1" || section === "files";
    const libraryOpen = libraryParam === "1" || section === "library";
    const library = libraryOpen ? await loadReportsLibraryPage() : null;
    const toggleHref = (files: boolean, open: boolean) => {
      const query = new URLSearchParams({ tab: "generation" });
      if (files ? open : filesOpen) query.set("files", "1");
      if (files ? libraryOpen : open) query.set("library", "1");
      return `?${query.toString()}`;
    };
    return <ReportsPageV2Layout activeTab={tab} locale={locale} generationContent={lockedContent}
      filesSection={<details open={filesOpen} className="rounded-xl border p-4"><summary className="cursor-pointer text-lg font-bold"><a href={toggleHref(true, !filesOpen)} aria-expanded={filesOpen}>Mes fichiers</a></summary>{filesOpen ? lockedContent : null}</details>}
      librarySection={<details open={libraryOpen} className="rounded-xl border p-4"><summary className="cursor-pointer text-lg font-bold"><a href={toggleHref(false, !libraryOpen)} aria-expanded={libraryOpen}>Tous les fichiers</a></summary>{library ? <ReportsLibrary initialPage={library.page} initialAvailability={library.availability} /> : null}</details>} />;
  }
  const publicSummary = await loadReportsPublicSummaryPage();
  return <ReportsPageV2Layout activeTab="analysis" locale={locale} analysisContent={buildReportsPublicSummaryContent(publicSummary)} />;
}

async function renderAuthenticatedGenerationTab(params: ReportsAuthenticatedTabParams) {
  const generationContext = await resolveReportsGenerationContext({ requestedActionId: params.actionId?.trim() || null, resumeId: params.resumeId?.trim() || null, userId: params.userId });
  const reportRole = params.identity?.userId === params.userId ? params.identity.role : "benevole";
  const { generationData, resumeContext, dailyExportAvailability, reportQuota } = await loadReportsGenerationPage({ userId: params.userId, role: reportRole, context: generationContext });
  const activeSingleAction = resumeContext.config?.scope?.kind === "single_action" ? resumeContext.singleAction : generationContext.singleAction;
  const generationContent = buildReportsGenerationContent({ generationData, dailyExportAvailability, reportQuota, reportRole, locale: params.locale, singleAction: activeSingleAction, singleActionError: generationContext.singleActionError, resumeConfig: resumeContext.config, resumeStatus: resumeContext.status as ReportsResumeStatus });
  const filesOpen = params.files === "1" || params.section === "files";
  const libraryOpen = params.library === "1" || params.section === "library";
  const filesContent = filesOpen ? await loadReportsFilesPage(params.userId).then((result) => <ReportsFiles initialPage={result.page} initialAvailability={result.availability} />) : null;
  const libraryContent = libraryOpen ? await loadReportsLibraryPage().then((result) => <ReportsLibrary initialPage={result.page} initialAvailability={result.availability} />) : null;
  const preserved = new URLSearchParams();
  if (params.actionId) preserved.set("actionId", params.actionId);
  if (params.resumeId) preserved.set("resumeId", params.resumeId);
  if (params.detail) preserved.set("detail", "1");
  const sectionHref = (files: boolean, open: boolean) => { const query = new URLSearchParams({ tab: "generation" }); if (files ? open : filesOpen) query.set("files", "1"); if (files ? libraryOpen : open) query.set("library", "1"); preserved.forEach((value, key) => query.set(key, value)); return `?${query.toString()}`; };
  return <ReportsPageV2Layout activeTab="generation" locale={params.locale} preservedParams={{ actionId: params.actionId, resumeId: params.resumeId, detail: params.detail }} generationContent={<AccountCompletionGate state={params.accountCompletion}>{generationContent}</AccountCompletionGate>} filesSection={<details open={filesOpen} className="rounded-xl border p-4"><summary className="cursor-pointer text-lg font-bold"><a href={sectionHref(true, !filesOpen)} aria-expanded={filesOpen}>{params.locale === "fr" ? "Mes fichiers" : "My files"}</a></summary>{filesOpen ? <AccountCompletionGate state={params.accountCompletion}>{filesContent}</AccountCompletionGate> : null}</details>} librarySection={<details open={libraryOpen} className="rounded-xl border p-4"><summary className="cursor-pointer text-lg font-bold"><a href={sectionHref(false, !libraryOpen)} aria-expanded={libraryOpen}>{params.locale === "fr" ? "Tous les fichiers" : "All files"}</a></summary>{libraryContent}</details>} />;
}

async function renderAuthenticatedAnalysisTab(params: ReportsAuthenticatedTabParams) {
  if (!params.detail) {
    const publicSummary = await loadReportsPublicSummaryPage();
    return <AccountCompletionGate state={params.accountCompletion}><ReportsPageV2Layout activeTab="analysis" locale={params.locale} analysisContent={buildReportsPublicSummaryContent(publicSummary, true)} /></AccountCompletionGate>;
  }
  const analysisResult = await loadReportsAnalysisPage();
  const reportRole = params.identity?.userId === params.userId ? params.identity.role : params.role === "anonymous" ? "benevole" : params.role;
  const dailyExportAvailability = await loadReportsExportAvailability(params.userId, reportRole);
  const authorizationRole = params.role === "anonymous" ? "benevole" : params.role;
  const profile = params.accountCompletion?.currentProfile ?? params.identity?.activeProfile ?? toProfile(authorizationRole);
  const roleLabel = getProfileLabel(profile, params.locale);
  const analysisContent = analysisResult.availability === "unavailable"
    ? buildReportsAnalysisUnavailableContent()
    : buildReportsAnalysisContent({ locale: params.locale, roleLabel, primaryAction: getProfilePrimaryAction(profile), secondaryAction: getProfileSecondaryAction(profile), summaryKpis: buildReportsSummaryKpis(analysisResult.data.overview), overview: analysisResult.data.overview, communityEventsAvailability: analysisResult.data.communityEventsAvailability, report: analysisResult.data.report, monthlyData: analysisResult.data.monthlyData, dailyExportAvailability });
  return <AccountCompletionGate state={params.accountCompletion}><ReportsPageV2Layout activeTab="analysis" locale={params.locale} analysisContent={analysisContent} /></AccountCompletionGate>;
}

export async function renderReportsAuthenticatedTab(params: ReportsAuthenticatedTabParams) {
  if (params.tab === "generation") return renderAuthenticatedGenerationTab(params);
  if (params.tab === "empreinte-ia") return <ReportsPageV2Layout activeTab={params.tab} locale={params.locale} aiFootprintContent={<PersonalAiFootprintContent locale={params.locale} />} />;
  if (params.tab === "quotas") return <ReportsPageV2Layout activeTab={params.tab} locale={params.locale} quotasContent={<ReportsServiceQuotas data={await loadReportsQuotaProjection()} isFrench={params.locale === "fr"} />} />;
  if (params.tab === "pdf-audit") {
    return <ReportsPageV2Layout activeTab={params.tab} locale={params.locale} pdfAuditContent={<DeferredReportPdfAudit locale={params.locale} />} />;
  }
  return renderAuthenticatedAnalysisTab(params);
}
