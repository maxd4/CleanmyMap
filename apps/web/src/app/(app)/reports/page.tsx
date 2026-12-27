import type { Metadata } from "next";
import { buildPageMetadata } from "@/lib/metadata";
import { resolveReportsTab } from "@/components/reports/page-sections/reports-page-tabs";
import {
  loadReportsPageContext,
  renderReportsAuthenticatedTab,
  renderReportsAnonymousTab,
  type ReportsPageSearchParams,
} from "./page-orchestration";

type ReportsPageProps = { searchParams: Promise<ReportsPageSearchParams> };
type ReportsPageContext = Awaited<ReturnType<typeof loadReportsPageContext>>;

export const metadata: Metadata = buildPageMetadata("/reports", {
  title: "Rapports d'impact",
  description: "Analysez les données de nettoyage participatif, les indicateurs d'impact calculés par proxy et la qualité des données.",
  robots: { index: true, follow: true },
});

function renderReportsPage(context: ReportsPageContext, resolvedSearchParams: ReportsPageSearchParams) {
  const activeTab = resolveReportsTab(resolvedSearchParams.tab);
  const section = resolvedSearchParams.section ?? (resolvedSearchParams.tab === "files" ? "files" : resolvedSearchParams.tab === "library" ? "library" : undefined);
  if (!context.userId) return renderReportsAnonymousTab(activeTab, context.clerkReachable, section, context.locale, resolvedSearchParams.files, resolvedSearchParams.library);
  return renderReportsAuthenticatedTab({
    tab: activeTab,
    section,
    files: resolvedSearchParams.files,
    library: resolvedSearchParams.library,
    detail: resolvedSearchParams.detail === "1",
    actionId: resolvedSearchParams.actionId,
    resumeId: resolvedSearchParams.resumeId,
    userId: context.userId,
    accountCompletion: context.accountCompletion,
    clerkReachable: context.clerkReachable,
    locale: context.locale,
    role: context.role,
    identity: context.identity,
  });
}

export default async function ReportsPage({ searchParams }: ReportsPageProps) {
  const [context, resolvedSearchParams] = await Promise.all([loadReportsPageContext(), searchParams]);
  return renderReportsPage(context, resolvedSearchParams);
}
