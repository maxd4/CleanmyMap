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
    const onAssignParticipant = vi.fn();
    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<SpogomiManualTeamEditor {...props({ draft: selectedDraft, onAssignParticipant })} />); });
    const move = renderer.root.findByProps({ "aria-label": "Déplacer Ada vers une équipe" });
    act(() => { move.props.onChange({ target: { value: "" } }); });
    expect(renderer.root.findByProps({ role: "alertdialog" })).toBeTruthy();
    expect(renderer.root.findByProps({ children: "Confirmer l’affectation" })).toBeTruthy();
    act(() => { renderer.root.findByProps({ children: "Annuler" }).props.onClick(); });
    expect(renderer.root.findAllByProps({ role: "alertdialog" })).toHaveLength(0);
    act(() => { renderer.root.findByProps({ "aria-label": "Déplacer Ada vers une équipe" }).props.onChange({ target: { value: "" } }); });
    expect(onAssignParticipant).not.toHaveBeenCalled();
    act(() => { renderer.root.findByProps({ children: "Confirmer l’affectation" }).props.onClick(); });
    expect(onAssignParticipant).toHaveBeenCalledWith("participant-1", null);
    renderer.unmount();
  });

  it("creates teams and places, renames a team and applies a private participant label", () => {
    const onCreateTeam = vi.fn();
    const onCreatePlace = vi.fn();
    const onRenameTeam = vi.fn();
    const onChangePrivateLabel = vi.fn();
    const issueIdentityCode = vi.fn();
    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<SpogomiManualTeamEditor {...props({ onCreateTeam, onCreatePlace, onRenameTeam, onChangePrivateLabel, issueIdentityCode, identityCodes: { "participant-1": "CODE-TEST" } })} />); });

    const teamName = renderer.root.findByProps({ "aria-label": "Nom public de l’équipe 1" });
    act(() => { teamName.props.onChange({ target: { value: "  Alpha renouvelée  " } }); });
    act(() => { teamName.props.onBlur(); });
    expect(onRenameTeam).toHaveBeenCalledWith("team-1", "  Alpha renouvelée  ");
    const privateLabel = renderer.root.findByProps({ children: "Modifier" });
    act(() => { privateLabel.props.onClick(); });
    act(() => { renderer.root.findByProps({ "aria-label": "Libellé privé de Ada" }).props.onChange({ target: { value: "Participant A" } }); });
    act(() => { renderer.root.findByProps({ children: "Appliquer" }).props.onClick(); });
    expect(onChangePrivateLabel).toHaveBeenCalledWith("participant-1", "Participant A");
    act(() => { renderer.root.findByProps({ children: "Code de liaison" }).props.onClick(); });
    expect(issueIdentityCode).toHaveBeenCalledWith("participant-1");
    expect(renderer.root.findByProps({ "aria-label": "Code de liaison privé" }).props.children).toBe("CODE-TEST");

    const inputs = renderer.root.findAllByType("input");
    act(() => { renderer.root.findByProps({ "aria-label": "Nom public de la nouvelle équipe" }).props.onChange({ target: { value: "  Beta  " } }); });
    const teamForm = renderer.root.findAllByType("form")[0]!;
    act(() => { teamForm.props.onSubmit({ preventDefault: vi.fn() }); });
    expect(onCreateTeam).toHaveBeenCalledWith("Beta");
    act(() => { renderer.root.findByProps({ "aria-label": "Ajouter un participant" }).props.onChange({ target: { value: "Participant libre" } }); });
    const placeForm = renderer.root.findAllByType("form")[1]!;
    act(() => { placeForm.props.onSubmit({ preventDefault: vi.fn() }); });
    expect(onCreatePlace).toHaveBeenCalledWith("Participant libre");
    expect(inputs.length).toBeGreaterThan(0);
    renderer.unmount();
  });

  it("filters teams, changes the leader and assigns selected free participants as a batch", () => {
    const onRenameTeam = vi.fn();
    const onAssignParticipants = vi.fn();
    const teamDraft = {
      ...draft,
      teams: [draft.teams[0]!, { id: "team-2", division_id: "division-1", team_number: 2, public_name: "Beta", composition_state: "draft" }],
      participants: [
        ...draft.participants,
        { id: "participant-free", division_id: "division-1", display_name: "Free", registration_status: "registered" as const, external_reference: null, group_preference: null, team_id: null, attendance_status: "unknown" as const, account_link_status: "unlinked" as const, composition_eligible: true },
      ],
    };
    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<SpogomiManualTeamEditor {...props({ draft: teamDraft, onRenameTeam, onAssignParticipants })} />); });

    act(() => { renderer.root.findByProps({ "aria-label": "Chef d’équipe Alpha" }).props.onChange({ target: { value: "participant-1" } }); });
    expect(onRenameTeam).toHaveBeenCalledWith("team-1", "Alpha", "participant-1");
    act(() => { renderer.root.findByProps({ "aria-label": "Rechercher une équipe" }).props.onChange({ target: { value: "absente" } }); });
    expect(renderer.root.findAll((node) => node.props.children === "Aucune équipe ne correspond à ce filtre.")).toHaveLength(1);
    act(() => { renderer.root.findByProps({ "aria-label": "Rechercher une équipe" }).props.onChange({ target: { value: "" } }); });
    const freeCheckbox = renderer.root.findAllByType("input").find((input) => input.props.type === "checkbox" && input.props.checked === false)!;
    act(() => { freeCheckbox.props.onChange({ target: { checked: true } }); });
    act(() => { renderer.root.findByProps({ "aria-label": "Affecter la sélection à une équipe" }).props.onChange({ target: { value: "team-1" } }); });
    act(() => { renderer.root.findByProps({ children: "Affecter (1)" }).props.onClick(); });
    expect(onAssignParticipants).toHaveBeenCalledWith(["participant-free"], "team-1");
    expect(renderer.root.findByProps({ children: "Affecter (0)" }).props.disabled).toBe(true);
    renderer.unmount();
  });

  it("supports selecting a roster member and discarding a private label edit", () => {
    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<SpogomiManualTeamEditor {...props()} />); });
    act(() => { renderer.root.findByProps({ children: "Modifier" }).props.onClick(); });
    act(() => { renderer.root.findByProps({ "aria-label": "Libellé privé de Ada" }).props.onChange({ target: { value: "Nom temporaire" } }); });
    act(() => { renderer.root.findByProps({ children: "Annuler" }).props.onClick(); });
    expect(renderer.root.findByProps({ children: "Modifier" })).toBeTruthy();
    const rosterSelection = renderer.root.findByProps({ "aria-label": "Sélectionner Ada pour une affectation groupée" });
    act(() => { rosterSelection.props.onChange({ target: { checked: true } }); });
    expect(renderer.root.findByProps({ "aria-label": "Sélectionner Ada pour une affectation groupée" }).props.checked).toBe(true);
    renderer.unmount();
  });
});
