import * as React from "react";
import { act, create } from "react-test-renderer";
import { describe, expect, it, vi } from "vitest";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

vi.mock("@/components/ui/cmm-button", () => ({ CmmButton: ({ children, ...props }: React.PropsWithChildren<Record<string, unknown>>) => <button {...props}>{children}</button> }));

import { SpogomiManualTeamEditor } from "./spogomi-manual-team-editor";
import type { SpogomiCompositionDraft } from "./spogomi-composition-draft";

type EditorProps = React.ComponentProps<typeof SpogomiManualTeamEditor>;

const data: EditorProps["data"] = {
  event: { id: "event-1", action_id: "action-1", event_slug: "event", public_visibility: "private", public_results_visibility: "hidden", name: "Édition", location_label: "Paris", mode: "casual", state: "draft", starts_at: "2026-01-01", ends_at: null, team_size_config: { casual: { minMembers: 1, maxMembers: 3 } } },
  divisions: [{ id: "division-1", event_id: "event-1", division_type: "casual", division_key: "casual", team_size_config: { casual: { minMembers: 1, maxMembers: 3 } } }], participants: [], teams: [], route: null, routes: [], categoryRules: [], environmentMappings: [], eventAccess: [],
} as EditorProps["data"];

const draft: SpogomiCompositionDraft = { divisionId: "division-1", baseRevision: 1, teams: [{ id: "team-1", division_id: "division-1", team_number: 1, public_name: "Alpha", composition_state: "draft" }], participants: [{ id: "participant-1", division_id: "division-1", display_name: "Ada", registration_status: "registered", external_reference: null, group_preference: null, team_id: "team-1", attendance_status: "unknown", account_link_status: "unlinked", composition_eligible: true }] };

function props(overrides: Partial<EditorProps> = {}): EditorProps {
  return {
    data, draft, activeDivisionId: "division-1", divisionType: "casual", busy: false, compositionEditable: true, compositionEligibilityWarning: "Billet annulé", identityCodes: {}, issueIdentityCode: vi.fn(), onCreateTeam: vi.fn(), onCreatePlace: vi.fn(), onRenameTeam: vi.fn(), onChangePrivateLabel: vi.fn(), onAssignParticipant: vi.fn(), ...overrides,
  } as EditorProps;
}

describe("SpogomiManualTeamEditor local fields", () => {
  it("renders the compact searchable participant and team workspace", async () => {
    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<SpogomiManualTeamEditor {...props()} />); });
    expect(renderer.root.findByProps({ "aria-label": "Rechercher un participant" })).toBeTruthy();
    expect(renderer.root.findByProps({ "aria-label": "Rechercher une équipe" })).toBeTruthy();
    expect(renderer.root.findByProps({ "aria-label": "Chef d’équipe Alpha" })).toBeTruthy();
    expect(renderer.root.findByProps({ "aria-label": "Nom public de l’équipe 1" }).props.value).toBe("Alpha");
    renderer.unmount();
  });

  it("renders 35 World Cup teams and 105 competitors with responsive grid classes", () => {
    const teams = Array.from({ length: 35 }, (_, i) => ({ id: `team-${i + 1}`, division_id: "division-1", team_number: i + 1, public_name: `Equipe ${i + 1}`, composition_state: "draft" }));
    const participants = Array.from({ length: 105 }, (_, i) => ({ id: `participant-${i + 1}`, division_id: "division-1", display_name: `Participant ${i + 1}`, registration_status: "registered" as const, external_reference: null, group_preference: null, team_id: `team-${Math.floor(i / 3) + 1}`, attendance_status: "unknown" as const, account_link_status: "unlinked" as const, composition_eligible: true }));
    const fullDraft = { ...draft, teams, participants };
    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<SpogomiManualTeamEditor {...props({ divisionType: "world_cup", draft: fullDraft })} />); });
    expect(renderer.root.findAll((node) => node.props["aria-label"]?.includes("compétiteurs")).length).toBe(35);
    expect(renderer.root.findAll((node) => String(node.props.className ?? "").includes("xl:grid-cols-")).length).toBeGreaterThan(0);
    expect(renderer.toJSON()).toBeTruthy();
    renderer.unmount();
  });

  it("keeps individual move controls visible and disables a full destination before assignment", () => {
    const teams = [
      { id: "team-1", division_id: "division-1", team_number: 1, public_name: "Alpha", composition_state: "draft" },
      { id: "team-2", division_id: "division-1", team_number: 2, public_name: "Beta", composition_state: "draft" },
    ];
    const participants = [
      ...Array.from({ length: 3 }, (_, i) => ({ id: `participant-${i + 1}`, division_id: "division-1", display_name: `Member ${i + 1}`, registration_status: "registered" as const, external_reference: null, group_preference: null, team_id: "team-2", attendance_status: "unknown" as const, account_link_status: "unlinked" as const })),
      { id: "participant-free", division_id: "division-1", display_name: "Free", registration_status: "registered" as const, external_reference: null, group_preference: null, team_id: "team-1", attendance_status: "unknown" as const, account_link_status: "unlinked" as const },
    ];
    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<SpogomiManualTeamEditor {...props({ divisionType: "world_cup", draft: { ...draft, teams, participants } })} />); });
    const move = renderer.root.findByProps({ "aria-label": "Déplacer Free vers une équipe" });
    expect(move.type).toBe("select");
    expect(move.props.className).toContain("min-h-9");
    expect(move.findAllByType("option").find((option) => option.props.value === "team-2")?.props.disabled).toBe(true);
    renderer.unmount();
  });

  it("asks for explicit confirmation before moving a selected application roster member", () => {
    const selectedDraft = { ...draft, participants: [{ ...draft.participants[0]!, collectiveApplicationIds: ["application-1"] }] };
    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<SpogomiManualTeamEditor {...props({ draft: selectedDraft })} />); });
    const move = renderer.root.findByProps({ "aria-label": "Déplacer Ada vers une équipe" });
    act(() => { move.props.onChange({ target: { value: "" } }); });
    expect(renderer.root.findByProps({ role: "alertdialog" })).toBeTruthy();
    expect(renderer.root.findByProps({ children: "Confirmer l’affectation" })).toBeTruthy();
    renderer.unmount();
  });
});
