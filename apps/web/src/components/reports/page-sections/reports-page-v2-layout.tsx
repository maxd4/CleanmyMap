import type { ReactNode } from "react";
import { CmmButton, CmmButtonGroup } from "@/components/ui/cmm-button";
import { CmmGrid, CmmGridItem } from "@/components/ui/cmm-grid";
import { PageHeader } from "@/components/ui/page-header";
import { resolvePageFamily } from "@/lib/ui/page-families";
import { ReportsPageTabs } from "./reports-page-tabs";
import type { ReportsPageTabId } from "./reports-page-tabs";
import type { Locale } from "@/lib/ui/preferences";
import { MyEnvironmentalEngagements } from "@/components/pilotage/my-environmental-engagements";

type ReportsPageV2LayoutProps = {
  activeTab: ReportsPageTabId;
  generationContent?: ReactNode;
  analysisContent?: ReactNode;
  aiFootprintContent?: ReactNode;
  quotasContent?: ReactNode;
  pdfAuditContent?: ReactNode;
  filesSection?: ReactNode;
  librarySection?: ReactNode;
  locale?: Locale;
  preservedParams?: { actionId?: string; resumeId?: string; detail?: boolean };
};

export function ReportsPageV2Layout({
  activeTab,
  generationContent,
  analysisContent,
  aiFootprintContent,
  quotasContent,
  pdfAuditContent,
  filesSection,
  librarySection,
  locale = "fr",
  preservedParams,
}: ReportsPageV2LayoutProps) {
  const pageFamily = resolvePageFamily("/reports");

  return (
    <CmmGrid data-rubrique-report-root contentClassName="gap-4 lg:gap-6">
      <CmmGridItem span={{ mobile: 4, tablet: 6, desktop: 12 }}>
        <PageHeader
          family={pageFamily}
          title="Rapports d’impact"
          action={
            <CmmButtonGroup>
              <CmmButton href="/profil/engagement" tone="secondary" size="sm">
                Valoriser mon engagement
              </CmmButton>
              <CmmButton href="/impressions/rapport" tone="secondary" size="sm">
                {locale === "en" ? "Printable report" : "Rapport imprimable"}
              </CmmButton>
              <CmmButton href="/sections/climate" tone="tertiary" size="sm">
                {locale === "en" ? "Climate & Biodiversity impact" : "Impact Climat & Biodiversité"}
              </CmmButton>
            </CmmButtonGroup>
          }
          className="w-full"
        />
      </CmmGridItem>

      <CmmGridItem span={{ mobile: 4, tablet: 6, desktop: 12 }}>
        <ReportsPageTabs activeTab={activeTab} locale={locale} preservedParams={preservedParams} />
      </CmmGridItem>

      <CmmGridItem span={{ mobile: 4, tablet: 6, desktop: 12 }}>
        <div
          id={`reports-tabpanel-${activeTab}`}
          data-testid="reports-tab-content"
          className="min-w-0"
        >
          {activeTab === "generation"
            ? generationContent
            : activeTab === "analysis"
              ? analysisContent
            : activeTab === "empreinte-ia"
              ? aiFootprintContent
              : activeTab === "quotas"
                ? quotasContent
                : activeTab === "pdf-audit"
                  ? pdfAuditContent
                : null}
          {activeTab === "generation" ? <div className="mt-8 space-y-4">{filesSection}{librarySection}</div> : null}
          {activeTab === "analysis" ? <MyEnvironmentalEngagements locale={locale} /> : null}
        </div>
      </CmmGridItem>
    </CmmGrid>
  );
}
