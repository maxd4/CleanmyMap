import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { act, create, type ReactTestInstance } from "react-test-renderer";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SpogomiPublicResults as SpogomiPublicResultsData } from "@/lib/spogomi/results-projection";
import type { SpogomiPublicGalleryPhoto } from "@/lib/spogomi/photo-gallery";

const authState = vi.hoisted(() => ({ isLoaded: true, isSignedIn: false, userId: "user-1" as string | null }));
const fetchMock = vi.hoisted(() => vi.fn());
const routerState = vi.hoisted(() => ({ replace: vi.fn() }));
const intervalMock = vi.hoisted(() => vi.fn(() => 1));

vi.mock("@clerk/nextjs", () => ({ useAuth: () => authState }));
vi.mock("next/link", () => ({ default: ({ children, ...props }: React.PropsWithChildren<Record<string, unknown>>) => { const anchorProps = { ...props }; delete anchorProps.prefetch; return React.createElement("a", anchorProps, children); } }));
vi.mock("next/navigation", () => ({ useRouter: () => routerState, usePathname: () => "/spogomi/paris-2026", useSearchParams: () => new URLSearchParams() }));
vi.mock("next/image", () => ({ default: ({ unoptimized: _unoptimized, fill: _fill, ...props }: Record<string, unknown>) => { void _unoptimized; void _fill; return React.createElement("img", props); } }));
vi.mock("next/dynamic", () => ({ default: () => function DynamicComponent(props: Record<string, unknown>) { return React.createElement("div", props); } }));
vi.mock("lucide-react", () => ({
  ArrowRight: () => null, Award: () => null, CalendarDays: () => null, ChevronDown: () => null, ChevronLeft: () => null,
  ChevronRight: () => null, ClipboardCheck: () => null, Download: () => null, Eye: () => null,
  ExternalLink: () => null, FileText: () => null, Globe2: () => null, Gavel: () => null,
  Leaf: () => null, Link2: () => null, Megaphone: () => null, MapPin: () => null, Plus: () => null,
  Settings2: () => null, ShieldCheck: () => null, SlidersHorizontal: () => null, Trophy: () => null,
  UserRound: () => null, Users: () => null, X: () => null,
}));
vi.mock("@/components/ui/cmm-button", () => ({ CmmButton: ({ children, href, ...props }: React.PropsWithChildren<Record<string, unknown>>) => href ? React.createElement("a", { ...props, href }, children) : React.createElement("button", props, children) }));
vi.mock("@/components/ui/cmm-card", () => ({ CmmCard: ({ children, ...props }: React.PropsWithChildren<Record<string, unknown>>) => React.createElement("div", props, children) }));
vi.mock("@/components/ui/cmm-field", () => ({ CmmField: ({ children, label }: React.PropsWithChildren<{ label: string }>) => React.createElement("label", null, label, children), CmmInput: (props: Record<string, unknown>) => React.createElement("input", props), CmmTextarea: (props: Record<string, unknown>) => React.createElement("textarea", props) }));

vi.stubGlobal("fetch", fetchMock);
vi.stubGlobal("window", { addEventListener: vi.fn(), removeEventListener: vi.fn(), setTimeout, clearTimeout, setInterval: intervalMock, clearInterval: vi.fn(), location: { pathname: "/spogomi/paris-2026", search: "" } });
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, self: globalThis });

type ButtonProps = { onClick: () => void | Promise<void> };
type InputProps = { onChange: (event: React.ChangeEvent<HTMLInputElement>) => void };
type ImageProps = {
  loading?: string;
  fetchPriority?: string;
  onLoad?: () => void;
  onError?: () => void;
};
type SelectProps = { onChange: (event: { target: { value: string } }) => void; disabled?: boolean };
type TextareaProps = { onChange: (event: { target: { value: string } }) => void };

function propsOf<Props>(node: ReactTestInstance): Props {
  return node.props as unknown as Props;
}

function nodeText(node: ReactTestInstance): string {
  return React.Children.toArray(node.props.children)
    .filter((child): child is string => typeof child === "string")
    .join("");
}

