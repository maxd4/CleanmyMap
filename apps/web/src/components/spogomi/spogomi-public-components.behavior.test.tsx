/** @vitest-environment jsdom */

import * as React from "react";
import { act, create } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const authState = vi.hoisted(() => ({ isLoaded: true, isSignedIn: true, userId: "user-1" as string | null }));
const routerState = vi.hoisted(() => ({ replace: vi.fn() }));
vi.mock("@clerk/nextjs", () => ({ useAuth: () => authState }));
vi.mock("next/navigation", () => ({ useRouter: () => routerState }));
vi.mock("next/link", () => ({ default: ({ children, ...props }: React.PropsWithChildren<Record<string, unknown>>) => React.createElement("a", props, children) }));
vi.mock("lucide-react", () => ({ ArrowLeft: () => null, ArrowRight: () => null, LockKeyhole: () => null, Trophy: () => null }));
vi.mock("@/components/ui/cmm-card", () => ({ CmmCard: ({ children, ...props }: React.PropsWithChildren<Record<string, unknown>>) => React.createElement("article", props, children) }));
vi.mock("@/components/ui/cmm-button", () => ({ CmmButton: ({ children, href, ...props }: React.PropsWithChildren<Record<string, unknown>>) => href ? React.createElement("a", { ...props, href }, children) : React.createElement("button", props, children) }));
vi.mock("@/components/ui/system-state", () => ({
  SystemStateAction: ({ children }: React.PropsWithChildren) => React.createElement("div", null, children),
  SystemStateDescription: ({ children }: React.PropsWithChildren) => React.createElement("p", null, children),
  SystemStateIcon: ({ children }: React.PropsWithChildren) => React.createElement("span", null, children),
  SystemStateLayout: ({ children, role, ariaLive }: React.PropsWithChildren<{ role: string; ariaLive: string }>) => React.createElement("section", { role, "aria-live": ariaLive }, children),
  SystemStateTitle: ({ children }: React.PropsWithChildren) => React.createElement("h1", null, children),
}));
vi.mock("@/components/spogomi/spogomi-team-join-button", () => ({ SpogomiTeamJoinButton: ({ teamId }: { teamId: string }) => React.createElement("button", null, `join:${teamId}`) }));
vi.mock("@/components/spogomi/spogomi-team-referee-slot", () => ({ SpogomiTeamRefereeSlot: ({ status }: { status: string }) => React.createElement("span", null, `referee:${status}`) }));

import { SpogomiContextLink } from "./spogomi-context-link";
import { SpogomiFutureCard } from "./spogomi-future-card";
import SpogomiPrivateNotFound from "./spogomi-private-not-found";
import { SpogomiPublicTeamsSection } from "./spogomi-public-teams-section";

const response = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const settle = async () => { await new Promise((resolve) => setTimeout(resolve, 0)); for (let index = 0; index < 5; index += 1) await Promise.resolve(); };
const teams = [
  { id: "wc-1", divisionId: "division-wc", divisionType: "world_cup" as const, teamNumber: 1, publicName: "Équipe Boréale", compositionState: "locked", availablePlaces: 1, refereeStatus: "pending_validation" as const },
  { id: "cas-1", divisionId: "division-cas", divisionType: "casual" as const, teamNumber: 2, publicName: "Équipe Rivière", compositionState: "draft", availablePlaces: null },
];

beforeEach(() => {
  authState.isLoaded = true;
  authState.isSignedIn = true;
  authState.userId = "user-1";
  routerState.replace.mockReset();
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, self: globalThis });
});
afterEach(() => vi.unstubAllGlobals());

