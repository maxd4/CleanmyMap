import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useJoinFormSectionActions } from "./rejoindre-un-formulaire-section.controller.actions";
import type { JoinableActionItem } from "@/lib/actions/participation/group-participation";
import { jsonResponse as json } from "@/__tests__/support/action-behavior-test-helpers";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const item = {
  id: "action-1",
  title: "Action future",
  actionDate: "2099-01-01",
  eventStartTime: null,
  locationLabel: "Paris",
  participantsCount: 2,
  pendingRequestsCount: 1,
  joined: false,
  awaitingApproval: false,
  joinedAt: null,
  participationStatus: "cancelled",
  participationSource: "group_form",
  participationUpdatedAt: null,
  groupJoinEnabled: true,
} as unknown as JoinableActionItem;

function renderHook(onQueueMutation = vi.fn(), organizationId?: string, listUrl: string | null = "/api/actions/group-join", fr = true) {
  let state!: ReturnType<typeof useJoinFormSectionActions>;
  let renderer!: ReactTestRenderer;
  function Probe() {
    state = useJoinFormSectionActions({ fr, listUrl, onQueueMutation, organizationId });
    return null;
  }
  act(() => { renderer = create(<Probe />); });
  return { get state() { return state; }, renderer, onQueueMutation };
}

async function flush() {
  await Promise.resolve();
  await Promise.resolve();
}

afterEach(() => vi.unstubAllGlobals());

