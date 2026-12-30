import "server-only";
import { assertDestructiveExecutionDisabled } from "@/lib/account-erasure/server";
import { getSupabaseAdminClient } from "@/lib/supabase/server";
import { removeReportPdfArtifacts } from "./report-generation-pdf-artifact-store";

type IdRow = {
  id: string;
};
type ArtifactRow = {
  id: string;
  storage_path: string;
  status: "rendering" | "ready" | "failed";
};
type ReportRow = {
  id: string;
  file_path: string;
  file_kind: string;
};

type ReportErasureBatch = {
  generations: number;
  reports: number;
  storageRemoved: number;
  complete: boolean;
  retryableErrors: string[];
  remainingStoragePaths: string[];
};

export type ReportErasureRepository = {
  listGenerationIds(owner: string, limit: number): Promise<string[]>;
  listReports(owner: string, limit: number): Promise<ReportRow[]>;
  listForeignReportPaths(owner: string, paths: string[]): Promise<string[]>;
  revokePublications(ids: string[]): Promise<void>;
  revokeShares(ids: string[]): Promise<void>;
  cancelRenderingArtifacts(ids: string[]): Promise<void>;
  listArtifacts(ids: string[]): Promise<ArtifactRow[]>;
  deletePublications(ids: string[]): Promise<void>;
  deleteShares(ids: string[]): Promise<void>;
  deleteArtifacts(ids: string[]): Promise<void>;
  deleteGenerations(owner: string, ids: string[]): Promise<void>;
  deleteReports(owner: string, ids: string[]): Promise<void>;
  hasGeneration(owner: string): Promise<boolean>;
  hasReport(owner: string): Promise<boolean>;
};

function requireNoError(error: unknown): void {
  if (error) throw error;
}

function createReadOperations(client: ReturnType<typeof getSupabaseAdminClient>) {
  return {
    async listGenerationIds(owner: string, limit: number) {
      const { data, error } = await client.from("report_generations").select("id").eq("created_by_clerk_id", owner).order("id").limit(limit);
      requireNoError(error);
      return ((data ?? []) as IdRow[]).map((row) => row.id);
    },
    async listReports(owner: string, limit: number) {
      const { data, error } = await client.from("reports").select("id, file_path, file_kind").eq("owner_clerk_id", owner).order("id").limit(limit);
      requireNoError(error);
      return (data ?? []) as ReportRow[];
    },
    async listForeignReportPaths(owner: string, paths: string[]) {
      if (!paths.length) return [];
      const [reports, artifacts] = await Promise.all([
        client.from("reports").select("file_path").in("file_path", paths).neq("owner_clerk_id", owner),
        client.from("report_generation_pdf_artifacts").select("storage_path").in("storage_path", paths).neq("created_by_clerk_id", owner),
      ]);
      requireNoError(reports.error);
      requireNoError(artifacts.error);
      const reportPaths = ((reports.data ?? []) as Array<{ file_path: string }>).map((row) => row.file_path);
      const artifactPaths = ((artifacts.data ?? []) as Array<{ storage_path: string }>).map((row) => row.storage_path);
      return [...new Set([...reportPaths, ...artifactPaths])];
    },
    async listArtifacts(ids: string[]) {
      if (!ids.length) return [];
      const { data, error } = await client.from("report_generation_pdf_artifacts").select("id, storage_path, status").in("generation_id", ids);
      requireNoError(error);
      return (data ?? []) as ArtifactRow[];
    },
    async hasGeneration(owner: string) {
      const { data, error } = await client.from("report_generations").select("id").eq("created_by_clerk_id", owner).limit(1).maybeSingle();
      requireNoError(error);
      return Boolean(data);
    },
    async hasReport(owner: string) {
      const { data, error } = await client.from("reports").select("id").eq("owner_clerk_id", owner).limit(1).maybeSingle();
      requireNoError(error);
      return Boolean(data);
    },
  };
}

function createMutationOperations(client: ReturnType<typeof getSupabaseAdminClient>) {
  return {
    async revokePublications(ids: string[]) {
      if (!ids.length) return;
      const { error } = await client.from("report_generation_publications").update({ revoked_at: new Date().toISOString() }).in("generation_id", ids).is("revoked_at", null);
      requireNoError(error);
    },
    async revokeShares(ids: string[]) {
      if (!ids.length) return;
      const { error } = await client.from("report_generation_pdf_shares").update({ revoked_at: new Date().toISOString() }).in("generation_id", ids).is("revoked_at", null);
      requireNoError(error);
    },
    async cancelRenderingArtifacts(ids: string[]) {
      if (!ids.length) return;
      const { error } = await client.from("report_generation_pdf_artifacts").update({ status: "failed", last_error_code: "account_erasure_cancelled", updated_at: new Date().toISOString() }).in("generation_id", ids).eq("status", "rendering");
      requireNoError(error);
    },
    async deletePublications(ids: string[]) {
      if (!ids.length) return;
      const { error } = await client.from("report_generation_publications").delete().in("generation_id", ids);
      requireNoError(error);
    },
    async deleteShares(ids: string[]) {
      if (!ids.length) return;
      const { error } = await client.from("report_generation_pdf_shares").delete().in("generation_id", ids);
      requireNoError(error);
    },
    async deleteArtifacts(ids: string[]) {
      if (!ids.length) return;
      const { error } = await client.from("report_generation_pdf_artifacts").delete().in("id", ids);
      requireNoError(error);
    },
    async deleteGenerations(owner: string, ids: string[]) {
      if (!ids.length) return;
      const { error } = await client.from("report_generations").delete().eq("created_by_clerk_id", owner).in("id", ids);
      requireNoError(error);
    },
    async deleteReports(owner: string, ids: string[]) {
      if (!ids.length) return;
      const { error } = await client.from("reports").delete().eq("owner_clerk_id", owner).in("id", ids);
      requireNoError(error);
    },
  };
}

