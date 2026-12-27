import * as React from "react";
import { act, create, type ReactTestInstance } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("lucide-react", () => ({ Gavel: () => null, LockKeyhole: () => null }));
vi.mock("@/components/ui/cmm-card", () => ({ CmmCard: ({ children, ...props }: React.PropsWithChildren<Record<string, unknown>>) => React.createElement("div", props, children) }));
vi.mock("@/components/ui/cmm-button", () => ({ CmmButton: ({ children, ...props }: React.PropsWithChildren<Record<string, unknown>>) => React.createElement("button", props, children) }));
vi.stubGlobal("window", { setTimeout, clearTimeout });
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

import { SpogomiRefereeApplicationCard } from "./spogomi-referee-application-card";

const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((nextResolve) => { resolve = nextResolve; });
  return { promise, resolve };
};

const response = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const settle = async () => { await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); await Promise.resolve(); }); };
const text = (renderer: ReturnType<typeof create>, value: string) => renderer.root.findAll((node: ReactTestInstance) => typeof node.props.children === "string" && node.props.children.includes(value));
const findButton = (renderer: ReturnType<typeof create>, value: string) => {
  const found = renderer.root.findAll((node) => node.type === "button" && String(node.props.children ?? "").includes(value))[0];
  expect(found, value).toBeTruthy();
  return found!;
};

beforeEach(() => { vi.stubGlobal("window", { setTimeout, clearTimeout }); });
afterEach(() => vi.unstubAllGlobals());

