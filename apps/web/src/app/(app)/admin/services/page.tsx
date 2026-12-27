import { AdminAccessState } from "@/components/ui/admin-access-state";
import { getCurrentUserEffectiveAccess } from "@/lib/authz";
import { loadVisionTrainingMetrics } from "@/lib/admin/vision-training-service";
import { listGovernanceMonthlyReports } from "@/lib/governance/governance-monthly-report-store";
import { getSafeAuthSession } from "@/lib/auth/safe-session";
import { resolvePageFamily } from "@/lib/ui/page-families";
import { AdminServicesDashboard } from "./admin-services-dashboard";

function renderAdminServicesAccessDenied() {
  return (
    <div className="min-h-screen bg-[radial-gradient(ellipse_at_top,_rgba(255,249,243,0.98)_0%,_rgba(246,239,228,0.96)_48%,_rgba(238,231,219,0.98)_100%)] px-4 py-8 sm:px-6 lg:px-8">
      <div className="mx-auto flex max-w-4xl items-center justify-center">
        <AdminAccessState className="w-full" />
      </div>
    </div>
  );
}

export default async function AdminServicesPage() {
  const { userId } = await getSafeAuthSession();
  const pageFamily = resolvePageFamily("/admin/services");
  if (!userId) return renderAdminServicesAccessDenied();

  const access = await getCurrentUserEffectiveAccess();
  if (!access.canAccessAdminPage) return renderAdminServicesAccessDenied();

  const governanceReports = await listGovernanceMonthlyReports(3).catch(() => []);
  const visionTrainingMetrics = await loadVisionTrainingMetrics();
  return (
    <AdminServicesDashboard
      pageFamily={pageFamily}
      governanceReports={governanceReports}
      visionTrainingMetrics={visionTrainingMetrics}
    />
  );
}