function createRepository(): ReportErasureRepository {
  const client = getSupabaseAdminClient();
  return { ...createReadOperations(client), ...createMutationOperations(client) };
}

function validLimit(limit: number | undefined): number {
  if (limit === undefined) return 25;
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new RangeError("Report erasure limit must be an integer from 1 to 100.");
  return limit;
}

function normalizedOwner(owner: string): string {
  const value = owner.trim();
  if (!value || value.length > 255) throw new TypeError("A valid target Clerk id is required.");
  return value;
}

function assertReportErasureExecutionAllowed(params: {
  repository?: ReportErasureRepository;
  testExecutionGuard?: () => void;
}): void {
  if (params.testExecutionGuard && !params.repository) {
    throw new TypeError("A synthetic report erasure repository is required for the test execution guard.");
  }
  (params.testExecutionGuard ?? assertDestructiveExecutionDisabled)();
}

async function deleteReportErasureRows(params: {
  repository: ReportErasureRepository;
  owner: string;
  generationIds: string[];
  artifacts: ArtifactRow[];
  reports: ReportRow[];
}): Promise<void> {
  const { repository, owner, generationIds, artifacts, reports } = params;
  if (generationIds.length) {
    await repository.deletePublications(generationIds);
    await repository.deleteShares(generationIds);
  }
  if (artifacts.length) await repository.deleteArtifacts(artifacts.map((artifact) => artifact.id));
  if (generationIds.length) await repository.deleteGenerations(owner, generationIds);
  if (reports.length) await repository.deleteReports(owner, reports.map((report) => report.id));
}

export async function dryRunReportAccountErasure(params: {
  targetClerkId: string;
  limit?: number;
  repository?: ReportErasureRepository;
}): Promise<{ generations: number; reports: number; bounded: true }> {
  const owner = normalizedOwner(params.targetClerkId);
  const limit = validLimit(params.limit);
  const repository = params.repository ?? createRepository();
  const [generations, reports] = await Promise.all([
    repository.listGenerationIds(owner, limit),
    repository.listReports(owner, limit),
  ]);
  return { generations: generations.length, reports: reports.length, bounded: true };
}

export async function executeReportAccountErasure(params: {
  targetClerkId: string;
  limit?: number;
  repository?: ReportErasureRepository;
  /** Test-only seam; use only with a fully synthetic repository, never from a request handler. */
  testExecutionGuard?: () => void;
}): Promise<ReportErasureBatch> {
  const owner = normalizedOwner(params.targetClerkId);
  const limit = validLimit(params.limit);
  assertReportErasureExecutionAllowed(params);
  const repository = params.repository ?? createRepository();
  const generationIds = await repository.listGenerationIds(owner, limit);
  const reports = await repository.listReports(owner, limit);
  await repository.revokePublications(generationIds);
  await repository.revokeShares(generationIds);
  await repository.cancelRenderingArtifacts(generationIds);
  const artifacts = await repository.listArtifacts(generationIds);
  const foreignPaths = await repository.listForeignReportPaths(owner, [
    ...reports.map((report) => report.file_path),
    ...artifacts.map((artifact) => artifact.storage_path),
  ]);
  const safeLegacyPaths = reports.map((report) => report.file_path).filter((path) => !foreignPaths.includes(path));
  let storageRemoved = 0;
  const retryableErrors: string[] = [];
  const failedStoragePaths: string[] = [];
  const sharedArtifactPaths = artifacts.map((artifact) => artifact.storage_path).filter((path) => foreignPaths.includes(path));
  if (sharedArtifactPaths.length) retryableErrors.push("Storage paths remain referenced by another report owner.");
  const removablePaths = [...new Set([
    ...artifacts.map((artifact) => artifact.storage_path).filter((path) => !foreignPaths.includes(path)),
    ...safeLegacyPaths,
  ])];
  for (const path of removablePaths) {
    try {
      await removeReportPdfArtifacts([path]);
      storageRemoved += 1;
    } catch (error) {
      failedStoragePaths.push(path);
      retryableErrors.push(error instanceof Error ? error.message : "Report PDF Storage removal failed.");
    }
  }
  if (retryableErrors.length === 0) await deleteReportErasureRows({ repository, owner, generationIds, artifacts, reports });
  const [hasGeneration, hasReport] = await Promise.all([repository.hasGeneration(owner), repository.hasReport(owner)]);
  return {
    generations: generationIds.length,
    reports: reports.length,
    storageRemoved,
    complete: !hasGeneration && !hasReport && retryableErrors.length === 0,
    retryableErrors,
    remainingStoragePaths: [...new Set([...sharedArtifactPaths, ...failedStoragePaths])],
  };
}

export async function verifyReportAccountErasure(params: {
  targetClerkId: string;
  repository?: ReportErasureRepository;
}): Promise<{ complete: boolean; residualGenerations: boolean; residualReports: boolean }> {
  const owner = normalizedOwner(params.targetClerkId);
  const repository = params.repository ?? createRepository();
  const [residualGenerations, residualReports] = await Promise.all([repository.hasGeneration(owner), repository.hasReport(owner)]);
  return { complete: !residualGenerations && !residualReports, residualGenerations, residualReports };
}
