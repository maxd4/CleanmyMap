import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const mocks = vi.hoisted(() => ({ participant: vi.fn(), referee: vi.fn() }));
vi.mock("./preparation/registration-quiz-service", () => ({ loadSpogomiRegistrationQuiz: mocks.participant }));
vi.mock("./referee-qualification-service", () => ({ loadSpogomiRefereeQuiz: mocks.referee }));

import { loadSpogomiEventQuizInspection } from "./quiz-inspection-service";

describe("loadSpogomiEventQuizInspection", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.participant.mockImplementation(async ({ divisionId }: { divisionId: string }) => ({ kind: "participant", divisionId }));
    mocks.referee.mockImplementation(async ({ divisionId }: { divisionId: string }) => ({ kind: "referee", divisionId }));
  });

  it("scopes the division lookup to one event and reuses both canonical read-only definitions for mixed divisions", async () => {
    const query = {
      select: vi.fn(), eq: vi.fn(), order: vi.fn(),
    };
    query.select.mockReturnValue(query);
    query.eq.mockReturnValue(query);
    query.order.mockResolvedValue({ data: [
      { id: "division-casual", division_type: "casual" },
      { id: "division-world", division_type: "world_cup" },
      { id: "invalid", division_type: "other" },
    ], error: null });
    const from = vi.fn(() => query);

    const result = await loadSpogomiEventQuizInspection({ supabase: { from } as never, eventId: "event-1" });

    expect(from).toHaveBeenCalledWith("spogomi_divisions");
    expect(query.select).toHaveBeenCalledWith("id, division_type");
    expect(query.eq).toHaveBeenCalledWith("event_id", "event-1");
    expect(result).toEqual([
      { id: "division-casual", type: "casual", participantQuiz: { kind: "participant", divisionId: "division-casual" }, refereeQuiz: { kind: "referee", divisionId: "division-casual" } },
      { id: "division-world", type: "world_cup", participantQuiz: { kind: "participant", divisionId: "division-world" }, refereeQuiz: { kind: "referee", divisionId: "division-world" } },
    ]);
    expect(mocks.participant).toHaveBeenCalledTimes(2);
    expect(mocks.referee).toHaveBeenCalledTimes(2);
    expect(mocks.participant).toHaveBeenCalledWith(expect.objectContaining({ eventId: "event-1", divisionId: "division-world" }));
    expect(mocks.referee).toHaveBeenCalledWith(expect.objectContaining({ eventId: "event-1", divisionId: "division-world" }));
  });

  it("represents a failed quiz contract as unavailable without mutating attempts or proofs", async () => {
    const query = { select: vi.fn(), eq: vi.fn(), order: vi.fn() };
    query.select.mockReturnValue(query); query.eq.mockReturnValue(query);
    query.order.mockResolvedValue({ data: [{ id: "division-casual", division_type: "casual" }], error: null });
    mocks.participant.mockRejectedValue(new Error("unavailable"));
    const rpc = vi.fn();

    const [division] = await loadSpogomiEventQuizInspection({ supabase: { from: vi.fn(() => query), rpc } as never, eventId: "event-1" });

    expect(division?.participantQuiz).toBeNull();
    expect(division?.refereeQuiz).toMatchObject({ kind: "referee" });
    expect(rpc).not.toHaveBeenCalled();
  });
});
