// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { OrganizationCollectionParticipation } from "./organization-collection-participation";
import type { JoinableActionHistoryItem, JoinableActionItem } from "@/lib/actions/participation/group-participation";
import type { OrganizationWorkspace } from "@/lib/organizations/contracts";

const mocks = vi.hoisted(() => ({ useActions: vi.fn() }));
vi.mock("@/components/sections/rubriques/rejoindre-une-action/rejoindre-un-formulaire-section.controller.actions", () => ({
  useJoinFormSectionActions: mocks.useActions,
}));
vi.mock("@/components/sections/rubriques/rejoindre-une-action/rejoindre-un-formulaire-section-dialog", () => ({
  JoinFormConfirmationDialog: ({ mode, pendingAction }: { mode: string; pendingAction: JoinableActionItem | null }) => <div data-testid="confirmation" data-mode={mode} data-action={pendingAction?.id ?? "none"} />,
}));

const organizationId = "00000000-0000-4000-8000-000000000001";
const includedId = "00000000-0000-4000-8000-000000000051";
const privateId = "00000000-0000-4000-8000-000000000052";
const foreignId = "00000000-0000-4000-8000-000000000053";
const workspace = {
  id: organizationId,
  name: "Entreprise Alpha",
  role: "member",
  site_id: null,
  members: [],
  sites: [],
  campaigns: [],
  actions: [
    { id: includedId, action_date: "2027-06-10", title: "Collecte publique", status: "approved", action_phase: "pre_action", site_id: null, can_manage: false },
    { id: privateId, action_date: "2027-06-11", title: "Collecte sur invitation", status: "approved", action_phase: "pre_action", site_id: null, can_manage: false },
  ],
  collections_available: true,
  actions_has_more: false,
  link_candidates: [],
  candidates_has_more: false,
} as OrganizationWorkspace;

function joinable(id: string, status: JoinableActionItem["participationStatus"] = null, date = "2027-06-10"): JoinableActionItem {
  return {
    id, created_at: "2026-01-01T00:00:00Z", action_date: date, location_label: `Lieu ${id.slice(-2)}`,
    volunteers_count: 5, duration_minutes: 30, status: "approved", actionPhase: "pre_action",
    participantsCount: 0, joined: status === "confirmed", awaitingApproval: status === "pending",
    joinedAt: status ? "2026-01-02T00:00:00Z" : null, participationStatus: status,
    participationSource: status ? "group_form" : null, participationUpdatedAt: null,
    groupJoinEnabled: true, pendingRequestsCount: 0,
    practicalInfo: { accessibility: null, safetyInstructions: "Gants obligatoires", materialsToBring: null, derivedMaterials: [], derivedSafetyRecommendations: [], materialsProvided: null, equipmentProvided: [], refreshmentsProvided: [], participantMessage: "Rendez-vous devant l’entrée" },
  };
}

function historyItem(id: string, status: JoinableActionHistoryItem["participationStatus"], date: string): JoinableActionHistoryItem {
  return { ...joinable(id, status, date), individualImpact: null, personalImpactAttribution: null };
}

function actionState(overrides: Record<string, unknown> = {}) {
  return {
    items: [joinable(includedId)], loading: false, error: null, joiningId: null, leavingId: null,
    notice: null, authenticated: true, historyItems: [], pendingJoinActionId: null,
    pendingLeaveActionId: null, requestJoin: vi.fn(), requestLeave: vi.fn(), closePendingActions: vi.fn(),
    confirmPendingJoin: vi.fn(), confirmPendingLeave: vi.fn(), ...overrides,
  };
}

