import { expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireAuthenticatedAccess: vi.fn(),
  getSnapshot: vi.fn(),
  revalidateOrganizationReportScope: vi.fn(),
  InvalidReportGenerationIdError: class extends Error {},
  InvalidReportGenerationSnapshotError: class extends Error {},
  OrganizationServiceError: class extends Error { constructor(public status: number) { super(); } },
}));

export const requireAuthenticatedAccessMock = mocks.requireAuthenticatedAccess;
export const getSnapshotMock = mocks.getSnapshot;
const InvalidReportGenerationIdErrorMock = mocks.InvalidReportGenerationIdError;
const InvalidReportGenerationSnapshotErrorMock = mocks.InvalidReportGenerationSnapshotError;

vi.mock("@/lib/authz", () => ({ requireAuthenticatedAccess: mocks.requireAuthenticatedAccess }));
vi.mock("@/lib/reports/report-generation-history-store", () => ({
  getReportGenerationSnapshotById: mocks.getSnapshot,
  InvalidReportGenerationIdError: mocks.InvalidReportGenerationIdError,
}));
vi.mock("@/lib/reports/report-generation-payload", () => ({
  InvalidReportGenerationSnapshotError: mocks.InvalidReportGenerationSnapshotError,
}));
vi.mock("@/lib/organizations/service", () => ({
  OrganizationServiceError: mocks.OrganizationServiceError,
}));
vi.mock("@/lib/reports/organization-report-history-access", () => ({
  getAccessibleReportGenerationSnapshot: mocks.getSnapshot,
  revalidateOrganizationReportScope: mocks.revalidateOrganizationReportScope,
}));

export function resetReportGenerationExportMocks(generation: unknown): void {
  vi.clearAllMocks();
  requireAuthenticatedAccessMock.mockResolvedValue({ ok: true, userId: "user-1" });
  getSnapshotMock.mockResolvedValue(generation);
}

export function defineReportGenerationErrorTests(
  invoke: () => Promise<Response>,
): void {
  it.each([
    ["revoked or unauthorized organization scope", new mocks.OrganizationServiceError(403), 403, "Le périmètre n'est plus autorisé."],
    ["concurrently modified organization scope", new mocks.OrganizationServiceError(409), 409, "Le périmètre a changé pendant la lecture du rapport."],
    ["invalid id", new InvalidReportGenerationIdErrorMock(), 400, "Identifiant de rapport invalide."],
    ["incompatible snapshot", new InvalidReportGenerationSnapshotErrorMock(), 422, "Le snapshot historique est invalide ou incompatible."],
    ["store failure", new Error("database unavailable"), 503, "Impossible d'exporter le rapport historique."],
  ])("maps %s without returning an export", async (_label, error, status, message) => {
    getSnapshotMock.mockRejectedValueOnce(error);
    const response = await invoke();
    expect(response.status).toBe(status);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    await expect(response.json()).resolves.toEqual({ error: message });
  });
}
