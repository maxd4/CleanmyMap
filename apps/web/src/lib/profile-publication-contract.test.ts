import { describe, expect, it } from "vitest";
import { DEFAULT_PROFILE_PUBLICATION_SETTINGS, profilePublicationSettingsSchema } from "./profile-publication-contract";

describe("optional public profile settings contract", () => {
  it("starts with every publication choice disabled", () => {
    expect(DEFAULT_PROFILE_PUBLICATION_SETTINGS).toEqual({
      pageEnabled: false, bio: null, shareGamification: false, shareActivity: false,
      shareAffiliations: false, shareTerritory: false,
    });
  });

  it("accepts a 500 character bio and rejects 501 characters or extra fields", () => {
    expect(profilePublicationSettingsSchema.safeParse({ ...DEFAULT_PROFILE_PUBLICATION_SETTINGS, bio: "x".repeat(500) }).success).toBe(true);
    expect(profilePublicationSettingsSchema.safeParse({ ...DEFAULT_PROFILE_PUBLICATION_SETTINGS, bio: "x".repeat(501) }).success).toBe(false);
    expect(profilePublicationSettingsSchema.safeParse({ ...DEFAULT_PROFILE_PUBLICATION_SETTINGS, email: "private@example.test" }).success).toBe(false);
  });
});
