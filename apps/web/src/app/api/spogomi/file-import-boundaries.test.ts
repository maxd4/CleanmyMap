import { beforeEach, describe, expect, it, vi } from "vitest";
import { oversizedMultipartRequest } from "./oversized-multipart-request.test-support";

const mocks = vi.hoisted(() => ({
  requireAuthenticatedAccess: vi.fn(),
  loadEvent: vi.fn(),
  attachOfficialGpx: vi.fn(),
  previewRosterFile: vi.fn(),
  previewRosterImportChanges: vi.fn(),
}));

vi.mock("@/lib/authz", () => ({ requireAuthenticatedAccess: mocks.requireAuthenticatedAccess }));
vi.mock("@/lib/spogomi/route-auth", () => ({ loadAuthorizedSpogomiEvent: mocks.loadEvent }));
vi.mock("@/lib/spogomi/preparation-service", () => ({
  attachOfficialGpx: mocks.attachOfficialGpx,
  previewRosterImportChanges: mocks.previewRosterImportChanges,
}));
vi.mock("@/lib/spogomi/preparation", () => ({ previewRosterFile: mocks.previewRosterFile }));

const eventId = "11111111-1111-4111-8111-111111111111";
const routeContext = { params: Promise.resolve({ eventId }) };

async function expectRejectedBeforeParsing(
  handler: (request: Request, context: typeof routeContext) => Promise<Response>,
  parser: ReturnType<typeof vi.fn>,
) {
  const response = await handler(oversizedMultipartRequest("https://cleanmymap.test/api/spogomi/events/11111111-1111-4111-8111-111111111111/import"), routeContext);
  expect(response.status).toBe(413);
  expect(parser).not.toHaveBeenCalled();
}

describe("SPOGOMI file import request boundaries", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireAuthenticatedAccess.mockResolvedValue({ ok: true, userId: "operator-1" });
    mocks.loadEvent.mockResolvedValue({ supabase: {}, authorized: { event: { id: eventId, composition_revision: 0 } } });
  });

  it("rejects oversized roster preview and GPX requests before invoking file parsers", async () => {
    const roster = await import("./events/[eventId]/imports/preview/route");
    const gpx = await import("./events/[eventId]/route-gpx/route");

    await expectRejectedBeforeParsing(roster.POST, mocks.previewRosterFile);
    await expectRejectedBeforeParsing(gpx.POST, mocks.attachOfficialGpx);
  });
});
