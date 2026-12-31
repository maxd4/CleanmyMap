import { describe, expect, it } from "vitest";
import {
  validateQuestQuotaRecord,
  validateQuestQuotaRegistry,
  type QuestQuotaRecord,
} from "./quest-quota-registry";

const record = (overrides: Partial<QuestQuotaRecord> = {}): QuestQuotaRecord => ({
  mechanicCode: "sample-mechanic",
  profile: "light",
  supabaseSummary: "One bounded read",
  vercelSummary: "One request per explicit action",
  boundsSummary: "No polling; capped response",
  ...overrides,
});

describe("quest quota registry", () => {
  it("requires all usage and bounds fields for a single record", () => {
    expect(validateQuestQuotaRecord(record({ boundsSummary: " " })).errors).toContain(
      "boundsSummary is required",
    );
  });

  it("validates all profiles and aggregates counts", () => {
    const result = validateQuestQuotaRegistry([
      record(),
      record({ mechanicCode: "moderate-example", profile: "moderate" }),
      record({ mechanicCode: "heavy-example", profile: "heavy_exception", exceptionJustification: "Bounded exceptional workload" }),
    ]);
    expect(result.valid).toBe(true);
    expect(result.totals).toEqual({ light: 1, moderate: 1, heavy_exception: 1 });
  });

  it("rejects incomplete records, unjustified exceptions, and duplicate codes", () => {
    const result = validateQuestQuotaRegistry([
      record({ supabaseSummary: "", profile: "heavy_exception" }),
      record({ mechanicCode: "SAMPLE-MECHANIC" }),
    ]);
    expect(result.valid).toBe(false);
    expect(result.errors).toEqual(expect.arrayContaining([
      "records[0].supabaseSummary is required",
      "records[0].heavy_exception requires exceptionJustification",
      "records[1].mechanicCode must be unique",
    ]));
  });
});
