import { EnvironmentalGoalAuditPanel } from "@/components/admin/environmental-goal-audit-panel";
import { DeferredCodexUsagePanel } from "@/components/admin/codex-usage-panel";
import { EnvironmentalImpactCapturePanel } from "@/components/admin/environmental-impact-capture-panel";
import { FreePlanServicesPanel } from "@/components/admin/free-plan-services-panel";
import { VisionTrainingPanel } from "@/components/admin/vision-training-panel";
import { DeferredStorageUsagePanel } from "@/components/dashboard/deferred-storage-usage-panel";
import { SystemStatusPanel } from "@/components/dashboard/system-status-panel";
import { CmmPageLayout, CmmSectionGroup } from "@/components/ui/cmm-section";
import { PageHeader } from "@/components/ui/page-header";
import type { GovernanceMonthlyReportRecord } from "@/lib/governance/governance-monthly-report-store";
import { GovernanceMonthlyReportPanel } from "./governance-monthly-report-panel";

type AdminServicesDashboardProps = {
  pageFamily: Parameters<typeof PageHeader>[0]["family"];
  governanceReports: GovernanceMonthlyReportRecord[];
  visionTrainingMetrics: Parameters<typeof VisionTrainingPanel>[0]["metrics"];
};

export function AdminServicesDashboard({
  pageFamily,
  governanceReports,
  visionTrainingMetrics,
}: AdminServicesDashboardProps) {
  return (
    <CmmPageLayout>
      <PageHeader
        family={pageFamily}
        title="Santé des services"
        subtitle="Visualisez l'état des intégrations critiques, optionnelles et externes de CleanMyMap, ainsi que la dérive du stockage Supabase et son historique mensuel."
      />
      <CmmSectionGroup>
        <div id="codex-usage"><DeferredCodexUsagePanel /></div>
        <div id="environmental-impact"><EnvironmentalImpactCapturePanel /></div>
        <EnvironmentalGoalAuditPanel />
        <VisionTrainingPanel metrics={visionTrainingMetrics} />
        <div id="free-plans"><FreePlanServicesPanel /></div>
        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
            <div>
              <p className="cmm-text-caption font-semibold uppercase tracking-[0.14em] cmm-text-muted">Supervision des intégrations</p>
              <h2 className="mt-2 text-3xl font-bold cmm-text-primary">Santé des services</h2>
              <p className="mt-3 max-w-2xl cmm-text-small leading-6 cmm-text-secondary">
                État des intégrations critiques, optionnelles et externes, et évolution mensuelle du stockage Supabase. Les données sont actualisées en temps réel.
              </p>
            </div>
          </div>
        </section>
        <div id="storage"><DeferredStorageUsagePanel /></div>
        <GovernanceMonthlyReportPanel reports={governanceReports} />
        <SystemStatusPanel />
      </CmmSectionGroup>
    </CmmPageLayout>
  );
}
