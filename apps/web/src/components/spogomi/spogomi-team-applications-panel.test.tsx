import * as React from "react";
import { act, create } from "react-test-renderer";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SpogomiTeamApplicationsPanel } from "./spogomi-team-applications-panel";

vi.mock("@/components/ui/cmm-button", () => ({ CmmButton: ({ children, ...props }: React.PropsWithChildren<Record<string, unknown>>) => React.createElement("button", props, children) }));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, self: globalThis });

afterEach(() => vi.unstubAllGlobals());

describe("SpogomiTeamApplicationsPanel", () => {
  it("explains when questionnaire details are missing from an older request", async () => {
    let scheduledLoad: (() => void) | undefined;
    vi.stubGlobal("window", { setTimeout: (callback: () => void) => { scheduledLoad = callback; return 1; }, clearTimeout: vi.fn() });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ applications: [{
      id: "application-1",
      divisionId: "division-1",
      teamName: "Équipe Alpha",
      referrerClerkId: "referrer-1",
      members: [],
      answers: {},
      questionnaireVersion: "v1",
      questionnaireSnapshot: [],
      challengeDurationMinutes: 10,
      challengeComment: "",
      challengePhotoUrl: null,
      challengePhotoDeleted: false,
      status: "reviewed",
      revision: 1,
      selectedTeamId: null,
      rosterMembers: [],
      submittedAt: "2026-06-01T10:00:00Z",
      decisions: [],
    }] }), { status: 200, headers: { "content-type": "application/json" } })));
    let renderer!: ReturnType<typeof create>;
    await act(async () => { renderer = create(<SpogomiTeamApplicationsPanel eventId="event-1" compositionRevision={1} />); });
    await act(async () => { scheduledLoad?.(); await Promise.resolve(); await Promise.resolve(); });

    expect(renderer.root.findByProps({ role: "status" }).props.children).toBe("Détails du questionnaire non disponibles pour cette ancienne demande.");
    expect(JSON.stringify(renderer.toJSON())).not.toContain("snapshot versionné");
    await act(async () => { renderer.unmount(); });
  });
});
