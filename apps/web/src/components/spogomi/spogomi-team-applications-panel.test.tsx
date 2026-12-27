import * as React from "react";
import { act, create } from "react-test-renderer";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SpogomiTeamApplicationsPanel } from "./spogomi-team-applications-panel";

vi.mock("@/components/ui/cmm-button", () => ({ CmmButton: ({ children, ...props }: React.PropsWithChildren<Record<string, unknown>>) => React.createElement("button", props, children) }));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, self: globalThis });

afterEach(() => vi.unstubAllGlobals());

function application(questionnaireSnapshot: Array<{ id: string; prompt: string; required: boolean; critical: boolean; kind: "text" }>, answers: Record<string, string>) {
  return {
    id: "application-1",
    divisionId: "division-1",
    teamName: "Équipe Alpha",
    referrerClerkId: "referrer-1",
    members: [],
    answers,
    questionnaireVersion: "v1",
    questionnaireSnapshot,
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
  };
}

async function renderApplication(applicationData: ReturnType<typeof application>) {
  let scheduledLoad: (() => void) | undefined;
  vi.stubGlobal("window", { setTimeout: (callback: () => void) => { scheduledLoad = callback; return 1; }, clearTimeout: vi.fn() });
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ applications: [applicationData] }), { status: 200, headers: { "content-type": "application/json" } })));
  let renderer!: ReturnType<typeof create>;
  await act(async () => { renderer = create(<SpogomiTeamApplicationsPanel eventId="event-1" compositionRevision={1} />); });
  await act(async () => { scheduledLoad?.(); await Promise.resolve(); await Promise.resolve(); });
  return renderer;
}

describe("SpogomiTeamApplicationsPanel", () => {
  it("explains when questionnaire details are missing from an older request", async () => {
    const renderer = await renderApplication(application([], {}));

    expect(renderer.root.findByProps({ role: "status" }).props.children).toBe("Détails du questionnaire non disponibles pour cette ancienne demande.");
    expect(JSON.stringify(renderer.toJSON())).not.toContain("snapshot versionné");
    await act(async () => { renderer.unmount(); });
  });

  it("renders saved questionnaire questions with answers and an explicit empty answer", async () => {
    const renderer = await renderApplication(application([
      { id: "question-answered", prompt: "Votre expérience ?", required: true, critical: true, kind: "text" },
      { id: "question-empty", prompt: "Votre disponibilité ?", required: true, critical: false, kind: "text" },
    ], { "question-answered": "Réponse renseignée" }));
    const rendered = renderer.root.findByType("dl");

    expect(rendered.findAllByType("dt").map((item) => item.children.join(""))).toEqual([
      "Votre expérience ? · critique",
      "Votre disponibilité ? · obligatoire",
    ]);
    expect(rendered.findAllByType("dd").map((item) => item.children.join(""))).toEqual(["Réponse renseignée", "Sans réponse"]);
    expect(renderer.root.findAllByProps({ role: "status" })).toHaveLength(0);
    await act(async () => { renderer.unmount(); });
  });
});
