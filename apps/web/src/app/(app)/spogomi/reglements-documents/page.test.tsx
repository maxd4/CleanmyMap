import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ locale: "fr", getSafeAuthSession: vi.fn() }));
vi.mock("@/lib/server-preferences", () => ({ getServerLocale: async () => mocks.locale }));
vi.mock("@/lib/i18n/server-translation", () => ({
  getTranslation: (namespace: string, locale: string) => ({
    t: (key: string) => ({
      "fr:understanding.library.pageTitle": "Règlements et documents SPOGOMI",
      "fr:understanding.library.pageDescription": "Guides et sources vérifiées.",
      "fr:understanding.library.backToSpogomi": "Retour à SPOGOMI",
      "en:understanding.library.pageTitle": "SPOGOMI rules and documents",
      "en:understanding.library.pageDescription": "Guides and verified sources.",
      "en:understanding.library.backToSpogomi": "Back to SPOGOMI",
    } as Record<string, string>)[`${locale}:${key}`] ?? `${namespace}.${key}`,
  }),
}));
vi.mock("@/lib/auth/safe-session", () => ({ getSafeAuthSession: mocks.getSafeAuthSession }));
vi.mock("@/lib/metadata", () => ({ buildPageMetadata: (canonical: string, metadata: Record<string, unknown>) => ({ ...metadata, alternates: { canonical } }) }));
vi.mock("@/lib/ui/page-families", () => ({ resolvePageFamily: () => ({ id: "agir" }) }));
vi.mock("@/components/ui/cmm-section", () => ({ CmmPageLayout: ({ children }: React.PropsWithChildren) => <main>{children}</main> }));
vi.mock("@/components/ui/page-header", () => ({ PageHeader: ({ title, subtitle }: { title: string; subtitle: string }) => <header><h1>{title}</h1><p>{subtitle}</p></header> }));
vi.mock("@/components/spogomi/spogomi-index-sections", () => ({ SpogomiRegulationsLibrary: ({ locale, isSignedIn }: { locale: string; isSignedIn: boolean }) => <div data-testid="spogomi-library" data-locale={locale} data-authenticated={isSignedIn} /> }));

import Page, { generateMetadata } from "./page";

describe("/spogomi/reglements-documents", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getSafeAuthSession.mockResolvedValue({ userId: null });
  });

  it.each([
    ["fr", "Règlements et documents SPOGOMI", "Retour à SPOGOMI"],
    ["en", "SPOGOMI rules and documents", "Back to SPOGOMI"],
  ])("renders the public library route in %s", async (locale, title, backLabel) => {
    mocks.locale = locale;
    const markup = renderToStaticMarkup(await Page());
    expect(markup).toContain(`<h1>${title}</h1>`);
    expect(markup).toContain(`href="/spogomi"`);
    expect(markup).toContain(backLabel);
    expect(markup).toContain('data-testid="spogomi-library"');
    expect(markup).toContain(`data-locale="${locale}"`);
    expect(markup).toContain('data-authenticated="false"');
  });

  it("keeps the public library indexable with a self canonical", async () => {
    const metadata = await generateMetadata();
    expect(metadata.robots).toEqual({ index: true, follow: true });
    expect(metadata.alternates).toMatchObject({ canonical: "/spogomi/reglements-documents" });
  });

  it("uses an optional authenticated session only for personal context", async () => {
    mocks.getSafeAuthSession.mockResolvedValue({ userId: "user-1" });
    const markup = renderToStaticMarkup(await Page());
    expect(markup).toContain('data-authenticated="true"');
    expect(markup).toContain('href="/spogomi"');
  });
});
