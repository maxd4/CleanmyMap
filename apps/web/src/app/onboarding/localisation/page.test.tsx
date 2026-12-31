import { describe, expect, it } from "vitest";
import { buildSeoRedirectTarget } from "@/lib/seo/indexability";

describe("/onboarding/localisation centralized legacy route", () => {
  it("preserves a safe next route and referral through the proxy target builder", () => {
    expect(buildSeoRedirectTarget("/onboarding/localisation", new URLSearchParams(
      "next=%2Fspogomi%2Fparis%3Ffocus%3Dregistration%23form&ref=INVITE%2042",
    ))).toBe("/onboarding?next=%2Fspogomi%2Fparis%3Ffocus%3Dregistration%23form&ref=INVITE%2042");
  });

  it.each(["//external.example", "/onboarding/localisation?next=%2Freports"]) (
    "drops unsafe or recursive next value %s while retaining the referral",
    (next) => {
      const params = new URLSearchParams({ next, ref: "INVITE" });
      expect(buildSeoRedirectTarget("/onboarding/localisation", params)).toBe("/onboarding?ref=INVITE");
    },
  );
});