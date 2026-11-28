import { beforeEach, describe, expect, it, vi } from "vitest";

const { readOrganization, assertOrganizationReportScopeAccess, getOrganizationReportGenerationSnapshotById, getReportGenerationSnapshotById, listOrganizationReportGenerationHistoryPage } = vi.hoisted(() => ({
  readOrganization: vi.fn(), assertOrganizationReportScopeAccess: vi.fn(), getOrganizationReportGenerationSnapshotById: vi.fn(), getReportGenerationSnapshotById: vi.fn(), listOrganizationReportGenerationHistoryPage: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/organizations/service", () => ({ OrganizationServiceError: class OrganizationServiceError extends Error { constructor(public status: number) { super(); } }, readOrganization }));
vi.mock("@/lib/organizations/report", () => ({ assertOrganizationReportScopeAccess }));
vi.mock("./report-generation-history-store", () => ({ getOrganizationReportGenerationSnapshotById, getReportGenerationSnapshotById, listOrganizationReportGenerationHistoryPage, InvalidReportGenerationSnapshotError: class InvalidReportGenerationSnapshotError extends Error {} }));
vi.mock("./report-generation-payload", () => ({ InvalidReportGenerationSnapshotError: class InvalidReportGenerationSnapshotError extends Error {} }));

import { getAccessibleReportGenerationSnapshot, listAccessibleOrganizationReportHistory, revalidateOrganizationReportScope } from "./organization-report-history-access";

const orgId = "00000000-0000-4000-8000-000000000001";
const siteId = "00000000-0000-4000-8000-000000000002";
const reportId = "00000000-0000-4000-8000-000000000003";
const scope = { organizationId: orgId, siteId, campaignId: null, from: "2026-01-01", to: "2026-12-31" };
const record = { id: reportId, scopeKind: "organization", scopeValue: orgId, organizationScope: scope };
const history = { rows: [{ id: reportId }], page: 1, pageSize: 12, total: 1, hasNextPage: false, hasPreviousPage: false };

beforeEach(() => {
  vi.clearAllMocks();
  readOrganization.mockResolvedValue({ role: "manager", site_id: null });
  assertOrganizationReportScopeAccess.mockResolvedValue({ actionCount: 1 });
  getReportGenerationSnapshotById.mockResolvedValue(null);
  getOrganizationReportGenerationSnapshotById.mockResolvedValue(record);
  listOrganizationReportGenerationHistoryPage.mockResolvedValue(history);
});

describe("organization report history authorization", () => {
  it("lets another currently authorized manager read a creator's private snapshot", async () => {
    await expect(getAccessibleReportGenerationSnapshot("manager-2", reportId)).resolves.toBe(record);
    expect(assertOrganizationReportScopeAccess).toHaveBeenCalledWith("manager-2", scope);
  });

  it("returns no snapshot for an absent generation and rejects malformed private metadata", async () => {
    getOrganizationReportGenerationSnapshotById.mockResolvedValueOnce(null);
    await expect(getAccessibleReportGenerationSnapshot("manager", reportId)).resolves.toBeNull();
    getOrganizationReportGenerationSnapshotById.mockResolvedValueOnce({ ...record, organizationScope: undefined });
    await expect(getAccessibleReportGenerationSnapshot("manager", reportId)).rejects.toThrow();
  });

  it("does not impose organization permissions on non-organization snapshots", async () => {
    getReportGenerationSnapshotById.mockResolvedValueOnce({ ...record, scopeKind: "global" });
    await expect(getAccessibleReportGenerationSnapshot("owner", reportId)).resolves.toMatchObject({ scopeKind: "global" });
    expect(readOrganization).not.toHaveBeenCalled();
  });

  it("rejects revoked members and site managers whose report scope is not their assigned site", async () => {
    readOrganization.mockResolvedValueOnce({ role: "member", site_id: null });
    await expect(getAccessibleReportGenerationSnapshot("member", reportId)).rejects.toMatchObject({ status: 403 });
    readOrganization.mockResolvedValueOnce({ role: "site_manager", site_id: "00000000-0000-4000-8000-000000000004" });
    await expect(getAccessibleReportGenerationSnapshot("local-manager", reportId)).rejects.toMatchObject({ status: 403 });
    expect(assertOrganizationReportScopeAccess).not.toHaveBeenCalled();
  });

  it("fails closed when role changes during the historical scope revalidation", async () => {
    readOrganization.mockResolvedValueOnce({ role: "manager", site_id: null }).mockResolvedValueOnce({ role: "member", site_id: null });
    await expect(getAccessibleReportGenerationSnapshot("manager", reportId)).rejects.toMatchObject({ status: 409 });
  });

  it("revalidates the full organization scope for the PDF delivery boundary", async () => {
    await expect(revalidateOrganizationReportScope("manager-2", scope)).resolves.toBeUndefined();
    expect(assertOrganizationReportScopeAccess).toHaveBeenCalledWith("manager-2", scope);
    expect(readOrganization).toHaveBeenCalledTimes(2);
  });

  it("lists only the assigned site for a local manager and revalidates before returning metadata", async () => {
    readOrganization.mockResolvedValue({ role: "site_manager", site_id: siteId });
    await expect(listAccessibleOrganizationReportHistory("local-manager", orgId)).resolves.toBe(history);
    expect(listOrganizationReportGenerationHistoryPage).toHaveBeenCalledWith(orgId, siteId, {});
    expect(getOrganizationReportGenerationSnapshotById).toHaveBeenCalledWith(reportId);
  });

  it("rejects members from shared history and catches membership changes while listing", async () => {
    readOrganization.mockResolvedValueOnce({ role: "member", site_id: null });
    await expect(listAccessibleOrganizationReportHistory("member", orgId)).rejects.toMatchObject({ status: 403 });
    readOrganization.mockResolvedValueOnce({ role: "manager", site_id: null }).mockResolvedValueOnce({ role: "manager", site_id: null }).mockResolvedValueOnce({ role: "member", site_id: null });
    await expect(listAccessibleOrganizationReportHistory("manager", orgId)).rejects.toMatchObject({ status: 409 });
  });
});
