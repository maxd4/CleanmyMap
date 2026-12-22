import React from "react";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup as renderRaw } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SitePreferencesProvider } from "@/components/ui/site-preferences-provider";

const TestSitePreferencesProvider = SitePreferencesProvider as React.ComponentType<
  Omit<React.ComponentProps<typeof SitePreferencesProvider>, "children"> & { children?: React.ReactNode }
>;

function renderWithPreferences(element: React.ReactNode) {
  return renderRaw(React.createElement(TestSitePreferencesProvider, { initialLocale: "fr" }, element));
}

const mocks = vi.hoisted(() => ({
  getSafeAuthSession: vi.fn(),
  getLocalDevAuthState: vi.fn(() => ({ active: false, role: null })),
  getCurrentUserIdentity: vi.fn(),
  isFeatureEnabled: vi.fn(() => true),
  resolveActionResumePhase: vi.fn(),
  getCurrentUserTerritoryLocationPreference: vi.fn(),
}));

vi.mock("@/lib/auth/safe-session", () => ({
  getSafeAuthSession: mocks.getSafeAuthSession,
}));

vi.mock("@/lib/auth/local-dev-auth-state.server", () => ({
  getLocalDevAuthState: mocks.getLocalDevAuthState,
}));

vi.mock("@/lib/authz", () => ({
  getCurrentUserIdentity: mocks.getCurrentUserIdentity,
}));

vi.mock("@/lib/feature-flags", () => ({
  isFeatureEnabled: mocks.isFeatureEnabled,
}));
vi.mock("@/lib/actions/action-resume", () => ({
  resolveActionResumePhase: mocks.resolveActionResumePhase,
}));
vi.mock("@/lib/auth/user-territory", () => ({
  getCurrentUserTerritoryLocationPreference: mocks.getCurrentUserTerritoryLocationPreference,
}));

vi.mock("@/components/actions/action-creation-shell", () => ({
  ActionCreationShell: (props: Record<string, unknown>) =>
    React.createElement("div", {
      "data-testid": "action-creation-shell",
      "data-authenticated": String(props.isAuthenticated),
      "data-action-id": String(props.initialActionId ?? ""),
      "data-event-id": String(props.linkedEventId ?? ""),
      "data-initial-tab": String(props.initialTab ?? ""),
      "data-initial-panel": String(props.initialPanel ?? ""),
      "data-initial-map-location": props.initialMapLocation ? `${(props.initialMapLocation as { latitude: number }).latitude},${(props.initialMapLocation as { longitude: number }).longitude}` : "",
      "data-initial-section": String(props.initialSection ?? ""),
      "data-sign-in-href": String(props.signInHref ?? ""),
      "data-sign-up-href": String(props.signUpHref ?? ""),
      "data-country-code": String(props.countryCode ?? ""),
    }),
}));

import NewActionPage from "./page";
import { resolveInitialMapLocation } from "./page-context";

const source = readFileSync(new URL("./page.tsx", import.meta.url), "utf8");

