import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@clerk/nextjs", () => ({ useAuth: () => ({ isLoaded: true, isSignedIn: false, userId: null }) }));

const mocks = vi.hoisted(() => ({
  loadPublishedSpogomiEventBySlug: vi.fn(),
  loadSpogomiTeamResultForm: vi.fn(),
  getSupabaseServerClient: vi.fn(),
  cookies: vi.fn(),
  requireAuthenticatedAccess: vi.fn(),
  requireAdminAccess: vi.fn(),
  redirect: vi.fn((target: string) => {
    throw new Error(`redirect:${target}`);
  }),
  notFound: vi.fn(() => {
    throw new Error("not-found");
  }),
  getSafeAuthSession: vi.fn(),
  loadSpogomiEventJourney: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  redirect: mocks.redirect,
  notFound: mocks.notFound,
}));
vi.mock("next/headers", () => ({ cookies: mocks.cookies }));
vi.mock("next/link", () => ({
  default: ({
    children,
    ...props
  }: React.PropsWithChildren<Record<string, unknown>>) =>
    React.createElement("a", props, children),
}));
vi.mock("lucide-react", () => ({
  ArrowLeft: () => null,
  ArrowRight: () => null,
  BadgeCheck: () => null,
  BookOpen: () => null,
  CalendarDays: () => null,
  CircleAlert: () => null,
  CircleHelp: () => null,
  Clock3: () => null,
  Globe2: () => null,
  Gavel: () => null,
  LifeBuoy: () => null,
  KeyRound: () => null,
  LogIn: () => null,
  ListChecks: () => null,
  LockKeyhole: () => null,
  MapPin: () => null,
  Navigation: () => null,
  PackageCheck: () => null,
  Phone: () => null,
  ShieldCheck: () => null,
  Trophy: () => null,
}));
vi.mock("@/components/ui/cmm-card", () => ({
  CmmCard: ({
    children,
    ...props
  }: React.PropsWithChildren<Record<string, unknown>>) =>
    React.createElement("div", props, children),
}));
vi.mock("@/components/ui/cmm-button", () => ({
  CmmButton: ({
    children,
    href,
    ...props
  }: React.PropsWithChildren<Record<string, unknown>>) =>
    href
      ? React.createElement("a", { ...props, href }, children)
      : React.createElement("button", props, children),
  CmmButtonGroup: ({ children }: React.PropsWithChildren) =>
    React.createElement("div", null, children),
}));
vi.mock("@/components/ui/cmm-disclosure", () => ({
  CmmDisclosure: ({
    children,
    summary,
  }: React.PropsWithChildren<{ summary: React.ReactNode }>) =>
    React.createElement(
      "details",
      null,
      React.createElement("summary", null, summary),
      children,
    ),
}));
vi.mock("@/components/ui/cmm-feedback", () => ({
  CmmFeedback: ({
    children,
    title,
  }: React.PropsWithChildren<{ title: string }>) =>
    React.createElement("div", { role: "alert" }, title, children),
}));
vi.mock("@/components/ui/cmm-icon", () => ({ CmmIcon: () => null }));
vi.mock("@/components/ui/page-header", () => ({
  PageHeader: ({ title, subtitle }: { title: string; subtitle: string }) =>
    React.createElement("header", null, title, subtitle),
}));
vi.mock("@/lib/ui/page-families", () => ({
  resolvePageFamily: () => "spogomi",
}));
vi.mock("@/lib/supabase/server", () => ({
  getSupabaseServerClient: mocks.getSupabaseServerClient,
}));
vi.mock("@/lib/authz", () => ({
  requireAuthenticatedAccess: mocks.requireAuthenticatedAccess,
  requireAdminAccess: mocks.requireAdminAccess,
}));
vi.mock("@/lib/spogomi/public-service", () => ({
  loadPublishedSpogomiEventBySlug: mocks.loadPublishedSpogomiEventBySlug,
}));
vi.mock("@/lib/auth/safe-session", () => ({
  getSafeAuthSession: mocks.getSafeAuthSession,
}));
vi.mock("@/lib/spogomi/event-journey-service", () => ({
  loadSpogomiEventJourney: mocks.loadSpogomiEventJourney,
}));
vi.mock("@/lib/spogomi/result-service", () => ({
  loadSpogomiTeamResultForm: mocks.loadSpogomiTeamResultForm,
}));
vi.mock("@/lib/spogomi/team-access", () => ({
  SPOGOMI_TEAM_SESSION_COOKIE: "spogomi_team_session",
}));
vi.mock("@/components/spogomi/spogomi-public-route-map", () => ({
  SpogomiPublicRouteMap: () =>
    React.createElement("div", { "data-testid": "route-map" }),
}));
vi.mock("@/components/spogomi/spogomi-identity-link-card", () => ({
  SpogomiIdentityLinkCard: () =>
    React.createElement("div", { "data-testid": "identity-link" }),
}));
vi.mock("@/components/spogomi/spogomi-volunteer-contributions-card", () => ({
  SpogomiVolunteerContributionsCard: () =>
    React.createElement("div", { "data-testid": "contributions" }),
}));
vi.mock("@/components/spogomi/spogomi-public-results", () => ({
  SpogomiPublicResults: () =>
    React.createElement("div", { "data-testid": "results" }),
}));
vi.mock("@/components/spogomi/spogomi-photo-gallery", () => ({
  SpogomiPhotoGallery: () =>
    React.createElement("div", { "data-testid": "gallery" }),
}));
vi.mock("@/components/spogomi/spogomi-team-join-button", () => ({
  SpogomiTeamJoinButton: ({ teamId }: { teamId: string }) =>
    React.createElement("span", { "data-team-id": teamId }),
}));
vi.mock("@/components/spogomi/spogomi-admission-request-card", () => ({
  SpogomiAdmissionRequestCard: ({ signInHref }: { signInHref: string }) =>
    React.createElement("div", {
      "data-testid": "admission",
      "data-sign-in-href": signInHref,
    }),
}));
vi.mock("@/components/spogomi/spogomi-volunteer-help-proposal-form", () => ({
  SpogomiVolunteerHelpProposalForm: () =>
    React.createElement("div", { "data-testid": "volunteer-help" }),
}));
vi.mock("@/components/spogomi/spogomi-team-result-form", () => ({
  SpogomiTeamResultForm: ({
    form,
  }: {
    form: { team: { publicName: string } };
  }) => React.createElement("div", { "data-team-form": form.team.publicName }),
}));
vi.mock("@/components/spogomi/spogomi-identity-assistance-invitation", () => ({
  SpogomiIdentityAssistanceInvitation: ({
    eventId,
    token,
  }: {
    eventId: string;
    token: string;
  }) =>
    React.createElement("div", { "data-assistance": `${eventId}:${token}` }),
}));

