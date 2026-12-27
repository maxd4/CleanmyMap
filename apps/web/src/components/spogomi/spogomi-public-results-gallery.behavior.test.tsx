/** @vitest-environment jsdom */

import * as React from "react";
import { act, create } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SpogomiPublicResults as PublicResults } from "@/lib/spogomi/results-projection";
import type { SpogomiPublicGalleryPhoto } from "@/lib/spogomi/photo-gallery";

vi.mock("next/image", () => ({ default: (props: Record<string, unknown>) => React.createElement("img", props) }));
vi.mock("lucide-react", () => ({ ChevronLeft: () => null, ChevronRight: () => null, X: () => null }));
vi.mock("@/components/ui/cmm-card", () => ({ CmmCard: ({ children, ...props }: React.PropsWithChildren<Record<string, unknown>>) => React.createElement("div", props, children) }));
vi.mock("@/components/ui/cmm-button", () => ({ CmmButton: ({ children, ...props }: React.PropsWithChildren<Record<string, unknown>>) => React.createElement("button", props, children) }));
vi.mock("@/components/ui/cmm-dialog", () => ({ CmmDialog: ({ children, open, onClose, ...props }: React.PropsWithChildren<{ open: boolean; onClose: () => void } & Record<string, unknown>>) => open ? React.createElement("div", { ...props, role: "dialog" }, React.createElement("button", { type: "button", "aria-label": "Test dialog close", onClick: onClose }), children) : null }));

import { SpogomiPhotoGallery } from "./spogomi-photo-gallery";
import { SpogomiPublicResults } from "./spogomi-public-results";

const photo = (id: string, extra: Partial<SpogomiPublicGalleryPhoto> = {}): SpogomiPublicGalleryPhoto => ({ id, url: `https://example.test/${id}.jpg`, alt: `Photo ${id}`, width: null, height: null, caption: null, credit: null, sourceUrl: "https://example.test/source", ownerName: "Organisation", publishedAt: "2027-05-01T10:00:00.000Z", ...extra });
const result = (overrides: Partial<PublicResults> = {}): PublicResults => ({
  visibility: "certified",
  regulationVersion: "rules-v1",
  regulationComplete: true,
  refreshedAt: "2027-05-01T12:00:00.000Z",
  lifecycleStatus: "certified",
  sport: { status: "provisional", reason: null, entries: [{ rank: 1, teamNumber: 1, publicName: "Équipe Boréale", valueUnit: "points", score: 12.5, presentParticipants: 3, status: "provisional", eligible: true, reason: null }] },
  butts: { status: "provisional", reason: null, entries: [
    { rank: null, teamNumber: 1, publicName: "Équipe Boréale", valueUnit: "mégots/participant", numerator: 12, denominator: 3, ratio: 4, presentParticipants: 3, status: "provisional", eligible: true, reason: "À vérifier" },
    { rank: null, teamNumber: 2, publicName: "Équipe Rivière", valueUnit: "mégots/participant", numerator: 0, denominator: 0, ratio: null, presentParticipants: 0, status: "unavailable", eligible: false, reason: "Mesure absente" },
  ] },
  environmental: { status: "available", totalWasteMassGrams: 2500, cigaretteButtsMassGrams: 30, cigaretteButtsCount: 12, participantsPresent: 3, projectionVersion: "env-v1", sourceHash: "hash-env-v1" },
  divisions: [{ id: "division-casual", type: "casual", regulationVersion: "rules-casual", regulationComplete: true, sport: { status: "unavailable", reason: "Pas encore publié", entries: [] }, butts: { status: "unavailable", reason: null, entries: [] } }],
  ...overrides,
});
const flush = async () => { await new Promise((resolve) => setTimeout(resolve, 0)); for (let index = 0; index < 5; index += 1) await Promise.resolve(); };

beforeEach(() => { Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, self: globalThis }); });
afterEach(() => vi.unstubAllGlobals());