describe("action creation entry point", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getSafeAuthSession.mockResolvedValue({
      userId: null,
      clerkReachable: true,
      state: "anonymous",
    });
    mocks.getCurrentUserIdentity.mockResolvedValue(null);
    mocks.resolveActionResumePhase.mockResolvedValue("post_action_draft");
    mocks.getCurrentUserTerritoryLocationPreference.mockResolvedValue(null);
  });

  it("does not expose the former clean-place mode", () => {
    expect(source).not.toContain('params?.["mode"]');
    expect(source).not.toContain("mode=propre");
    expect(source).not.toContain('initialRecordType={initialRecordType}');
    expect(source).not.toContain("getSupabaseServerClient()");
    expect(source).not.toContain("loadActionById");
  });

  it("accepts only a single valid latitude and longitude for map-origin prefill", () => {
    expect(resolveInitialMapLocation({ lat: "48.8566", lng: "2.3522" })).toEqual({ latitude: 48.8566, longitude: 2.3522 });
    expect(resolveInitialMapLocation({ lat: "", lng: "2.3522" })).toBeNull();
    expect(resolveInitialMapLocation({ lat: ["48.8", "48.9"], lng: "2.3" })).toBeNull();
    expect(resolveInitialMapLocation({ lat: "91", lng: "2.3" })).toBeNull();
  });

  it("passes the map point to the canonical itinerary form", async () => {
    const html = renderWithPreferences(await NewActionPage({
      searchParams: Promise.resolve({ panel: "itineraire", lat: "48.8566", lng: "2.3522" }),
    }));
    expect(html).toContain('data-initial-panel="itineraire"');
    expect(html).toContain('data-initial-map-location="48.8566,2.3522"');
    expect(html).toContain('data-sign-in-href="/sign-in?redirect_url=%2Factions%2Fnew%3Fpanel%3Ditineraire%26section%3Dpreparer%26lat%3D48.8566%26lng%3D2.3522"');
    expect(html).toContain('data-sign-up-href="/sign-up?redirect_url=%2Factions%2Fnew%3Fpanel%3Ditineraire%26section%3Dpreparer%26lat%3D48.8566%26lng%3D2.3522"');
  });

  it("keeps the action metadata in French", () => {
    expect(source).not.toContain("累计");
    expect(source).toContain("estimations d’impact");
  });

  it("passes the anonymous auth state and return context to the direct action forms", async () => {
    const html = renderWithPreferences(
      await NewActionPage({
        searchParams: Promise.resolve({
          fromEventId: "event-42",
          actionId: "action-7",
        }),
      }),
    );

    expect(html).not.toContain("<form");
    expect(html).toContain('data-authenticated="false"');
    expect(html).toContain('data-action-id="action-7"');
    expect(html).toContain('data-event-id="event-42"');
    expect(html).toContain('data-initial-panel="pre-formulaire"');
    expect(html).toContain('data-initial-section="definir"');
    expect(html).toContain('data-initial-tab="after"');
    expect(html).toContain(
      'data-sign-in-href="/sign-in?redirect_url=%2Factions%2Fnew%3Ftab%3Dafter%26fromEventId%3Devent-42%26actionId%3Daction-7"',
    );
    expect(html).toContain(
      'data-sign-up-href="/sign-up?redirect_url=%2Factions%2Fnew%3Ftab%3Dafter%26fromEventId%3Devent-42%26actionId%3Daction-7"',
    );
  });

  it("passes auth, pre-action context and action hydration through for an authenticated admin", async () => {
    mocks.getSafeAuthSession.mockResolvedValue({
      userId: "user-1",
      clerkReachable: true,
      state: "authenticated",
    });
    mocks.getCurrentUserIdentity.mockResolvedValue({
      role: "admin",
      actorNameOptions: ["Admin test"],
      displayName: "Admin test",
      username: "admin-test",
    });
    mocks.getCurrentUserTerritoryLocationPreference.mockResolvedValue({
      country: "BE",
      level: "country",
      label: "Belgique",
      subtitle: null,
      arrondissement: null,
      arrondissementCity: null,
      locationType: "residence",
    });

    const html = renderWithPreferences(
      await NewActionPage({
        searchParams: Promise.resolve({
          fromEventId: "event-42",
          actionId: "action-7",
        }),
      }),
    );

    expect(html).toContain('data-authenticated="true"');
    expect(html).toContain('data-action-id="action-7"');
    expect(html).toContain('data-event-id="event-42"');
    expect(html).toContain('data-initial-panel="pre-formulaire"');
    expect(html).toContain('data-initial-tab="after"');
    expect(html).toContain('data-country-code="BE"');
    expect(html).not.toContain("public-preview");
    expect(html).not.toContain("Aperçu public");
  });

  it("keeps the planner entry path and linked event in the canonical auth return", async () => {
    const html = renderWithPreferences(
      await NewActionPage({
        searchParams: Promise.resolve({ from: "planner", fromEventId: "event-42" }),
      }),
    );

    expect(html).toContain('data-initial-tab="before"');
    expect(html).toContain('data-initial-panel="pre-formulaire"');
    expect(html).toContain('data-initial-section="preparer"');
    expect(html).toContain(
      'data-sign-in-href="/sign-in?redirect_url=%2Factions%2Fnew%3Fsection%3Dpreparer%26fromEventId%3Devent-42%26from%3Dplanner"',
    );
  });

  it("keeps the duplication source through an authentication redirect", async () => {
    const html = renderWithPreferences(
      await NewActionPage({
        searchParams: Promise.resolve({ duplicateFrom: "source-action-42" }),
      }),
    );

    expect(html).toContain(
      'data-sign-in-href="/sign-in?redirect_url=%2Factions%2Fnew%3FduplicateFrom%3Dsource-action-42"',
    );
    expect(html).toContain(
      'data-sign-up-href="/sign-up?redirect_url=%2Factions%2Fnew%3FduplicateFrom%3Dsource-action-42"',
    );
  });

  it("maps legacy formalities links to preparation without changing the action identity", async () => {
    const html = renderWithPreferences(
      await NewActionPage({
        searchParams: Promise.resolve({
          step: "paris",
          actionId: "action-42",
          fromEventId: "event-42",
        }),
      }),
    );

    expect(html).toContain('data-initial-section="preparer"');
    expect(html).toContain('data-action-id="action-42"');
    expect(html).toContain('data-event-id="event-42"');
  });

  it("keeps a published pre-action on the before-action path when it is resumed", async () => {
    mocks.resolveActionResumePhase.mockResolvedValue("pre_action");
    const html = renderWithPreferences(
      await NewActionPage({
        searchParams: Promise.resolve({ from: "before", actionId: "action-42" }),
      }),
    );

    expect(html).toContain('data-initial-tab="before"');
    expect(html).toContain('data-initial-panel="pre-formulaire"');
    expect(html).toContain('data-action-id="action-42"');
  });

  it("resumes a persisted pre-action on the Pré-formulaire tab", async () => {
    mocks.resolveActionResumePhase.mockResolvedValue("pre_action");

    const html = renderWithPreferences(
      await NewActionPage({
        searchParams: Promise.resolve({ actionId: "pre-action-42" }),
      }),
    );

    expect(html).toContain('data-initial-tab="before"');
    expect(html).toContain('data-action-id="pre-action-42"');
  });

  it("does not resolve an action when an explicit tab is supplied", async () => {
    const html = renderWithPreferences(
      await NewActionPage({
        searchParams: Promise.resolve({
          actionId: "private-action-42",
          tab: "before",
        }),
      }),
    );

    expect(html).toContain('data-initial-tab="before"');
    expect(mocks.resolveActionResumePhase).not.toHaveBeenCalled();
  });

  it("does not block the authenticated complete form by viewport", () => {
    const viewModelSource = readFileSync(
      new URL(
        "../../../../components/actions/action-declaration/hooks/use-action-declaration-form-view-model.ts",
        import.meta.url,
      ),
      "utf8",
    );

    expect(viewModelSource).toContain("const isCompletionBlocked = !props.isAuthenticated");
    expect(viewModelSource).not.toContain("isMobile");
    expect(viewModelSource).not.toContain("Saisie mobile indisponible");
    expect(viewModelSource).not.toContain("Aperçu mobile");
  });

  it("keeps the action entry focused on terrain results", () => {
    const formContentSource = readFileSync(
      new URL(
        "../../../../components/actions/action-declaration/action-declaration-form-content.tsx",
        import.meta.url,
      ),
      "utf8",
    );
    const sectionsSource = readFileSync(
      new URL(
        "../../../../components/actions/action-declaration/action-declaration-form-sections.tsx",
        import.meta.url,
      ),
      "utf8",
    );
    const formSource = `${formContentSource}\n${sectionsSource}`;
    const identitySource = readFileSync(
      new URL(
        "../../../../components/actions/action-declaration/steps/action-step-identity.tsx",
        import.meta.url,
      ),
      "utf8",
    );

    expect(formSource).toContain("Déclarer les résultats terrain");
    expect(formSource).toContain("Préparation existante reprise");
    expect(formSource).not.toContain("Formulaire continu");
    expect(formSource).not.toContain("4 rubriques");
    expect(formSource).not.toContain("Pré-action");
    expect(formSource).not.toContain("loadedActionPhase ??");
    expect(identitySource).not.toContain("Type d&apos;action");
    expect(identitySource).not.toContain("Action terrain");
    for (const sectionLabel of [
      "Identifier l’action",
      "Déclarer les participants",
      "Déclarer les résultats collectés",
      "Documenter le terrain",
      "Vérifier et transmettre",
    ]) {
      expect(formSource).toContain(sectionLabel);
    }
  });
});
