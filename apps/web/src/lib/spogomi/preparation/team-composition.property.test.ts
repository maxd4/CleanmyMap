import * as fc from "fast-check";
import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { propertyTestOptions } from "@/__tests__/support/property-test-options";
import { teamCompositionFingerprint } from "./team-composition";

describe("Spogomi composition fingerprint properties", () => {
  it("is deterministic for identical composition state", async () => {
    await fc.assert(fc.property(
      fc.string({ minLength: 1, maxLength: 40 }),
      fc.integer({ min: 0, max: 100_000 }),
      (eventId, revision) => {
        const input = {
          event: { id: eventId, mode: "team", team_size_config: { casual: { minMembers: 3, maxMembers: 5 } }, composition_revision: revision },
          participants: [{ id: "participant-1", sourceOrder: 1, groupPreference: null, teamId: "team-1", registrationStatus: "confirmed" }],
          teams: [{ id: "team-1", teamNumber: 1, compositionState: "ready" }],
          formation: { teams: [], unassignedParticipantIds: [], reasons: {}, explanation: [] },
        };

        expect(teamCompositionFingerprint(input)).toBe(teamCompositionFingerprint(structuredClone(input)));
      },
    ), propertyTestOptions);
  });

  it("includes the composition revision in its identity", async () => {
    await fc.assert(fc.property(fc.integer({ min: 0, max: 100_000 }), (revision) => {
      const base = {
        event: { id: "event-property", mode: "team", team_size_config: {}, composition_revision: revision },
        participants: [],
        teams: [],
        formation: { teams: [], unassignedParticipantIds: [], reasons: {}, explanation: [] },
      };
      expect(teamCompositionFingerprint(base)).not.toBe(teamCompositionFingerprint({
        ...base,
        event: { ...base.event, composition_revision: revision + 1 },
      }));
    }), propertyTestOptions);
  });
});
