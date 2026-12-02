import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import {
  createSpogomiAdmissionRequest,
  cancelSpogomiAdmissionRequest,
  listSpogomiAdmissionRequestsForAdmin,
  listSpogomiAdmissionRequestsForRequester,
  transitionSpogomiAdmissionRequest,
} from "./admission-requests";

const migration = readFileSync(
  new URL("../../../supabase/migrations/20261015000018_spogomi_public_admission_requests.sql", import.meta.url),
  "utf8",
);
const fixMigration = readFileSync(
  new URL("../../../supabase/migrations/20261015000021_spogomi_admission_authorization_and_replay_fix.sql", import.meta.url),
  "utf8",
);
const uuidDivisionFix = readFileSync(
  new URL("../../../supabase/migrations/20261202000012_spogomi_admission_uuid_division_fix.sql", import.meta.url),
  "utf8",
);

function query(data: unknown[] = [], single: unknown = null) {
  const chain = {
    select: vi.fn(() => chain),
    eq: vi.fn(() => chain),
    in: vi.fn(() => chain),
    order: vi.fn(() => chain),
    maybeSingle: vi.fn(async () => ({ data: single, error: null })),
    then: (resolve: (value: unknown) => unknown) => Promise.resolve({ data, error: null }).then(resolve),
  };
  return chain;
}

