import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { report as governanceReportPayload } from "@/lib/governance/governance-monthly-report.fixtures";
import type { GovernanceMonthlyReportRecord } from "@/lib/governance/governance-monthly-report-store";

const mocks = vi.hoisted(() => ({
  userId: null as string | null,
  activeRole: "benevole",
  listGovernanceMonthlyReports: vi.fn(async (): Promise<GovernanceMonthlyReportRecord[]> => []),
  loadVisionTrainingMetrics: vi.fn(async () => null),
}));

vi.mock("@/lib/auth/safe-session", () => ({
  getSafeAuthSession: vi.fn(async () => ({ userId: mocks.userId })),
}));
vi.mock("@/lib/authz", () => ({
  getCurrentUserEffectiveAccess: vi.fn(async () => ({
    canAccessAdminPage: mocks.activeRole === "admin" || mocks.activeRole === "max",
  })),
}));
vi.mock("@/lib/governance/governance-monthly-report-store", () => ({
  listGovernanceMonthlyReports: mocks.listGovernanceMonthlyReports,
}));
vi.mock("@/lib/admin/vision-training-service", () => ({
  loadVisionTrainingMetrics: mocks.loadVisionTrainingMetrics,
}));
vi.mock("@/lib/ui/page-families", () => ({ resolvePageFamily: () => "admin" }));
vi.mock("@/components/ui/admin-access-state", () => ({
  AdminAccessState: () => <div data-testid="admin-access-denied">Accès refusé</div>,
}));
vi.mock("@/components/ui/cmm-section", () => ({
  CmmPageLayout: ({ children }: { children: React.ReactNode }) => <main>{children}</main>,
  CmmSectionGroup: ({ children }: { children: React.ReactNode }) => <section>{children}</section>,
}));
vi.mock("@/components/ui/page-header", () => ({
  PageHeader: ({ title }: { title: string }) => <h1>{title}</h1>,
}));
vi.mock("@/components/admin/codex-usage-panel", () => ({ DeferredCodexUsagePanel: () => null }));
vi.mock("@/components/admin/environmental-impact-capture-panel", () => ({ EnvironmentalImpactCapturePanel: () => null }));
vi.mock("@/components/admin/free-plan-services-panel", () => ({ FreePlanServicesPanel: () => null }));
vi.mock("@/components/admin/vision-training-panel", () => ({ VisionTrainingPanel: () => null }));
vi.mock("@/components/dashboard/deferred-storage-usage-panel", () => ({ DeferredStorageUsagePanel: () => null }));
vi.mock("@/components/dashboard/system-status-panel", () => ({ SystemStatusPanel: () => null }));

import AdminServicesPage from "./page";

describe("AdminServicesPage authorization before privileged reads", () => {
  beforeEach(() => {
    mocks.userId = null;
    mocks.activeRole = "benevole";
    mocks.listGovernanceMonthlyReports.mockClear();
    mocks.loadVisionTrainingMetrics.mockClear();
  });

  it("does not read governance reports for anonymous visitors", async () => {
    const markup = renderToStaticMarkup(await AdminServicesPage());

    expect(markup).toContain("Accès refusé");
    expect(mocks.listGovernanceMonthlyReports).not.toHaveBeenCalled();
    expect(mocks.loadVisionTrainingMetrics).not.toHaveBeenCalled();
  });

  it.each(["benevole", "coordinateur", "scientifique", "entreprise", "elu"] as const)(
    "does not read governance reports for active role %s",
    async (activeRole) => {
      mocks.userId = `user-${activeRole}`;
      mocks.activeRole = activeRole;

      const markup = renderToStaticMarkup(await AdminServicesPage());

      expect(markup).toContain("Accès refusé");
      expect(mocks.listGovernanceMonthlyReports).not.toHaveBeenCalled();
      expect(mocks.loadVisionTrainingMetrics).not.toHaveBeenCalled();
    },
  );

  it.each(["admin", "max"] as const)(
    "loads the report after server access permits active role %s",
    async (activeRole) => {
      mocks.userId = `user-${activeRole}`;
      mocks.activeRole = activeRole;

      const markup = renderToStaticMarkup(await AdminServicesPage());

      expect(markup).toContain("Santé des services");
      expect(mocks.listGovernanceMonthlyReports).toHaveBeenCalledOnce();
      expect(mocks.listGovernanceMonthlyReports).toHaveBeenCalledWith(3);
      expect(mocks.loadVisionTrainingMetrics).toHaveBeenCalledOnce();
    },
  );

  it("renders the latest governance report and its monthly PDF link", async () => {
    mocks.userId = "user-admin";
    mocks.activeRole = "admin";
    mocks.listGovernanceMonthlyReports.mockResolvedValueOnce([{
      id: "report-2026-05",
      reportKey: "2026-05",
      reportMonth: "2026-05-01",
      generatedAt: "2026-05-20T12:00:00.000Z",
      version: "1",
      title: "Rapport mensuel",
      payload: governanceReportPayload,
    }]);

    const markup = renderToStaticMarkup(await AdminServicesPage());

    expect(markup).toContain("Archive mai 2026");
    expect(markup).toContain("Télécharger le PDF");
    expect(markup).toContain('href="/api/reports/governance-monthly?month=2026-05-01"');
    expect(markup).toContain("Stockage total");
  });
});
