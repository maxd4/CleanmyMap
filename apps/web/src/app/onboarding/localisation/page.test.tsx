import { describe, expect, it } from "vitest";
import LocalisationOnboardingPage from "./page";

describe("/onboarding/localisation legacy route", () => {
  it("permanently redirects to onboarding while preserving the safe next route and referral", async () => {
    await expect(LocalisationOnboardingPage({
      searchParams: Promise.resolve({
        next: "/spogomi/paris?focus=registration#form",
        ref: "INVITE 42",
      }),
    })).rejects.toMatchObject({
      digest: "NEXT_REDIRECT;replace;/onboarding?next=%2Fspogomi%2Fparis%3Ffocus%3Dregistration%23form&ref=INVITE%2042;308;",
    });
  });

  it("keeps an unsafe or recursive next route on the canonical onboarding page", async () => {
    await expect(LocalisationOnboardingPage({
      searchParams: Promise.resolve({ next: "//external.example", ref: "INVITE" }),
    })).rejects.toMatchObject({
      digest: "NEXT_REDIRECT;replace;/onboarding?ref=INVITE;308;",
    });
  });
});
