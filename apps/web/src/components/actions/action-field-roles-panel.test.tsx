import { act, create } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ActionFieldRolesPanel } from "./action-field-roles-panel";
import { IdentityName } from "@/components/profile/identity-name";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, self: globalThis });

const serverState = {
  status: "ok",
  actionId: "action-1",
  roleOptions: [
    { code: "group_lead", label: "Responsable", description: "Coordination" },
    { code: "equipment_lead", label: "Référent matériel", description: "Matériel" },
  ],
  assignments: [
    { id: "assignment-1", user_id: "user-1", role_code: "group_lead", assignment_status: "active" as const },
    { id: "assignment-2", user_id: "user-1", role_code: "equipment_lead", assignment_status: "active" as const },
  ],
  confirmedParticipants: [{ userId: "user-1", displayName: "Bénévole", handle: "benevole", previousHandle: "ancien-benevole", registrationStatus: "confirmed" }],
  organizers: [],
  pendingTransfer: null,
  transferProposals: [],
};

afterEach(() => vi.unstubAllGlobals());

describe("ActionFieldRolesPanel", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(serverState), { status: 200 })));
  });

  it("reads assigned missions without offering operational writes", async () => {
    let renderer!: ReturnType<typeof create>;
    await act(async () => { renderer = create(<ActionFieldRolesPanel actionId="action-1" />); await Promise.resolve(); });
    const text = renderer.root.findAllByType("p").map((paragraph) => Array.isArray(paragraph.props.children) ? paragraph.props.children.join("") : String(paragraph.props.children));
    expect(text.some((value) => value.includes("Responsable"))).toBe(true);
    expect(text.some((value) => value.includes("Référent matériel"))).toBe(true);
    expect(text).toContain("Les affectations opérationnelles se gèrent depuis le registre de présence et les équipes.");
    expect(text).toContain("1 participation confirmée · ce décompte ne constate pas les présences sur place.");
    expect(renderer.root.findAllByType(IdentityName).some((node) => node.props.previousHandle === "ancien-benevole")).toBe(true);
    expect(renderer.root.findAllByType("input")).toHaveLength(0);
    expect(renderer.root.findAllByType("button").some((button) => button.props.children === "Enregistrer")).toBe(false);
    expect(vi.mocked(fetch).mock.calls.every(([, init]) => init?.method !== "PUT")).toBe(true);
  });

  it("preserves the authorized primary transfer controls", async () => {
    vi.stubGlobal("fetch", vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === "POST") return new Response(JSON.stringify({ status: "ok" }), { status: 200 });
      return new Response(JSON.stringify({ ...serverState, organizers: [{ userId: "primary", displayName: "Primaire", handle: null, isPrimary: true }, { userId: "co", displayName: "Coorganisateur", handle: null, isPrimary: false }], canProposeTransfer: true }), { status: 200 });
    }));
    let renderer!: ReturnType<typeof create>;
    await act(async () => { renderer = create(<ActionFieldRolesPanel actionId="action-1" transfersOnly />); await Promise.resolve(); });
    const select = renderer.root.findByType("select");
    act(() => { select.props.onChange({ target: { value: "co" } }); });
    const propose = renderer.root.findAllByType("button").find((button) => button.props.children === "Proposer le transfert");
    await act(async () => { await propose?.props.onClick(); });
    expect(vi.mocked(fetch).mock.calls.some(([url, init]) => String(url).endsWith("/field-roles/transfer") && init?.method === "POST")).toBe(true);
  });
});
