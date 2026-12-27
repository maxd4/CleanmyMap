import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { teamCompositionFingerprint } from "./team-composition";

describe("SPOGOMI team composition fingerprint", () => {
  it("uses a stable default revision and changes when composition-relevant inputs change", () => {
    const base = {
      event: { id: "event-1", mode: "world_cup", team_size_config: { min: 3, max: 3 } },
      participants: [{ id: "p-1", sourceOrder: 1, groupPreference: null, teamId: null, registrationStatus: "registered" }],
      teams: [{ id: "team-1", teamNumber: 1, compositionState: "draft" }],
      formation: { teams: [] } as never,
    };
    const fingerprint = teamCompositionFingerprint(base);
    expect(fingerprint).toMatch(/^[a-f0-9]{64}$/);
    expect(teamCompositionFingerprint(base)).toBe(fingerprint);
    expect(teamCompositionFingerprint({ ...base, event: { ...base.event, composition_revision: 1 } })).not.toBe(fingerprint);
    expect(teamCompositionFingerprint({ ...base, participants: [{ ...base.participants[0], teamId: "team-1" }] })).not.toBe(fingerprint);
  });
});