import SpogomiPublicEventPage, { generateMetadata } from "./[eventSlug]/page";
import SpogomiCachanDemonstrationPage from "./demonstration/cachan/page";
import SpogomiTeamPage from "./[eventSlug]/equipe/page";
import SpogomiIdentityAssistancePage from "./assistance/page";
import SpogomiOrganizerDashboardPage from "../dashboard/spogomi/page";

const event = {
  id: "event-1",
  name: "SPOGOMI Paris",
  slug: "paris-2026",
  lifecycle: "upcoming",
  mode: "mixed",
  startsAt: "2026-06-01T10:00:00.000Z",
  endsAt: "2026-06-01T14:00:00.000Z",
  locationLabel: "Paris",
  actionHref: "/actions/action-1",
  organizer: {
    verifiedName: "Association synthétique",
    territory: "Paris",
    officialSiteUrl: null,
    partnerProfileHref: null,
  },
  teams: [
    {
      id: "team-1",
      divisionId: "division-casual",
      divisionType: "casual",
      teamNumber: 1,
      publicName: "Alpha",
    },
    {
      id: "team-2",
      divisionId: "division-world",
      divisionType: "world_cup",
      teamNumber: 2,
      publicName: "Bravo",
    },
  ],
  divisions: [
    { id: "division-casual", type: "casual", regulationVersion: "casual-v3", regulationStatus: "complete", regulationSourceReference: "https://rules.example.test/casual-v3" },
    { id: "division-world", type: "world_cup", regulationVersion: "world-v2", regulationStatus: "incomplete", regulationSourceReference: null },
  ],
  route: {
    fileName: "route.gpx",
    referenceDistanceKm: 2.4,
    coordinates: [[2.3, 48.8]],
  },
  practicalInformation: {
    meetingPoint: "Entrée nord",
    collectionZone: "Berges délimitées",
    unfoldingMessage: "Briefing puis collecte et tri.",
    recommendedMaterials: ["Gants"],
    materialsProvided: ["Pinces"],
    safetyInstructions: "Rester en binôme.",
    organizationContact: "Contact public vérifié",
    assistanceProcedure: "Signaler un incident.",
    schedules: [
      {
        divisionId: "division-casual",
        divisionType: "casual",
        timezoneName: "Europe/Paris",
        officialStartAt: "2026-06-01T10:00:00.000Z",
        collectionLimitAt: "2026-06-01T10:40:00.000Z",
        sortingLimitAt: "2026-06-01T11:00:00.000Z",
        weighingStartAt: "2026-06-01T11:00:00.000Z",
        weighingEndAt: "2026-06-01T11:20:00.000Z",
      },
    ],
  },
  results: null,
  gallery: [],
};

