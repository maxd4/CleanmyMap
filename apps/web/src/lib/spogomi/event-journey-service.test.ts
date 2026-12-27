import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadSpogomiEventJourney } from "./event-journey-service";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { listSpogomiAdmissionRequestsForRequester } from "./admission-requests";
import { resolveSpogomiEventAccessBySlug } from "./authorization";
import { loadSpogomiFieldOperationsAccess } from "./field-operations-service";
import { loadSpogomiIdentityState } from "./identity-link";
import { loadSpogomiRegistrationQuiz, loadSpogomiRegistrationQuizProofsForUser } from "./preparation/registration-quiz-service";
import { loadSpogomiRegistrationReadiness } from "./preparation/registration-readiness-service";
import { loadSpogomiVolunteerSummaryForUser } from "./volunteer";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseServerClient: vi.fn() }));
vi.mock("./admission-requests", () => ({ listSpogomiAdmissionRequestsForRequester: vi.fn() }));
vi.mock("./authorization", () => ({ resolveSpogomiEventAccessBySlug: vi.fn() }));
vi.mock("./field-operations-service", () => ({ loadSpogomiFieldOperationsAccess: vi.fn() }));
vi.mock("./identity-link", () => ({ loadSpogomiIdentityState: vi.fn() }));
vi.mock("./preparation/registration-quiz-service", () => ({
  loadSpogomiRegistrationQuiz: vi.fn(),
  loadSpogomiRegistrationQuizProofsForUser: vi.fn(),
  SpogomiRegistrationQuizError: class extends Error {},
}));
vi.mock("./preparation/registration-readiness-service", () => ({ loadSpogomiRegistrationReadiness: vi.fn() }));
vi.mock("./volunteer", () => ({ loadSpogomiVolunteerSummaryForUser: vi.fn() }));

const event = {
  id: "event-1",
  slug: "paris-2026",
  lifecycle: "upcoming",
  registrationStatus: "open",
  resultsStatus: "unavailable",
  divisions: [{ id: "division-casual", type: "casual", registrationStatus: "open", directRegistrationAvailable: true }],
};

function supabaseFixture() {
  const query = {
    select: vi.fn(),
    eq: vi.fn(),
    maybeSingle: vi.fn(),
  };
  query.select.mockReturnValue(query);
  query.eq.mockReturnValue(query);
  query.maybeSingle.mockResolvedValue({ data: { registration_contract_revision: 7 }, error: null });
  return { from: vi.fn(() => query) };
}

