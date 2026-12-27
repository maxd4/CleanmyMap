import * as React from "react";
import { act, create } from "react-test-renderer";
import { afterEach, describe, expect, it, vi } from "vitest";

const identityActions = vi.hoisted(() => ({
  loadState: vi.fn(async () => undefined),
  submit: vi.fn(async () => undefined),
  requestParticipation: vi.fn(async () => undefined),
  submitAssistance: vi.fn(async () => undefined),
  cancelAssistance: vi.fn(async () => undefined),
  updateEventState: vi.fn(),
}));

vi.mock("@clerk/nextjs", () => ({ useAuth: () => ({ isLoaded: true, isSignedIn: true, userId: "user-1" }) }));
vi.mock("./spogomi-identity-link-card-actions", () => ({ useSpogomiIdentityLinkActions: (input: unknown) => {
  identityActions.updateEventState("hook-input", input);
  return { ...identityActions, isLoadingState: false, identityState: null, recognition: null, team: null, assistanceRequest: null, message: null, error: null, isSubmitting: false, code: "", assistanceMode: false, assistanceContext: "" };
} }));
vi.mock("./spogomi-identity-link-card-view", () => ({ SpogomiIdentityLinkCardView: (props: Record<string, unknown>) => React.createElement("div", null,
  ...["onLoadState", "onSubmit", "onRequestParticipation", "onSubmitAssistance", "onCancelAssistance"].map((name) => React.createElement("button", { key: name, onClick: props[name] as () => void }, name)),
  React.createElement("button", { onClick: () => (props.onCodeChange as (value: string) => void)("CODE-1") }, "code"),
  React.createElement("button", { onClick: () => (props.onAssistanceModeChange as (value: boolean) => void)(true) }, "mode"),
  React.createElement("button", { onClick: () => (props.onAssistanceContextChange as (value: string) => void)("contexte") }, "context"),
) }));

vi.mock("lucide-react", () => ({ ShieldCheck: () => null, Play: () => null, Square: () => null, CheckCircle2: () => null }));
vi.mock("@/components/ui/cmm-card", () => ({
  CmmCard: ({ children, ...props }: React.PropsWithChildren<Record<string, unknown>>) => React.createElement("article", props, children),
}));
vi.mock("@/components/ui/cmm-button", () => ({
  CmmButton: ({ children, href, ...props }: React.PropsWithChildren<Record<string, unknown>>) => href
    ? React.createElement("a", { ...props, href }, children)
    : React.createElement("button", props, children),
}));
vi.mock("@/components/ui/cmm-field", () => ({
  CmmField: ({ children, label }: React.PropsWithChildren<{ label: string }>) => React.createElement("label", null, label, children),
  CmmInput: (props: Record<string, unknown>) => React.createElement("input", props),
  CmmTextarea: (props: Record<string, unknown>) => React.createElement("textarea", props),
}));
vi.mock("@/components/ui/page-header", () => ({ PageHeader: ({ title }: { title: string }) => React.createElement("h1", null, title) }));

import { SpogomiReviewerManagement } from "./spogomi-reviewer-management";
import { SpogomiSyntheticDemoNotice } from "./spogomi-synthetic-demo-notice";
import { SpogomiTeamAccessLinks } from "./spogomi-team-access-links";
import { SpogomiTeamRefereeSlot } from "./spogomi-team-referee-slot";
import { draftFromProps, moveTiebreaker, orderedTiebreakers, SpogomiDivisionRegulationSettings } from "./spogomi-division-regulation-settings";
import { SpogomiEventLifecycleControls } from "./spogomi-event-lifecycle-controls";
import { SpogomiTeamResultForm } from "./spogomi-team-result-form";
import { SpogomiAttendancePanel } from "./spogomi-attendance-panel";
import { buildSpogomiCompositionRevision, SpogomiTeamNameInput } from "./spogomi-preparation-workspace";
import { SpogomiIdentityLinkCard } from "./spogomi-identity-link-card";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, self: globalThis });

const response = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const flush = async () => { await act(async () => { await Promise.resolve(); await Promise.resolve(); }); };

afterEach(() => vi.unstubAllGlobals());

