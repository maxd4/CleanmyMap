import { describe, expect, it } from "vitest";
import {
  computePollutionScoresRelativeToReferences,
  type PollutionScoreReference,
} from "./pollution-score";

const references: PollutionScoreReference = {
  wastePerVolunteer: 20,
  buttsPerVolunteer: 400,
  wasteSourceCount: 3,
  buttsSourceCount: 3,
};

function score(
  input: Partial<Parameters<typeof computePollutionScoresRelativeToReferences>[0]>,
  reference: PollutionScoreReference | null = references,
) {
  return computePollutionScoresRelativeToReferences(
    {
      wasteKg: null,
      cigaretteButts: null,
      volunteersCount: 2,
      durationMinutes: 120,
      actionType: "action",
      status: "approved",
      actionPhase: "post_action_complete",
      ...input,
    },
    reference,
  );
}

describe("pollution score V2", () => {
  it("normalizes each component per volunteer under the authorized contract", () => {
    const scores = score({ wasteKg: 20, cigaretteButts: 400 });

    expect(scores).toEqual({
      wasteScore: 50,
      buttsScore: 50,
      severityScore: 50,
    });
  });

  it("keeps the highest exploitable component as the historical score", () => {
    expect(score({ wasteKg: 20, cigaretteButts: 160 })).toMatchObject({
      wasteScore: 50,
      buttsScore: 20,
      severityScore: 50,
    });
  });

  it("clamps the component above its reference at 100", () => {
    expect(score({ wasteKg: 80, cigaretteButts: 800 })).toMatchObject({
      wasteScore: 100,
      buttsScore: 100,
      severityScore: 100,
    });
    expect(score({ wasteKg: 200, cigaretteButts: 2_000 })).toMatchObject({
      wasteScore: 100,
      buttsScore: 100,
      severityScore: 100,
    });
  });

  it("keeps a measured zero exploitable and distinguishes missing metrics", () => {
    expect(score({ wasteKg: 0, cigaretteButts: undefined })).toEqual({
      wasteScore: 0,
      buttsScore: null,
      severityScore: 0,
    });
    expect(score({ wasteKg: undefined, cigaretteButts: undefined })).toEqual({
      wasteScore: null,
      buttsScore: null,
      severityScore: null,
    });
    expect(score({ wasteKg: 40, cigaretteButts: undefined })).toMatchObject({
      wasteScore: 100,
      buttsScore: null,
      severityScore: 100,
    });
  });

  it.each([
    { durationMinutes: 0 },
    { durationMinutes: null },
    { actionType: "spot" as const },
    { status: "pending" },
    { actionPhase: "pre_action" },
  ])("keeps the pre-77 population independent from extra fields %#", (input) => {
    expect(score({ wasteKg: 20, ...input })).toEqual({
      wasteScore: 50,
      buttsScore: null,
      severityScore: 50,
    });
  });

  it.each([null, undefined, 0, -1, 1.5, 501, Number.NaN, Number.POSITIVE_INFINITY])(
    "does not score an action with an invalid participant count (%s)",
    (volunteersCount) => {
      expect(score({ wasteKg: 20, volunteersCount })).toEqual({
        wasteScore: null,
        buttsScore: null,
        severityScore: null,
      });
    },
  );

  it("keeps distinct spot scoring when its separate participant contract is absent", () => {
    expect(score({ actionType: "spot", wasteKg: 20, volunteersCount: null })).toMatchObject({
      wasteScore: 100,
      severityScore: 100,
    });
  });

  it("returns an unavailable score without a valid V2 reference", () => {
    expect(score({ wasteKg: 40, cigaretteButts: 800 }, null)).toEqual({
      wasteScore: null,
      buttsScore: null,
      severityScore: null,
    });
    expect(
      score({ wasteKg: 40, cigaretteButts: 800 }, {
        ...references,
        wastePerVolunteer: null,
        buttsPerVolunteer: null,
      }),
    ).toEqual({
      wasteScore: null,
      buttsScore: null,
      severityScore: null,
    });
  });

  it.each([
    { wasteKg: -1 },
    { wasteKg: Number.NaN },
    { wasteKg: Number.POSITIVE_INFINITY },
    { cigaretteButts: -1 },
    { cigaretteButts: Number.NaN },
    { cigaretteButts: Number.POSITIVE_INFINITY },
  ])("does not turn an invalid component into a measured zero (%j)", (input) => {
    const result = score(input);

    expect(result.wasteScore).toBe(
      Object.prototype.hasOwnProperty.call(input, "wasteKg") ? null : result.wasteScore,
    );
    expect(result.buttsScore).toBe(
      Object.prototype.hasOwnProperty.call(input, "cigaretteButts") ? null : result.buttsScore,
    );
  });

  it("matches an independent normalization oracle for valid action denominators", () => {
    const oracle = (amount: number, volunteers: number, reference: number) =>
      Math.max(0, Math.min(100, Math.round((100 * amount) / volunteers / reference)));

    for (const volunteersCount of [1, 2, 7]) {
      for (const wasteKg of [0, 1, 20, 80]) {
        const result = score({ wasteKg, volunteersCount });
        expect(result.wasteScore).toBe(oracle(wasteKg, volunteersCount, references.wastePerVolunteer!));
      }
    }
  });

  it("saturates positive arithmetic overflow at the upper score bound", () => {
    expect(score({ wasteKg: Number.MAX_VALUE }).wasteScore).toBe(100);
    expect(score({ cigaretteButts: Number.MAX_VALUE }).buttsScore).toBe(100);
  });
});
