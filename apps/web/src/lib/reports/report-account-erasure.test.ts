import { beforeEach, describe, expect, it, vi } from "vitest";

const removeReportPdfArtifactsMock = vi.hoisted(() => vi.fn());
vi.mock("./report-generation-pdf-artifact-store", () => ({ removeReportPdfArtifacts: removeReportPdfArtifactsMock }));

import {
  dryRunReportAccountErasure,
  executeReportAccountErasure,
  verifyReportAccountErasure,
  type ReportErasureRepository,
} from "./report-account-erasure";

function makeRepository(): ReportErasureRepository & { calls: string[] } {
  const calls: string[] = [];
  return {
    listGenerationIds: vi.fn(async () => ["gen-a"]),
    listReports: vi.fn(async () => [{ id: "report-a", file_path: "old/a.pdf", file_kind: "pdf" }]),
    listForeignReportPaths: vi.fn(async () => []),
    revokePublications: vi.fn(async () => { calls.push("revoke-publications"); }),
    revokeShares: vi.fn(async () => { calls.push("revoke-shares"); }),
    cancelRenderingArtifacts: vi.fn(async () => { calls.push("cancel-rendering"); }),
    listArtifacts: vi.fn(async () => [{ id: "artifact-a", storage_path: "report-generations/gen-a/file.pdf", status: "ready" as const }]),
    deletePublications: vi.fn(async () => { calls.push("delete-publications"); }),
    deleteShares: vi.fn(async () => { calls.push("delete-shares"); }),
    deleteArtifacts: vi.fn(async () => { calls.push("delete-artifacts"); }),
    deleteGenerations: vi.fn(async () => { calls.push("delete-generations"); }),
    deleteReports: vi.fn(async () => { calls.push("delete-reports"); }),
    hasGeneration: vi.fn(async () => false),
    hasReport: vi.fn(async () => false),
    calls,
  } as ReportErasureRepository & { calls: string[] };
}

const allowSyntheticExecution = () => undefined;

function executeWithSyntheticRepository(repository: ReportErasureRepository, targetClerkId = "user-a") {
  return executeReportAccountErasure({ targetClerkId, repository, testExecutionGuard: allowSyntheticExecution });
}