describe("useJoinFormSectionActions behavior", () => {
  beforeEach(() => vi.clearAllMocks());

  it("does not fetch the unscoped participation list when no list URL is available", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const hook = renderHook(vi.fn(), "00000000-0000-4000-8000-000000000001", null);
    await act(async () => { await flush(); });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(hook.state.loading).toBe(false);
    expect(hook.state.items).toEqual([]);
    expect(hook.state.historyItems).toEqual([]);
    await act(async () => { await hook.state.confirmPendingJoin(); await hook.state.confirmPendingLeave(); });
    act(() => hook.state.reloadActions());
    await act(async () => { await flush(); });
    expect(fetchMock).not.toHaveBeenCalled();
    act(() => hook.state.requestJoin("unused"));
    expect(hook.state.pendingJoinActionId).toBe("unused");
    act(() => hook.state.closePendingActions());
    expect(hook.state.pendingJoinActionId).toBeNull();
    hook.renderer.unmount();
  });

  it("updates only matching participant counts and omits an unavailable count", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(json({ status: "ok", authenticated: true, count: 1, items: [item], history: [] }));
    vi.stubGlobal("fetch", fetchMock);
    const hook = renderHook();
    await act(async () => { await flush(); });
    act(() => hook.state.updateActionCounts("action-1", null, 3));
    expect(hook.state.items[0]).toMatchObject({ participantsCount: 2, pendingRequestsCount: 3 });
    act(() => hook.state.updateActionCounts("action-1", 7, 0));
    expect(hook.state.items[0]).toMatchObject({ participantsCount: 7, pendingRequestsCount: 0 });
    act(() => hook.state.updateActionCounts("other", 9, 0));
    expect(hook.state.items[0].participantsCount).toBe(7);
    hook.renderer.unmount();
  });

  it("reports the canonical server error for a rejected join and uses its English fallback", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(json({ status: "ok", authenticated: true, count: 1, items: [item], history: [] }))
      .mockResolvedValueOnce(json({}, 403));
    vi.stubGlobal("fetch", fetchMock);
    const hook = renderHook(vi.fn(), undefined, "/api/actions/group-join", false);
    await act(async () => { await flush(); });
    act(() => hook.state.requestJoin("action-1"));
    await act(async () => { await hook.state.confirmPendingJoin(); });
    expect(hook.state.notice).toBe("Join failed.");
    expect(hook.state.joiningId).toBeNull();
    hook.renderer.unmount();
  });

  it("uses a non-abort transport failure as a localized load error", async () => {
    const fetchMock = vi.fn().mockRejectedValueOnce(new Error("offline"));
    vi.stubGlobal("fetch", fetchMock);
    const hook = renderHook();
    await act(async () => { await flush(); });
    expect(hook.state.error).toContain("temporairement indisponible");
    expect(hook.state.loading).toBe(false);
    hook.renderer.unmount();
  });

  it("ignores an aborted list request without surfacing an error", async () => {
    const abort = Object.assign(new Error("aborted"), { name: "AbortError" });
    const fetchMock = vi.fn().mockRejectedValueOnce(abort);
    vi.stubGlobal("fetch", fetchMock);
    const hook = renderHook();
    await act(async () => { await flush(); });
    expect(hook.state.error).toBeNull();
    expect(hook.state.loading).toBe(false);
    hook.renderer.unmount();
  });

  it("surfaces a structured server message for a denied join", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(json({ status: "ok", authenticated: true, count: 1, items: [item], history: [] }))
      .mockResolvedValueOnce(json({ error: "Participation closed" }, 409));
    vi.stubGlobal("fetch", fetchMock);
    const hook = renderHook();
    await act(async () => { await flush(); });
    act(() => hook.state.requestJoin("action-1"));
    await act(async () => { await hook.state.confirmPendingJoin(); });
    expect(hook.state.notice).toBe("Participation closed");
    hook.renderer.unmount();
  });

  it("does not create a history row when a successful join has no loaded action item", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(json({ status: "ok", authenticated: true, count: 0, items: [], history: [] }))
      .mockResolvedValueOnce(json({ status: "ok", actionId: "missing", alreadyJoined: false, joinedAt: "2098-12-01T10:00:00Z", participationStatus: "confirmed", participationSource: "group_form", participationUpdatedAt: null, participantsCount: 1 }));
    vi.stubGlobal("fetch", fetchMock);
    const hook = renderHook();
    await act(async () => { await flush(); });
    act(() => hook.state.requestJoin("missing"));
    await act(async () => { await hook.state.confirmPendingJoin(); });
    expect(hook.state.historyItems).toEqual([]);
    expect(hook.state.notice).toContain("Inscription enregistrée");
    hook.renderer.unmount();
  });

  it("uses the cancellation fallback and clears the pending dialog after a rejected leave", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(json({ status: "ok", authenticated: true, count: 1, items: [item], history: [] }))
      .mockResolvedValueOnce(json({}, 403));
    vi.stubGlobal("fetch", fetchMock);
    const hook = renderHook(vi.fn(), undefined, "/api/actions/group-join", false);
    await act(async () => { await flush(); });
    act(() => hook.state.requestLeave("action-1"));
    await act(async () => { await hook.state.confirmPendingLeave(); });
    expect(hook.state.notice).toBe("The registration could not be cancelled.");
    expect(hook.state.leavingId).toBeNull();
    expect(hook.state.pendingLeaveActionId).toBeNull();
    hook.renderer.unmount();
  });

  it("cancels a pending request and decrements only the pending counter", async () => {
    const pending = { ...item, awaitingApproval: true, participationStatus: "pending" as const, pendingRequestsCount: 1 };
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(json({ status: "ok", authenticated: true, count: 1, items: [pending], history: [] }))
      .mockResolvedValueOnce(json({ status: "ok", actionId: "action-1", alreadyCancelled: false, joinedAt: "2098-12-01T10:00:00Z", participationStatus: "cancelled", participationSource: "group_form", participationUpdatedAt: null, participantsCount: 2 }));
    vi.stubGlobal("fetch", fetchMock);
    const hook = renderHook();
    await act(async () => { await flush(); });
    act(() => hook.state.requestLeave("action-1"));
    await act(async () => { await hook.state.confirmPendingLeave(); });
    expect(hook.state.items[0]).toMatchObject({ awaitingApproval: false, pendingRequestsCount: 0, participationStatus: "cancelled" });
    expect(hook.state.notice).toContain("demande d'inscription a été annulée");
    hook.renderer.unmount();
  });

  it("removes a cancelled registration from active history when the action is no longer upcoming", async () => {
    const pending = { ...item, awaitingApproval: true, participationStatus: "pending" as const };
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(json({ status: "ok", authenticated: true, count: 0, items: [], history: [pending] }))
      .mockResolvedValueOnce(json({ status: "ok", actionId: "action-1", alreadyCancelled: false, joinedAt: "2098-12-01T10:00:00Z", participationStatus: "cancelled", participationSource: "group_form", participationUpdatedAt: null, participantsCount: 0 }));
    vi.stubGlobal("fetch", fetchMock);
    const hook = renderHook(vi.fn(), "org-alpha");
    await act(async () => { await flush(); });
    act(() => hook.state.requestLeave("action-1"));
    await act(async () => { await hook.state.confirmPendingLeave(); });
    expect(hook.state.historyItems[0]).toMatchObject({ awaitingApproval: false, participationStatus: "cancelled" });
    expect(fetchMock).toHaveBeenLastCalledWith("/api/actions/action-1/group-join", expect.objectContaining({
      method: "DELETE", body: JSON.stringify({ organizationId: "org-alpha" }),
    }));
    hook.renderer.unmount();
  });

  it("loads public history, confirms a pending request and keeps it separate from presence", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(json({ status: "ok", authenticated: true, count: 1, items: [item], history: [] }))
      .mockResolvedValueOnce(json({ status: "ok", actionId: "action-1", alreadyJoined: false, joinedAt: "2098-12-01T10:00:00Z", participationStatus: "pending", participationSource: "group_form", participationUpdatedAt: null, participantsCount: 2 }));
    vi.stubGlobal("fetch", fetchMock);
    const hook = renderHook();
    await act(async () => { await flush(); });
    expect(hook.state.authenticated).toBe(true);
    expect(hook.state.items).toHaveLength(1);

    act(() => { hook.state.requestJoin("action-1"); });
    await act(async () => { await hook.state.confirmPendingJoin(); });
    expect(hook.state.items[0]).toMatchObject({ awaitingApproval: true, joined: false, participationStatus: "pending" });
    expect(hook.state.notice).toContain("file publique");
    expect(hook.onQueueMutation).toHaveBeenCalledWith("action-1");
    expect(fetchMock).toHaveBeenLastCalledWith("/api/actions/group-join", expect.objectContaining({ method: "POST" }));
    hook.renderer.unmount();
  });

  it("handles confirmed join, repeated join and leave as separate transitions", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(json({ status: "ok", authenticated: true, count: 1, items: [{ ...item, joined: true, participationStatus: "confirmed" }], history: [] }))
      .mockResolvedValueOnce(json({ status: "ok", actionId: "action-1", alreadyJoined: true, joinedAt: "2098-12-01T10:00:00Z", participationStatus: "confirmed", participationSource: "group_form", participationUpdatedAt: null, participantsCount: 3 }))
      .mockResolvedValueOnce(json({ status: "ok", actionId: "action-1", alreadyCancelled: false, joinedAt: "2098-12-01T10:00:00Z", participationStatus: "cancelled", participationSource: "group_form", participationUpdatedAt: null, participantsCount: 2 }));
    vi.stubGlobal("fetch", fetchMock);
    const hook = renderHook();
    await act(async () => { await flush(); });
    act(() => { hook.state.requestJoin("action-1"); });
    await act(async () => { await hook.state.confirmPendingJoin(); });
    expect(hook.state.notice).toContain("déjà enregistrée");
    act(() => { hook.state.requestLeave("action-1"); });
    await act(async () => { await hook.state.confirmPendingLeave(); });
    expect(hook.state.items[0]).toMatchObject({ joined: false, awaitingApproval: false, participationStatus: "cancelled" });
    hook.renderer.unmount();
  });

  it("submits the organization scope with the canonical registration request", async () => {
    const organizationId = "00000000-0000-4000-8000-000000000001";
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(json({ status: "ok", authenticated: true, count: 1, items: [item], history: [] }))
      .mockResolvedValueOnce(json({ status: "ok", actionId: "action-1", alreadyJoined: false, joinedAt: "2098-12-01T10:00:00Z", participationStatus: "pending", participationSource: "group_form", participationUpdatedAt: null, participantsCount: 2 }));
    vi.stubGlobal("fetch", fetchMock);
    const hook = renderHook(vi.fn(), organizationId);
    await act(async () => { await flush(); });
    act(() => { hook.state.requestJoin("action-1"); });
    await act(async () => { await hook.state.confirmPendingJoin(); });
    expect(fetchMock).toHaveBeenLastCalledWith("/api/actions/group-join", expect.objectContaining({
      method: "POST",
      body: JSON.stringify({ actionId: "action-1", organizationId }),
    }));
    hook.renderer.unmount();
  });

  it("does not mutate on an unauthenticated join and exposes reload errors", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(json({ status: "ok", authenticated: true, count: 1, items: [item], history: [] }))
      .mockResolvedValueOnce(json({ error: "Connectez-vous" }, 401))
      .mockResolvedValueOnce(json({ error: "indisponible" }, 503));
    vi.stubGlobal("fetch", fetchMock);
    const hook = renderHook();
    await act(async () => { await flush(); });
    act(() => { hook.state.requestJoin("action-1"); });
    await act(async () => { await hook.state.confirmPendingJoin(); });
    expect(hook.state.notice).toContain("Connectez-vous");
    await act(async () => { hook.state.reloadActions(); await flush(); });
    expect(hook.state.error).toContain("temporairement indisponible");
    hook.renderer.unmount();
  });
});
