import { act, create } from "react-test-renderer";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ActionFieldRolesPanel } from "./action-field-roles-panel";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, self: globalThis });

const serverState = {
  status: "ok",
  actionId: "action-1",
  roleOptions: [{ code: "equipment_lead", label: "Référent matériel", description: "Préparation" }],
  assignments: [{ id: "assignment-1", user_id: "user-1", role_code: "equipment_lead", assignment_status: "active" }],
  confirmedParticipants: [{ userId: "user-1", displayName: "Bénévole", handle: null, registrationStatus: "confirmed" }],
  organizers: [],
  pendingTransfer: null,
  transferProposals: [],
};

afterEach(() => vi.unstubAllGlobals());

describe("ActionFieldRolesPanel", () => {
  it("keeps the legacy role projection read-only and directs edits to the attendance teams", async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response(JSON.stringify(serverState), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    let renderer!: ReturnType<typeof create>;
    await act(async () => { renderer = create(<ActionFieldRolesPanel actionId="action-1" />); await Promise.resolve(); });

    const text = JSON.stringify(renderer.toJSON());
    expect(text).toContain("Référent matériel");
    expect(text).not.toContain("Enregistrer");
    expect(text).not.toContain("checkbox");
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === "PUT")).toBe(false);
  });
});
