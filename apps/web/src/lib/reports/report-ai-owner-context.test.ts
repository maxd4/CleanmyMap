import { describe, expect, it } from "vitest";
import { projectReportAiOwnerContext } from "./report-ai-owner-context";

const generatedAt = "2026-12-26T12:30:00.000Z";

describe("report AI owner context", () => {
  it("uses the profile value selected by its public name mode and a known progression level", () => {
    expect(projectReportAiOwnerContext({
      profile: { display_name: "Camille Martin", display_name_mode: "full_name", handle: "camille" },
      progression: { current_level: 4 },
      generatedAt,
    })).toEqual({
      publicName: { value: "Camille Martin", status: "PUBLIC", provenance: "profiles.public_name_mode" },
      progressionLevel: { value: 4, status: "AVAILABLE", provenance: "progression_profiles.current_level" },
      generatedAt: { value: generatedAt, status: "SERVER_GENERATED", provenance: "server_clock" },
    });
    expect(projectReportAiOwnerContext({
      profile: { display_name: "Camille Martin", display_name_mode: "pseudo", handle: "camille-eco" },
      progression: { current_level: "5" },
      generatedAt,
    }).publicName.value).toBe("camille-eco");
  });

  it("fails closed for missing profile or progression and rejects identity shaped values", () => {
    const absent = projectReportAiOwnerContext({ profile: null, progression: null, generatedAt });
    expect(absent.publicName).toEqual({ value: null, status: "UNAVAILABLE", provenance: null });
    expect(absent.progressionLevel).toEqual({ value: null, status: "UNAVAILABLE", provenance: null });
    expect(projectReportAiOwnerContext({
      profile: { display_name: "name@example.test", display_name_mode: "full_name" },
      progression: { current_level: 0 },
      generatedAt,
    })).toMatchObject({
      publicName: { value: null, status: "UNAVAILABLE" },
      progressionLevel: { value: null, status: "UNAVAILABLE" },
    });
  });
});