describe("SPOGOMI admission requests", () => {
  it("keeps requester responses free of roster and verification fields", async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: [{ request_id: "request-1", request_status: "pending", request_kind: "registration", request_division_id: "division-1", request_team_id: null }],
      error: null,
    });
    const supabase = {
      rpc,
      from: vi.fn(() => query([], {
        id: "request-1",
        event_id: "event-1",
        request_kind: "registration",
        division_id: "division-1",
        team_id: null,
        provided_context: "Je souhaite participer.",
        status: "pending",
        decision_message: null,
        decided_at: null,
        created_at: "2026-10-15T09:00:00.000Z",
      })),
    } as never;
    const request = await createSpogomiAdmissionRequest({
      supabase,
      eventId: "event-1",
      divisionId: "division-1",
      requesterClerkId: "user-1",
      requestKind: "registration",
      providedContext: "Je souhaite participer.",
    });

    expect(request).toMatchObject({ id: "request-1", requestKind: "registration", status: "pending", divisionId: "division-1" });
    expect(request.createdAt).toBe("2026-10-15T09:00:00.000Z");
    expect(Object.keys(request)).not.toEqual(expect.arrayContaining(["matchedParticipantId", "verificationNote", "resolutionNote", "requesterClerkId"]));
    expect(rpc).toHaveBeenCalledWith("create_spogomi_admission_request", expect.objectContaining({ p_request_kind: "registration" }));
  });

  it("scopes a personal history read to the requester and exposes only the public decision message", async () => {
    const requestQuery = query([{
      id: "request-1",
      event_id: "event-1",
      request_kind: "presence_regularization",
      division_id: "division-1",
      team_id: null,
      provided_context: "Présent sur place.",
      status: "rejected",
      decision_message: "La présence doit être vérifiée sur place.",
      decided_at: "2026-10-15T10:00:00.000Z",
      created_at: "2026-10-15T09:00:00.000Z",
      matched_participant_id: "internal-participant",
      verification_note: "note interne",
      resolution_note: "autre note interne",
    }]);
    const supabase = { from: vi.fn(() => requestQuery) } as never;
    const requests = await listSpogomiAdmissionRequestsForRequester(supabase, { eventId: "event-1", requesterClerkId: "user-1" });

    expect(requests[0]).toEqual({
      id: "request-1",
      requestKind: "presence_regularization",
      divisionId: "division-1",
      teamId: null,
      providedContext: "Présent sur place.",
      status: "rejected",
      decisionMessage: "La présence doit être vérifiée sur place.",
      decidedAt: "2026-10-15T10:00:00.000Z",
      createdAt: "2026-10-15T09:00:00.000Z",
    });
    expect(requestQuery.select).toHaveBeenCalledWith(expect.not.stringContaining("matched_participant_id"));
    expect(requestQuery.eq).toHaveBeenCalledWith("requester_clerk_id", "user-1");
  });

  it("returns an explicit conflict for a replay in another division or team", async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: null,
      error: { code: "23505", message: "spogomi_admission_request_scope_conflict" },
    });
    const supabase = { rpc, from: vi.fn() } as never;

    await expect(createSpogomiAdmissionRequest({
      supabase,
      eventId: "event-1",
      divisionId: "division-world-cup",
      teamId: null,
      requesterClerkId: "user-1",
      requestKind: "registration",
    })).rejects.toMatchObject({ kind: "conflict", message: "Une demande active existe déjà dans une autre division ou équipe." });
  });

  it("returns the persisted cancellation timestamps and strips internal fields", async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: {
        id: "request-1",
        event_id: "event-1",
        request_kind: "presence_regularization",
        division_id: "division-1",
        team_id: null,
        provided_context: "Présent sur place.",
        status: "cancelled",
        decision_message: null,
        decided_at: "2026-10-15T10:00:00.000Z",
        created_at: "2026-10-15T09:00:00.000Z",
        matched_participant_id: "internal-participant",
        verification_note: "note interne",
        resolution_note: "autre note interne",
      },
      error: null,
    });
    const supabase = { rpc } as never;

    const request = await cancelSpogomiAdmissionRequest({
      supabase,
      requestId: "request-1",
      eventId: "event-1",
      requesterClerkId: "user-1",
    });

    expect(request).toMatchObject({
      id: "request-1",
      status: "cancelled",
      createdAt: "2026-10-15T09:00:00.000Z",
      decidedAt: "2026-10-15T10:00:00.000Z",
    });
    expect(Object.keys(request)).not.toEqual(expect.arrayContaining(["matchedParticipantId", "verificationNote", "resolutionNote", "requesterClerkId"]));
  });

  it("keeps admin decisions on the dedicated transactional RPC and never supplies a roster match", async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: {
        id: "request-1", event_id: "event-1", request_kind: "registration", division_id: "division-1", team_id: null,
        requester_clerk_id: "user-1", status: "approved", provided_context: "context", decision_message: null,
        matched_participant_id: "new-participant", verification_note: "Vérification d’admission documentée.", resolution_note: null,
        decided_by_clerk_id: "admin-1", decided_at: "2026-10-15T10:00:00.000Z", created_at: "2026-10-15T09:00:00.000Z",
      },
      error: null,
    });
    const supabase = { rpc } as never;
    const result = await transitionSpogomiAdmissionRequest({
      supabase,
      requestId: "request-1",
      eventId: "event-1",
      targetStatus: "approved",
      actorClerkId: "admin-1",
      actorRole: "admin",
      verificationNote: "Vérification d’admission documentée.",
    });

    expect(result.requestKind).toBe("registration");
    expect(rpc).toHaveBeenCalledWith("transition_spogomi_admission_request", expect.objectContaining({
      p_actor_role: "admin",
      p_matched_participant_id: null,
    }));
  });

  it("maps the public admission error families without exposing database messages", async () => {
    const cases = [
      [{ code: "P0002", message: "event unavailable" }, "unavailable", "Cette édition n’est pas disponible pour ce parcours."],
      [{ code: "23505", message: "duplicate" }, "conflict", "Une demande ou une liaison existe déjà pour ce compte."],
      [{ code: "42501", message: "external_ticketing" }, "forbidden", "Cette édition doit être rejointe par la billetterie officielle."],
      [{ code: "42501", message: "capacity" }, "forbidden", "La capacité d’inscription de cette édition est atteinte."],
      [{ code: "42501", message: "world_cup" }, "forbidden", "Cette division World Cup doit être rejointe par le parcours officiel."],
      [{ code: "42501", message: "spogomi_registration_quiz_required" }, "forbidden", "Validez le quiz pédagogique de cette division avant de vous inscrire."],
      [{ code: "42501", message: "spogomi_registration_readiness_incomplete" }, "forbidden", "Les informations obligatoires de l’édition ne sont pas encore vérifiées par l’organisateur."],
      [{ code: "22023", message: "invalid" }, "validation", "La division ou les informations de la demande sont invalides."],
    ] as const;

    for (const [error, kind, message] of cases) {
      const rpc = vi.fn().mockResolvedValue({ data: null, error });
      await expect(createSpogomiAdmissionRequest({
        supabase: { rpc } as never, eventId: "event-1", divisionId: "division-1",
        requesterClerkId: "user-1", requestKind: "registration",
      })).rejects.toMatchObject({ kind, message });
    }
  });

  it("keeps administrator history separate from requester projections", async () => {
    const supabase = { from: vi.fn(() => query([{
      id: "request-1", event_id: "event-1", request_kind: "registration", division_id: "division-1", team_id: "team-1",
      provided_context: "Contexte", status: "approved", decision_message: "Accepté", decided_at: "v2", created_at: "v1",
      requester_clerk_id: "user-1", matched_participant_id: "participant-1", verification_note: "Vérifié",
      resolution_note: "Résolu", decided_by_clerk_id: "admin-1",
    }])) } as never;

    await expect(listSpogomiAdmissionRequestsForAdmin(supabase, "event-1")).resolves.toEqual([expect.objectContaining({
      requesterClerkId: "user-1", matchedParticipantId: "participant-1", verificationNote: "Vérifié", decidedByClerkId: "admin-1",
    })]);
  });

  it("rejects a transition response that cannot be projected as an admin decision", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: null, error: null });

    await expect(transitionSpogomiAdmissionRequest({
      supabase: { rpc } as never, requestId: "request-1", eventId: "event-1", targetStatus: "rejected",
      actorClerkId: "admin-1", actorRole: "admin",
    })).rejects.toMatchObject({ kind: "validation" });
  });

  it("rejects a cancellation response that cannot be projected as a requester decision", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: null, error: null });

    await expect(cancelSpogomiAdmissionRequest({
      supabase: { rpc } as never, requestId: "request-1", eventId: "event-1", requesterClerkId: "user-1",
    })).rejects.toMatchObject({ kind: "validation" });
  });

  it("locks the public admission boundary in SQL", () => {
    expect(migration).toContain("direct_registration");
    expect(migration).toContain("externalTicketingRequired");
    expect(migration).toContain("worldCupDirectRegistrationAllowed");
    expect(migration).toContain("spogomi_registration_capacity_reached");
    expect(migration).toContain("p_actor_clerk_id = v_request.requester_clerk_id");
    expect(migration).toContain("request_kind in ('registration', 'presence_regularization')");
    expect(migration).toMatch(/revoke all on function public\.create_spogomi_admission_request[\s\S]+grant execute on function public\.create_spogomi_admission_request[\s\S]+to service_role/i);
    expect(migration).not.toContain("action_participants");
  });

  it("resolves a unique division without applying an unsupported UUID aggregate", () => {
    expect(uuidDivisionFix).toContain("order by id limit 1");
    expect(uuidDivisionFix).not.toMatch(/min\s*\(\s*id\s*\)/i);
    expect(uuidDivisionFix).toMatch(/revoke all on function public\.create_spogomi_admission_request[\s\S]+grant execute on function public\.create_spogomi_admission_request[\s\S]+to service_role/i);
  });

  it("authorizes admission transitions before idempotent replay and compares the full request scope", () => {
    const authzIndex = fixMigration.indexOf("if p_target_status = 'cancelled'");
    const idempotencyIndex = fixMigration.indexOf("if v_request.status = p_target_status");
    expect(authzIndex).toBeGreaterThanOrEqual(0);
    expect(idempotencyIndex).toBeGreaterThan(authzIndex);
    expect(fixMigration).toContain("p_actor_role is null");
    expect(fixMigration).toContain("btrim(p_actor_clerk_id) = v_request.requester_clerk_id");
    expect(fixMigration).toContain("v_existing.division_id is distinct from v_division_id");
    expect(fixMigration).toContain("v_existing.team_id is distinct from p_team_id");
    expect(fixMigration).toContain("spogomi_admission_request_scope_conflict");
  });
});