describe("SPOGOMI consumer pages", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getSupabaseServerClient.mockReturnValue({ server: true });
    mocks.getSafeAuthSession.mockResolvedValue({ userId: null });
    mocks.loadSpogomiEventJourney.mockResolvedValue({
      next: {
        key: "quiz",
        title: "Valider le quiz obligatoire",
        description: "Quiz.",
        status: "access_required",
        href: "/sign-in",
      },
      steps: [],
      authorizedSpaces: [],
    });
    mocks.cookies.mockResolvedValue({ get: () => undefined });
    mocks.loadPublishedSpogomiEventBySlug.mockResolvedValue(event);
  });

  it("protects metadata and renders a published mixed event without roster PII", async () => {
    const metadata = await generateMetadata({
      params: Promise.resolve({ eventSlug: "missing" }),
    });
    expect(metadata.title).toBe("SPOGOMI Paris");
    expect(metadata.alternates?.canonical).toBe("/spogomi/paris-2026");
    const markup = renderToStaticMarkup(
      await SpogomiPublicEventPage({
        params: Promise.resolve({ eventSlug: "paris-2026" }),
      }),
    );
    expect(markup).toContain("Casual &amp; World Cup");
    expect(markup).toContain("Association synthétique");
    expect(markup).toContain("route.gpx");
    expect(markup).toContain("Alpha");
    expect(markup).toContain("Informations pratiques");
    expect(markup).toContain("Règlement de cette division · version casual-v3");
    expect(markup).toContain('href="https://rules.example.test/casual-v3"');
    expect(markup).toContain('href="/spogomi/reglements-documents?division=casual#casual"');
    expect(markup).toContain("Entrée nord");
    expect(markup).toContain("Contact public vérifié");
    expect(markup).toContain("Horaires officiels par division");
    expect(markup).toContain("Choisir mon parcours");
    expect(markup).toContain("Bénévoles");
    expect(markup).toContain("Arbitres");
    expect(markup).toContain("Organisateurs");
    expect(markup).toContain("Aperçu");
    expect(markup).toContain("Équipes");
    expect(markup).toContain("Classements");
    expect(markup).toContain("Bilan");
    expect(markup).toContain("Informations");
    expect(markup).toContain("tab=rankings");
    expect(markup).toContain("tab=balance");
    expect(markup).toContain("division=world_cup");
    expect(markup).not.toContain("external_reference");
    expect(markup).not.toContain("requesterClerkId");
  });

  it("keeps a finished public event read-only while exposing the common navigation", async () => {
    mocks.loadPublishedSpogomiEventBySlug.mockResolvedValueOnce({
      ...event,
      lifecycle: "finished",
      registrationStatus: "closed",
      resultsStatus: "certified",
    });
    const markup = renderToStaticMarkup(
      await SpogomiPublicEventPage({
        params: Promise.resolve({ eventSlug: "paris-2026" }),
      }),
    );
    expect(markup).toContain("Classements");
    expect(markup).toContain("Participation clôturée");
    expect(markup).not.toContain('data-testid="admission"');
    expect(markup).not.toContain('data-team-id="team-1"');
    expect(markup).not.toContain("focus=registration");
  });

  it("keeps the selected World Cup guide contextual and states when its regulation is unavailable", async () => {
    const markup = renderToStaticMarkup(await SpogomiPublicEventPage({
      params: Promise.resolve({ eventSlug: "paris-2026" }),
      searchParams: Promise.resolve({ division: "world_cup" }),
    }));
    expect(markup).toContain("World Cup");
    expect(markup).toContain("Le règlement applicable à cette division n’est pas encore disponible publiquement.");
    expect(markup).toContain('href="/spogomi/reglements-documents?division=world-cup#world-cup"');
    expect(markup).not.toContain('href="https://rules.example.test/casual-v3"');
  });

  it("does not publish an edition regulation reference over HTTP", async () => {
    mocks.loadPublishedSpogomiEventBySlug.mockResolvedValueOnce({
      ...event,
      divisions: [{ ...event.divisions[0], regulationSourceReference: "http://rules.example.test/casual-v3" }],
    });
    const markup = renderToStaticMarkup(await SpogomiPublicEventPage({ params: Promise.resolve({ eventSlug: "paris-2026" }) }));
    expect(markup).toContain("Le règlement applicable à cette division n’est pas encore disponible publiquement.");
    expect(markup).not.toContain('href="http://rules.example.test/casual-v3"');
  });

  it("renders the synthetic Cachan edition through the same five-tab read-only navigation", async () => {
    const markup = renderToStaticMarkup(
      await SpogomiCachanDemonstrationPage({
        searchParams: Promise.resolve({ division: "world_cup" }),
      }),
    );
    expect(markup).toContain("Aperçu");
    expect(markup).toContain("Équipes");
    expect(markup).toContain("Classements");
    expect(markup).toContain("Bilan");
    expect(markup).toContain("Informations");
    expect(markup).toContain("Classement final simulé, non officiel");
    expect(markup).toContain("WC-01");
    expect(markup).not.toContain("Inscription");
    expect(markup).not.toContain("Rejoindre une équipe");
  });

  it("uses Casual as the visible and filtered Cachan division when the URL is silent", async () => {
    const markup = renderToStaticMarkup(
      await SpogomiCachanDemonstrationPage({
        searchParams: Promise.resolve({}),
      }),
    );
    expect(markup).toContain("division=casual");
    expect(markup).toContain("CAS-01");
    expect(markup).not.toContain(">WC-01<");
  });

  it("preserves a validated division and action focus in the Clerk return target", async () => {
    renderToStaticMarkup(
      await SpogomiPublicEventPage({
        params: Promise.resolve({ eventSlug: "paris-2026" }),
        searchParams: Promise.resolve({
          focus: "registration",
          division: "world_cup",
        }),
      }),
    );
    expect(mocks.loadSpogomiEventJourney).toHaveBeenCalledWith(
      expect.objectContaining({
        selectedDivisionId: "division-world",
        signInHref:
          "/sign-in?redirect_url=%2Fspogomi%2Fparis-2026%3Ffocus%3Dquiz%26division%3Dworld_cup%23spogomi-sports-registration",
        signInHrefByStep: expect.objectContaining({
          registration:
            "/sign-in?redirect_url=%2Fspogomi%2Fparis-2026%3Ffocus%3Dregistration%26division%3Dworld_cup%23spogomi-sports-registration",
        }),
      }),
    );
    const markup = renderToStaticMarkup(
      await SpogomiPublicEventPage({
        params: Promise.resolve({ eventSlug: "paris-2026" }),
        searchParams: Promise.resolve({ division: "world_cup" }),
      }),
    );
    expect(markup).toContain("division World Cup");
    expect(markup).toContain("division=world_cup");
    expect(markup).toContain("focus%3Dregistration");
  });

  it("discloses the synthetic Cachan scenario when it is actually published", async () => {
    mocks.loadPublishedSpogomiEventBySlug.mockResolvedValueOnce({
      ...event,
      name: "SPOGOMI Cachan, démonstration CleanMyMap — DEMONSTRATION / NON OFFICIEL",
    });
    const markup = renderToStaticMarkup(
      await SpogomiPublicEventPage({
        params: Promise.resolve({ eventSlug: "cachan-demo" }),
      }),
    );
    expect(markup).toContain(
      "Démonstration fictive, données synthétiques, règlement non officiel",
    );
    expect(markup).toContain("non officiels");
  });

  it("fails closed for an unpublished event and differentiates team session absence", async () => {
    mocks.loadPublishedSpogomiEventBySlug.mockResolvedValueOnce(null);
    await expect(
      SpogomiPublicEventPage({
        params: Promise.resolve({ eventSlug: "private" }),
      }),
    ).rejects.toThrow("not-found");
    mocks.loadSpogomiTeamResultForm.mockResolvedValue(null);
    await expect(
      SpogomiTeamPage({ params: Promise.resolve({ eventSlug: "paris-2026" }) }),
    ).rejects.toThrow("redirect:/spogomi/paris-2026");
    mocks.cookies.mockResolvedValue({ get: () => ({ value: "session-1" }) });
    await expect(
      SpogomiTeamPage({ params: Promise.resolve({ eventSlug: "other" }) }),
    ).rejects.toThrow("not-found");
  });

  it("passes private assistance parameters and protects organizer dashboard", async () => {
    const markup = renderToStaticMarkup(
      await SpogomiIdentityAssistancePage({
        searchParams: Promise.resolve({
          eventId: "event-1",
          token: "secret-token",
        }),
      }),
    );
    expect(markup).toContain("event-1:secret-token");
    const missingContext = renderToStaticMarkup(
      await SpogomiIdentityAssistancePage({
        searchParams: Promise.resolve({}),
      }),
    );
    expect(missingContext).toContain("lien privé et contextualisé");
    expect(missingContext).toContain("/spogomi#spogomi-assistance");
    expect(missingContext).not.toContain("event-1:secret-token");
    mocks.requireAuthenticatedAccess.mockResolvedValueOnce({
      ok: false,
      status: 401,
    });
    await expect(SpogomiOrganizerDashboardPage()).rejects.toThrow(
      "redirect:/sign-in?redirect_url=%2Fspogomi%2Fmes-evenements",
    );
    mocks.requireAuthenticatedAccess.mockResolvedValueOnce({
      ok: true,
      userId: "organizer-1",
    });
    await expect(SpogomiOrganizerDashboardPage()).rejects.toThrow(
      "redirect:/spogomi/mes-evenements",
    );
  });
});
