import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import {
  createSpogomiVolunteerHelpProposal,
  listSpogomiVolunteerHelpProposalsForOrganizer,
  listSpogomiVolunteerHelpProposalsForRequester,
  SpogomiVolunteerHelpProposalError,
  transitionSpogomiVolunteerHelpProposal,
} from "./volunteer-help-proposals";

const proposal = {
  id: "proposal-1", event_id: "event-1", contact_first_name: "Éva", contact_last_name: "Test", contact_email: "eva@example.test", contact_phone: null,
  help_type: "logistics", motivation: "Aider", useful_skills: "Organisation", cleanwalk_experience: "Une sortie", status: "accepted",
  decision_note: "Retenu", decided_at: "2027-01-02T10:00:00Z", created_at: "2027-01-01T10:00:00Z", requester_clerk_id: "user-1", decided_by_clerk_id: null,
};
const createParams = { eventId: "event-1", requesterClerkId: "user-1", clientRequestId: "request-1", contactFirstName: "Éva", contactLastName: "Test", contactEmail: null, contactPhone: null, helpType: "logistics", motivation: "Aider", usefulSkills: "Organisation", cleanwalkExperience: "Une sortie" };

function listClient(result: { data: unknown; error: unknown }) {
  const query: Record<string, unknown> = {};
  query.select = vi.fn(() => query);
  query.eq = vi.fn(() => query);
  query.order = vi.fn(async () => result);
  return { from: vi.fn(() => query), query };
}

describe("SPOGOMI volunteer help proposal service", () => {
  it("creates a proposal through the scoped RPC and projects nullable fields", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: { ...proposal, status: "unknown", contact_email: undefined }, error: null });
    const result = await createSpogomiVolunteerHelpProposal({ supabase: { rpc } as never, ...createParams });
    expect(result).toMatchObject({ id: "proposal-1", eventId: "event-1", status: "pending", contactEmail: null, contactPhone: null, decisionNote: "Retenu" });
    expect(rpc).toHaveBeenCalledWith("create_spogomi_volunteer_help_proposal", expect.objectContaining({ p_event_id: "event-1", p_requester_clerk_id: "user-1", p_client_request_id: "request-1", p_contact_email: null }));
  });

  it.each([
    [{ code: "P0002", message: "missing" }, "unavailable"],
    [{ code: "22023", message: "idempotency_conflict" }, "conflict"],
    [{ code: "23505", message: "duplicate" }, "conflict"],
    [{ code: "PT409", message: "stale" }, "conflict"],
    [{ code: "40001", message: "stale" }, "conflict"],
    [{ code: "42501", message: "organizer_required" }, "forbidden"],
    [{ code: "42501", message: "requester_required" }, "forbidden"],
    [{ code: "42501", message: "other" }, "forbidden"],
    [{ code: "22023", message: "invalid" }, "validation"],
    [{ code: "XX000", message: "provider" }, "validation"],
  ] as const)("maps RPC error %s to a safe %s domain error", async (error, kind) => {
    const rpc = vi.fn().mockResolvedValue({ data: null, error });
    await expect(createSpogomiVolunteerHelpProposal({ supabase: { rpc } as never, ...createParams })).rejects.toMatchObject({ kind });
    await expect(createSpogomiVolunteerHelpProposal({ supabase: { rpc: vi.fn().mockResolvedValue({ data: [], error: null }) } as never, ...createParams })).rejects.toBeInstanceOf(SpogomiVolunteerHelpProposalError);
  });

  it("lists requester and organizer views, preserving scoped query filters and empty results", async () => {
    const database = listClient({ data: [{ ...proposal, status: "pending" }], error: null });
    const requesterRows = await listSpogomiVolunteerHelpProposalsForRequester(database as never, { eventId: "event-1", requesterClerkId: "user-1" });
    expect(requesterRows[0]).toMatchObject({ contactFirstName: "Éva", status: "pending", contactEmail: "eva@example.test" });
    expect(database.query.eq).toHaveBeenNthCalledWith(1, "event_id", "event-1");
    expect(database.query.eq).toHaveBeenNthCalledWith(2, "requester_clerk_id", "user-1");
    const organizerRows = await listSpogomiVolunteerHelpProposalsForOrganizer(database as never, "event-1");
    expect(organizerRows[0]).toMatchObject({ requesterClerkId: "user-1", decidedByClerkId: null, status: "pending" });
    await expect(listSpogomiVolunteerHelpProposalsForRequester(listClient({ data: null, error: null }) as never, { eventId: "event-1", requesterClerkId: "user-1" })).resolves.toEqual([]);
    const providerError = new Error("provider detail");
    await expect(listSpogomiVolunteerHelpProposalsForOrganizer(listClient({ data: null, error: providerError }) as never, "event-1")).rejects.toBe(providerError);
  });

  it("returns minimized withdrawals and organizer decisions with trimmed notes", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: proposal, error: null });
    const withdrawn = await transitionSpogomiVolunteerHelpProposal({ supabase: { rpc } as never, proposalId: "proposal-1", eventId: "event-1", targetStatus: "withdrawn", actorClerkId: "user-1", decisionNote: "  reason  " });
    expect(withdrawn).toEqual({ id: "proposal-1", eventId: "event-1", status: "accepted", decisionNote: "Retenu", decidedAt: proposal.decided_at, createdAt: proposal.created_at });
    expect(rpc).toHaveBeenLastCalledWith("transition_spogomi_volunteer_help_proposal", expect.objectContaining({ p_target_status: "withdrawn", p_decision_note: "reason" }));
    const accepted = await transitionSpogomiVolunteerHelpProposal({ supabase: { rpc } as never, proposalId: "proposal-1", eventId: "event-1", targetStatus: "accepted", actorClerkId: "organizer-1", decisionNote: "  " });
    expect(accepted).toMatchObject({ requesterClerkId: "user-1", decidedByClerkId: null });
    expect(rpc).toHaveBeenLastCalledWith("transition_spogomi_volunteer_help_proposal", expect.objectContaining({ p_decision_note: null }));
  });
});