describe("organization collection participation", () => {
  beforeEach(() => { mocks.useActions.mockReset(); });
  afterEach(() => { document.body.innerHTML = ""; });

  it("requests the authorized organization scope without conflicting action IDs and excludes non-eligible collections", () => {
    mocks.useActions.mockReturnValue(actionState());
    const html = renderToStaticMarkup(<OrganizationCollectionParticipation workspace={workspace} locale="fr" />);
    expect(mocks.useActions).toHaveBeenCalledWith(expect.objectContaining({
      fr: true,
      organizationId,
      listUrl: `/api/actions/group-join?limit=100&historyLimit=200&organizationId=${organizationId}`,
    }));
    expect(html).toContain("Collecte publique");
    expect(html).toContain("Gants obligatoires");
    expect(html).toContain("Rendez-vous devant l’entrée");
    expect(html).toContain("Personnes inscrites");
    expect(html).not.toContain("Collecte sur invitation");
    expect(html).not.toContain(foreignId);
  });

  it("does not request the global participation list when the organization has no collections", () => {
    mocks.useActions.mockReturnValue(actionState({ items: [] }));
    const emptyWorkspace = { ...workspace, actions: [] } as OrganizationWorkspace;
    renderToStaticMarkup(<OrganizationCollectionParticipation workspace={emptyWorkspace} locale="fr" />);
    expect(mocks.useActions).toHaveBeenCalledWith(expect.objectContaining({
      organizationId,
      listUrl: null,
    }));
  });

  it("supports arrow, Home and End navigation with roving focus across all three tabs", async () => {
    mocks.useActions.mockReturnValue(actionState());
    const host = document.createElement("div"); document.body.append(host);
    const root = createRoot(host);
    try {
      await act(async () => root.render(<OrganizationCollectionParticipation workspace={workspace} locale="fr" />));
      const tabs = [...host.querySelectorAll('[role="tab"]')] as HTMLButtonElement[];
      expect(tabs.map((tab) => tab.tabIndex)).toEqual([0, -1, -1]);
      await act(async () => tabs[0]?.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true })));
      expect(host.querySelector('[role="tablist"] [aria-selected="true"]')?.textContent).toBe("Mes inscriptions");
      expect(document.activeElement).toBe(tabs[1]);
      expect(tabs.map((tab) => tab.tabIndex)).toEqual([-1, 0, -1]);
      await act(async () => tabs[1]?.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true })));
      expect(document.activeElement).toBe(tabs[2]);
      expect(host.querySelector('[role="tablist"] [aria-selected="true"]')?.textContent).toBe("Historique");
      await act(async () => tabs[2]?.dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true })));
      expect(document.activeElement).toBe(tabs[0]);
      expect(host.querySelector('[role="tablist"] [aria-selected="true"]')?.textContent).toBe("À venir");
    } finally { await act(async () => root.unmount()); host.remove(); }
  });

  it("asks the canonical registration controller to join the selected collection", async () => {
    const state = actionState();
    mocks.useActions.mockReturnValue(state);
    const host = document.createElement("div"); document.body.append(host);
    const root = createRoot(host);
    try {
      await act(async () => root.render(<OrganizationCollectionParticipation workspace={workspace} locale="fr" />));
      const join = [...host.querySelectorAll("button")].find((button) => button.textContent === "Rejoindre");
      await act(async () => join?.click());
      expect(state.requestJoin).toHaveBeenCalledWith(includedId);
    } finally { await act(async () => root.unmount()); host.remove(); }
  });

  it("scopes active registrations and history to the organization and supports cancellation", async () => {
    const state = actionState({
      items: [joinable(includedId, "pending")],
      historyItems: [historyItem(includedId, "pending", "2027-06-10"), historyItem(foreignId, "confirmed", "2027-06-10")],
      pendingLeaveActionId: includedId,
    });
    mocks.useActions.mockReturnValue(state);
    const html = renderToStaticMarkup(<OrganizationCollectionParticipation workspace={workspace} locale="en" />);
    expect(html).toContain("Pending approval");
    expect(html).toContain(`data-action="${includedId}"`);
    expect(html).not.toContain(foreignId);

    const host = document.createElement("div"); document.body.append(host);
    const root = createRoot(host);
    try {
      await act(async () => root.render(<OrganizationCollectionParticipation workspace={workspace} locale="fr" />));
      await act(async () => [...host.querySelectorAll("button")].find((button) => button.textContent === "Mes inscriptions")?.click());
      expect(host.textContent).toContain("Annuler l’inscription");
      await act(async () => [...host.querySelectorAll("button")].find((button) => button.textContent === "Annuler l’inscription")?.click());
      expect(state.requestLeave).toHaveBeenCalledWith(includedId);
      await act(async () => [...host.querySelectorAll("button")].find((button) => button.textContent === "Historique")?.click());
      expect(host.textContent).toContain("Aucun historique d’inscription pour cette organisation.");
    } finally { await act(async () => root.unmount()); host.remove(); }
  });

  it("shows loading, errors, notices, and unauthenticated states", () => {
    mocks.useActions.mockReturnValue(actionState({ items: [], loading: true, error: "offline", notice: "changed", authenticated: false }));
    const html = renderToStaticMarkup(<OrganizationCollectionParticipation workspace={workspace} locale="fr" />);
    expect(html).toContain("Chargement des inscriptions");
    expect(html).toContain("offline");
    expect(html).toContain("changed");
    expect(html).not.toContain("Aucune collecte publique à venir");
    mocks.useActions.mockReturnValue(actionState({ items: [], authenticated: false }));
    const empty = renderToStaticMarkup(<OrganizationCollectionParticipation workspace={workspace} locale="fr" />);
    expect(empty).toContain("Aucune collecte publique à venir");
  });
});
