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
});