describe("Reports account erasure handler", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    removeReportPdfArtifactsMock.mockResolvedValue(undefined);
  });

  it("keeps dry-run bounded and validates the target and limit", async () => {
    const repository = makeRepository();
    await expect(dryRunReportAccountErasure({ targetClerkId: " user-a ", limit: 1, repository })).resolves.toEqual({ generations: 1, reports: 1, bounded: true });
    await expect(dryRunReportAccountErasure({ targetClerkId: " ", repository })).rejects.toThrow("valid target Clerk id");
    await expect(dryRunReportAccountErasure({ targetClerkId: "user-a", limit: 101, repository })).rejects.toThrow(RangeError);
  });

  it.each([0, -1, 1.5])("rejects dry-run limit %s with RangeError", async (limit) => {
    await expect(dryRunReportAccountErasure({ targetClerkId: "user-a", limit })).rejects.toBeInstanceOf(RangeError);
  });

  it("keeps destructive execution disabled by default before reading or mutating", async () => {
    const repository = makeRepository();

    await expect(executeReportAccountErasure({ targetClerkId: "user-a", repository })).rejects.toThrow(/destructive execution is disabled/i);

    expect(repository.listGenerationIds).not.toHaveBeenCalled();
    expect(repository.deleteGenerations).not.toHaveBeenCalled();
    expect(removeReportPdfArtifactsMock).not.toHaveBeenCalled();
  });

  it("revokes and cancels before Storage, then deletes in FK order", async () => {
    const repository = makeRepository();
    removeReportPdfArtifactsMock.mockImplementation(async () => { repository.calls.push("storage"); });
    const result = await executeWithSyntheticRepository(repository);
    expect(repository.calls).toEqual([
      "revoke-publications", "revoke-shares", "cancel-rendering", "storage", "storage",
      "delete-publications", "delete-shares", "delete-artifacts", "delete-generations", "delete-reports",
    ]);
    expect(removeReportPdfArtifactsMock.mock.calls).toEqual([
      [["report-generations/gen-a/file.pdf"]],
      [["old/a.pdf"]],
    ]);
    expect(result.complete).toBe(true);
  });

  it("retains metadata after a transient Storage error so execute can resume", async () => {
    const repository = makeRepository();
    removeReportPdfArtifactsMock.mockRejectedValueOnce(new Error("temporary Storage outage"));
    const result = await executeWithSyntheticRepository(repository);
    expect(result.complete).toBe(false);
    expect(result.retryableErrors).toEqual(["temporary Storage outage"]);
    expect(result.remainingStoragePaths).toEqual(["report-generations/gen-a/file.pdf"]);
    expect(repository.deleteArtifacts).not.toHaveBeenCalled();
    expect(repository.deleteGenerations).not.toHaveBeenCalled();
    await executeWithSyntheticRepository(repository);
    expect(repository.deleteArtifacts).toHaveBeenCalledTimes(1);
    await expect(verifyReportAccountErasure({ targetClerkId: "user-a", repository })).resolves.toMatchObject({ complete: true });
  });

  it("preserves a Storage object still referenced by another report owner", async () => {
    const repository = makeRepository();
    vi.mocked(repository.listReports).mockResolvedValue([{ id: "report-a", file_path: "shared/a.pdf", file_kind: "pdf" }]);
    vi.mocked(repository.listArtifacts).mockResolvedValue([{ id: "artifact-a", storage_path: "shared/a.pdf", status: "ready" }]);
    vi.mocked(repository.listForeignReportPaths).mockResolvedValue(["shared/a.pdf"]);

    const result = await executeWithSyntheticRepository(repository);

    expect(result.complete).toBe(false);
    expect(result.retryableErrors).not.toHaveLength(0);
    expect(result.remainingStoragePaths).toContain("shared/a.pdf");
    expect(removeReportPdfArtifactsMock).not.toHaveBeenCalled();
    expect(repository.deletePublications).not.toHaveBeenCalled();
    expect(repository.deleteShares).not.toHaveBeenCalled();
    expect(repository.deleteArtifacts).not.toHaveBeenCalled();
    expect(repository.deleteGenerations).not.toHaveBeenCalled();
    expect(repository.deleteReports).not.toHaveBeenCalled();
  });

  it("completes an empty batch without Storage or delete calls", async () => {
    const repository = makeRepository();
    vi.mocked(repository.listGenerationIds).mockResolvedValue([]);
    vi.mocked(repository.listReports).mockResolvedValue([]);
    vi.mocked(repository.listArtifacts).mockResolvedValue([]);

    const result = await executeWithSyntheticRepository(repository);

    expect(result).toMatchObject({ generations: 0, reports: 0, storageRemoved: 0, complete: true, retryableErrors: [], remainingStoragePaths: [] });
    expect(removeReportPdfArtifactsMock).not.toHaveBeenCalled();
    expect(repository.deletePublications).not.toHaveBeenCalled();
    expect(repository.deleteShares).not.toHaveBeenCalled();
    expect(repository.deleteArtifacts).not.toHaveBeenCalled();
    expect(repository.deleteGenerations).not.toHaveBeenCalled();
    expect(repository.deleteReports).not.toHaveBeenCalled();
  });

  it.each([
    [true, false, true, false],
    [false, true, false, true],
  ])("reports residual data when hasGeneration=%s and hasReport=%s", async (hasGeneration, hasReport, residualGenerations, residualReports) => {
    const repository = makeRepository();
    vi.mocked(repository.hasGeneration).mockResolvedValue(hasGeneration);
    vi.mocked(repository.hasReport).mockResolvedValue(hasReport);

    await expect(verifyReportAccountErasure({ targetClerkId: "user-a", repository })).resolves.toEqual({
      complete: false,
      residualGenerations,
      residualReports,
    });
  });
});
