import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

type SitePreferencesProps = { refreshServerComponents: () => void };
type ClerkLocalizationProps = {
  signInUrl: string;
  signUpUrl: string;
  publishableKey?: string;
  proxyUrl?: string;
  domain?: string;
  isSatellite?: boolean;
  satelliteAutoSync?: boolean;
  allowedRedirectOrigins?: string[];
};

const providerMocks = vi.hoisted(() => ({
  pathname: "/preview/actions/new",
  refresh: vi.fn(),
  sitePreferences: vi.fn<(props: SitePreferencesProps) => undefined>(() => undefined),
  clerkLocalization: vi.fn<(props: ClerkLocalizationProps) => undefined>(() => undefined),
  posthog: vi.fn(),
  chrome: vi.fn(),
  footer: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  usePathname: () => providerMocks.pathname,
  useRouter: () => ({ refresh: providerMocks.refresh }),
}));
vi.mock("@/components/ui/site-preferences-provider", () => ({
  SitePreferencesProvider: (props: { children: ReactNode; refreshServerComponents: () => void }) => {
    providerMocks.sitePreferences(props);
    return props.children;
  },
}));
vi.mock("@/components/auth/clerk-localization-provider", () => ({
  ClerkLocalizationProvider: (props: ClerkLocalizationProps & { children: ReactNode }) => {
    providerMocks.clerkLocalization(props);
    return props.children;
  },
}));
vi.mock("@/components/posthog-provider", () => ({
  PostHogProvider: (props: { children: ReactNode }) => {
    providerMocks.posthog();
    return props.children;
  },
}));
vi.mock("@/components/layout/root-layout-chrome", () => ({
  RootLayoutChrome: () => {
    providerMocks.chrome();
    return <div>Page header</div>;
  },
}));
vi.mock("@/components/accueil/accueil-footer", () => ({
  HomeFooter: () => {
    providerMocks.footer();
    return <div>Page footer</div>;
  },
}));

import { RootLayoutHead } from "./root-layout-head";
import { RootLayoutProviders } from "./root-layout-providers";

describe("local QA root shell", () => {
  beforeEach(() => {
    providerMocks.pathname = "/preview/actions/new";
    providerMocks.refresh.mockClear();
    providerMocks.sitePreferences.mockClear();
    providerMocks.clerkLocalization.mockClear();
    providerMocks.posthog.mockClear();
    providerMocks.chrome.mockClear();
    providerMocks.footer.mockClear();
  });

  it("does not mount authentication, analytics, preferences, or their browser initializer", () => {
    const markup = renderToStaticMarkup(
      <RootLayoutProviders clerkRuntime={{ publishableKey: "synthetic" }}>
        <p>QA form</p>
      </RootLayoutProviders>,
    );
    const head = renderToStaticMarkup(<RootLayoutHead />);

    expect(markup).toContain("QA form");
    expect(markup).not.toContain("Aller au contenu principal");
    expect(head).toBe("");
  });

  it("mounts the standard providers and forwards proxy-safe Clerk settings", () => {
    providerMocks.pathname = "/fr/actions";
    const markup = renderToStaticMarkup(
      <RootLayoutProviders
        clerkRuntime={{
          publishableKey: "synthetic-key",
          proxyUrl: "https://clerk-proxy.example.test",
          domain: "clerk.example.test",
          isSatellite: true,
          satelliteAutoSync: true,
          allowedRedirectOrigins: ["https://cleanmymap.test"],
        }}
      >
        <p>Page content</p>
      </RootLayoutProviders>,
    );

    expect(markup).toContain("Aller au contenu principal");
    expect(markup).toContain("Page header");
    expect(markup).toContain("Page content");
    expect(markup).toContain("Page footer");
    expect(providerMocks.sitePreferences).toHaveBeenCalledTimes(1);
    expect(typeof providerMocks.sitePreferences.mock.calls[0]?.[0].refreshServerComponents).toBe("function");
    expect(providerMocks.clerkLocalization).toHaveBeenCalledWith(expect.objectContaining({
      signInUrl: "/sign-in",
      signUpUrl: "/sign-up",
      publishableKey: "synthetic-key",
      proxyUrl: "https://clerk-proxy.example.test",
      domain: undefined,
      isSatellite: undefined,
      satelliteAutoSync: undefined,
      allowedRedirectOrigins: ["https://cleanmymap.test"],
    }));
    expect(providerMocks.posthog).toHaveBeenCalledOnce();
    expect(providerMocks.chrome).toHaveBeenCalledOnce();
    expect(providerMocks.footer).toHaveBeenCalledOnce();
  });
});