describe("SPOGOMI adjacent component states", () => {
  it("delegates identity actions and field changes to the event-scoped state hook", async () => {
    vi.clearAllMocks();
    for (const action of [identityActions.loadState, identityActions.submit, identityActions.requestParticipation, identityActions.submitAssistance, identityActions.cancelAssistance]) {
      action.mockRejectedValueOnce(new Error("échec réseau simulé"));
    }
    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<SpogomiIdentityLinkCard eventId="event-1" signInHref="/connexion" />); });
    const buttons = renderer.root.findAllByType("button");
    for (const button of buttons) await act(async () => { button.props.onClick(); await Promise.resolve(); await Promise.resolve(); });
    expect(identityActions.updateEventState).toHaveBeenNthCalledWith(1, "hook-input", expect.objectContaining({ eventId: "event-1", isLoaded: true, isSignedIn: true, userId: "user-1" }));
    expect(identityActions.loadState).toHaveBeenCalledOnce();
    expect(identityActions.submit).toHaveBeenCalledOnce();
    expect(identityActions.requestParticipation).toHaveBeenCalledOnce();
    expect(identityActions.submitAssistance).toHaveBeenCalledOnce();
    expect(identityActions.cancelAssistance).toHaveBeenCalledOnce();
    expect(identityActions.updateEventState).toHaveBeenCalledWith("event-1", { code: "CODE-1" });
    expect(identityActions.updateEventState).toHaveBeenCalledWith("event-1", { assistanceMode: true });
    expect(identityActions.updateEventState).toHaveBeenCalledWith("event-1", { assistanceContext: "contexte" });
    renderer.unmount();
  });

  it("shows the synthetic notice with and without supporting detail", () => {
    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<SpogomiSyntheticDemoNotice />); });
    expect(renderer.root.findByProps({ role: "note" }).props["data-testid"]).toBe("spogomi-synthetic-demo-notice");
    expect(JSON.stringify(renderer.toJSON())).not.toContain("Détail de démonstration");
    act(() => { renderer.update(<SpogomiSyntheticDemoNotice>Détail de démonstration.</SpogomiSyntheticDemoNotice>); });
    expect(JSON.stringify(renderer.toJSON())).toContain("Détail de démonstration.");
    renderer.unmount();
  });

  it("keeps team-name editing controlled and defaults a missing composition revision to zero", () => {
    const onChange = vi.fn();
    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<SpogomiTeamNameInput value="Alpha" label="Nom public" disabled={false} onChange={onChange} />); });
    const input = renderer.root.findByType("input");
    expect(input.props["aria-label"]).toBe("Nom public");
    expect(input.props.maxLength).toBe(60);
    act(() => { input.props.onChange({ target: { value: "Alpha 2" } }); });
    expect(onChange).toHaveBeenCalledWith("Alpha 2");
    expect(buildSpogomiCompositionRevision({ event: { composition_revision: null } } as never)).toEqual({ expectedRevision: 0 });
    renderer.unmount();
  });

  it("assigns only a candidate from the active division and suppresses empty choices", () => {
    const onAssign = vi.fn();
    let renderer!: ReturnType<typeof create>;
    act(() => {
      renderer = create(<SpogomiTeamRefereeSlot
        teamId="team-1" teamName="Alpha" divisionId="division-1" divisionType="world_cup"
        status="to_assign" showIdentity editable onAssign={onAssign}
        candidates={[
          { clerkId: "ref-1", displayName: "Référent A", divisionId: "division-1", assignedTeamId: null, assignedTeamName: null },
          { clerkId: "ref-2", displayName: "Référent B", divisionId: "division-2", assignedTeamId: null, assignedTeamName: null },
        ]}
      />);
    });
    const select = renderer.root.findByType("select");
    expect(select.findAllByType("option").map((option) => option.props.value)).toEqual(["", "ref-1"]);
    act(() => { select.props.onChange({ target: { value: "" } }); });
    act(() => { select.props.onChange({ target: { value: "ref-1" } }); });
    expect(onAssign).toHaveBeenCalledTimes(1);
    expect(onAssign).toHaveBeenCalledWith("ref-1");
    renderer.unmount();
  });

  it("keeps reviewer actions disabled until an identifier is entered and reports API failures", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(response({ error: "Accès refusé" }, 403)).mockResolvedValueOnce(response({}, 200)).mockResolvedValueOnce(new Response("not-json", { status: 500 }));
    vi.stubGlobal("fetch", fetchMock);
    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<SpogomiReviewerManagement eventId="event-1" />); });
    const buttons = renderer.root.findAllByType("button");
    expect(buttons.every((button) => button.props.disabled)).toBe(true);
    act(() => { renderer.root.findByType("input").props.onChange({ target: { value: "user-ref-01" } }); });
    await act(async () => { renderer.root.findAllByType("button")[0]?.props.onClick(); await Promise.resolve(); });
    await flush();
    expect(fetchMock).toHaveBeenCalledWith("/api/spogomi/events/event-1/reviewers", expect.objectContaining({ method: "POST" }));
    expect(renderer.root.findByProps({ role: "alert" }).props.children).toBe("Accès refusé");
    act(() => { renderer.root.findByType("select").props.onChange({ target: { value: "observer" } }); });
    await act(async () => { renderer.root.findAllByType("button")[1]?.props.onClick(); await Promise.resolve(); });
    await flush();
    expect(fetchMock).toHaveBeenLastCalledWith("/api/spogomi/events/event-1/reviewers", expect.objectContaining({ method: "DELETE", body: JSON.stringify({ clerkId: "user-ref-01", role: "observer" }) }));
    expect(renderer.root.findByProps({ role: "status" }).props.children).toBe("Accès révoqué pour cet événement.");
    await act(async () => { renderer.root.findAllByType("button")[0]?.props.onClick(); await Promise.resolve(); });
    await flush();
    expect(renderer.root.findByProps({ role: "alert" }).props.children).toBe("La modification de l’arbitre a échoué.");
    renderer.unmount();
  });

  it("rejects malformed team links and preserves the generated link after revoke failure", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(response({ accessUrl: "https://example.test/team" }))
      .mockResolvedValueOnce(response({ accessUrl: "https://example.test/team", expiresAt: "2027-01-01T10:00:00Z" }))
      .mockResolvedValueOnce(response({ error: "Révocation refusée" }, 409))
      .mockResolvedValueOnce(response({}, 200));
    vi.stubGlobal("fetch", fetchMock);
    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<SpogomiTeamAccessLinks eventId="event-1" teams={[{ id: "team-1", team_number: 1, public_name: "Alpha" }]} />); });
    const generate = () => renderer.root.findAllByType("button").find((button) => ["Générer", "Regénérer"].includes(String(button.props.children)))!;
    await act(async () => { generate().props.onClick(); await Promise.resolve(); });
    await flush();
    expect(renderer.root.findByProps({ role: "alert" }).props.children).toBe("Le lien renvoyé par le serveur est invalide.");
    await act(async () => { generate().props.onClick(); await Promise.resolve(); });
    await flush();
    expect(renderer.root.findByType("textarea").props.value).toBe("https://example.test/team");
    await act(async () => { renderer.root.findAllByType("button").find((button) => button.props.children === "Révoquer")?.props.onClick(); await Promise.resolve(); });
    await flush();
    expect(renderer.root.findByProps({ role: "alert" }).props.children).toBe("Révocation refusée");
    expect(renderer.root.findByType("textarea").props.value).toBe("https://example.test/team");
    await act(async () => { renderer.root.findAllByType("button").find((button) => button.props.children === "Révoquer")?.props.onClick(); await Promise.resolve(); });
    await flush();
    expect(renderer.root.findAllByType("textarea")).toHaveLength(0);
    renderer.unmount();
  });

  it("handles non-JSON link responses on issue and revoke", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response("not-json", { status: 200 }))
      .mockResolvedValueOnce(response({ accessUrl: "https://example.test/team", expiresAt: "2027-01-01T10:00:00Z" }))
      .mockResolvedValueOnce(new Response("not-json", { status: 503 }));
    vi.stubGlobal("fetch", fetchMock);
    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<SpogomiTeamAccessLinks eventId="event-2" teams={[{ id: "team-2", team_number: 2, public_name: "Bêta" }]} />); });
    const button = (label: string) => renderer.root.findAllByType("button").find((item) => item.props.children === label)!;
    await act(async () => { button("Générer").props.onClick(); await Promise.resolve(); });
    await flush();
    expect(renderer.root.findByProps({ role: "alert" }).props.children).toBe("Le lien renvoyé par le serveur est invalide.");
    await act(async () => { button("Générer").props.onClick(); await Promise.resolve(); });
    await flush();
    await act(async () => { button("Révoquer").props.onClick(); await Promise.resolve(); });
    await flush();
    expect(renderer.root.findByProps({ role: "alert" }).props.children).toBe("Le lien n’a pas pu être révoqué.");
    expect(renderer.root.findByType("textarea").props.value).toBe("https://example.test/team");
    renderer.unmount();
  });

  it("keeps regulation defaults explicit and edits a World Cup draft without fixing its score rules", async () => {
    expect(orderedTiebreakers(["counted_objects", "sporting_score"])).toEqual(["counted_objects", "sporting_score", "mass_grams"]);
    expect(moveTiebreaker(["sporting_score", "mass_grams"], "sporting_score", "up")).toEqual(["sporting_score", "mass_grams"]);
    expect(moveTiebreaker(["sporting_score", "mass_grams"], "mass_grams", "up")).toEqual(["mass_grams", "sporting_score"]);
    expect(draftFromProps({ activeDivision: null, categories: [], mappings: [], expectedRevision: 8 }).regulationStatus).toBe("incomplete");

    const onSave = vi.fn().mockResolvedValue(null);
    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<SpogomiDivisionRegulationSettings activeDivision={{ id: "division-1", division_type: "world_cup" } as never} categories={[]} mappings={[]} expectedRevision={8} busy={false} onSave={onSave} />); });
    expect(JSON.stringify(renderer.toJSON())).toContain("Capacité de la division World Cup");
    expect(JSON.stringify(renderer.toJSON())).toContain("trois membres");
    act(() => { renderer.root.findAllByType("button").find((button) => button.props.children === "Ajouter une catégorie")?.props.onClick(); });
    const inputs = renderer.root.findAllByType("input");
    expect(inputs.length).toBeGreaterThan(8);
    act(() => { inputs[4]?.props.onChange({ target: { value: "plastique" } }); });
    act(() => { inputs[5]?.props.onChange({ target: { value: "Plastique" } }); });
    act(() => { renderer.root.findAllByType("button").find((button) => button.props.children === "Retirer")?.props.onClick(); });
    await act(async () => { renderer.root.findAllByType("button").find((button) => String(button.props.children).startsWith("Enregistrer comme"))?.props.onClick(); await Promise.resolve(); });
    expect(onSave).toHaveBeenCalledTimes(1);
    renderer.unmount();
  });

  it("renames a regulation category, carries its mapping, and saves the measured draft revision", async () => {
    const onSave = vi.fn().mockResolvedValue(null);
    const categories = [{ id: "category-1", division_id: "division-1", code: "plastic", label: "Plastique", measurement_kind: "mass", unit: "g", coefficient: null, coefficient_status: "unknown", environmental_category_slug: null, display_order: 0, is_complete: false }];
    const mappings = [{ id: "mapping-1", division_id: "division-1", category_rule_id: "category-1", category_code: "plastic", environmental_category_slug: null, source_field: null, source_unit: "g", target_unit: null, unit_factor_to_target: null, counts_toward_total: true, is_megots: false, mapping_status: "unmapped", exclusion_reason: "À configurer" }];
    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<SpogomiDivisionRegulationSettings activeDivision={{
      id: "division-1", division_type: "casual", regulation_version: "rules-v1", regulation_status: "incomplete",
      regulation_source_reference: null, regulation_config: { rounding: { decimals: 0, mode: "half_up" }, penalties: [], eligibility: { minimumPresentParticipants: 1, requiresAllCategories: true }, tiebreakers: ["sporting_score"] },
      team_size_config: { casual: { minMembers: 2, maxMembers: 5 } },
    } as never} categories={categories as never} mappings={mappings as never} expectedRevision={9} busy={false} onSave={onSave} />); });
    const control = (label: string, type: "input" | "select" = "input") => renderer.root.findAllByType("label").find((node) => {
      const children = Array.isArray(node.props.children) ? node.props.children : [node.props.children];
      return children.some((child) => typeof child === "string" && child.includes(label));
    })?.findByType(type);
    act(() => { control("Version du règlement")?.props.onChange({ target: { value: "rules-v2" } }); });
    act(() => { control("Source / référence")?.props.onChange({ target: { value: "https://example.test/rules" } }); });
    act(() => { control("Mode d’arrondi", "select")?.props.onChange({ target: { value: "down" } }); });
    act(() => { control("Minimum de membres")?.props.onChange({ target: { value: "3" } }); });
    act(() => { control("Maximum de membres")?.props.onChange({ target: { value: "6" } }); });
    act(() => { control("Participants présents minimum")?.props.onChange({ target: { value: "2" } }); });
    act(() => { control("Code")?.props.onChange({ target: { value: "plastique-pese" } }); });
    act(() => { control("Libellé")?.props.onChange({ target: { value: "Plastiques pesés" } }); });
    act(() => { control("Unité")?.props.onChange({ target: { value: "g" } }); });
    act(() => { control("Coefficient")?.props.onChange({ target: { value: "0.5" } }); });
    act(() => { control("Catégorie environnementale")?.props.onChange({ target: { value: "plastics" } }); });
    act(() => { control("Mesure", "select")?.props.onChange({ target: { value: "mass" } }); });
    act(() => { control("Statut coefficient", "select")?.props.onChange({ target: { value: "confirmed" } }); });
    act(() => { control("Correspondance", "select")?.props.onChange({ target: { value: "mapped" } }); });
    act(() => { control("Champ source", "select")?.props.onChange({ target: { value: "mass_grams" } }); });
    act(() => { control("Unité cible", "select")?.props.onChange({ target: { value: "grams" } }); });
    act(() => { control("Facteur")?.props.onChange({ target: { value: "1" } }); });
    act(() => { control("Justification si exclue")?.props.onChange({ target: { value: "Source vérifiée" } }); });
    act(() => { renderer.root.findAllByType("button").find((button) => button.props.children === "Descendre")?.props.onClick(); });
    await act(async () => { renderer.root.findAllByType("button").find((button) => String(button.props.children).startsWith("Enregistrer comme"))?.props.onClick(); await Promise.resolve(); });
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ expectedRevision: 9, regulationVersion: "rules-v2", regulationStatus: "incomplete", categories: [expect.objectContaining({ code: "plastique-pese", label: "Plastiques pesés" })], environmentMappings: [expect.objectContaining({ categoryCode: "plastique-pese", mappingStatus: "mapped", sourceField: "mass_grams" })] }));
    renderer.unmount();
  });

  it("shows only authorized lifecycle controls and reports a refused start transition", async () => {
    const summary = { blockers: ["division-1:missing_measurement"] } as never;
    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<SpogomiEventLifecycleControls eventId="event-1" eventState="composition_locked" expectedRevision={4} canManage={false} summary={summary} hasSnapshot={false} onCompleted={vi.fn()} />); });
    expect(renderer.toJSON()).toBeNull();
    renderer.unmount();

    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response({ error: "Révision périmée" }, 409)));
    act(() => { renderer = create(<SpogomiEventLifecycleControls eventId="event-1" eventState="composition_locked" expectedRevision={4} canManage summary={summary} hasSnapshot={false} onCompleted={vi.fn()} />); });
    act(() => { renderer.root.findAllByType("button")[0]?.props.onClick(); });
    expect(renderer.root.findByProps({ role: "dialog" }).props["aria-label"]).toBe("Confirmation de démarrage");
    await act(async () => { renderer.root.findAllByType("button").find((button) => button.props.children === "Confirmer")?.props.onClick(); await Promise.resolve(); });
    await flush();
    expect(renderer.root.findByProps({ role: "alert" }).props.children).toBe("Révision périmée");
    act(() => { renderer.root.findAllByType("button").find((button) => button.props.children === "Annuler")?.props.onClick(); });
    expect(renderer.root.findAllByProps({ role: "dialog" })).toHaveLength(0);
    renderer.unmount();
  });

  it("retains correction measurements and reports a rejected team result submission", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(response({ submission: { id: "submission-2" } })).mockResolvedValueOnce(response({ error: "La révision a changé." }, 409));
    vi.stubGlobal("fetch", fetchMock);
    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<SpogomiTeamResultForm form={{
      event: { name: "Édition", mode: "world_cup", state: "judging", regulation_version: "rules-v1", regulation_status: "complete", regulation_source_reference: null },
      team: { id: "team-1", teamNumber: 1, publicName: "Alpha" },
      categories: [{ id: "category-1", code: "plastic", label: "Plastique", measurementKind: "mass", unit: "g", isComplete: true }],
      latestSubmission: { id: "submission-1", version: 2, status: "certified", correctionReason: "Correction contrôlée", items: [{ category_rule_id: "category-1", quantity: 0, mass_grams: 0, object_count: null, measurement_method: "Balance", provenance: "Poste A", arbitration_comment: null }] },
      presentParticipants: 3,
      officialScoreAvailable: false,
    } as never} />); });
    expect(JSON.stringify(renderer.toJSON())).toContain("Soumettre la correction");
    expect(JSON.stringify(renderer.toJSON())).toContain("aucun classement sportif officiel ne sera calculé");
    const inputs = renderer.root.findAllByType("input");
    ["2", "0", "3", "Comptage manuel", "Balance A"].forEach((value, index) => {
      act(() => { inputs[index]?.props.onChange({ target: { value } }); });
    });
    const textareas = renderer.root.findAllByType("textarea");
    act(() => { textareas[0]?.props.onChange({ target: { value: "Réserve de mesure" } }); textareas[1]?.props.onChange({ target: { value: "Motif complété" } }); });
    await act(async () => { renderer.root.findAllByType("button").find((button) => button.props.children === "Enregistrer le brouillon")?.props.onClick(); await Promise.resolve(); });
    await flush();
    const draftPayload = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
    expect(draftPayload).toMatchObject({ status: "draft", submissionId: null, correctionReason: "Motif complété", items: [{ quantity: 2, massGrams: 0, objectCount: 3, measurementMethod: "Comptage manuel", provenance: "Balance A", arbitrationComment: "Réserve de mesure" }] });
    await act(async () => { renderer.root.findAllByType("button").find((button) => button.props.children === "Soumettre la correction")?.props.onClick(); await Promise.resolve(); });
    await flush();
    expect(renderer.root.findByProps({ role: "alert" }).props.children).toBe("La révision a changé.");
    expect(renderer.root.findAllByProps({ role: "status" })).toHaveLength(0);
    renderer.unmount();
  });

  it("keeps attendance search and paging scoped to the selected event and division", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(response({ participants: [], total: 26 }))
      .mockResolvedValueOnce(response({ participants: [], total: 26 }))
      .mockResolvedValueOnce(response({ participants: [], total: 0 }));
    vi.stubGlobal("fetch", fetchMock);
    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<SpogomiAttendancePanel eventId="event-1" divisionId="division-1" />); });
    await flush();
    const next = renderer.root.findAllByType("button").find((button) => button.props.children === "Page suivante");
    expect(next?.props.disabled).toBe(false);
    act(() => { next?.props.onClick(); });
    await flush();
    expect(String(fetchMock.mock.calls[1]?.[0])).toContain("page=1&pageSize=25&divisionId=division-1");
    const search = renderer.root.findAllByType("input")[0]!;
    act(() => { search.props.onChange({ target: { value: "  Alpha  " } }); });
    await flush();
    expect(String(fetchMock.mock.calls[2]?.[0])).toContain("page=0&pageSize=25&divisionId=division-1&q=Alpha");
    expect(renderer.root.findAllByType("button").find((button) => button.props.children === "Page précédente")?.props.disabled).toBe(true);
    renderer.unmount();
  });
});