describe("SPOGOMI event journey server quiz projection", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getSupabaseServerClient).mockReturnValue(supabaseFixture() as never);
    vi.mocked(loadSpogomiRegistrationReadiness).mockResolvedValue({ ready: true } as never);
    vi.mocked(listSpogomiAdmissionRequestsForRequester).mockResolvedValue([] as never);
    vi.mocked(loadSpogomiRegistrationQuiz).mockResolvedValue({ eventId: "event-1", divisionId: "division-casual", regulationVersion: "rules-v1", quizVersion: "quiz-v1", available: true, sourceReference: "official", missing: [], questions: [] });
    vi.mocked(loadSpogomiRegistrationQuizProofsForUser).mockResolvedValue(new Set(["division-casual"]));
    vi.mocked(loadSpogomiIdentityState).mockResolvedValue({ state: "identity_unlinked", team: null } as never);
    vi.mocked(loadSpogomiVolunteerSummaryForUser).mockResolvedValue({ chronology: [], certificates: [] } as never);
    vi.mocked(resolveSpogomiEventAccessBySlug).mockResolvedValue({ isOrganizer: false, capabilities: new Set() } as never);
    vi.mocked(loadSpogomiFieldOperationsAccess).mockResolvedValue({ isOrganizer: false, capabilities: new Set() } as never);
  });

  it("passes the current versioned server proof to the selected division", async () => {
    const journey = await loadSpogomiEventJourney({ event: event as never, userId: "user-1", selectedDivisionId: "division-casual", signInHref: "/sign-in" });

    expect(journey.quizProofs).toEqual({ "division-casual": "quiz-v1" });
    expect(journey.steps.find((step) => step.key === "quiz")).toMatchObject({ status: "validated" });
    expect(journey.next).toMatchObject({ key: "registration" });
    expect(loadSpogomiRegistrationQuizProofsForUser).toHaveBeenCalledWith(expect.objectContaining({ registrationContractRevision: 7, quizVersions: new Map([["division-casual", "quiz-v1"]]) }));
  });

  it("does not project a stale or absent proof into the admission card", async () => {
    vi.mocked(loadSpogomiRegistrationQuizProofsForUser).mockResolvedValue(new Set());

    const journey = await loadSpogomiEventJourney({ event: event as never, userId: "user-1", selectedDivisionId: "division-casual", signInHref: "/sign-in" });

    expect(journey.quizProofs).toEqual({});
    expect(journey.steps.find((step) => step.key === "quiz")).toMatchObject({ status: "todo" });
    expect(journey.next).toMatchObject({ key: "quiz" });
  });

  it("keeps anonymous journeys private and gates direct registration on readiness", async () => {
    vi.mocked(loadSpogomiRegistrationReadiness).mockRejectedValue(new Error("unavailable"));
    const journey = await loadSpogomiEventJourney({ event: event as never, userId: null, selectedDivisionId: "missing-division", signInHref: "/sign-in", signInHrefByStep: { quiz: "/sign-in?next=quiz" } });
    expect(journey.registrationReadinessReady).toBe(false);
    expect(journey.quizProofs).toEqual({});
    expect(journey.steps.find((step) => step.key === "quiz")).toMatchObject({ status: "access_required" });
    expect(listSpogomiAdmissionRequestsForRequester).not.toHaveBeenCalled();
  });

  it("projects a World Cup application and fails closed when admission data is unavailable", async () => {
    const queryFor = (table: string) => {
      const query = { select: vi.fn(() => query), eq: vi.fn(() => query), order: vi.fn(() => query), limit: vi.fn(() => query), maybeSingle: vi.fn() };
      query.maybeSingle.mockResolvedValue(table === "spogomi_team_selection_config" ? { data: { enabled: true }, error: null } : { data: { status: "submitted" }, error: null });
      return query;
    };
    const from = vi.fn((table: string) => queryFor(table));
    vi.mocked(getSupabaseServerClient).mockReturnValue({ from } as never);
    vi.mocked(listSpogomiAdmissionRequestsForRequester).mockRejectedValue(new Error("request read failed"));
    const worldCupEvent = { ...event, divisions: [{ id: "wc-division", type: "world_cup", registrationStatus: "open", directRegistrationAvailable: true }] } as never;
    const journey = await loadSpogomiEventJourney({ event: worldCupEvent, userId: "user-1", signInHref: "/sign-in" });
    expect(journey.steps.find((step) => step.key === "team_application")).toMatchObject({ status: "pending" });
    expect(journey.steps.find((step) => step.key === "admission")).toMatchObject({ status: "indeterminate" });
    expect(journey.steps.find((step) => step.key === "registration")).toBeDefined();
    expect(from).toHaveBeenCalledWith("spogomi_team_selection_config");
    expect(from).toHaveBeenCalledWith("spogomi_team_applications");
  });

  it("fails closed across unavailable private projections and maps active admissions", async () => {
    vi.mocked(listSpogomiAdmissionRequestsForRequester).mockRejectedValue(new Error("admission unavailable"));
    vi.mocked(loadSpogomiRegistrationQuiz).mockRejectedValue(new Error("quiz unavailable"));
    vi.mocked(loadSpogomiIdentityState).mockRejectedValue(new Error("identity unavailable"));
    vi.mocked(loadSpogomiVolunteerSummaryForUser).mockRejectedValue(new Error("volunteer unavailable"));
    vi.mocked(resolveSpogomiEventAccessBySlug).mockRejectedValue(new Error("access unavailable"));
    vi.mocked(loadSpogomiFieldOperationsAccess).mockResolvedValue({ isOrganizer: true, capabilities: new Set(["arbitration"]) } as never);
    const journey = await loadSpogomiEventJourney({ event: event as never, userId: "user-1", signInHref: "/sign-in" });
    expect(journey.steps.find((step) => step.key === "quiz")).toMatchObject({ status: "indeterminate" });
    expect(journey.steps.find((step) => step.key === "identity")).toMatchObject({ status: "later" });
    expect(journey.accessResolution).toBe("unknown");
    expect(journey.steps.find((step) => step.key === "team_application")).toMatchObject({ status: "todo" });

    vi.mocked(listSpogomiAdmissionRequestsForRequester).mockResolvedValueOnce([{ requestKind: "registration", status: "approved", divisionId: "division-casual" }] as never);
    const approved = await loadSpogomiEventJourney({ event: event as never, userId: "user-1", signInHref: "/sign-in" });
    expect(approved.steps.find((step) => step.key === "admission")).toMatchObject({ status: "validated" });
    expect(approved.steps.find((step) => step.key === "identity")).toMatchObject({ status: "indeterminate" });
  });

  it("marks an enabled World Cup application unavailable when its row cannot be read", async () => {
    const queryFor = (table: string) => {
      const query = { select: vi.fn(() => query), eq: vi.fn(() => query), order: vi.fn(() => query), limit: vi.fn(() => query), maybeSingle: vi.fn() };
      query.maybeSingle.mockResolvedValue(table === "spogomi_team_selection_config" ? { data: { enabled: true }, error: null } : { data: null, error: new Error("application read") });
      return query;
    };
    vi.mocked(getSupabaseServerClient).mockReturnValue({ from: vi.fn(queryFor) } as never);
    const worldCupEvent = { ...event, divisions: [{ id: "wc-division", type: "world_cup", registrationStatus: "open", directRegistrationAvailable: true }] } as never;
    const journey = await loadSpogomiEventJourney({ event: worldCupEvent, userId: "user-1", signInHref: "/sign-in" });
    expect(journey.steps.find((step) => step.key === "team_application")).toMatchObject({ status: "indeterminate" });
  });

  it("keeps a journey usable when the event has no selectable division", async () => {
    const emptyDivisionEvent = { ...event, divisions: [] } as never;
    const journey = await loadSpogomiEventJourney({ event: emptyDivisionEvent, userId: "user-1", signInHref: "/sign-in" });
    expect(journey.quizProofs).toEqual({});
    expect(loadSpogomiRegistrationQuiz).not.toHaveBeenCalled();
    expect(journey.steps.find((step) => step.key === "quiz")).toMatchObject({ status: "indeterminate" });
  });

  it("projects organizer and referee spaces from their distinct capabilities", async () => {
    vi.mocked(resolveSpogomiEventAccessBySlug).mockResolvedValue({ isOrganizer: true, capabilities: new Set(["checkin", "arbitrate", "observe"]) } as never);
    vi.mocked(loadSpogomiFieldOperationsAccess).mockResolvedValue({ isOrganizer: false, capabilities: new Set(["timing", "weighing", "arbitration"]) } as never);
    const finished = { ...event, lifecycle: "finished" } as never;
    const journey = await loadSpogomiEventJourney({ event: finished, userId: "user-1", signInHref: "/sign-in" });
    expect(journey.authorizedSpaces).toEqual(expect.arrayContaining([
      expect.objectContaining({ key: "organizer", href: "/spogomi/paris-2026/espace#results" }),
      expect.objectContaining({ key: "referee", href: "/spogomi/paris-2026/espace#attendance" }),
    ]));
  });
});
