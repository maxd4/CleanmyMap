import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import {
  getSnapshotMock,
  requireAuthenticatedAccessMock,
  resetReportGenerationExportMocks,
  defineReportGenerationErrorTests,
} from "@/__tests__/support/report-generation-export-route";

import { GET } from "./route";
import {
  HISTORICAL_REPORT_GENERATION,
  HISTORICAL_REPORT_ID,
} from "../historical-export-test-fixtures";

describe("GET historical scientific CSV", () => {
  beforeEach(() => {
    resetReportGenerationExportMocks(HISTORICAL_REPORT_GENERATION);
  });

  const invoke = () => GET(new Request("http://localhost"), { params: Promise.resolve({ id: HISTORICAL_REPORT_ID }) });

  it("rejects an unauthenticated request without reading the snapshot", async () => {
    requireAuthenticatedAccessMock.mockResolvedValueOnce({ ok: false, status: 401, error: "Unauthorized" });
    const response = await invoke();
    expect(response.status).toBe(401);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(getSnapshotMock).not.toHaveBeenCalled();
  });

  it("rejects before resolving route parameters or reading the snapshot", async () => {
    requireAuthenticatedAccessMock.mockResolvedValueOnce({ ok: false, status: 401, error: "Unauthorized" });
    const then = vi.fn();
    const response = await GET(new Request("http://localhost"), {
      params: { then } as unknown as Promise<{ id: string }>,
    });

    expect(response.status).toBe(401);
    expect(then).not.toHaveBeenCalled();
    expect(getSnapshotMock).not.toHaveBeenCalled();
  });

  it("keeps the owner scope on the CSV projection", async () => {
    const response = await invoke();

    expect(response.status).toBe(200);
    expect(getSnapshotMock).toHaveBeenCalledWith("user-1", HISTORICAL_REPORT_ID);
  });

  it("returns CSV with explicit missing-data status and download headers", async () => {
    const response = await invoke();
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toContain("text/csv");
    expect(response.headers.get("Content-Disposition")).toContain(".csv");
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    const body = await response.text();
    expect(body).toContain("generation_id");
    expect(body).toContain("snapshot_source,snapshot_schema_version");
    expect(body).toContain("snapshot.data.rows");
    expect(body).toContain("DECLARED");
    expect(body).toContain("NA");
  });

  it("returns 404 when the owner-scoped snapshot is absent", async () => {
    getSnapshotMock.mockResolvedValueOnce(null);

    const response = await invoke();

    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toEqual({ error: "Rapport historique introuvable." });
  });

  defineReportGenerationErrorTests(invoke);
});
