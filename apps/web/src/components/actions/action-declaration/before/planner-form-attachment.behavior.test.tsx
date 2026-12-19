// @vitest-environment jsdom
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { StrictMode, useEffect, useState } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { FormState } from "../model";
import { isOperationalRoute, type PlannerActionHandoff } from "@/lib/route/route-operational";
import {
  buildVerifiedRouteCalibrationContext,
  buildRoutePlannerSnapshot,
} from "@/lib/route/route-calibration";
import { createRoutePlannerSnapshotInput } from "@/lib/route/route-calibration-test-fixtures";
import { hashRoutePlannerSnapshot } from "@/lib/route/route-planner-snapshot-hash";
import { createRoutePlannerProof, verifyRoutePlannerProof } from "@/lib/route/route-planner-proof";
import { ROUTE_PLANNER_PROOF_VERSION } from "@/lib/route/route-planner-proof-contract";
import { buildBeforeActionFallbackForm } from "./before-action-form-conversions";
import { attachPlannerRecommendation } from "./planner-form-attachment";
import { useBeforeActionFieldUpdates } from "./use-before-action-workflow";
import { ACTION_DECLARATION_DRAFT_KEY, loadDraftSnapshot } from "../draft-storage";
import { ActionBeforePersistenceStatus, type BeforeActionPersistenceStatus } from "./persistence-status";
import { ActionBeforeRoutePlanner } from "./action-before-route-planner";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
vi.mock("@/lib/analytics/funnel-client", () => ({ trackFunnel: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/components/sections/rubriques/route", async () => {
  const { useState } = await import("react");
  return { RouteSection: () => {
    const [selection, setSelection] = useState(false);
    return <button data-testid="planner" onClick={() => setSelection(true)}>{selection ? "selected" : "empty"}</button>;
  } };
});

type HookUpdates = ReturnType<typeof useBeforeActionFieldUpdates>;

function makeValidHandoff(now: Date): PlannerActionHandoff {
  const generatedAt = new Date(now.getTime() + 60_000).toISOString();
  const snapshot = buildRoutePlannerSnapshot({
    ...createRoutePlannerSnapshotInput(1),
    generatedAt,
  });
  const proof = createRoutePlannerProof({ snapshot, now });
  const snapshotHash = hashRoutePlannerSnapshot(snapshot);
  const routeCalibrationContext = buildVerifiedRouteCalibrationContext({
    generatedAt,
    routeEngineVersion: snapshot.engineVersion,
    volunteersExpected: snapshot.parameters.volunteers,
    groupCount: snapshot.parameters.groupCount,
    candidates: [],
    plannerSnapshot: snapshot,
    plannerSnapshotIntegrity: {
      status: "server_verified",
      proofVersion: ROUTE_PLANNER_PROOF_VERSION,
      snapshotHash,
      verifiedAt: now.toISOString(),
      proof,
    },
  });
  const geometry = snapshot.geometry;
  const departure = geometry.origin!;
  const arrival = geometry.coordinates.at(-1)!;
  return {
    operationalRoute: {
      version: "operational-route-v1",
      initializedAt: generatedAt,
      updatedAt: generatedAt,
      source: "planner",
      state: "planner_copy",
      plannerGroupCount: snapshot.parameters.groupCount,
      routeTopology: "loop",
      routes: [{ routeId: "planner-group-1", groupIndex: 1, geometry, plannerTechnicalStops: [] }],
      zones: {
        departure: { label: "Départ vérifié", coordinate: departure },
        midpoint: { label: null, coordinate: geometry.coordinates[1] ?? null },
        arrival: { label: "Retour", coordinate: arrival },
      },
    },
    routeCalibrationContext,
    plannerProof: proof,
    preparationData: { actionDate: "2027-01-10", departureTime: "09:00", volunteersExpected: snapshot.parameters.volunteers },
    expiresAt: proof.expiresAt,
  };
}

function Harness({ initial, onReady }: { initial: FormState; onReady: (form: FormState, updates: HookUpdates, status: BeforeActionPersistenceStatus) => void }) {
  const [form, setForm] = useState(initial);
  const [status, setPersistenceStatus] = useState<BeforeActionPersistenceStatus>("clean");
  const updates = useBeforeActionFieldUpdates({
    form, creationRequestId: "planner-attachment-integration", submissionState: "idle", persistenceStatus: status,
    isAuthenticated: false, setForm, setPersistenceStatus, setSubmissionState: () => undefined,
    setErrorMessage: () => undefined, setValidationIssues: () => undefined, setValidationIssueFields: () => undefined,
  });
  useEffect(() => onReady(form, updates, status), [form, onReady, updates, status]);
  return <ActionBeforePersistenceStatus status={status} />;
}

afterEach(() => window.localStorage.clear());

describe("planner attachment into the canonical form workflow", () => {
  it("opens the planner for an unknown participant count and enforces known limits", () => {
    const form = buildBeforeActionFallbackForm(["Test"], "Test", "action");
    const render = (volunteersCount: string, expectedTeamCount: number) => renderToStaticMarkup(
      <ActionBeforeRoutePlanner form={{ ...form, volunteersCount, organizationalRelations: { expectedTeamCount } }}
        actionId={null} scope="account/site/organization" onAttachRecommendation={() => false}
        onRemoveRecommendation={() => undefined} onPlannerStateChange={() => undefined} />,
    );
    expect(render("", 3)).toContain('data-testid="planner"');
    expect(render("  ", 3)).toContain('data-testid="planner"');
    expect(render("3", 3)).toContain('data-testid="planner"');
    expect(render("2", 3)).toContain('role="alert"');
    expect(render("0", 1)).toContain('role="alert"');
    expect(render("101", 1)).toContain('role="alert"');
    expect(render("", 13)).toContain('role="alert"');
  });

  it("discards planner state when account, site, organization or action changes", async () => {
    const form = buildBeforeActionFallbackForm(["Test"], "Test", "action");
    const planner = (scope: string, actionId: string, organizerId = "organizer-1") => <StrictMode>
      <ActionBeforeRoutePlanner form={{ ...form, organizerId }} actionId={actionId} scope={scope}
        onAttachRecommendation={() => false} onRemoveRecommendation={() => undefined}
        onPlannerStateChange={() => undefined} />
    </StrictMode>;
    let renderer!: ReactTestRenderer;
    await act(async () => { renderer = create(planner("account-1/site-1/org-1", "action-1")); });
    for (const [scope, actionId] of [
      ["account-2/site-1/org-1", "action-1"], ["account-2/site-2/org-1", "action-1"],
      ["account-2/site-2/org-2", "action-1"], ["account-2/site-2/org-2", "action-2"],
    ] as const) {
      await act(async () => { renderer.root.findByType("button").props.onClick(); });
      expect(renderer.root.findByType("button").children).toEqual(["selected"]);
      await act(async () => { renderer.update(planner(scope, actionId)); });
      expect(renderer.root.findByType("button").children).toEqual(["empty"]);
    }
    await act(async () => { renderer.root.findByType("button").props.onClick(); });
    await act(async () => { renderer.update(planner("account-2/site-2/org-2", "action-2", "organizer-2")); });
    expect(renderer.root.findByType("button").children).toEqual(["empty"]);
    await act(async () => { renderer.unmount(); });
  });

  it("removes the attached route and resets the planner on explicit removal", async () => {
    const form = buildBeforeActionFallbackForm(["Test"], "Test", "action");
    const handoff = makeValidHandoff(new Date("2027-01-10T08:00:00.000Z"));
    const remove = vi.fn();
    let renderer!: ReactTestRenderer;
    await act(async () => {
      renderer = create(<ActionBeforeRoutePlanner form={{ ...form, operationalRoute: handoff.operationalRoute }}
        actionId={null} scope="account" onAttachRecommendation={() => false}
        onRemoveRecommendation={remove} onPlannerStateChange={() => undefined} />);
    });
    const planner = () => renderer.root.findByProps({ "data-testid": "planner" });
    await act(async () => { planner().props.onClick(); });
    const removeButton = renderer.root.findAllByType("button").find((button) =>
      button.children.includes("Retirer le parcours calculé"));
    expect(removeButton).toBeDefined();
    await act(async () => { removeButton?.props.onClick(); });
    expect(remove).toHaveBeenCalledOnce();
    expect(planner().children).toEqual(["empty"]);
    await act(async () => { renderer.unmount(); });
  });

  it("keeps the attached route visible and reports a separate local storage failure", async () => {
    const now = new Date("2027-01-10T08:00:00.000Z");
    const handoff = makeValidHandoff(now);
    const initial = { ...buildBeforeActionFallbackForm(["Test"], "Test", "action"), organizationalRelations: { expectedTeamCount: 1 } };
    let currentForm: FormState = initial;
    let updates!: HookUpdates;
    let status: BeforeActionPersistenceStatus = "clean";
    const onReady = (form: FormState, next: HookUpdates, nextStatus: BeforeActionPersistenceStatus) => {
      currentForm = form; updates = next; status = nextStatus;
    };
    let renderer!: ReactTestRenderer;
    await act(async () => { renderer = create(<Harness initial={initial} onReady={onReady} />); });
    const storage = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("storage unavailable"); });
    try {
      await act(async () => { expect(attachPlannerRecommendation(initial, handoff, null, updates.updateFields, now.getTime())).toBe(true); });
      expect(currentForm.operationalRoute).toEqual(handoff.operationalRoute);
      expect(status).toBe("error");
      expect(renderer.root.findByProps({ "data-persistence-status": "error" }).props.role).toBe("alert");
    } finally {
      storage.mockRestore();
      await act(async () => { renderer.unmount(); });
    }
  });

  it("resumes a legacy draft without manufacturing a planner proof", () => {
    const form = buildBeforeActionFallbackForm(["Test"], "Test", "action");
    const handoff = makeValidHandoff(new Date("2027-01-10T08:00:00.000Z"));
    window.localStorage.setItem(ACTION_DECLARATION_DRAFT_KEY, JSON.stringify({
      recordType: "action", actionTitle: "Ancienne action", operationalRoute: handoff.operationalRoute,
    }));
    const restored = loadDraftSnapshot(form, "action")?.form;
    expect(restored?.actionTitle).toBe("Ancienne action");
    expect(restored?.operationalRoute).toEqual(handoff.operationalRoute);
    expect(restored?.plannerProof).toBeFalsy();
    expect(restored?.routeCalibrationContext).toBeFalsy();
  });
  it("attaches a valid signed recommendation, persists its proof, and restores it on resume", async () => {
    const now = new Date("2027-01-10T08:00:00.000Z");
    const handoff = makeValidHandoff(now);
    expect(verifyRoutePlannerProof({ proof: handoff.plannerProof, snapshot: handoff.routeCalibrationContext!.plannerSnapshot!, now }).ok).toBe(true);

    const initial: FormState = {
      ...buildBeforeActionFallbackForm(["Test"], "Test", "action"),
      organizationalRelations: { expectedTeamCount: 1 },
    };
    let currentForm = initial;
    let currentUpdates!: HookUpdates;
    const onReady = (form: FormState, updates: HookUpdates) => { currentForm = form; currentUpdates = updates; };
    let renderer!: ReactTestRenderer;
    await act(async () => { renderer = create(<Harness initial={initial} onReady={onReady} />); });

    let accepted = false;
    await act(async () => {
      accepted = attachPlannerRecommendation(currentForm, handoff, null, currentUpdates.updateFields, now.getTime());
    });
    expect(accepted).toBe(true);
    expect(currentForm).toMatchObject({
      operationalRoute: handoff.operationalRoute,
      routeCalibrationContext: handoff.routeCalibrationContext,
      plannerProof: handoff.plannerProof,
      actionDate: "2027-01-10",
      departureTime: "09:00",
      geometryMethod: "generator",
    });
    const saved = loadDraftSnapshot(initial, "action")?.form;
    expect(saved).toMatchObject({
      operationalRoute: handoff.operationalRoute,
      routeCalibrationContext: handoff.routeCalibrationContext,
      plannerProof: handoff.plannerProof,
    });
    await act(async () => renderer.unmount());

    const resumed = loadDraftSnapshot(initial, "action")?.form;
    expect(resumed).toMatchObject({
      operationalRoute: handoff.operationalRoute,
      routeCalibrationContext: handoff.routeCalibrationContext,
      plannerProof: handoff.plannerProof,
    });
  });

  it("refuses a structurally valid route that differs from its signed snapshot before updating the draft", () => {
    const now = new Date("2027-01-10T08:00:00.000Z");
    const valid = makeValidHandoff(now);
    const initial = {
      ...buildBeforeActionFallbackForm(["Test"], "Test", "action"),
      organizationalRelations: { expectedTeamCount: 1 },
    };
    const updateFields = vi.fn();
    const original = valid.operationalRoute.routes[0]!;
    const shifted: [number, number] = [48.852, 2.351];
    const mismatches = [
      { ...original.geometry, distanceKm: original.geometry.distanceKm + 1 },
      { ...original.geometry, coordinates: original.geometry.coordinates.map((point, index) => index === 1 ? shifted : point) },
    ];

    for (const geometry of mismatches) {
      const operationalRoute = { ...valid.operationalRoute, routes: [{ ...original, geometry }] };
      expect(isOperationalRoute(operationalRoute)).toBe(true);
      expect(verifyRoutePlannerProof({ proof: valid.plannerProof, snapshot: valid.routeCalibrationContext!.plannerSnapshot!, now }).ok).toBe(true);
      expect(attachPlannerRecommendation(initial, { ...valid, operationalRoute }, null, updateFields, now.getTime())).toBe(false);
    }
    expect(updateFields).not.toHaveBeenCalled();
    expect(initial.plannerProof).toBeFalsy();
  });

  it("refuses missing, expired, foreign-action, and team-count-mismatched handoffs without changing the form", () => {
    const now = new Date("2027-01-10T08:00:00.000Z");
    const valid = makeValidHandoff(now);
    const initial = {
      ...buildBeforeActionFallbackForm(["Test"], "Test", "action"),
      organizationalRelations: { expectedTeamCount: 1 },
    };
    const updateFields = vi.fn();
    const expiredProof = {
      ...valid.plannerProof!,
      expiresAt: new Date(now.getTime() - 1).toISOString(),
    };
    const invalid = [
      { ...valid, plannerProof: null },
      { ...valid, plannerProof: expiredProof, expiresAt: expiredProof.expiresAt },
      { ...valid, actionId: "another-action" },
    ];
    for (const handoff of invalid) {
      expect(attachPlannerRecommendation(initial, handoff, null, updateFields, now.getTime())).toBe(false);
    }
    const differentTeamCount = {
      ...valid,
      operationalRoute: { ...valid.operationalRoute, plannerGroupCount: 2 },
    };
    expect(attachPlannerRecommendation(initial, differentTeamCount, null, updateFields, now.getTime())).toBe(false);
    expect(updateFields).not.toHaveBeenCalled();
    expect(initial.plannerProof).toBeFalsy();
  });
});