describe("SPOGOMI public components", () => {
  it("shows World Cup application and capacity states with the verified team first", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response({ state: "verified", team: { teamId: "wc-1", divisionId: "division-wc" } })));
    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<SpogomiPublicTeamsSection eventId="event/1" eventSlug="edition-one" lifecycle="upcoming" teams={teams} divisionId="division-wc" divisionType="world_cup" teamCapacityLimit={2} refereeHref="/referees" teamSelectionEnabled applicationOpen />); });
    await act(settle);
    const markup = JSON.stringify(renderer.toJSON());
    expect(markup).toContain("Candidature collective World Cup");
    expect(markup).toContain("Capacité World Cup atteinte");
    expect(markup).toContain("Mon équipe");
    expect(markup).toContain("information indisponible");
    expect(markup).toContain("referee:pending_validation");
    expect(markup.indexOf("Mon équipe")).toBeLessThan(markup.indexOf("Équipe Rivière"));
    await act(async () => { renderer.unmount(); });
  });

  it("renders closed casual rosters and the empty state without identity requests", async () => {
    authState.isSignedIn = false;
    vi.stubGlobal("fetch", vi.fn());
    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<SpogomiPublicTeamsSection eventId="event-2" eventSlug="edition-two" lifecycle="finished" teams={[teams[1]!]} divisionId={null} divisionType="casual" teamCapacityLimit={null} refereeHref="/referees" />); });
    expect(JSON.stringify(renderer.toJSON())).toContain("Participation clôturée");
    expect(JSON.stringify(renderer.toJSON())).toContain("Places disponibles : information indisponible");
    await act(async () => { renderer.unmount(); });
    let empty!: ReturnType<typeof create>;
    act(() => { empty = create(<SpogomiPublicTeamsSection eventId="event-3" eventSlug="edition-three" lifecycle="upcoming" teams={[]} divisionId={null} divisionType={undefined} teamCapacityLimit={null} refereeHref="/referees" />); });
    expect(JSON.stringify(empty.toJSON())).toContain("composition publique n’est pas encore disponible");
    await act(async () => { empty.unmount(); });
  });

  it("keeps identity refresh scoped to its event and marks closed collective applications", async () => {
    const fetchMock = vi.fn().mockResolvedValue(response({ state: "identity_unlinked", team: null }));
    vi.stubGlobal("fetch", fetchMock);
    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<SpogomiPublicTeamsSection eventId="event-4" eventSlug="edition-four" lifecycle="upcoming" teams={[teams[0]!]} divisionId="division-wc" divisionType="world_cup" teamCapacityLimit={null} refereeHref="/referees" teamSelectionEnabled applicationOpen={false} />); });
    await act(settle);
    expect(JSON.stringify(renderer.toJSON())).toContain("Les candidatures sont momentanément fermées");
    expect(JSON.stringify(renderer.toJSON())).toContain("Suivre le parcours");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    act(() => { window.dispatchEvent(new CustomEvent("spogomi:identity-state-updated", { detail: { eventId: "another-event" } })); });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await act(async () => { window.dispatchEvent(new CustomEvent("spogomi:identity-state-updated", { detail: { eventId: "event-4" } })); await settle(); });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(renderer.toJSON())).not.toContain("Mon équipe");
    await act(async () => { renderer.unmount(); });
  });

  it("falls back safely from a private page and follows only a verified in-app referrer", () => {
    Object.defineProperty(document, "referrer", { configurable: true, value: "" });
    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<SpogomiPrivateNotFound />); });
    act(() => { renderer.root.findByType("button").props.onClick(); });
    expect(routerState.replace).toHaveBeenCalledWith("/spogomi");
    renderer.unmount();

    Object.defineProperty(document, "referrer", { configurable: true, value: `${window.location.origin}/spogomi/edition` });
    Object.defineProperty(window.history, "length", { configurable: true, value: 2 });
    const back = vi.spyOn(window.history, "back").mockImplementation(() => undefined);
    act(() => { renderer = create(<SpogomiPrivateNotFound />); });
    act(() => { renderer.root.findByType("button").props.onClick(); });
    expect(back).toHaveBeenCalledOnce();
    expect(routerState.replace).toHaveBeenCalledTimes(1);
    renderer.unmount();
    back.mockRestore();
    Object.defineProperty(window.history, "length", { configurable: true, value: 1 });

    Object.defineProperty(document, "referrer", { configurable: true, value: "%%%" });
    act(() => { renderer = create(<SpogomiPrivateNotFound />); });
    act(() => { renderer.root.findByType("button").props.onClick(); });
    expect(routerState.replace).toHaveBeenLastCalledWith("/spogomi");
    renderer.unmount();
  });

  it("renders the future card and conditionally resolves the public event context link", async () => {
    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<SpogomiFutureCard />); });
    expect(JSON.stringify(renderer.toJSON())).toContain("Date et heure à confirmer");
    expect(JSON.stringify(renderer.toJSON())).toContain("Découvrir SPOGOMI");
    await act(async () => { renderer.unmount(); });

    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(response({ event: { slug: "été-2027", name: "Démonstration" } })).mockResolvedValueOnce(response({}, 503)).mockRejectedValueOnce(new Error("réseau")));
    let link!: ReturnType<typeof create>;
    await act(async () => { link = create(<SpogomiContextLink actionId="action/1" />); await settle(); });
    expect(JSON.stringify(link.toJSON())).toContain("Voir la compétition SPOGOMI");
    await act(async () => { link.update(<SpogomiContextLink actionId="action/2" />); await settle(); });
    expect(link.toJSON()).toBeNull();
    await act(async () => { link.update(<SpogomiContextLink actionId="action/3" />); await settle(); });
    expect(link.toJSON()).toBeNull();
    await act(async () => { link.unmount(); });
  });
});
