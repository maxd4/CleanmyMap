import "server-only";
import { OrganizationServiceError, readOrganization } from "@/lib/organizations/service";
import { assertOrganizationReportScopeAccess } from "@/lib/organizations/report";
import type { OrganizationReportScope } from "@/lib/organizations/contracts";
import type { ReportGenerationHistoryFilters, ReportGenerationHistoryPage } from "./report-generation-history-contract";
import {
  getOrganizationReportGenerationSnapshotById,
  getReportGenerationSnapshotById,
  listOrganizationReportGenerationHistoryPage,
  type ReportGenerationSnapshotRecord,
} from "./report-generation-history-store";
import { InvalidReportGenerationSnapshotError } from "./report-generation-payload";

async function assertCurrentOrganizationReportScopeAccess(actor: string, scope: OrganizationReportScope): Promise<void> {
  const before = await readOrganization(actor, scope.organizationId, 0);
  if (before.role === "member") throw new OrganizationServiceError(403);
  if (before.role === "site_manager" && (scope.siteId !== before.site_id || scope.campaignId !== null)) {
    throw new OrganizationServiceError(403);
  }
  await assertOrganizationReportScopeAccess(actor, scope);
  const after = await readOrganization(actor, scope.organizationId, 0);
  if (before.role !== after.role || before.site_id !== after.site_id) throw new OrganizationServiceError(409);
}

async function assertCurrentOrganizationReportAccess(actor: string, generation: ReportGenerationSnapshotRecord): Promise<void> {
  if (generation.scopeKind !== "organization") return;
  const scope = generation.organizationScope;
  if (!scope || scope.organizationId !== generation.scopeValue) throw new InvalidReportGenerationSnapshotError();
  await assertCurrentOrganizationReportScopeAccess(actor, scope);
}

export async function getAccessibleReportGenerationSnapshot(
  actor: string,
  id: string,
): Promise<ReportGenerationSnapshotRecord | null> {
  let generation = await getReportGenerationSnapshotById(id, actor);
  if (!generation) generation = await getOrganizationReportGenerationSnapshotById(id);
  if (!generation) return null;
  await assertCurrentOrganizationReportAccess(actor, generation);
  return generation;
}

export async function listAccessibleOrganizationReportHistory(
  actor: string,
  organizationId: string,
  filters: ReportGenerationHistoryFilters = {},
): Promise<ReportGenerationHistoryPage> {
  const before = await readOrganization(actor, organizationId, 0);
  if (before.role === "member") throw new OrganizationServiceError(403);
  const siteFilter = before.role === "site_manager" ? before.site_id : undefined;
  const page = await listOrganizationReportGenerationHistoryPage(organizationId, siteFilter, filters);
  for (const row of page.rows) await getAccessibleReportGenerationSnapshot(actor, row.id);
  const after = await readOrganization(actor, organizationId, 0);
  if (before.role !== after.role || before.site_id !== after.site_id) throw new OrganizationServiceError(409);
  return page;
}

export async function revalidateOrganizationReportScope(actor: string, scope: OrganizationReportScope): Promise<void> {
  await assertCurrentOrganizationReportScopeAccess(actor, scope);
}
