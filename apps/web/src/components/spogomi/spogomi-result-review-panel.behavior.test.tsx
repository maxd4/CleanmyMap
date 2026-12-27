/** @vitest-environment jsdom */

import * as React from "react";
import { act, create } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("@/components/ui/cmm-button", () => ({ CmmButton: ({ children, ...props }: React.PropsWithChildren<Record<string, unknown>>) => React.createElement("button", props, children) }));

import { SpogomiResultReviewPanel } from "./spogomi-result-review-panel";

const response = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const flush = async () => { await new Promise((resolve) => setTimeout(resolve, 0)); for (let index = 0; index < 6; index += 1) await Promise.resolve(); };
const result = (teamId: string, latestSubmission: unknown) => ({ teamId, teamNumber: teamId === "team-1" ? 1 : 2, publicName: teamId === "team-1" ? "Boréale" : "Rivière", latestSubmission, score: { physicalTotals: { massGrams: null, countedObjects: null, countedButts: null, buttMassGrams: null, presentParticipants: 3 }, officialScore: null, scoreStatus: "preview", comparableForButtsPerParticipant: false, buttsPerParticipant: null } });

beforeEach(() => { Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, self: globalThis }); });
afterEach(() => vi.unstubAllGlobals());

describe("SpogomiResultReviewPanel", () => {
  it("loads valid divisions, changes division scope and certifies only a submitted result", async () => {
    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/observer")) return Promise.resolve(response({ projection: { divisions: [{ id: "casual", divisionType: "casual" }, { id: "world", divisionType: "world_cup" }] } }));
      if (init?.method === "POST") return Promise.resolve(response({}));
      return Promise.resolve(response({ results: [result("team-1", { id: "submission-1", version: 2, status: "submitted", submittedAt: null }), result("team-2", null)] }));
    });
    vi.stubGlobal("fetch", fetchMock);
    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<SpogomiResultReviewPanel eventId="event-1" allowDivisionSelection allowMutations />); });
    await act(flush);
    expect(renderer.root.findAllByProps({ role: "tab" })).toHaveLength(2);
    expect(JSON.stringify(renderer.toJSON())).toContain("World Cup");
    expect(JSON.stringify(renderer.toJSON())).toContain("Aucune saisie");
    expect(JSON.stringify(renderer.toJSON())).toContain("non mesurée");
    expect(renderer.root.findAllByType("button").map((node) => String(node.props.children))).toContain("Certifier");

    await act(async () => { renderer.root.findAllByProps({ role: "tab" })[1]!.props.onClick(); await flush(); });
    expect(fetchMock.mock.calls.some((call) => String(call[0]).endsWith("?divisionId=world"))).toBe(true);
    await act(async () => { renderer.root.findAllByType("button").find((node) => node.props.children === "Certifier")?.props.onClick(); await flush(); });
    expect(fetchMock.mock.calls.some((call) => call[1]?.method === "POST" && JSON.parse(String(call[1]?.body)).decision === "certified")).toBe(true);
    await act(async () => { renderer.root.findAllByType("button").find((node) => node.props.children === "Refuser")?.props.onClick(); await flush(); });
    expect(fetchMock.mock.calls.some((call) => call[1]?.method === "POST" && JSON.parse(String(call[1]?.body)).decision === "rejected")).toBe(true);
    expect(renderer.root.findAllByProps({ role: "alert" })).toHaveLength(0);
    act(() => { renderer.unmount(); });
  });

  it("rejects malformed result and division projections with readable status", async () => {
    const fetchMock = vi.fn((input: RequestInfo | URL) => String(input).endsWith("/observer")
      ? Promise.resolve(response({ projection: { divisions: [{ id: "ok", divisionType: "casual" }, null] } }))
      : Promise.resolve(response({ results: [] })));
    vi.stubGlobal("fetch", fetchMock);
    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<SpogomiResultReviewPanel eventId="event-2" allowDivisionSelection allowMutations={false} />); });
    await act(flush);
    expect(renderer.root.findByProps({ role: "alert" }).props.children).toBe("La réponse des divisions est invalide.");
    expect(JSON.stringify(renderer.toJSON())).not.toContain("Certifier");
    act(() => { renderer.unmount(); });

    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response({ results: [{ teamId: "bad" }] })));
    act(() => { renderer = create(<SpogomiResultReviewPanel eventId="event-2" allowMutations={false} />); });
    await act(flush);
    expect(renderer.root.findByProps({ role: "alert" }).props.children).toBe("La réponse des résultats est invalide.");
    act(() => { renderer.unmount(); });
  });

  it("uses the fallback when the result service rejects a request without an error message", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response({}, 503)));
    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<SpogomiResultReviewPanel eventId="event-3" />); });
    await act(flush);
    expect(renderer.root.findByProps({ role: "alert" }).props.children).toBe("Résultats indisponibles.");
    act(() => { renderer.unmount(); });
  });
});
