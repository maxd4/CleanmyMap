import { describe, expect, it, vi } from "vitest";
import { SEO_HTTP_REDIRECT_SOURCES } from "@/lib/seo/indexability";

const getSafeAuthSessionMock = vi.hoisted(() => vi.fn());
const loadGateMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/auth/safe-session", () => ({
  getSafeAuthSession: getSafeAuthSessionMock,
}));

vi.mock("@/lib/auth/account-completion-gate", () => ({
  loadAccountCompletionGateState: loadGateMock,
}));

vi.mock("@/components/partners/partner-onboarding-form", () => ({
  PartnerOnboardingForm: () => "PartnerOnboardingForm",
}));

vi.mock("@/components/account/account-completion-gate", () => ({
  AccountCompletionGate: ({ children }: { children: unknown }) => children,
}));

import PartnerOnboardingPage from "../onboarding/page";

describe("partners network & onboarding pages", () => {
  it("keeps both historical network URLs in the proxy redirect registry", () => {
    expect(SEO_HTTP_REDIRECT_SOURCES).toContain("/partners/network");
    expect(SEO_HTTP_REDIRECT_SOURCES).toContain("/partners/network/pepite");
  });

  it("renders unauthenticated and authenticated states on /partners/onboarding", async () => {
    getSafeAuthSessionMock.mockResolvedValueOnce({
      userId: null,
      clerkReachable: true,
    });
    const anonTree = await PartnerOnboardingPage();
    expect(anonTree).toBeDefined();

    getSafeAuthSessionMock.mockResolvedValueOnce({
      userId: "user-123",
      clerkReachable: true,
    });
    loadGateMock.mockResolvedValueOnce({ completed: true });
    const authedTree = await PartnerOnboardingPage();
    expect(authedTree).toBeDefined();
  });
});