describe("SpogomiRefereeApplicationCard behavior", () => {
  it("clears the previous format and ignores an out-of-order application response", async () => {
    const casual = deferred<Response>();
    const world = deferred<Response>();
    const fetchMock = vi.fn().mockReturnValueOnce(casual.promise).mockReturnValueOnce(world.promise);
    vi.stubGlobal("fetch", fetchMock);
    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<SpogomiRefereeApplicationCard eventId="event-1" isAuthenticated divisions={[{ id: "casual", type: "casual" }, { id: "world", type: "world_cup" }]} initialDivisionId="casual" signInHref="/sign-in" />); });
    await settle();

    const select = renderer.root.findByType("select");
    await act(async () => { select.props.onChange({ target: { value: "world" } }); await settle(); });
    expect(text(renderer, "Chargement de votre candidature")).toHaveLength(1);
    world.resolve(response({ application: { applicationId: "world-app", eventId: "event-1", divisionId: "world", status: "candidate", quizVersion: null, regulationVersion: "world-v2", theoryQualified: false, practicalConfirmed: false, qualificationCurrent: true } }));
    await settle();
    expect(text(renderer, "Candidature reçue · quiz à passer")).toHaveLength(1);

    casual.resolve(response({ application: { applicationId: "casual-app", eventId: "event-1", divisionId: "casual", status: "theory_qualified", quizVersion: "casual-v1", regulationVersion: "casual-v1", theoryQualified: true, practicalConfirmed: false, qualificationCurrent: true } }));
    await settle();
    expect(text(renderer, "Quiz d’arbitre réussi")).toHaveLength(0);
    expect(text(renderer, "Candidature reçue · quiz à passer")).toHaveLength(1);
  });

  it("keeps application and quiz failures visible, then accepts a passing quiz for the selected division", async () => {
    const application = { applicationId: "app-1", eventId: "event-1", divisionId: "casual", status: "candidate", quizVersion: null, regulationVersion: "rules-v1", theoryQualified: false, practicalConfirmed: false, qualificationCurrent: true };
    const qualified = { ...application, status: "theory_qualified", quizVersion: "quiz-v1", theoryQualified: true };
    const quiz = { eventId: "event-1", divisionId: "casual", regulationVersion: "rules-v1", quizVersion: "quiz-v1", available: true, sourceReference: null, missing: [], questions: [{ id: "q1", prompt: "Quel contrôle ?", critical: true, options: [{ id: "a", label: "Contrôle A" }, { id: "b", label: "Contrôle B" }] }] };
    const evaluation = { passed: false, quizVersion: "quiz-v1", score: 0, totalQuestions: 1, criticalCorrect: 0, criticalTotal: 1, otherCorrect: 0, otherTotal: 0, errors: [{ questionId: "q1", explanation: "Vérifiez le règlement." }], proofId: null };
    const passed = { ...evaluation, passed: true, score: 100, criticalCorrect: 1, errors: [], proofId: "proof-1" };
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(response({ application: null }))
      .mockResolvedValueOnce(response({ error: "Création refusée" }, 403))
      .mockResolvedValueOnce(response({ application }))
      .mockResolvedValueOnce(response({ error: "Quiz non disponible" }, 503))
      .mockResolvedValueOnce(response({ quiz }))
      .mockResolvedValueOnce(response({ evaluation }))
      .mockResolvedValueOnce(response({ evaluation: passed }))
      .mockResolvedValueOnce(response({ application: qualified }));
    vi.stubGlobal("fetch", fetchMock);
    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<SpogomiRefereeApplicationCard eventId="event-1" isAuthenticated divisions={[{ id: "casual", type: "casual" }]} signInHref="/sign-in" />); });
    await settle();
    await act(async () => { findButton(renderer, "Candidater comme arbitre").props.onClick(); await settle(); });
    expect(text(renderer, "Création refusée")).toHaveLength(1);
    await act(async () => { findButton(renderer, "Candidater comme arbitre").props.onClick(); await settle(); });
    await act(async () => { findButton(renderer, "Passer le quiz arbitre avancé").props.onClick(); await settle(); });
    expect(text(renderer, "Quiz non disponible")).toHaveLength(1);
    await act(async () => { findButton(renderer, "Passer le quiz arbitre avancé").props.onClick(); await settle(); });
    const radio = renderer.root.findAllByType("input")[0]!;
    act(() => { radio.props.onChange(); });
    await act(async () => { findButton(renderer, "Vérifier ma qualification").props.onClick(); await settle(); });
    expect(text(renderer, "Vérifiez le règlement.")).toHaveLength(1);
    expect(renderer.root.findAllByType("span").map((node) => React.Children.toArray(node.props.children).join("")).join("|")).toContain("Score 0 %");
    await act(async () => { findButton(renderer, "Vérifier ma qualification").props.onClick(); await settle(); });
    expect(text(renderer, "Quiz d’arbitre réussi")).toHaveLength(1);
    expect(fetchMock.mock.calls[2]?.[1]).toMatchObject({ method: "POST" });
    expect(JSON.parse(String((fetchMock.mock.calls[5]?.[1] as RequestInit).body))).toMatchObject({ divisionId: "casual", quizVersion: "quiz-v1", answers: { q1: "a" } });
    await act(async () => { renderer.unmount(); });
  });

  it("shows practical, active, outdated and refused referee qualification states", async () => {
    const states = [
      [{ status: "theory_qualified", qualificationCurrent: true }, "Quiz validé. Une confirmation pratique"],
      [{ status: "practical_pending", qualificationCurrent: true }, "Validation pratique reçue."],
      [{ status: "habilitated", qualificationCurrent: true }, "Habilitation événementielle active"],
      [{ status: "refused", qualificationCurrent: true }, "Candidature refusée"],
      [{ status: "revoked", qualificationCurrent: false }, "Qualification à renouveler · quiz à repasser"],
    ] as const;
    for (const [state, expected] of states) {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response({ application: { applicationId: "app-1", eventId: "event-1", divisionId: "world", status: state.status, quizVersion: null, regulationVersion: "rules-v1", theoryQualified: false, practicalConfirmed: false, qualificationCurrent: state.qualificationCurrent } })));
      let renderer!: ReturnType<typeof create>;
      act(() => { renderer = create(<SpogomiRefereeApplicationCard eventId="event-1" isAuthenticated divisions={[{ id: "world", type: "world_cup" }]} signInHref="/sign-in" />); });
      await settle();
      expect(JSON.stringify(renderer.toJSON())).toContain(expected);
      await act(async () => { renderer.unmount(); });
    }
  });
});