describe("SPOGOMI gallery and public results", () => {
  it("moves the accessible photo dialog by buttons and keyboard and restores the gallery on close", () => {
    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<SpogomiPhotoGallery photos={[photo("one", { caption: "Arrivée", credit: "Crédit photo" }), photo("two"), photo("three")]} />); });
    expect(renderer.root.findAllByType("img")).toHaveLength(3);
    act(() => { renderer.root.findByProps({ "aria-label": "Ouvrir la photo 1 sur 3 : Photo one" }).props.onClick(); });
    expect(renderer.root.findByProps({ role: "dialog" })).toBeTruthy();
    expect(JSON.stringify(renderer.toJSON())).toContain("Crédit photo");
    act(() => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", cancelable: true })); });
    expect(JSON.stringify(renderer.toJSON())).toContain("Photo two");
    act(() => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", cancelable: true })); });
    expect(JSON.stringify(renderer.toJSON())).toContain("Photo one");
    act(() => { renderer.root.findByProps({ "aria-label": "Photo suivante, 2 sur 3" }).props.onClick(); });
    expect(JSON.stringify(renderer.toJSON())).toContain("Photo two");
    act(() => { renderer.root.findByProps({ "aria-label": "Fermer la photo" }).props.onClick(); });
    expect(renderer.root.findAllByProps({ role: "dialog" })).toHaveLength(0);
    act(() => { renderer.unmount(); });
  });

  it("keeps missing and failed public result data explicit and renders available unit branches", async () => {
    let hidden!: ReturnType<typeof create>;
    act(() => { hidden = create(<SpogomiPublicResults eventSlug="edition" initial={{ ...result(), visibility: "hidden" }} />); });
    expect(JSON.stringify(hidden.toJSON())).toContain("restent masqués");
    act(() => { hidden.unmount(); });
    let unavailable!: ReturnType<typeof create>;
    act(() => { unavailable = create(<SpogomiPublicResults eventSlug="edition" initial={{ ...result(), lifecycleStatus: "unavailable" }} />); });
    expect(JSON.stringify(unavailable.toJSON())).toContain("Aucun résultat public");
    act(() => { unavailable.unmount(); });

    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<SpogomiPublicResults eventSlug="edition" initial={result({ divisions: [], environmental: { status: "unavailable", totalWasteMassGrams: null, cigaretteButtsMassGrams: null, cigaretteButtsCount: null, participantsPresent: null, projectionVersion: null, sourceHash: null } })} active={false} />); });
    expect(JSON.stringify(renderer.toJSON())).toContain("Non comparable");
    expect(JSON.stringify(renderer.toJSON())).toContain("n’est pas encore publié");
    act(() => { renderer.unmount(); });
  });

  it("announces rejected and malformed refresh responses and clears the busy state", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({ error: "Résultats fermés" }), { status: 503 })).mockResolvedValueOnce(new Response(JSON.stringify({ results: {} }), { status: 200 })).mockResolvedValueOnce({ ok: true, json: () => Promise.reject(new Error("JSON invalide")) });
    vi.stubGlobal("fetch", fetchMock);
    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<SpogomiPublicResults eventSlug="event/1" initial={result()} active={false} />); });
    await act(async () => { renderer.root.findByType("button").props.onClick(); await flush(); });
    expect(renderer.root.findByProps({ role: "alert" }).props.children).toBe("Résultats fermés");
    await act(async () => { renderer.root.findByType("button").props.onClick(); await flush(); });
    expect(renderer.root.findByProps({ role: "alert" }).props.children).toBe("Les résultats ont renvoyé une réponse invalide.");
    await act(async () => { renderer.root.findByType("button").props.onClick(); await flush(); });
    expect(renderer.root.findByProps({ role: "alert" }).props.children).toBe("Les résultats ont renvoyé une réponse invalide.");
    expect(renderer.root.findByType("button").props.disabled).toBe(false);
    expect(fetchMock).toHaveBeenCalledWith("/api/spogomi/public/events/event%2F1", { cache: "no-store" });
    act(() => { renderer.unmount(); });
  });

  it("refreshes visible published results on the timer and clears the interval on unmount", async () => {
    let tick: (() => void) | undefined;
    const clear = vi.spyOn(window, "clearInterval").mockImplementation(() => undefined);
    vi.spyOn(window, "setInterval").mockImplementation(((callback: TimerHandler) => {
      tick = callback as () => void;
      return 123;
    }) as typeof window.setInterval);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ results: result() }), { status: 200 })));
    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<SpogomiPublicResults eventSlug="edition" initial={result()} active />); });
    expect(tick).toBeTypeOf("function");
    await act(async () => { tick?.(); await flush(); });
    expect(JSON.stringify(renderer.toJSON())).toContain("Classement sportif");
    act(() => { renderer.unmount(); });
    expect(clear).toHaveBeenCalledWith(123);
    clear.mockRestore();
  });
});