function findButton(renderer: ReturnType<typeof create>, label: string): ReactTestInstance {
  const button = renderer.root.findAll((node) => node.type === "button" && nodeText(node).includes(label))[0];
  expect(button, `button containing ${label}`).toBeTruthy();
  return button!;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

async function flushEffects(): Promise<void> {
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  await Promise.resolve();
  await Promise.resolve();
}

import { SpogomiAdmissionRequestCard } from "./spogomi-admission-request-card";
import { SpogomiRegistrationQuiz } from "./spogomi-registration-quiz";
import { SpogomiRefereeApplicationCard } from "./spogomi-referee-application-card";
import { SpogomiAdmissionRequestsPanel } from "./spogomi-admission-requests-panel";
import { SpogomiContextLink } from "./spogomi-context-link";
import { SpogomiCountdown } from "./spogomi-countdown";
import { SpogomiDayReadinessChecklist } from "./spogomi-day-readiness-checklist";
import { SpogomiIdentityAssistanceInvitation } from "./spogomi-identity-assistance-invitation";
import { SpogomiIdentityAssistancePanel } from "./spogomi-identity-assistance-panel";
import { SpogomiObserverCockpitPanel } from "./spogomi-observer-cockpit-panel";
import { SpogomiPhotoGallery } from "./spogomi-photo-gallery";
import { SpogomiPublicResults } from "./spogomi-public-results";
import { SpogomiReviewerManagement } from "./spogomi-reviewer-management";
import { SpogomiTeamAccessLinks } from "./spogomi-team-access-links";
import { SpogomiTeamJoinButton } from "./spogomi-team-join-button";
import { SpogomiTeamJoinRequestsPanel } from "./spogomi-team-join-requests-panel";
import { SpogomiVolunteerAttestationPanel } from "./spogomi-volunteer-attestation-panel";
import { SpogomiVolunteerContributionsCard } from "./spogomi-volunteer-contributions-card";
import { SpogomiVolunteerShareButton } from "./spogomi-volunteer-share-button";

const photo = (id: string): SpogomiPublicGalleryPhoto => ({
  id,
  url: `https://example.test/${id}.jpg`,
  alt: `Photo ${id}`,
  width: 800,
  height: 600,
  caption: id === "one" ? "Collecte" : null,
  credit: id === "one" ? "Photographe synthétique" : null,
  sourceUrl: "https://example.test/source",
  ownerName: "CleanMyMap",
  publishedAt: "2026-06-01T12:00:00.000Z",
});

const publishedResults = {
  visibility: "certified",
  regulationVersion: "rules-v1",
  regulationComplete: true,
  refreshedAt: "2026-06-01T12:00:00.000Z",
  divisions: [{
    id: "division-casual",
    type: "casual",
    regulationVersion: "rules-casual",
    sport: { reason: null, entries: [{ rank: 1, teamNumber: 1, publicName: "Alpha", valueUnit: "points", score: 10, presentParticipants: 3, status: "certified", reason: null }] },
    butts: { reason: null, entries: [{ rank: 1, teamNumber: 1, publicName: "Alpha", valueUnit: "ratio", numerator: 3, denominator: 3, ratio: 1, presentParticipants: 3, status: "provisional", reason: null }] },
  }],
  sport: { reason: "Division non publiée", entries: [] },
  butts: { reason: "Division non publiée", entries: [] },
  environmental: { status: "available", totalWasteMassGrams: 1250, cigaretteButtsMassGrams: 80, cigaretteButtsCount: 8, participantsPresent: 3, projectionVersion: "projection-v1", sourceHash: "hash-v1" },
} as unknown as SpogomiPublicResultsData;

const observerProjection = (eventName: string, teamName: string) => ({
  projection: {
    event: { id: eventName, name: eventName, eventSlug: null, mode: "mixed", state: "active", startsAt: "2026-06-01T09:00:00.000Z", endsAt: null, publicVisibility: "private", publicResultsVisibility: "hidden" },
    divisions: [{ id: "division-casual", divisionType: "casual", divisionKey: "casual" }, { id: "division-world", divisionType: "world_cup", divisionKey: "world" }],
    teams: [{ id: `team-${eventName}`, divisionId: "division-world", teamNumber: 2, publicName: teamName, compositionState: "locked", submissionStatus: "submitted", submissionVersion: 3, submittedAt: "2026-06-01T10:00:00.000Z", certified: false }],
    participation: { registered: 4, present: 2 },
  },
});

describe("SPOGOMI consumer components", () => {
  it("explains the participant quiz purpose, unchanged thresholds, optional experience and sports values", () => {
    const markup = renderToStaticMarkup(<SpogomiRegistrationQuiz eventId="event-1" divisionId="division-1" divisionLabel="Casual" onPassed={() => undefined} />);

    expect(markup).toContain("Ni sélection d’équipe, ni évaluation de votre motivation");
    expect(markup).toContain("réponses critiques toutes correctes");
    expect(markup).toContain("80 % minimum des autres");
    expect(markup).toContain("Expérience de cleanwalk et commentaire facultatifs, sans effet sur la réussite");
    expect(markup).toContain("fair-play");
    expect(markup).toContain("respect des adversaires");
    expect(markup).toContain("Préparer mon quiz · guide général Casual");
    expect(markup).toContain("?division=casual#casual");
    const worldCupMarkup = renderToStaticMarkup(<SpogomiRegistrationQuiz eventId="event-1" divisionId="world" divisionLabel="World Cup" onPassed={() => undefined} />);
    expect(worldCupMarkup).toContain("?division=world-cup#world-cup");
  });

  it("marks referee preparation topics as unvalidated and keeps division and authority boundaries clear", () => {
    const markup = renderToStaticMarkup(<SpogomiRefereeApplicationCard eventId="event-1" isAuthenticated divisions={[{ id: "division-casual", type: "casual" }]} signInHref="/sign-in" />);

    expect(markup).toContain("à valider par l’organisatrice");
    expect(markup).toContain("Tri et classification");
    expect(markup).toContain("Situations ambiguës");
    expect(markup).toContain("ni qualification ni autorisation");
    expect(markup).toContain("Parcours et qualification pour la division Casual");
    expect(markup).toContain("CleanMyMap ne propose pas d’assistant IA");
    expect(markup).toContain('href="/spogomi/reglements-documents?division=casual#arbitres"');
    const worldCupMarkup = renderToStaticMarkup(<SpogomiRefereeApplicationCard eventId="event-1" isAuthenticated divisions={[{ id: "division-world", type: "world_cup" }]} signInHref="/sign-in" />);
    expect(worldCupMarkup).toContain('href="/spogomi/reglements-documents?division=world-cup#arbitres"');
  });

  beforeEach(() => {
    vi.clearAllMocks();
    authState.isLoaded = true;
    authState.isSignedIn = false;
    fetchMock.mockImplementation(() => Promise.resolve(new Response(JSON.stringify({ accessUrl: "https://example.test/team-access", expiresAt: "2026-06-02T12:00:00.000Z" }), { status: 200, headers: { "content-type": "application/json" } })));
  });

  it("keeps a pending request isolated to its division and preserves the selected division in the URL", async () => {
    authState.isSignedIn = true;
    fetchMock.mockResolvedValueOnce(jsonResponse({ requests: [{
      id: "casual-request", requestKind: "registration", divisionId: "casual", status: "pending",
      providedContext: "", decisionMessage: null, createdAt: "2026-10-01T08:00:00Z",
    }] }));
    let renderer!: ReturnType<typeof create>;
    await act(async () => {
      renderer = create(<SpogomiAdmissionRequestCard eventId="event-1" lifecycle="upcoming" initialDivisionId="world" signInHref="/sign-in" divisions={[
        { id: "casual", type: "casual", directRegistrationAvailable: true },
        { id: "world", type: "world_cup", directRegistrationAvailable: true },
      ]} registrationReadinessReady />);
      await flushEffects();
      await flushEffects();
      await new Promise((resolve) => setTimeout(resolve, 100));
    });
    expect(renderer.root.findAll((node) => node.type === "p" && nodeText(node).includes("Demande en attente de vérification"))).toHaveLength(0);
    expect(renderer.root.findAll((node) => node.type === "button" && nodeText(node).includes("Demander à intégrer l’équipe"))).toHaveLength(0);
    expect(renderer.root.findAll((node) => node.type === "p" && nodeText(node).includes("bloque une nouvelle demande"))).toHaveLength(1);

    const selects = renderer.root.findAllByType("select");
    expect(selects).toHaveLength(2);
    await act(async () => { propsOf<SelectProps>(selects[1]!).onChange({ target: { value: "casual" } }); });
    expect(routerState.replace).toHaveBeenCalledWith("/spogomi/paris-2026?division=casual#spogomi-sports-registration");
    renderer.unmount();
  });

  it("rehydrates a valid server quiz proof and keeps it aligned with the selected division", async () => {
    authState.isSignedIn = true;
    fetchMock.mockResolvedValueOnce(jsonResponse({ requests: [] }));
    let renderer!: ReturnType<typeof create>;
    await act(async () => {
      renderer = create(<SpogomiAdmissionRequestCard eventId="event-1" lifecycle="upcoming" initialDivisionId="casual" initialQuizProofs={{ casual: "quiz-v1" }} initialQuizProofsOwnerId="user-1" signInHref="/sign-in" registrationReadinessReady divisions={[{ id: "casual", type: "casual", directRegistrationAvailable: true }, { id: "world", type: "world_cup", directRegistrationAvailable: true }]} />);
      await flushEffects();
      await new Promise((resolve) => setTimeout(resolve, 100));
    });
    expect(renderer.root.findAll((node) => node.type === "p" && nodeText(node).includes("Quiz validé pour cette version du règlement"))).toHaveLength(1);
    expect(renderer.root.findAll((node) => node.type === "p" && nodeText(node).includes("Chargement du quiz applicable"))).toHaveLength(0);
    expect(propsOf<{ disabled?: boolean }>(findButton(renderer, "Demander à intégrer l’équipe")).disabled).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const divisionSelect = renderer.root.findAllByType("select")[1]!;
    await act(async () => {
      propsOf<SelectProps>(divisionSelect).onChange({ target: { value: "world" } });
      await flushEffects();
    });
    expect(renderer.root.findAllByType("select")[1]?.props.value).toBe("world");
    expect(renderer.root.findAll((node) => node.type === "p" && nodeText(node).includes("Quiz validé pour cette version du règlement"))).toHaveLength(0);
    renderer.unmount();
  });

  it("reconciles a new server proof without remounting and submits with the same proof", async () => {
    authState.isSignedIn = true;
    fetchMock.mockImplementation((_input: RequestInfo | URL, init?: RequestInit) =>
      init?.method === "POST"
        ? Promise.resolve(jsonResponse({ request: { id: "registration-1", requestKind: "registration", divisionId: "casual", status: "pending", providedContext: "", decisionMessage: null, createdAt: "2026-10-01T08:00:00Z" } }))
        : Promise.resolve(jsonResponse({ requests: [] })),
    );
    let renderer!: ReturnType<typeof create>;
    const props = { eventId: "event-1", lifecycle: "upcoming" as const, initialDivisionId: "casual", initialQuizProofsOwnerId: "user-1", signInHref: "/sign-in", registrationReadinessReady: true, divisions: [{ id: "casual", type: "casual" as const, directRegistrationAvailable: true }] };
    await act(async () => {
      renderer = create(<SpogomiAdmissionRequestCard {...props} initialQuizProofs={{}} />);
      await flushEffects();
    });
    await act(async () => {
      renderer.update(<SpogomiAdmissionRequestCard {...props} initialQuizProofs={{ casual: "quiz-v2" }} />);
      await flushEffects();
    });

    expect(renderer.root.findAll((node) => node.type === "p" && nodeText(node).includes("Quiz validé pour cette version du règlement"))).toHaveLength(1);
    const submitButton = findButton(renderer, "Demander à intégrer l’équipe");
    expect(propsOf<{ disabled?: boolean }>(submitButton).disabled).toBe(false);
    await act(async () => { await propsOf<ButtonProps>(submitButton).onClick(); });
    expect(fetchMock).toHaveBeenCalledWith("/api/spogomi/events/event-1/admission-requests", expect.objectContaining({ method: "POST", body: JSON.stringify({ requestKind: "registration", divisionId: "casual", providedContext: "" }) }));
    renderer.unmount();
  });

  it("reopens the quiz when a refreshed server projection removes the proof", async () => {
    authState.isSignedIn = true;
    fetchMock.mockResolvedValueOnce(jsonResponse({ requests: [] }));
    let renderer!: ReturnType<typeof create>;
    const props = { eventId: "event-1", lifecycle: "upcoming" as const, initialDivisionId: "casual", initialQuizProofsOwnerId: "user-1", signInHref: "/sign-in", registrationReadinessReady: true, divisions: [{ id: "casual", type: "casual" as const, directRegistrationAvailable: true }] };
    await act(async () => {
      renderer = create(<SpogomiAdmissionRequestCard {...props} initialQuizProofs={{ casual: "quiz-v1" }} />);
      await flushEffects();
    });
    await act(async () => {
      renderer.update(<SpogomiAdmissionRequestCard {...props} initialQuizProofs={{}} />);
      await flushEffects();
    });

    expect(renderer.root.findAll((node) => node.type === "p" && nodeText(node).includes("Quiz validé pour cette version du règlement"))).toHaveLength(0);
    expect(renderer.root.findAllByType(SpogomiRegistrationQuiz)).toHaveLength(1);
    const submitButton = findButton(renderer, "Demander à intégrer l’équipe");
    expect(propsOf<{ disabled?: boolean }>(submitButton).disabled).toBe(true);
    await act(async () => { await propsOf<ButtonProps>(submitButton).onClick(); });
    expect(fetchMock).not.toHaveBeenCalledWith("/api/spogomi/events/event-1/admission-requests", expect.objectContaining({ method: "POST" }));
    renderer.unmount();
  });

  it("keeps a local quiz success immediately usable until a new server projection arrives", async () => {
    authState.isSignedIn = true;
    fetchMock.mockResolvedValueOnce(jsonResponse({ requests: [] }));
    let renderer!: ReturnType<typeof create>;
    const props = { eventId: "event-1", lifecycle: "upcoming" as const, initialDivisionId: "casual", signInHref: "/sign-in", registrationReadinessReady: true, divisions: [{ id: "casual", type: "casual" as const, directRegistrationAvailable: true }] };
    await act(async () => {
      renderer = create(<SpogomiAdmissionRequestCard {...props} initialQuizProofs={{}} />);
      await flushEffects();
    });
    const quiz = renderer.root.findByType(SpogomiRegistrationQuiz);
    await act(async () => { propsOf<{ onPassed: (version: string) => void }>(quiz).onPassed("quiz-local"); });

    expect(renderer.root.findAll((node) => node.type === "p" && nodeText(node).includes("Quiz validé pour cette version du règlement"))).toHaveLength(1);
    expect(propsOf<{ disabled?: boolean }>(findButton(renderer, "Demander à intégrer l’équipe")).disabled).toBe(false);
    renderer.unmount();
  });

  it("drops a proof when the account or event proof context changes, even before server props refresh, and recognizes the new account proof once refreshed", async () => {
    authState.isSignedIn = true;
    authState.userId = "user-1";
    fetchMock.mockImplementation((input: RequestInfo | URL) =>
      String(input).includes("/registration-quiz")
        ? Promise.resolve(jsonResponse({ version: "quiz-v2", questions: [] }))
        : Promise.resolve(jsonResponse({ requests: [] })),
    );
    let renderer!: ReturnType<typeof create>;
    const props = { eventId: "event-1", lifecycle: "upcoming" as const, initialDivisionId: "casual", signInHref: "/sign-in", registrationReadinessReady: true, divisions: [{ id: "casual", type: "casual" as const, directRegistrationAvailable: true }] };
    await act(async () => {
      renderer = create(<SpogomiAdmissionRequestCard {...props} initialQuizProofs={{ casual: "quiz-v1" }} initialQuizProofsOwnerId="user-1" />);
      await flushEffects();
    });
    expect(renderer.root.findAll((node) => node.type === "p" && nodeText(node).includes("Quiz validé pour cette version du règlement"))).toHaveLength(1);

    // Switch to user-2 WITHOUT updating server props (still carrying user-1's initialQuizProofs)
    authState.userId = "user-2";
    await act(async () => {
      renderer.update(<SpogomiAdmissionRequestCard {...props} initialQuizProofs={{ casual: "quiz-v1" }} initialQuizProofsOwnerId="user-1" />);
      await flushEffects();
    });
    expect(renderer.root.findAll((node) => node.type === "p" && nodeText(node).includes("Quiz validé pour cette version du règlement"))).toHaveLength(0);
    expect(renderer.root.findAllByType(SpogomiRegistrationQuiz)).toHaveLength(1);

    // Refresh server projection for user-2: user-2's own proof is recognized
    await act(async () => {
      renderer.update(<SpogomiAdmissionRequestCard {...props} initialQuizProofs={{ casual: "quiz-b" }} initialQuizProofsOwnerId="user-2" />);
      await flushEffects();
    });
    expect(renderer.root.findAll((node) => node.type === "p" && nodeText(node).includes("Quiz validé pour cette version du règlement"))).toHaveLength(1);
    renderer.unmount();
    authState.userId = "user-1";
  });

  it("isolates admission requests across account switches, ignores late responses from a previous session, handles GET errors without fallback, and clears on sign-out", async () => {
    authState.isSignedIn = true;
    authState.userId = "user-1";
    let resolveLatePreviousSession!: (res: Response) => void;
    const latePreviousPromise = new Promise<Response>((resolve) => { resolveLatePreviousSession = resolve; });
    let admissionCallIndex = 0;
    fetchMock.mockImplementation((input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/registration-quiz")) {
        return Promise.resolve(jsonResponse({ version: "quiz-v1", questions: [] }));
      }
      admissionCallIndex += 1;
      if (admissionCallIndex === 1) {
        return Promise.resolve(jsonResponse({
          requests: [{
            id: "req-a", requestKind: "registration", divisionId: "casual", status: "pending",
            providedContext: "", decisionMessage: "Message privé compte A", createdAt: "2026-10-01T08:00:00Z",
          }],
        }));
      }
      if (admissionCallIndex === 2) return Promise.resolve(jsonResponse({ requests: [] }));
      if (admissionCallIndex === 3) return latePreviousPromise;
      if (admissionCallIndex === 4) return Promise.resolve(jsonResponse({ requests: [] }));
      return Promise.resolve(jsonResponse({ error: "Erreur réseau B" }, 500));
    });

    let renderer!: ReturnType<typeof create>;
    const props = { eventId: "event-1", lifecycle: "upcoming" as const, initialDivisionId: "casual", signInHref: "/sign-in", registrationReadinessReady: true, divisions: [{ id: "casual", type: "casual" as const, directRegistrationAvailable: true }] };
    await act(async () => {
      renderer = create(<SpogomiAdmissionRequestCard {...props} initialQuizProofs={{}} initialQuizProofsOwnerId="user-1" />);
      await flushEffects();
    });
    expect(renderer.root.findAll((node) => node.type === "p" && nodeText(node).includes("Message privé compte A"))).toHaveLength(1);
    expect(renderer.root.findAll((node) => node.type === "p" && nodeText(node).includes("bloque une nouvelle demande"))).toHaveLength(1);

    // Switch directly to user-2 while isSignedIn stays true -> A's requests/messages disappear, B is not blocked, new GET triggered
    authState.userId = "user-2";
    await act(async () => {
      renderer.update(<SpogomiAdmissionRequestCard {...props} initialQuizProofs={{}} initialQuizProofsOwnerId="user-2" />);
      await flushEffects();
    });
    expect(admissionCallIndex).toBe(2);
    expect(renderer.root.findAll((node) => node.type === "p" && nodeText(node).includes("Message privé compte A"))).toHaveLength(0);
    expect(renderer.root.findAll((node) => node.type === "p" && nodeText(node).includes("bloque une nouvelle demande"))).toHaveLength(0);
    expect(renderer.root.findAllByType(SpogomiRegistrationQuiz)).toHaveLength(1);

    // Switch to user-3 (slow GET) -> switch to user-4 before user-3's GET resolves, then resolve user-3 late
    authState.userId = "user-3";
    await act(async () => {
      renderer.update(<SpogomiAdmissionRequestCard {...props} initialQuizProofs={{}} initialQuizProofsOwnerId="user-3" />);
      await flushEffects();
    });
    authState.userId = "user-4";
    await act(async () => {
      renderer.update(<SpogomiAdmissionRequestCard {...props} initialQuizProofs={{}} initialQuizProofsOwnerId="user-4" />);
      await flushEffects();
    });
    await act(async () => {
      resolveLatePreviousSession(jsonResponse({
        requests: [{
          id: "req-stale", requestKind: "registration", divisionId: "casual", status: "pending",
          providedContext: "", decisionMessage: "Fuite tardive session précédente", createdAt: "2026-10-01T08:00:00Z",
        }],
      }));
      await flushEffects();
    });
    expect(renderer.root.findAll((node) => node.type === "p" && nodeText(node).includes("Fuite tardive session précédente"))).toHaveLength(0);

    // Sign out then sign in as user-5 whose GET fails -> error shown, no fallback to any previous account
    authState.isSignedIn = false;
    authState.userId = null;
    await act(async () => {
      renderer.update(<SpogomiAdmissionRequestCard {...props} initialQuizProofs={{}} initialQuizProofsOwnerId={null} />);
      await flushEffects();
    });
    authState.isSignedIn = true;
    authState.userId = "user-5";
    await act(async () => {
      renderer.update(<SpogomiAdmissionRequestCard {...props} initialQuizProofs={{}} initialQuizProofsOwnerId="user-5" />);
      await flushEffects();
    });
    expect(renderer.root.findAll((node) => node.type === "p" && nodeText(node).includes("Erreur réseau B"))).toHaveLength(1);
    expect(renderer.root.findAll((node) => node.type === "p" && nodeText(node).includes("Message privé compte A"))).toHaveLength(0);

    renderer.unmount();
    fetchMock.mockReset();
    authState.isSignedIn = false;
    authState.userId = "user-1";
  });

  it("fails closed when registration readiness is unavailable", async () => {
    authState.isSignedIn = true;
    fetchMock.mockResolvedValueOnce(jsonResponse({ requests: [] }));
    let renderer!: ReturnType<typeof create>;
    await act(async () => {
      renderer = create(<SpogomiAdmissionRequestCard eventId="event-1" lifecycle="upcoming" signInHref="/sign-in" registrationReadinessReady={false} divisions={[{ id: "casual", type: "casual", directRegistrationAvailable: true }]} />);
      await flushEffects();
      await new Promise((resolve) => setTimeout(resolve, 100));
    });
    expect(renderer.root.findAll((node) => node.type === "button" && nodeText(node).includes("Demander à intégrer l’équipe"))).toHaveLength(0);
    expect(renderer.root.findAll((node) => node.type === "p" && nodeText(node).includes("Les inscriptions ne peuvent pas être ouvertes pour le moment."))).toHaveLength(1);
    renderer.unmount();
  });

  it("keeps the form closed after a GET failure and retries without inventing an empty list", async () => {
    authState.isSignedIn = true;
    fetchMock.mockRejectedValueOnce(new Error("GET indisponible")).mockResolvedValueOnce(jsonResponse({ requests: [] }));
    let renderer!: ReturnType<typeof create>;
    await act(async () => {
      renderer = create(<SpogomiAdmissionRequestCard eventId="event-1" lifecycle="upcoming" signInHref="/sign-in" registrationReadinessReady divisions={[{ id: "casual", type: "casual", directRegistrationAvailable: true }]} />);
      await flushEffects();
      await new Promise((resolve) => setTimeout(resolve, 100));
    });
    expect(renderer.root.findAll((node) => node.type === "p" && nodeText(node).includes("GET indisponible"))).toHaveLength(1);
    expect(renderer.root.findAll((node) => node.type === "button" && nodeText(node).includes("Demander à intégrer l’équipe"))).toHaveLength(0);
    const retry = findButton(renderer, "Réessayer");
    await act(async () => { retry.props.onClick(); await new Promise((resolve) => setTimeout(resolve, 100)); });
    expect(renderer.root.findAll((node) => node.type === "button" && nodeText(node).includes("Réessayer"))).toHaveLength(0);
    expect(renderer.root.findAll((node) => node.type === "button" && nodeText(node).includes("Demander à intégrer l’équipe"))).toHaveLength(1);
    renderer.unmount();
  });

  it("prioritizes a blocking request from another division over a local terminal request", async () => {
    authState.isSignedIn = true;
    fetchMock.mockResolvedValueOnce(jsonResponse({ requests: [
      { id: "local-rejected", requestKind: "registration", divisionId: "casual", status: "rejected", providedContext: "", decisionMessage: "Refusée", createdAt: "2026-10-01T08:00:00Z" },
      { id: "world-pending", requestKind: "registration", divisionId: "world", status: "pending", providedContext: "", decisionMessage: null, createdAt: "2026-10-02T08:00:00Z" },
    ] }));
    let renderer!: ReturnType<typeof create>;
    await act(async () => {
      renderer = create(<SpogomiAdmissionRequestCard eventId="event-1" lifecycle="upcoming" initialDivisionId="casual" signInHref="/sign-in" registrationReadinessReady divisions={[{ id: "casual", type: "casual", directRegistrationAvailable: true }, { id: "world", type: "world_cup", directRegistrationAvailable: true }]} />);
      await flushEffects();
      await new Promise((resolve) => setTimeout(resolve, 100));
    });
    expect(renderer.root.findAll((node) => node.type === "p" && nodeText(node).includes("dans l’autre division"))).toHaveLength(1);
    expect(renderer.root.findAll((node) => nodeText(node).includes("Demande refusée"))).toHaveLength(1);
    expect(renderer.root.findAll((node) => node.type === "button" && nodeText(node).includes("Demander à intégrer l’équipe"))).toHaveLength(0);
    expect(renderer.root.findAllByType("select")).toHaveLength(1);
    renderer.unmount();
  });

  it("keeps countdown, empty and access states explicit", () => {
    expect(renderToStaticMarkup(<SpogomiCountdown startsAt={null} />)).toContain("Date et heure à confirmer");
    expect(renderToStaticMarkup(<SpogomiCountdown startsAt="not-a-date" />)).toContain("Date indisponible");
    expect(renderToStaticMarkup(<SpogomiCountdown startsAt="2000-01-01T00:00:00.000Z" />)).toContain("Décompte terminé");
    expect(renderToStaticMarkup(<SpogomiCountdown startsAt="2999-01-01T00:00:00.000Z" />)).toContain("aria-live");
    expect(renderToStaticMarkup(<SpogomiContextLink actionId="action-1" />)).toBe("");
    expect(renderToStaticMarkup(<SpogomiPhotoGallery photos={[]} />)).toBe("");
    expect(renderToStaticMarkup(<SpogomiAdmissionRequestCard eventId="event-1" lifecycle="finished" divisions={[]} signInHref="/sign-in" />)).toContain("Retrouver mon équipe");
    expect(renderToStaticMarkup(<SpogomiTeamJoinButton eventId="event-1" teamId="team-1" availablePlaces={null} signInHref="/sign-in" />)).toContain("Se connecter pour rejoindre");
    expect(renderToStaticMarkup(<SpogomiVolunteerContributionsCard eventId="event-1" signInHref="/sign-in" />)).toContain("Se connecter");
    expect(renderToStaticMarkup(<SpogomiIdentityAssistanceInvitation eventId="event-1" token="token-1" signInHref="/sign-in" />)).toContain("Connectez-vous ou créez votre compte");
  });

  it("renders private readiness and public result projections without exposing extra identity data", () => {
    const readiness = renderToStaticMarkup(<SpogomiDayReadinessChecklist data={{
      event: { location_label: "Paris", starts_at: "2026-06-01T10:00:00Z", ends_at: null },
      divisions: [{ id: "division-1", division_type: "world_cup", regulation_status: "complete", regulation_version: "wc-v1", regulation_source_reference: "official" }],
      participants: [{ division_id: "division-1", team_id: null }],
      teams: [],
      route: null,
      categoryRules: [],
      eventAccess: [{ role: "referee", revoked_at: null }, { role: "observer", revoked_at: "2026-01-01T00:00:00Z" }],
    }} />);
    expect(readiness).toContain("World Cup");
    expect(readiness).toContain("<dt class=\"font-semibold\">Places non affectées</dt><dd>1</dd>");
    expect(readiness).toContain("<dt class=\"font-semibold\">Zone officielle</dt><dd>non renseignée</dd>");
    expect(readiness).toContain("<dt class=\"font-semibold\">Au retour du réseau</dt><dd>Conservez la source papier et ressaisissez chaque décision.</dd>");
    expect(readiness).toContain("<dt class=\"font-semibold\">Synchronisation hors ligne</dt><dd>Non activée.</dd>");

    const unavailable = renderToStaticMarkup(<SpogomiPublicResults eventSlug="paris-2026" initial={null} />);
    expect(unavailable).toContain("Aucun résultat public n’est disponible");
    const hidden = renderToStaticMarkup(<SpogomiPublicResults eventSlug="paris-2026" initial={{ ...publishedResults, visibility: "hidden" }} />);
    expect(hidden).toContain("restent masqués");
    const published = renderToStaticMarkup(<SpogomiPublicResults eventSlug="paris-2026" initial={publishedResults} />);
    expect(published).toContain("Classement sportif");
    expect(published).toContain("Casual");
    expect(published).toContain("Bilan environnemental global");
    expect(published).not.toContain("requesterClerkId");
  });

  it("keeps the URL-selected division after a public results refresh and has no internal division widget", async () => {
    const refreshed = {
      ...publishedResults,
      refreshedAt: "2026-06-01T12:01:00.000Z",
      divisions: [
        publishedResults.divisions![0]!,
        {
          id: "division-world",
          type: "world_cup" as const,
          regulationVersion: "rules-world",
          regulationComplete: true,
          sport: publishedResults.divisions![0]!.sport,
          butts: publishedResults.divisions![0]!.butts,
        },
      ],
    };
    fetchMock.mockResolvedValueOnce(jsonResponse({ results: refreshed }));
    let renderer!: ReturnType<typeof create>;
    await act(async () => {
      renderer = create(
        <SpogomiPublicResults
          eventSlug="paris-2026"
          initial={refreshed}
          initialDivisionId="division-world"
          active={false}
        />,
      );
      await flushEffects();
    });

    expect(JSON.stringify(renderer.toJSON())).toContain("World Cup");
    expect(renderer.root.findAllByProps({ role: "tablist" })).toHaveLength(0);
    expect(renderer.root.findAllByProps({ role: "tab" })).toHaveLength(0);
    expect(intervalMock).not.toHaveBeenCalled();

    await act(async () => {
      findButton(renderer, "Actualiser").props.onClick();
      await flushEffects();
    });
    expect(JSON.stringify(renderer.toJSON())).toContain("World Cup");
    renderer.unmount();
  });

  it("covers gallery navigation and a share fallback without personal data", async () => {
    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<SpogomiPhotoGallery photos={[photo("one"), photo("two")]} />); });
    const thumbnails = renderer.root.findAll((node) => node.type === "button");
    expect(thumbnails).toHaveLength(2);
    expect(renderer.root.findAll((node) => node.type === "img")).toHaveLength(2);
    await act(async () => { await propsOf<ButtonProps>(thumbnails[0]!).onClick(); });
    expect(renderer.root.findByProps({ role: "dialog" })).toBeTruthy();
    expect(renderer.root.findByProps({ role: "presentation" }).props.className).toContain("z-[60]");
    expect(renderer.root.findAll((node) => node.type === "img")).toHaveLength(3);
    expect(renderer.root.findAll((node) => String(node.props["aria-label"] ?? "").startsWith("Photo suivante"))).toHaveLength(1);
    renderer.unmount();

    const clipboard = { writeText: vi.fn().mockResolvedValue(undefined) };
    Object.assign(navigator, { clipboard, share: undefined });
    let shareRenderer!: ReturnType<typeof create>;
    act(() => { shareRenderer = create(<SpogomiVolunteerShareButton eventName="Paris" eventDate="2026-06-01" mission="Arbitrage" eventHref="/spogomi/paris-2026" />); });
    await act(async () => { await propsOf<ButtonProps>(shareRenderer.root.findByType("button")).onClick(); });
    expect(clipboard.writeText).toHaveBeenCalledWith(expect.stringContaining("Contribution SPOGOMI certifiée"));
    expect(clipboard.writeText.mock.calls[0]?.[0]).not.toContain("email");
    shareRenderer.unmount();
  });

  it("keeps image loading, priority and failure states explicit", () => {
    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<SpogomiPhotoGallery photos={[photo("one")]} />); });

    const thumbnail = renderer.root.findByType("img");
    expect(propsOf<ImageProps>(thumbnail).loading).toBe("lazy");
    expect(propsOf<ImageProps>(thumbnail).fetchPriority).toBe("auto");
    expect(renderer.root.findAllByProps({ role: "status" })).toHaveLength(1);

    act(() => { propsOf<ImageProps>(thumbnail).onLoad?.(); });
    expect(renderer.root.findAllByProps({ role: "status" })).toHaveLength(0);

    act(() => { propsOf<ImageProps>(thumbnail).onError?.(); });
    expect(renderer.root.findByProps({ role: "img" }).props["aria-label"]).toContain("Photo indisponible");

    renderer.unmount();
  });

  it("loads the active photo eagerly and keeps single-photo navigation absent", async () => {
    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<SpogomiPhotoGallery photos={[photo("one")]} />); });
    const thumbnail = renderer.root.findByType("button");

    await act(async () => { await propsOf<ButtonProps>(thumbnail).onClick(); });
    const activeImage = renderer.root
      .findAllByType("img")
      .find((node) => propsOf<ImageProps>(node).fetchPriority === "high");
    if (!activeImage) throw new Error("Expected the active photo to be rendered.");
    expect(propsOf<ImageProps>(activeImage).loading).toBe("eager");
    expect(propsOf<ImageProps>(activeImage).fetchPriority).toBe("high");
    expect(renderer.root.findAll((node) => String(node.props["aria-label"] ?? "").startsWith("Photo précédente"))).toHaveLength(0);
    expect(renderer.root.findAll((node) => String(node.props["aria-label"] ?? "").startsWith("Photo suivante"))).toHaveLength(0);

    renderer.unmount();
  });

  it("keeps the gallery responsive and readable without motion", () => {
    const markup = renderToStaticMarkup(<SpogomiPhotoGallery photos={[photo("one"), photo("two")]} />);

    expect(markup).toContain("sm:grid-cols-3");
    expect(markup).toContain("aspect-[4/3]");
    expect(markup).toContain("motion-reduce");
    expect(markup).toContain("Chargement");
  });

  it("exercises reviewer and team access mutations with scoped endpoints", async () => {
    let reviewer!: ReturnType<typeof create>;
    act(() => { reviewer = create(<SpogomiReviewerManagement eventId="event-1" />); });
    const reviewerInput = reviewer.root.findByType("input");
    act(() => { propsOf<InputProps>(reviewerInput).onChange({ target: { value: "user_referee" } } as React.ChangeEvent<HTMLInputElement>); });
    await act(async () => { await propsOf<ButtonProps>(reviewer.root.findAllByType("button")[0]!).onClick(); });
    expect(fetchMock).toHaveBeenCalledWith("/api/spogomi/events/event-1/reviewers", expect.objectContaining({ method: "POST" }));
    expect(reviewer.root.findByProps({ role: "status" }).props.children).toContain("habilité");
    reviewer.unmount();

    let links!: ReturnType<typeof create>;
    act(() => { links = create(<SpogomiTeamAccessLinks eventId="event-1" teams={[{ id: "team-1", team_number: 1, public_name: "Alpha" }]} />); });
    await act(async () => { await propsOf<ButtonProps>(links.root.findByType("button")).onClick(); });
    expect(fetchMock).toHaveBeenCalledWith("/api/spogomi/events/event-1/teams/team-1/access", expect.objectContaining({ method: "POST" }));
    expect(links.root.findAll((node) => node.type === "textarea" && node.props.value === "https://example.test/team-access")).toHaveLength(1);
    links.unmount();
  });

  it("renders organizer queues with explicit empty states and division-scoped controls", () => {
    expect(renderToStaticMarkup(<SpogomiAdmissionRequestsPanel eventId="event-1" />)).toContain("Aucune demande reçue");
    expect(renderToStaticMarkup(<SpogomiIdentityAssistancePanel eventId="event-1" participants={[]} />)).toContain("Aucune demande reçue");
    expect(renderToStaticMarkup(<SpogomiTeamJoinRequestsPanel eventId="event-1" participants={[]} teams={[]} />)).toContain("Aucune demande de rattachement reçue");
    expect(renderToStaticMarkup(<SpogomiVolunteerAttestationPanel eventId="event-1" divisionId="division-1" participants={[]} />)).toContain("Missions bénévoles certifiées");
    expect(renderToStaticMarkup(<SpogomiObserverCockpitPanel eventId="event-1" view="results" />)).toContain("Chargement des données opérationnelles");
  });

  it("executes identity-assistance decisions, one-time code issuance and private invitation without leaking internal notes", async () => {
    fetchMock.mockReset();
    const pending = {
      id: "request-1",
      providedContext: "Contexte volontaire.",
      status: "pending",
      matchedParticipantId: null,
      verificationNote: null,
      resolutionNote: null,
      handledAt: null,
      createdAt: "2026-06-01T09:00:00.000Z",
    };
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ requests: [pending, { ...pending, id: "request-treated", status: "treated", matchedParticipantId: "participant-1", verificationNote: "Note interne", resolutionNote: "Décision interne" }, { ...pending, id: "request-rejected", status: "rejected" }, { ...pending, id: "request-cancelled", status: "cancelled" }] }))
      .mockResolvedValueOnce(jsonResponse({ status: "ok" }))
      .mockResolvedValueOnce(jsonResponse({ requests: [{ ...pending, status: "treated", matchedParticipantId: "participant-1" }] }))
      .mockResolvedValueOnce(jsonResponse({ code: "SPOGOMI-CODE-ONE-TIME" }))
      .mockResolvedValueOnce(jsonResponse({ url: "/spogomi/assistance?token=opaque" }));

    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<SpogomiIdentityAssistancePanel eventId="event-1" participants={[{ id: "participant-1", display_name: "Participant historique", external_reference: "ticket-42", account_link_status: "pending", team_id: "team-1" }, { id: "participant-verified", display_name: "Déjà liée", external_reference: null, account_link_status: "verified", team_id: "team-1" }]} />); });
    await act(flushEffects);

    expect(JSON.stringify(renderer.toJSON())).toContain("Traitée — code à remettre manuellement");
    expect(JSON.stringify(renderer.toJSON())).toContain("Refusée");
    expect(JSON.stringify(renderer.toJSON())).toContain("Annulée");
    expect(JSON.stringify(renderer.toJSON())).not.toContain("Note interne");

    act(() => { propsOf<SelectProps>(renderer.root.findByType("select")).onChange({ target: { value: "participant-1" } }); });
    const textareas = renderer.root.findAllByType("textarea");
    act(() => { propsOf<TextareaProps>(textareas[0]!).onChange({ target: { value: "Vérification indépendante documentée." } }); });
    const decision = findButton(renderer, "Marquer vérifiée");
    expect(decision.props.disabled).toBe(false);
    await act(async () => { decision.props.onClick(); await flushEffects(); });

    expect(fetchMock.mock.calls[1]?.[0]).toBe("/api/spogomi/events/event-1/identity-assistance/requests/request-1");
    expect(JSON.parse(fetchMock.mock.calls[1]?.[1]?.body as string)).toMatchObject({
      status: "treated",
      matchedParticipantId: "participant-1",
      verificationNote: "Vérification indépendante documentée.",
    });

    await act(async () => { findButton(renderer, "Émettre le code à remettre").props.onClick(); await flushEffects(); });
    expect(JSON.stringify(renderer.toJSON())).toContain("SPOGOMI-CODE-ONE-TIME");
    await act(async () => { findButton(renderer, "Créer une invitation privée").props.onClick(); await flushEffects(); });
    expect(JSON.stringify(renderer.toJSON())).toContain("/spogomi/assistance?token=opaque");
    renderer.unmount();
  });

  it("fails closed on an invalid identity-assistance response", async () => {
    fetchMock.mockReset();
    fetchMock.mockResolvedValueOnce(jsonResponse({ requests: [{ id: "malformed" }] }));
    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<SpogomiIdentityAssistancePanel eventId="event-1" participants={[]} />); });
    await act(flushEffects);
    expect(renderer.root.findByProps({ role: "alert" }).props.children).toContain("demande invalide");
    renderer.unmount();
  });

  it("clears identity-assistance state and ignores a late decision from the previous event", async () => {
    fetchMock.mockReset();
    let rejectDecision!: (reason: unknown) => void;
    const staleDecision = new Promise<Response>((_resolve, reject) => { rejectDecision = reject; });
    let resolveEventB!: (response: Response) => void;
    const eventBLoad = new Promise<Response>((resolve) => { resolveEventB = resolve; });
    const requestA = { id: "request-a", providedContext: "Contexte privé A", status: "pending", matchedParticipantId: null, verificationNote: null, resolutionNote: null, handledAt: null, createdAt: "2026-06-01T09:00:00.000Z" };
    const requestB = { ...requestA, id: "request-b", providedContext: "Contexte privé B" };
    fetchMock.mockResolvedValueOnce(jsonResponse({ requests: [requestA] })).mockReturnValueOnce(staleDecision);

    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<SpogomiIdentityAssistancePanel eventId="event-a" participants={[{ id: "participant-a", display_name: "Participant A", external_reference: "ref-a", account_link_status: "pending", team_id: "team-a" }]} />); });
    await act(flushEffects);
    act(() => { propsOf<SelectProps>(renderer.root.findByType("select")).onChange({ target: { value: "participant-a" } }); });
    act(() => { propsOf<TextareaProps>(renderer.root.findAllByType("textarea")[0]!).onChange({ target: { value: "Vérification A hors bande." } }); });
    await act(async () => { findButton(renderer, "Marquer vérifiée").props.onClick(); await Promise.resolve(); });

    fetchMock.mockReturnValueOnce(eventBLoad);
    act(() => { renderer.update(<SpogomiIdentityAssistancePanel eventId="event-b" participants={[{ id: "participant-b", display_name: "Participant B", external_reference: "ref-b", account_link_status: "pending", team_id: "team-b" }]} />); });
    await act(flushEffects);
    expect(JSON.stringify(renderer.toJSON())).not.toContain("Contexte privé A");
    expect(JSON.stringify(renderer.toJSON())).not.toContain("Participant A");

    rejectDecision(new Error("Réponse tardive de A"));
    await act(flushEffects);
    expect(JSON.stringify(renderer.toJSON())).not.toContain("Réponse tardive de A");

    resolveEventB(jsonResponse({ requests: [requestB] }));
    await act(flushEffects);
    expect(JSON.stringify(renderer.toJSON())).toContain("Contexte privé B");
    expect(JSON.stringify(renderer.toJSON())).not.toContain("Contexte privé A");
    expect(renderer.root.findByType("select").props.value).toBe("");
    expect(renderer.root.findAllByType("textarea").map((textarea) => textarea.props.value)).toEqual(["", ""]);
    renderer.unmount();
  });

  it("does not reintroduce identity codes or private invitations across A to B to A", async () => {
    fetchMock.mockReset();
    let resolveCode!: (response: Response) => void;
    const staleCode = new Promise<Response>((resolve) => { resolveCode = resolve; });
    let resolveEventB!: (response: Response) => void;
    const eventBLoad = new Promise<Response>((resolve) => { resolveEventB = resolve; });
    let resolveInvitation!: (response: Response) => void;
    const staleInvitation = new Promise<Response>((resolve) => { resolveInvitation = resolve; });
    let resolveEventA2!: (response: Response) => void;
    const eventA2Load = new Promise<Response>((resolve) => { resolveEventA2 = resolve; });
    const treatedA = { id: "request-a", providedContext: "Traité A", status: "treated", matchedParticipantId: "participant-a", verificationNote: null, resolutionNote: null, handledAt: null, createdAt: "2026-06-01T09:00:00.000Z" };
    fetchMock.mockResolvedValueOnce(jsonResponse({ requests: [treatedA] })).mockReturnValueOnce(staleCode);

    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<SpogomiIdentityAssistancePanel eventId="event-a" participants={[{ id: "participant-a", display_name: "Participant A", external_reference: "ref-a", account_link_status: "pending", team_id: "team-a" }]} />); });
    await act(flushEffects);
    await act(async () => { findButton(renderer, "Émettre le code à remettre").props.onClick(); await Promise.resolve(); });

    fetchMock.mockReturnValueOnce(eventBLoad);
    act(() => { renderer.update(<SpogomiIdentityAssistancePanel eventId="event-b" participants={[]} />); });
    await act(flushEffects);
    resolveCode(jsonResponse({ code: "CODE-A" }));
    await act(flushEffects);
    expect(JSON.stringify(renderer.toJSON())).not.toContain("CODE-A");
    resolveEventB(jsonResponse({ requests: [] }));
    await act(flushEffects);

    fetchMock.mockReturnValueOnce(staleInvitation).mockReturnValueOnce(eventA2Load);
    await act(async () => { findButton(renderer, "Créer une invitation privée").props.onClick(); await Promise.resolve(); });
    act(() => { renderer.update(<SpogomiIdentityAssistancePanel eventId="event-a" participants={[]} />); });
    await act(flushEffects);
    resolveInvitation(jsonResponse({ url: "/spogomi/event-b/private-invitation" }));
    await act(flushEffects);
    expect(JSON.stringify(renderer.toJSON())).not.toContain("private-invitation");
    resolveEventA2(jsonResponse({ requests: [] }));
    await act(flushEffects);
    expect(JSON.stringify(renderer.toJSON())).not.toContain("private-invitation");
    renderer.unmount();
  });

  it("keeps observer projections event-scoped, filterable and free of roster identities", async () => {
    fetchMock.mockReset();
    let resolveFirst!: (response: Response) => void;
    const first = new Promise<Response>((resolve) => { resolveFirst = resolve; });
    fetchMock.mockReturnValueOnce(first).mockResolvedValueOnce(jsonResponse(observerProjection("event-b", "Beta")));
    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<SpogomiObserverCockpitPanel eventId="event-a" view="results" />); });
    act(() => { renderer.update(<SpogomiObserverCockpitPanel eventId="event-b" view="results" />); });
    await act(async () => { await flushEffects(); });
    expect(JSON.stringify(renderer.toJSON())).toContain("Beta");
    resolveFirst(jsonResponse(observerProjection("event-a", "Alpha")));
    await act(async () => { await flushEffects(); });
    expect(JSON.stringify(renderer.toJSON())).toContain("Beta");
    expect(JSON.stringify(renderer.toJSON())).not.toContain("Alpha");
    expect(JSON.stringify(renderer.toJSON())).not.toMatch(/displayName|clerkId|email|ticket/i);
    act(() => { findButton(renderer, "Tous les formats").props.onClick(); });
    expect(findButton(renderer, "World Cup").props["aria-pressed"]).toBe(false);
    act(() => { findButton(renderer, "World Cup").props.onClick(); });
    expect(findButton(renderer, "World Cup").props["aria-pressed"]).toBe(true);
    renderer.unmount();
  });

  it("clears a loaded observer projection before B and ignores late B data during A to B to A", async () => {
    fetchMock.mockReset();
    let resolveEventB!: (response: Response) => void;
    const eventBLoad = new Promise<Response>((resolve) => { resolveEventB = resolve; });
    let resolveEventA2!: (response: Response) => void;
    const eventA2Load = new Promise<Response>((resolve) => { resolveEventA2 = resolve; });
    fetchMock
      .mockResolvedValueOnce(jsonResponse(observerProjection("event-a", "Alpha")))
      .mockReturnValueOnce(eventBLoad)
      .mockReturnValueOnce(eventA2Load);

    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<SpogomiObserverCockpitPanel eventId="event-a" view="results" />); });
    await act(flushEffects);
    expect(JSON.stringify(renderer.toJSON())).toContain("Alpha");
    expect(JSON.stringify(renderer.toJSON())).toContain("Lecture seule · les données privées restent protégées.");

    act(() => { renderer.update(<SpogomiObserverCockpitPanel eventId="event-b" view="results" />); });
    await act(flushEffects);
    expect(JSON.stringify(renderer.toJSON())).not.toContain("Alpha");
    expect(JSON.stringify(renderer.toJSON())).toContain("Chargement des données opérationnelles");

    act(() => { renderer.update(<SpogomiObserverCockpitPanel eventId="event-a" view="results" />); });
    await act(flushEffects);
    resolveEventB(jsonResponse(observerProjection("event-b", "Beta")));
    await act(flushEffects);
    expect(JSON.stringify(renderer.toJSON())).not.toContain("Beta");
    resolveEventA2(jsonResponse(observerProjection("event-a", "Alpha 2")));
    await act(flushEffects);
    expect(JSON.stringify(renderer.toJSON())).toContain("Alpha 2");
    expect(JSON.stringify(renderer.toJSON())).not.toContain("Beta");
    renderer.unmount();
  });

  it("surfaces an invalid observer projection instead of rendering partial private data", async () => {
    fetchMock.mockReset();
    fetchMock.mockResolvedValueOnce(jsonResponse({ projection: { teams: [] } }));
    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<SpogomiObserverCockpitPanel eventId="event-1" view="teams" />); });
    await act(flushEffects);
    expect(renderer.root.findByProps({ role: "alert" }).props.children).toContain("réponse invalide");
    renderer.unmount();
  });

  it("requires an unverified roster identity and independent proof before approving a team request", async () => {
    fetchMock.mockReset();
    let resolveDecision!: (response: Response) => void;
    const decision = new Promise<Response>((resolve) => { resolveDecision = resolve; });
    const pending = { id: "join-1", teamId: "team-1", requesterClerkId: "requester-1", status: "pending", matchedParticipantId: null, verificationNote: null, resolutionNote: null, createdAt: "2026-06-01T09:00:00.000Z" };
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ requests: [pending] }))
      .mockReturnValueOnce(decision)
      .mockResolvedValueOnce(jsonResponse({ requests: [{ ...pending, status: "approved", matchedParticipantId: "participant-1" }] }));
    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<SpogomiTeamJoinRequestsPanel eventId="event-1" teams={[{ id: "team-1", public_name: "Alpha", team_number: 1 }]} participants={[{ id: "participant-1", display_name: "Historique Alpha", external_reference: "ref-1", account_link_status: "pending", team_id: "team-1" }, { id: "participant-verified", display_name: "Déjà liée", external_reference: "ref-2", account_link_status: "verified", team_id: "team-1" }]} />); });
    await act(flushEffects);

    const select = renderer.root.findByType("select");
    expect(select.findAllByType("option").map((option) => option.props.value)).not.toContain("participant-verified");
    const approval = findButton(renderer, "Accepter et lier l’identité");
    expect(approval.props.disabled).toBe(true);
    act(() => { propsOf<SelectProps>(select).onChange({ target: { value: "participant-1" } }); });
    const verification = renderer.root.findAllByType("textarea")[0]!;
    act(() => { propsOf<TextareaProps>(verification).onChange({ target: { value: "Vérification indépendante documentée." } }); });
    const enabledApproval = findButton(renderer, "Accepter et lier l’identité");
    expect(enabledApproval.props.disabled).toBe(false);
    enabledApproval.props.onClick();
    await act(async () => { await Promise.resolve(); });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(enabledApproval.props.disabled).toBe(true);
    expect(JSON.parse(fetchMock.mock.calls[1]?.[1]?.body as string)).toMatchObject({ requestId: "join-1", status: "approved", matchedParticipantId: "participant-1" });
    resolveDecision(jsonResponse({ status: "ok" }));
    await act(async () => { await flushEffects(); });
    expect(JSON.stringify(renderer.toJSON())).toContain("Acceptée — identité liée");
    renderer.unmount();
  });

  it("reports team-request loading failures without displaying a private roster", async () => {
    fetchMock.mockReset();
    fetchMock.mockResolvedValueOnce(jsonResponse({ error: "Accès refusé" }, 403));
    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<SpogomiTeamJoinRequestsPanel eventId="event-foreign" teams={[]} participants={[]} />); });
    await act(flushEffects);
    expect(renderer.root.findByProps({ role: "alert" }).props.children).toBe("Accès refusé");
    expect(JSON.stringify(renderer.toJSON())).not.toMatch(/requesterClerkId|external_reference|email/i);
    renderer.unmount();
  });

  it("rejects a pending team request without linking an identity and renders the decision note", async () => {
    fetchMock.mockReset();
    const pending = { id: "join-reject", teamId: "team-1", requesterClerkId: "requester-1", status: "pending", matchedParticipantId: null, verificationNote: null, resolutionNote: null, createdAt: "2026-06-01T09:00:00.000Z" };
    fetchMock.mockResolvedValueOnce(jsonResponse({ requests: [pending] }))
      .mockResolvedValueOnce(jsonResponse({ status: "rejected" }))
      .mockResolvedValueOnce(jsonResponse({ requests: [{ ...pending, status: "rejected", resolutionNote: "Aucun rapprochement vérifié." }] }));
    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<SpogomiTeamJoinRequestsPanel eventId="event-1" teams={[{ id: "team-1", public_name: "Alpha", team_number: 1 }]} participants={[]} />); });
    await act(flushEffects);
    await act(async () => { findButton(renderer, "Refuser").props.onClick(); await flushEffects(); });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(JSON.parse(fetchMock.mock.calls[1]?.[1]?.body as string)).toEqual({ requestId: "join-reject", status: "rejected", matchedParticipantId: undefined, verificationNote: undefined, resolutionNote: undefined });
    expect(JSON.stringify(renderer.toJSON())).toContain("Refusée");
    expect(JSON.stringify(renderer.toJSON())).toContain("Aucun rapprochement vérifié.");
    renderer.unmount();
  });

  it("clears team join selections and ignores a late decision error from the previous event", async () => {
    fetchMock.mockReset();
    let rejectDecision!: (reason: unknown) => void;
    const staleDecision = new Promise<Response>((_resolve, reject) => { rejectDecision = reject; });
    let resolveEventB!: (response: Response) => void;
    const eventBLoad = new Promise<Response>((resolve) => { resolveEventB = resolve; });
    let resolveEventA2!: (response: Response) => void;
    const eventA2Load = new Promise<Response>((resolve) => { resolveEventA2 = resolve; });
    const requestA = { id: "join-a", teamId: "team-a", requesterClerkId: "requester-a", status: "pending", matchedParticipantId: null, verificationNote: null, resolutionNote: null, createdAt: "2026-06-01T09:00:00.000Z" };
    const requestB = { ...requestA, id: "join-b", teamId: "team-b", requesterClerkId: "requester-b" };
    const requestA2 = { ...requestA, id: "join-a2", requesterClerkId: "requester-a2" };
    fetchMock.mockResolvedValueOnce(jsonResponse({ requests: [requestA] })).mockReturnValueOnce(staleDecision);

    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<SpogomiTeamJoinRequestsPanel eventId="event-a" teams={[{ id: "team-a", public_name: "Alpha", team_number: 1 }]} participants={[{ id: "participant-a", display_name: "Participant A", external_reference: "ref-a", account_link_status: "pending", team_id: "team-a" }]} />); });
    await act(flushEffects);
    act(() => { propsOf<SelectProps>(renderer.root.findByType("select")).onChange({ target: { value: "participant-a" } }); });
    act(() => { propsOf<TextareaProps>(renderer.root.findAllByType("textarea")[0]!).onChange({ target: { value: "Vérification A hors bande." } }); });
    await act(async () => { findButton(renderer, "Accepter et lier l’identité").props.onClick(); await Promise.resolve(); });

    fetchMock.mockReturnValueOnce(eventBLoad);
    act(() => { renderer.update(<SpogomiTeamJoinRequestsPanel eventId="event-b" teams={[{ id: "team-b", public_name: "Beta", team_number: 2 }]} participants={[{ id: "participant-b", display_name: "Participant B", external_reference: "ref-b", account_link_status: "pending", team_id: "team-b" }]} />); });
    await act(flushEffects);
    expect(JSON.stringify(renderer.toJSON())).not.toContain("requester-a");
    expect(JSON.stringify(renderer.toJSON())).not.toContain("Alpha");

    rejectDecision(new Error("Erreur tardive de A"));
    await act(flushEffects);
    expect(JSON.stringify(renderer.toJSON())).not.toContain("Erreur tardive de A");
    resolveEventB(jsonResponse({ requests: [requestB] }));
    await act(flushEffects);
    expect(JSON.stringify(renderer.toJSON())).toContain("requester-b");
    expect(JSON.stringify(renderer.toJSON())).not.toContain("requester-a");
    expect(renderer.root.findByType("select").props.value).toBe("");
    expect(renderer.root.findAllByType("textarea").map((textarea) => textarea.props.value)).toEqual(["", ""]);

    fetchMock.mockReturnValueOnce(eventA2Load);
    act(() => { renderer.update(<SpogomiTeamJoinRequestsPanel eventId="event-a" teams={[{ id: "team-a", public_name: "Alpha", team_number: 1 }]} participants={[{ id: "participant-a", display_name: "Participant A", external_reference: "ref-a", account_link_status: "pending", team_id: "team-a" }]} />); });
    await act(flushEffects);
    expect(JSON.stringify(renderer.toJSON())).not.toContain("requester-b");
    resolveEventA2(jsonResponse({ requests: [requestA2] }));
    await act(flushEffects);
    expect(JSON.stringify(renderer.toJSON())).toContain("requester-a2");
    expect(JSON.stringify(renderer.toJSON())).not.toContain("requester-b");
    renderer.unmount();
  });

  it("retries a presence regularization after POST and DELETE failures without changing division scope", async () => {
    authState.isSignedIn = true;
    const request = { id: "presence-1", requestKind: "presence_regularization", divisionId: "casual", status: "pending", providedContext: "Présence à confirmer", decisionMessage: null, createdAt: "2026-10-01T08:00:00Z" };
    fetchMock.mockResolvedValueOnce(jsonResponse({ requests: [] }))
      .mockResolvedValueOnce(jsonResponse({ error: "Écriture refusée" }, 503))
      .mockResolvedValueOnce(jsonResponse({ request }, 201))
      .mockResolvedValueOnce(jsonResponse({ error: "Annulation refusée" }, 409))
      .mockResolvedValueOnce(jsonResponse({ request: { ...request, status: "cancelled" } }));
    let renderer!: ReturnType<typeof create>;
    await act(async () => {
      renderer = create(<SpogomiAdmissionRequestCard eventId="event-1" lifecycle="in_progress" initialDivisionId="casual" signInHref="/sign-in" divisions={[{ id: "casual", type: "casual", directRegistrationAvailable: false }]} />);
      await flushEffects();
      await new Promise((resolve) => setTimeout(resolve, 100));
    });
    const context = renderer.root.findByType("textarea");
    act(() => { propsOf<TextareaProps>(context).onChange({ target: { value: "Présence constatée par le contrôle d’arrivée." } }); });
    await act(async () => { findButton(renderer, "Envoyer la régularisation").props.onClick(); await flushEffects(); });
    expect(renderer.root.findByProps({ role: "alert" }).props.children).toBe("Écriture refusée");
    await act(async () => { findButton(renderer, "Envoyer la régularisation").props.onClick(); await flushEffects(); });
    expect(JSON.parse(String((fetchMock.mock.calls[2]?.[1] as RequestInit).body))).toMatchObject({ requestKind: "presence_regularization", divisionId: "casual", providedContext: "Présence constatée par le contrôle d’arrivée." });
    await act(async () => { findButton(renderer, "Annuler la demande").props.onClick(); await flushEffects(); });
    expect(renderer.root.findByProps({ role: "alert" }).props.children).toBe("Annulation refusée");
    await act(async () => { findButton(renderer, "Annuler la demande").props.onClick(); await flushEffects(); });
    expect(JSON.parse(String((fetchMock.mock.calls[4]?.[1] as RequestInit).body))).toEqual({ requestId: "presence-1" });
    expect(JSON.stringify(renderer.toJSON())).toContain("Envoyer la régularisation");
    await act(async () => { renderer.unmount(); });
  });
});
