import * as React from "react";
import { act, create, type ReactTestInstance } from "react-test-renderer";
import { beforeEach, describe, expect, it, vi } from "vitest";

const fetchMock = vi.hoisted(() => vi.fn());
vi.mock("next/dynamic", () => ({ default: () => function DynamicComponent() { return React.createElement("div", { "data-dynamic": true }); } }));
vi.mock("@/components/ui/cmm-button", () => ({ CmmButton: ({ children, ...props }: React.PropsWithChildren<Record<string, unknown>>) => React.createElement("button", props, children) }));
vi.mock("@/components/ui/cmm-card", () => ({ CmmCard: ({ children, ...props }: React.PropsWithChildren<Record<string, unknown>>) => React.createElement("div", props, children) }));
vi.mock("@/components/ui/page-header", () => ({ PageHeader: ({ title, subtitle }: { title: string; subtitle: string }) => React.createElement("header", null, title, subtitle) }));
vi.mock("@/lib/spogomi/preparation", () => ({ validateProposedTeamFormation: () => ({ valid: true, errors: [] }) }));
vi.mock("@/lib/spogomi/types", () => ({ spogomiDivisionTypesForMode: () => ["casual", "world_cup"], spogomiModeLabel: (mode: string) => mode }));
vi.mock("./spogomi-team-access-links", () => ({ SpogomiTeamAccessLinks: () => React.createElement("div", { "data-child": "team-links" }) }));
vi.mock("./spogomi-result-review-panel", () => ({ SpogomiResultReviewPanel: () => React.createElement("div", { "data-child": "review" }) }));
vi.mock("./spogomi-reviewer-management", () => ({ SpogomiReviewerManagement: () => React.createElement("div", { "data-child": "reviewers" }) }));
vi.mock("./spogomi-consolidation-panel", () => ({ SpogomiConsolidationPanel: () => React.createElement("div", { "data-child": "consolidation" }) }));
vi.mock("./spogomi-volunteer-attestation-panel", () => ({ SpogomiVolunteerAttestationPanel: () => React.createElement("div", { "data-child": "attestation" }) }));
vi.mock("./spogomi-identity-assistance-panel", () => ({ SpogomiIdentityAssistancePanel: () => React.createElement("div", { "data-child": "assistance" }) }));
vi.mock("./spogomi-team-join-requests-panel", () => ({ SpogomiTeamJoinRequestsPanel: () => React.createElement("div", { "data-child": "join-requests" }) }));
vi.mock("./spogomi-admission-requests-panel", () => ({ SpogomiAdmissionRequestsPanel: () => React.createElement("div", { "data-child": "admission-requests" }) }));
vi.mock("./spogomi-attendance-panel", () => ({ SpogomiAttendancePanel: () => React.createElement("div", { "data-child": "attendance" }) }));
vi.mock("./spogomi-day-readiness-checklist", () => ({ SpogomiDayReadinessChecklist: () => React.createElement("div", { "data-child": "readiness" }) }));
vi.stubGlobal("fetch", fetchMock);
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, self: globalThis });

type ButtonProps = { children?: unknown; disabled?: boolean; onClick?: () => void | Promise<void> };
type FileInputProps = { type?: string; accept?: string; onChange?: (event: React.ChangeEvent<HTMLInputElement>) => void };
type TabProps = { children?: React.ReactNode; onClick?: () => void };
type FetchCall = [RequestInfo | URL, RequestInit | undefined];

function propsOf<Props>(node: ReactTestInstance): Props {
  return node.props as unknown as Props;
}

function fetchCalls(): FetchCall[] {
  return fetchMock.mock.calls as unknown as FetchCall[];
}

function jsonBody(call: FetchCall | undefined): Record<string, unknown> {
  return JSON.parse(String(call?.[1]?.body ?? "")) as Record<string, unknown>;
}

import { SpogomiPreparationWorkspace } from "./spogomi-preparation-workspace";

const body = {
  event: { id: "event-1", event_slug: "paris-2026", public_visibility: "private", public_results_visibility: "hidden", name: "SPOGOMI Cachan, démonstration CleanMyMap — DEMONSTRATION / NON OFFICIEL", location_label: "Paris", mode: "mixed", state: "draft", starts_at: "2026-06-01", ends_at: null, composition_revision: 2, team_size_config: { casual: { minMembers: 2, maxMembers: 3 } } },
  divisions: [{ id: "division-casual", event_id: "event-1", division_type: "casual", division_key: "casual", regulation_status: "incomplete", regulation_version: "rules-casual", regulation_source_reference: "fixture" }, { id: "division-world", event_id: "event-1", division_type: "world_cup", division_key: "world_cup", regulation_status: "incomplete", regulation_version: "rules-world" }],
  participants: [{ id: "participant-1", division_id: "division-casual", display_name: null, registration_status: "registered", external_reference: "P-1", group_preference: null, team_id: null, attendance_status: "unknown", account_link_status: "unlinked", composition_eligible: false }],
  teams: [{ id: "team-1", division_id: "division-casual", team_number: 1, public_name: "Alpha", composition_state: "draft" }],
  route: null, categoryRules: [], eventAccess: [],
};

describe("SPOGOMI preparation workspace", () => {
  beforeEach(() => { vi.clearAllMocks(); fetchMock.mockImplementation(() => Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } }))); });

  it("loads mixed divisions, keeps cancelled identities blocked and renders section-scoped children", async () => {
    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<SpogomiPreparationWorkspace eventId="event-1" section="teams" showAdminTeamJoinRequests />); });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); await Promise.resolve(); });
    expect(renderer.root.findAll((node) => node.props.role === "tab")).toHaveLength(2);
    expect(JSON.stringify(renderer.toJSON())).toContain("Démonstration fictive, données synthétiques, règlement non officiel");
    expect(JSON.stringify(renderer.toJSON())).toContain("Certaines places ne sont pas éligibles. Résolution organisateur requise.");
    expect(renderer.root.findAll((node) => node.props["data-child"] === "team-links")).toHaveLength(1);
    expect(renderer.root.findAll((node) => node.props["data-child"] === "join-requests")).toHaveLength(1);
    expect(renderer.root.findAll((node) => node.props["data-child"] === "admission-requests")).toHaveLength(1);
    renderer.unmount();
  });

  it("distinguishes persisted policy from certification and verified preparation state", async () => {
    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<SpogomiPreparationWorkspace eventId="event-1" section="settings" showHeader={false} />); });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); await Promise.resolve(); });
    const rendered = JSON.stringify(renderer.toJSON());
    expect(rendered).toContain("politique : résultats masqués — certification non établie");
    expect(rendered).toContain("configuration : édition privée — aucun blocage métier déduit");
    expect(rendered).toContain("composition partielle — préparation non établie");
    expect(rendered).not.toContain("bloquée — édition privée");
    expect(rendered).not.toContain("Préparation</dt><dd>préparée");
    renderer.unmount();
  });

  it("does not turn the certified-only visibility policy into a certification claim", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(new Response(JSON.stringify({
      ...body,
      event: { ...body.event, public_results_visibility: "certified" },
    }), { status: 200 })));
    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<SpogomiPreparationWorkspace eventId="event-1" section="settings" showHeader={false} />); });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); await Promise.resolve(); });
    const rendered = JSON.stringify(renderer.toJSON());
    expect(rendered).toContain("politique : certifiés uniquement — aucune certification constatée ici");
    expect(rendered).not.toContain("<dd>certifiés</dd>");
    renderer.unmount();
  });

  it("keeps demo counters scoped to the selected division", async () => {
    const worldBody = {
      ...body,
      participants: [
        { ...body.participants[0], id: "world-place-1", division_id: "division-world", team_id: "world-team-1", composition_eligible: true },
        { ...body.participants[0], id: "world-place-2", division_id: "division-world", team_id: "world-team-1", composition_eligible: true },
      ],
      teams: [{ ...body.teams[0], id: "world-team-1", division_id: "division-world", composition_state: "locked", public_name: "World 1" }],
      categoryRules: [{ id: "world-rule", event_id: "event-1", division_id: "division-world", regulation_version: "rules-world", code: "glass", label: "Verre", measurement_kind: "mass", unit: "g", coefficient: 120, coefficient_status: "confirmed", environmental_category_slug: null, display_order: 1, is_complete: true }],
    };
    fetchMock.mockImplementation((input: RequestInfo | URL) => String(input).includes("divisionId=division-world")
      ? Promise.resolve(new Response(JSON.stringify(worldBody), { status: 200 }))
      : Promise.resolve(new Response(JSON.stringify(body), { status: 200 })));
    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<SpogomiPreparationWorkspace eventId="event-1" section="settings" showHeader={false} />); });
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    const worldTab = renderer.root.findAll((node) => node.props.role === "tab").find((node) => node.props.children === "World Cup");
    act(() => { propsOf<TabProps>(worldTab!).onClick?.(); });
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    const rendered = JSON.stringify(renderer.toJSON());
    expect(rendered).toContain("1 équipe(s), 2 place(s)");
    expect(rendered).not.toContain("1 équipe(s), 1 place(s)");
    renderer.unmount();
  });

  it("exposes manual team/place controls and keeps the World Cup warning non-blocking", async () => {
    const worldBody = {
      ...body,
      participants: [
        { ...body.participants[0], id: "world-place-1", division_id: "division-world", display_name: "Place 1", team_id: "world-team-1", composition_eligible: true },
        { ...body.participants[0], id: "world-place-2", division_id: "division-world", display_name: "Place 2", team_id: "world-team-1", composition_eligible: true },
      ],
      teams: [{ ...body.teams[0], id: "world-team-1", division_id: "division-world", public_name: "World 1" }],
    };
    fetchMock.mockImplementation((input: RequestInfo | URL) => String(input).includes("divisionId=division-world")
      ? Promise.resolve(new Response(JSON.stringify(worldBody), { status: 200 }))
      : Promise.resolve(new Response(JSON.stringify(body), { status: 200 })));
    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<SpogomiPreparationWorkspace eventId="event-1" section="teams" showHeader={false} />); });
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect(JSON.stringify(renderer.toJSON())).toContain("Nouvelle équipe");
    expect(JSON.stringify(renderer.toJSON())).toContain("Ajout manuel");
    const worldTab = renderer.root.findAll((node) => node.props.role === "tab").find((node) => node.props.children === "World Cup");
    act(() => { propsOf<TabProps>(worldTab!).onClick?.(); });
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect(JSON.stringify(renderer.toJSON())).toContain("Place disponible · ");
    expect(JSON.stringify(renderer.toJSON())).toContain("Identités ");
    expect(JSON.stringify(renderer.toJSON())).toContain("Les affectations restent locales jusqu’à Enregistrer");
    renderer.unmount();
  });

  it("keeps a newly created team local until its composition revision is saved", async () => {
    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<SpogomiPreparationWorkspace eventId="event-1" section="teams" showHeader={false} />); });
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    const teamName = renderer.root.findByProps({ "aria-label": "Nom public de la nouvelle équipe" });
    act(() => { teamName.props.onChange({ target: { value: "Équipe locale" } }); });
    await act(async () => { renderer.root.findAllByType("form")[0]?.props.onSubmit({ preventDefault: vi.fn() }); });
    const placeInput = renderer.root.findByProps({ "aria-label": "Ajouter un participant" });
    act(() => { placeInput.props.onChange({ target: { value: "Place synthétique" } }); });
    await act(async () => { renderer.root.findAllByType("form")[1]?.props.onSubmit({ preventDefault: vi.fn() }); });
    expect(fetchCalls().filter(([input, init]) => String(input).includes("/teams/draft") && init?.method === "POST")).toHaveLength(0);
    await act(async () => { await renderer.root.findAllByType("button").find((button) => button.props.children === "Enregistrer les modifications")?.props.onClick?.(); await Promise.resolve(); await Promise.resolve(); });
    const saved = fetchCalls().find(([input, init]) => String(input).includes("/teams/draft") && init?.method === "POST");
    expect(saved).toBeTruthy();
    expect(jsonBody(saved)).toEqual(expect.objectContaining({ teams: expect.arrayContaining([expect.objectContaining({ publicName: "Alpha" }), expect.objectContaining({ clientKey: "local-team-1", publicName: "Équipe locale" })]), participants: expect.arrayContaining([expect.objectContaining({ clientKey: "local-place-2", privateLabel: "Place synthétique" })]) }));
    renderer.unmount();
  });

  it("keeps twenty local edits free of intermediate mutations and sends one division-scoped save", async () => {
    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<SpogomiPreparationWorkspace eventId="event-1" section="teams" showHeader={false} />); });
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    const callsBeforeEdits = fetchCalls().length;
    for (let index = 0; index < 20; index += 1) {
      const input = renderer.root.findAllByType("input").find((candidate) => String(candidate.props["aria-label"]).startsWith("Nom public de l’équipe"));
      act(() => { input?.props.onChange?.({ target: { value: `Alpha ${index + 1}` } }); });
      act(() => { input?.props.onBlur?.(); });
    }
    expect(fetchCalls().length).toBe(callsBeforeEdits);
    const save = renderer.root.findAllByType("button").find((button) => button.props.children === "Enregistrer les modifications");
    expect(save?.props.disabled).toBe(false);
    await act(async () => { await save?.props.onClick?.(); await Promise.resolve(); await Promise.resolve(); });
    const draftCalls = fetchCalls().filter(([input, init]) => String(input).includes("/teams/draft") && init?.method === "POST");
    expect(draftCalls).toHaveLength(1);
    expect(jsonBody(draftCalls[0])).toEqual(expect.objectContaining({ divisionId: "division-casual", expectedRevision: 2 }));
    expect(fetchCalls().filter(([input]) => String(input).includes("/teams/move") || String(input).includes("/participants/participant-1"))).toHaveLength(0);
    renderer.unmount();
  });

  it("keeps a dirty division local until cancel and preserves it on a revision conflict", async () => {
    let renderer!: ReturnType<typeof create>;
    fetchMock.mockImplementation((input: RequestInfo | URL) => String(input).includes("/teams/draft")
      ? Promise.resolve(new Response(JSON.stringify({ error: "La donnée a changé entre-temps." }), { status: 409 }))
      : Promise.resolve(new Response(JSON.stringify(body), { status: 200 })));
    act(() => { renderer = create(<SpogomiPreparationWorkspace eventId="event-1" section="teams" showHeader={false} />); });
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    const input = renderer.root.findAllByType("input").find((candidate) => String(candidate.props["aria-label"]).startsWith("Nom public de l’équipe"));
    act(() => { input?.props.onChange?.({ target: { value: "Brouillon local" } }); });
    act(() => { input?.props.onBlur?.(); });
    const worldTab = renderer.root.findAll((node) => node.props.role === "tab").find((node) => node.props.children === "World Cup");
    act(() => { worldTab?.props.onClick?.(); });
    expect(JSON.stringify(renderer.toJSON())).toContain("Enregistrez ou annulez les modifications");
    const cancel = renderer.root.findAllByType("button").find((button) => button.props.children === "Annuler les modifications");
    act(() => { cancel?.props.onClick?.(); });
    expect(JSON.stringify(renderer.toJSON())).not.toContain("Brouillon local");
    const casualTab = renderer.root.findAll((node) => node.props.role === "tab").find((node) => node.props.children === "Casual");
    act(() => { casualTab?.props.onClick?.(); });
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    const inputAgain = renderer.root.findAllByType("input").find((candidate) => String(candidate.props["aria-label"]).startsWith("Nom public de l’équipe"));
    act(() => { inputAgain?.props.onChange?.({ target: { value: "Conflit conservé" } }); });
    act(() => { inputAgain?.props.onBlur?.(); });
    await act(async () => { await renderer.root.findAllByType("button").find((button) => button.props.children === "Enregistrer les modifications")?.props.onClick?.(); await Promise.resolve(); });
    expect(JSON.stringify(renderer.toJSON())).toContain("Conflit : le brouillon est conservé");
    expect(JSON.stringify(renderer.toJSON())).toContain("Conflit conservé");
    renderer.unmount();
  });


  it("renders the results publication guard and sends only the scoped action", async () => {
    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<SpogomiPreparationWorkspace eventId="event-1" section="results" showHeader={false} />); });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); await Promise.resolve(); });
    const publish = renderer.root.findAllByType("button").find((button) => String(button.props.children).includes("Publier les classements"));
    expect(publish).toBeTruthy();
    expect(publish?.props.disabled).toBe(true);
    renderer.unmount();
  });

  it("exposes the division regulation settings and submits the active revision", async () => {
    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<SpogomiPreparationWorkspace eventId="event-1" section="settings" showHeader={false} />); });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); await Promise.resolve(); });
    const save = renderer.root.findAllByType("button").find((button) => String(button.props.children).includes("Enregistrer comme incomplet"));
    expect(save).toBeTruthy();
    await act(async () => { await save?.props.onClick(); });
    expect(fetchCalls().some(([url, init]) => String(url).includes("/divisions/division-casual/regulation") && init?.method === "PATCH")).toBe(true);
    renderer.unmount();
  });

  it("publishes event and result visibility through the scoped workspace action", async () => {
    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<SpogomiPreparationWorkspace eventId="event-1" section="settings" showHeader={false} />); });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); await Promise.resolve(); });

    const publishEvent = renderer.root.findAllByType("button").find((button) => button.props.children === "Publier l’événement");
    expect(publishEvent?.props.disabled).toBe(false);
    await act(async () => { publishEvent?.props.onClick?.(); await new Promise((resolve) => setTimeout(resolve, 0)); });

    const visibility = renderer.root.findByProps({ "aria-label": "Visibilité publique des résultats" });
    await act(async () => { visibility.props.onChange({ target: { value: "provisional" } }); await new Promise((resolve) => setTimeout(resolve, 0)); });
    const eventPatches = fetchCalls().filter(([url, init]) => String(url).startsWith("/api/spogomi/events/event-1") && init?.method === "PATCH");
    expect(eventPatches.map(jsonBody)).toEqual([
      expect.objectContaining({ publicVisibility: "published" }),
      expect.objectContaining({ publicResultsVisibility: "provisional" }),
    ]);
    renderer.unmount();
  });

  it("saves private labels and participant assignments", async () => {
    const assignedBody = { ...body, participants: body.participants.map((participant) => ({ ...participant, team_id: "team-1" })) };
    fetchMock.mockImplementation((input: RequestInfo | URL) => String(input).includes("/identity-code")
      ? Promise.resolve(new Response(JSON.stringify({ code: "SYNTH-42" }), { status: 200 }))
      : Promise.resolve(new Response(JSON.stringify(assignedBody), { status: 200 })));
    let latestDraftControls: { dirty: boolean; save: () => Promise<boolean>; cancel: () => void } | undefined;
    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<SpogomiPreparationWorkspace eventId="event-1" section="teams" showHeader={false} onDraftStateChange={(controls) => { latestDraftControls = controls; }} />); });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); await Promise.resolve(); });
    const casualTab = renderer.root.findAll((node) => node.props.role === "tab").find((node) => node.props.children === "Casual");
    act(() => { casualTab?.props.onClick?.(); });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); await Promise.resolve(); });

    const identityCode = renderer.root.findAllByType("button").find((button) => button.props.children === "Code de liaison");
    await act(async () => { await identityCode?.props.onClick?.(); await new Promise((resolve) => setTimeout(resolve, 0)); await Promise.resolve(); });
    expect(fetchCalls().some(([url]) => String(url).includes("/identity-code"))).toBe(true);
    expect(JSON.stringify(renderer.toJSON())).toContain("SYNTH-42");

    act(() => { renderer.root.findAllByType("button").find((button) => button.props.children === "Modifier")?.props.onClick?.(); });
    const privateLabel = renderer.root.findAllByType("input").find((input) => String(input.props["aria-label"]).startsWith("Libellé privé de"));
    expect(privateLabel).toBeTruthy();
    act(() => { privateLabel?.props.onChange({ target: { value: "Libellé synthétique révisé" } }); });
    act(() => { renderer.root.findAllByType("button").find((button) => button.props.children === "Appliquer")?.props.onClick?.(); });

    const assignment = renderer.root.findAllByType("select").find((select) => String(select.props["aria-label"]).startsWith("Déplacer "));
    act(() => { assignment?.props.onChange({ target: { value: "" } }); });
    expect(latestDraftControls?.dirty).toBe(true);

    const save = renderer.root.findAllByType("button").find((button) => button.props.children === "Enregistrer les modifications");
    await act(async () => { save?.props.onClick?.(); await new Promise((resolve) => setTimeout(resolve, 0)); await Promise.resolve(); });
    const savedDraft = fetchCalls().find(([url, init]) => String(url).includes("/teams/draft") && init?.method === "POST");
    expect(jsonBody(savedDraft)).toEqual(expect.objectContaining({
      teams: [expect.objectContaining({ id: "team-1" })],
      participants: [expect.objectContaining({ id: "participant-1", privateLabel: "Libellé synthétique révisé", teamKey: null })],
    }));
    renderer.unmount();
  });

  it("activates an inactive division from its checklist link before exposing its regulation target", async () => {
    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<SpogomiPreparationWorkspace eventId="event-1" section="settings" showHeader={false} />); });
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    const inactiveLink = renderer.root.findAllByType("a").find((link) => link.props.href === "#spogomi-regulation-division-world");
    expect(inactiveLink).toBeTruthy();
    act(() => { inactiveLink?.props.onClick?.({ preventDefault: vi.fn() }); });
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect(fetchCalls().some(([url]) => String(url).includes("divisionId=division-world"))).toBe(true);
    expect(renderer.root.findAll((node) => node.props.id === "spogomi-regulation-division-world")).toHaveLength(1);
    renderer.unmount();
  });

  it("previews a synthetic roster, exposes its anomaly, then confirms only the selected rows", async () => {
    const preview = {
      sourceSystem: "cachan_ticketing", format: "csv", fileName: "synthetic-roster.csv", contentHash: "hash-roster", importKey: "import-roster", encoding: "utf-8", sheetName: null, headerRow: 1,
      rowsRead: 52, headers: ["ticket", "name"], unknownHeaders: [],
      rows: Array.from({ length: 51 }, (_, index) => ({ rowNumber: index + 2, name: `Participant synthétique ${index + 1}`, externalReference: `TICKET-${index + 1}`, groupPreference: null })),
      errors: [{ rowNumber: 3, code: "empty_occupant", message: "Place sans occupant" }],
      mapping: { ticketReference: "ticket", name: "name" }, sheetCandidates: [
        { index: 0, name: "Billetterie", headerRow: 1, recognizedFieldCount: 2, confidence: "high", rowCount: 52 },
        { index: 1, name: "Participants", headerRow: 1, recognizedFieldCount: 2, confidence: "high", rowCount: 52 },
      ], columnDiagnostics: [], missingFields: [], ambiguousFields: [],
      probableDuplicateRowNumbers: [], ignoredRowNumbers: [], cancelledRowNumbers: [], changedRowNumbers: [], conflictRowNumbers: [], rowEffects: { "2": "created" }, requiresExplicitSelection: false,
    };
    const calls: Array<[RequestInfo | URL, RequestInit | undefined]> = [];
    fetchMock.mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
      calls.push([input, init]);
      const url = String(input);
      if (url.includes("/imports/preview")) return Promise.resolve(new Response(JSON.stringify(preview), { status: 200 }));
      if (url.includes("/imports/confirm")) return Promise.resolve(new Response(JSON.stringify({ imported: 1 }), { status: 200 }));
      return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
    });
    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<SpogomiPreparationWorkspace eventId="event-1" section="teams" showHeader={false} />); });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); await Promise.resolve(); });

    const file = new File(["ticket,name\nTICKET-1,Participant synthétique"], "synthetic-roster.csv", { type: "text/csv" });
    const fileInput = renderer.root.findAllByType("input").find((input) => input.props.type === "file" && String(input.props.accept).includes("csv"));
    expect(fileInput).toBeTruthy();
    await act(async () => { propsOf<FileInputProps>(fileInput!).onChange?.({ target: { files: [file] } } as unknown as React.ChangeEvent<HTMLInputElement>); await new Promise((resolve) => setTimeout(resolve, 0)); await Promise.resolve(); });
    const rendered = JSON.stringify(renderer.toJSON());
    expect(rendered).toContain("Place sans occupant");
    expect(renderer.root.findAllByType("button").find((button) => button.props.children === "Confirmer la sélection")?.props.disabled).toBe(false);

    const sheet = renderer.root.findAllByType("select")[0];
    await act(async () => { sheet?.props.onChange({ target: { value: "Participants" } }); await new Promise((resolve) => setTimeout(resolve, 0)); });
    const ticketMapping = renderer.root.findAllByType("select").find((select) => select.props.value === "ticket");
    await act(async () => { ticketMapping?.props.onChange({ target: { value: "name" } }); await new Promise((resolve) => setTimeout(resolve, 0)); });

    await act(async () => { renderer.root.findAllByType("button").find((button) => button.props.children === "Sélectionner toutes les lignes admissibles")?.props.onClick?.(); });
    await act(async () => { renderer.root.findAllByType("button").find((button) => button.props.children === "Tout désélectionner")?.props.onClick?.(); });
    const rosterRow = renderer.root.findAllByType("input").filter((input) => input.props.type === "checkbox").at(-1);
    act(() => { rosterRow?.props.onChange(); });
    await act(async () => { renderer.root.findAllByType("button").find((button) => button.props.children === "Page suivante")?.props.onClick?.(); });
    await act(async () => { renderer.root.findAllByType("button").find((button) => button.props.children === "Page précédente")?.props.onClick?.(); });
    expect(renderer.root.findAllByType("button").find((button) => button.props.children === "Confirmer la sélection")?.props.disabled).toBe(false);

    const confirm = renderer.root.findAllByType("button").find((button) => button.props.children === "Confirmer la sélection");
    await act(async () => { await propsOf<ButtonProps>(confirm!).onClick?.(); await Promise.resolve(); });
    const confirmCall = calls.find(([input, init]) => String(input).includes("/imports/confirm") && init?.method === "POST");
    expect(confirmCall).toBeTruthy();
    expect(confirmCall?.[1]?.body).toBeInstanceOf(FormData);
    renderer.unmount();
  });

  it("invalidates a Casual roster preview before World Cup confirmation and accepts only a refreshed preview", async () => {
    const makePreview = (name: string, fileName: string) => ({
      sourceSystem: "cachan_ticketing", format: "csv", fileName, contentHash: `${fileName}-hash`, importKey: `${fileName}-import`, encoding: "utf-8", sheetName: null, headerRow: 1,
      rowsRead: 1, headers: ["ticket", "name"], unknownHeaders: [],
      rows: [{ rowNumber: 2, name, externalReference: `${fileName}-ticket`, groupPreference: null }],
      errors: [], mapping: { ticketReference: "ticket", name: "name" }, sheetCandidates: [], columnDiagnostics: [], missingFields: [], ambiguousFields: [],
      probableDuplicateRowNumbers: [], ignoredRowNumbers: [], cancelledRowNumbers: [], changedRowNumbers: [], conflictRowNumbers: [], rowEffects: { "2": "created" }, requiresExplicitSelection: false,
    });
    const casualPreview = makePreview("Occupant Casual", "casual-roster.csv");
    const worldPreview = makePreview("Occupant World Cup", "world-roster.csv");
    const worldBody = {
      ...body,
      participants: [{ ...body.participants[0], id: "world-participant-1", division_id: "division-world", display_name: "World courant", composition_eligible: true }],
      teams: [{ ...body.teams[0], id: "world-team-1", division_id: "division-world", public_name: "World 1" }],
    };
    const confirmCalls: FetchCall[] = [];
    fetchMock.mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("/imports/preview")) {
        const divisionId = init?.body instanceof FormData ? init.body.get("divisionId") : null;
        return Promise.resolve(new Response(JSON.stringify(divisionId === "division-world" ? worldPreview : casualPreview), { status: 200 }));
      }
      if (url.includes("/imports/confirm")) {
        confirmCalls.push([input, init]);
        return Promise.resolve(new Response(JSON.stringify({ imported: 1 }), { status: 200 }));
      }
      return Promise.resolve(new Response(JSON.stringify(url.includes("divisionId=division-world") ? worldBody : body), { status: 200 }));
    });

    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<SpogomiPreparationWorkspace eventId="event-1" section="teams" showHeader={false} />); });
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });

    const casualFile = new File(["ticket,name\nCAS-1,Occupant Casual"], "casual-roster.csv", { type: "text/csv" });
    const fileInput = renderer.root.findAllByType("input").find((input) => input.props.type === "file");
    await act(async () => { propsOf<FileInputProps>(fileInput!).onChange?.({ target: { files: [casualFile] } } as unknown as React.ChangeEvent<HTMLInputElement>); await Promise.resolve(); await Promise.resolve(); });
    expect(JSON.stringify(renderer.toJSON())).toContain("Occupant Casual");
    const staleConfirm = renderer.root.findAllByType("button").find((button) => button.props.children === "Confirmer la sélection")?.props.onClick as (() => void | Promise<void>) | undefined;
    expect(staleConfirm).toBeTruthy();

    const worldTab = renderer.root.findAll((node) => node.props.role === "tab").find((node) => node.props.children === "World Cup");
    act(() => { propsOf<TabProps>(worldTab!).onClick?.(); });
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect(JSON.stringify(renderer.toJSON())).not.toContain("Occupant Casual");
    expect(renderer.root.findAllByType("button").find((button) => button.props.children === "Confirmer la sélection")).toBeUndefined();

    await act(async () => { await staleConfirm?.(); await Promise.resolve(); });
    expect(confirmCalls).toHaveLength(0);

    const worldFile = new File(["ticket,name\nWORLD-1,Occupant World Cup"], "world-roster.csv", { type: "text/csv" });
    const worldFileInput = renderer.root.findAllByType("input").find((input) => input.props.type === "file");
    await act(async () => { propsOf<FileInputProps>(worldFileInput!).onChange?.({ target: { files: [worldFile] } } as unknown as React.ChangeEvent<HTMLInputElement>); await Promise.resolve(); await Promise.resolve(); });
    expect(JSON.stringify(renderer.toJSON())).toContain("Occupant World Cup");
    const worldConfirm = renderer.root.findAllByType("button").find((button) => button.props.children === "Confirmer la sélection");
    await act(async () => { await worldConfirm?.props.onClick?.(); await Promise.resolve(); await Promise.resolve(); });
    expect(confirmCalls).toHaveLength(1);
    expect(confirmCalls[0]?.[1]?.body).toBeInstanceOf(FormData);
    expect((confirmCalls[0]?.[1]?.body as FormData).get("divisionId")).toBe("division-world");
    expect((confirmCalls[0]?.[1]?.body as FormData).get("file")).toBe(worldFile);
    renderer.unmount();
  });

  it("ignores a late roster preview response from the previous division", async () => {
    let resolveCasualPreview!: (response: Response) => void;
    const casualPreview = new Promise<Response>((resolve) => { resolveCasualPreview = resolve; });
    const lateCasualPreview = {
      sourceSystem: "cachan_ticketing", format: "csv", fileName: "late-casual.csv", contentHash: "late-hash", importKey: "late-import", encoding: "utf-8", sheetName: null, headerRow: 1,
      rowsRead: 1, headers: ["ticket", "name"], unknownHeaders: [], rows: [{ rowNumber: 2, name: "Aperçu Casual tardif", externalReference: "CAS-LATE", groupPreference: null }],
      errors: [], mapping: { ticketReference: "ticket", name: "name" }, sheetCandidates: [], columnDiagnostics: [], missingFields: [], ambiguousFields: [], probableDuplicateRowNumbers: [], ignoredRowNumbers: [], cancelledRowNumbers: [], changedRowNumbers: [], conflictRowNumbers: [], rowEffects: { "2": "created" }, requiresExplicitSelection: false,
    };
    const worldBody = {
      ...body,
      participants: [{ ...body.participants[0], id: "world-participant-2", division_id: "division-world", display_name: "World courant", composition_eligible: true }],
      teams: [{ ...body.teams[0], id: "world-team-2", division_id: "division-world", public_name: "World 2" }],
    };
    fetchMock.mockImplementation((input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/imports/preview")) return casualPreview;
      return Promise.resolve(new Response(JSON.stringify(url.includes("divisionId=division-world") ? worldBody : body), { status: 200 }));
    });

    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<SpogomiPreparationWorkspace eventId="event-1" section="teams" showHeader={false} />); });
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    const casualFile = new File(["ticket,name\nCAS-LATE,Aperçu Casual tardif"], "late-casual.csv", { type: "text/csv" });
    const fileInput = renderer.root.findAllByType("input").find((input) => input.props.type === "file");
    await act(async () => { propsOf<FileInputProps>(fileInput!).onChange?.({ target: { files: [casualFile] } } as unknown as React.ChangeEvent<HTMLInputElement>); await Promise.resolve(); });

    const worldTab = renderer.root.findAll((node) => node.props.role === "tab").find((node) => node.props.children === "World Cup");
    act(() => { propsOf<TabProps>(worldTab!).onClick?.(); });
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    await act(async () => { resolveCasualPreview(new Response(JSON.stringify(lateCasualPreview), { status: 200 })); await Promise.resolve(); });

    const rendered = JSON.stringify(renderer.toJSON());
    expect(rendered).toContain("World 2");
    expect(rendered).not.toContain("Aperçu Casual tardif");
    expect(renderer.root.findAllByType("button").find((button) => button.props.children === "Confirmer la sélection")).toBeUndefined();
    renderer.unmount();
  });

  it("keeps team preview and lock actions revision-scoped", async () => {
    const teamPreview = {
      expectedRevision: 2, proposalFingerprint: "proposal-a", explanation: ["Composition déterministe"],
      participantCount: 1, assignedParticipantCount: 1, preservedTeamIds: [],
      formation: { teams: [{ draftKey: "team-1", teamNumber: 1, participantIds: ["participant-1"], compositionState: "draft", explanation: "incomplete_team" }], unassignedParticipantIds: [], reasons: {} },
    };
    fetchMock.mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("/teams/auto") && init?.method === "POST" && String(init.body).includes("confirm")) return Promise.resolve(new Response(JSON.stringify({ confirmed: true }), { status: 200 }));
      if (url.includes("/teams/auto")) return Promise.resolve(new Response(JSON.stringify(teamPreview), { status: 200 }));
      if (url.includes("/teams/lock")) return Promise.resolve(new Response(JSON.stringify({ locked: true }), { status: 200 }));
      return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
    });
    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<SpogomiPreparationWorkspace eventId="event-1" section="teams" showHeader={false} />); });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); await Promise.resolve(); });
    const casualTab = renderer.root.findAll((node) => node.props.role === "tab").find((node) => node.props.children === "Casual");
    act(() => { casualTab?.props.onClick?.(); });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); await Promise.resolve(); });
    const previewButton = renderer.root.findAllByType("button").find((button) => button.props.children === "Prévisualiser ou régénérer");
    await act(async () => { await propsOf<ButtonProps>(previewButton!).onClick?.(); await Promise.resolve(); });
    expect(renderer.root.findByProps({ children: "Composition déterministe" })).toBeTruthy();
    const previewAssignment = renderer.root.findByProps({ "aria-label": "Affectation de la place participant-1" });
    await act(async () => { previewAssignment.props.onChange({ target: { value: "2" } }); await Promise.resolve(); });
    const cancelPreview = renderer.root.findAllByType("button").find((button) => button.props.children === "Annuler");
    act(() => { cancelPreview?.props.onClick?.(); });
    expect(renderer.root.findAll((node) => node.props.children === "Composition déterministe")).toHaveLength(0);
    await act(async () => { await propsOf<ButtonProps>(previewButton!).onClick?.(); await new Promise((resolve) => setTimeout(resolve, 0)); });
    const confirmButton = renderer.root.findAllByType("button").find((button) => button.props.children === "Confirmer cette proposition");
    await act(async () => { await propsOf<ButtonProps>(confirmButton!).onClick?.(); await Promise.resolve(); });
    const previewCall = fetchCalls().find((call) => String(call[0]).includes("/teams/auto"));
    expect(jsonBody(previewCall)).toEqual(expect.objectContaining({ divisionId: "division-casual" }));
    const lockButton = renderer.root.findAllByType("button").find((button) => String(button.props.children).startsWith("Verrouiller"));
    await act(async () => { await propsOf<ButtonProps>(lockButton!).onClick?.(); await Promise.resolve(); });
    const lockCall = fetchCalls().find((call) => String(call[0]).includes("/teams/lock"));
    expect(jsonBody(lockCall)).toEqual({ divisionId: "division-casual", expectedRevision: 2 });
    renderer.unmount();
  });

  it("ignores a late projection response from a previous division selection", async () => {
    let resolveCasual!: (response: Response) => void;
    let resolveWorld!: (response: Response) => void;
    let casualCalls = 0;
    const casualProjection = new Promise<Response>((resolve) => { resolveCasual = resolve; });
    const worldProjection = new Promise<Response>((resolve) => { resolveWorld = resolve; });
    const casualBody = { ...body, participants: [{ ...body.participants[0], display_name: "Casual tardif" }], teams: [{ ...body.teams[0], public_name: "Équipe casual tardive" }] };
    const worldBody = { ...body, participants: [{ ...body.participants[0], division_id: "division-world", display_name: "World courant", composition_eligible: true }], teams: [{ ...body.teams[0], division_id: "division-world", public_name: "Équipe World courante" }] };
    fetchMock.mockImplementation((input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("divisionId=division-casual")) {
        casualCalls += 1;
        return casualCalls === 1 ? Promise.resolve(new Response(JSON.stringify(body), { status: 200 })) : casualProjection;
      }
      if (url.includes("divisionId=division-world")) return worldProjection;
      return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
    });

    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<SpogomiPreparationWorkspace eventId="event-1" section="teams" showHeader={false} />); });
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    const worldTab = renderer.root.findAll((node) => node.props.role === "tab").find((node) => node.props.children === "World Cup");
    expect(worldTab).toBeTruthy();
    act(() => { propsOf<TabProps>(worldTab!).onClick?.(); });
    await act(async () => { resolveWorld(new Response(JSON.stringify(worldBody), { status: 200 })); await Promise.resolve(); });
    await act(async () => { resolveCasual(new Response(JSON.stringify(casualBody), { status: 200 })); await Promise.resolve(); });

    const rendered = JSON.stringify(renderer.toJSON());
    expect(rendered).toContain("Équipe World courante");
    expect(rendered).not.toContain("Équipe casual tardive");
    renderer.unmount();
  });

  it("releases busy on division change without letting a stale operation release the current one", async () => {
    let resolveCasualOperation!: (response: Response) => void;
    let resolveWorldProjection!: (response: Response) => void;
    let resolveWorldOperation!: (response: Response) => void;
    const casualOperation = new Promise<Response>((resolve) => { resolveCasualOperation = resolve; });
    const worldProjection = new Promise<Response>((resolve) => { resolveWorldProjection = resolve; });
    const worldOperation = new Promise<Response>((resolve) => { resolveWorldOperation = resolve; });
    const casualPreview = {
      expectedRevision: 2, proposalFingerprint: "casual-late", explanation: ["Composition casual tardive"],
      participantCount: 1, assignedParticipantCount: 1, preservedTeamIds: [],
      formation: { teams: [{ draftKey: "team-1", teamNumber: 1, participantIds: ["participant-1"], compositionState: "draft", explanation: "late" }], unassignedParticipantIds: [], reasons: {} },
    };
    const worldPreview = {
      expectedRevision: 2, proposalFingerprint: "world-current", explanation: ["Composition World courante"],
      participantCount: 1, assignedParticipantCount: 1, preservedTeamIds: [],
      formation: { teams: [{ draftKey: "team-1", teamNumber: 1, participantIds: ["participant-1"], compositionState: "draft", explanation: "current" }], unassignedParticipantIds: [], reasons: {} },
    };
    const worldBody = { ...body, participants: [{ ...body.participants[0], division_id: "division-world", display_name: "World courant", composition_eligible: true }], teams: [{ ...body.teams[0], division_id: "division-world", public_name: "Équipe World courante" }] };
    let worldProjectionPending = true;
    fetchMock.mockImplementation((input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/teams/auto") && url.includes("divisionId=division-casual")) return casualOperation;
      if (url.includes("/teams/auto") && url.includes("divisionId=division-world")) return worldOperation;
      if (url.includes("divisionId=division-world")) {
        if (worldProjectionPending) {
          worldProjectionPending = false;
          return worldProjection;
        }
        return Promise.resolve(new Response(JSON.stringify(worldBody), { status: 200 }));
      }
      return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
    });

    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<SpogomiPreparationWorkspace eventId="event-1" section="teams" showHeader={false} />); });
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    const casualPreviewButton = renderer.root.findAllByType("button").find((button) => button.props.children === "Prévisualiser ou régénérer");
    expect(casualPreviewButton?.props.disabled).toBe(false);
    await act(async () => { await propsOf<ButtonProps>(casualPreviewButton!).onClick?.(); await Promise.resolve(); });

    const worldTab = renderer.root.findAll((node) => node.props.role === "tab").find((node) => node.props.children === "World Cup");
    expect(worldTab).toBeTruthy();
    act(() => { propsOf<TabProps>(worldTab!).onClick?.(); });
    await act(async () => { resolveWorldProjection(new Response(JSON.stringify(worldBody), { status: 200 })); await Promise.resolve(); });

    const worldPreviewButton = renderer.root.findAllByType("button").find((button) => button.props.children === "Prévisualiser ou régénérer");
    expect(worldPreviewButton?.props.disabled).toBe(false);
    await act(async () => { await propsOf<ButtonProps>(worldPreviewButton!).onClick?.(); await Promise.resolve(); });
    expect(renderer.root.findAllByType("button").find((button) => button.props.children === "Prévisualiser ou régénérer")?.props.disabled).toBe(true);

    await act(async () => { resolveCasualOperation(new Response(JSON.stringify(casualPreview), { status: 200 })); await Promise.resolve(); });
    expect(renderer.root.findAllByType("button").find((button) => button.props.children === "Prévisualiser ou régénérer")?.props.disabled).toBe(true);
    expect(JSON.stringify(renderer.toJSON())).toContain("Équipe World courante");
    expect(JSON.stringify(renderer.toJSON())).not.toContain("Composition casual tardive");

    await act(async () => { resolveWorldOperation(new Response(JSON.stringify(worldPreview), { status: 200 })); await Promise.resolve(); await Promise.resolve(); });
    const finalRendered = JSON.stringify(renderer.toJSON());
    expect(finalRendered).toContain("Équipe World courante");
    expect(finalRendered).toContain("Composition World courante");
    expect(finalRendered).not.toContain("Composition casual tardive");
    expect(renderer.root.findAllByType("button").find((button) => button.props.children === "Prévisualiser ou régénérer")?.props.disabled).toBe(false);
    renderer.unmount();
  });

  it("clears the previous division projection while a delayed division GET is pending", async () => {
    let resolveWorld!: (response: Response) => void;
    const worldProjection = new Promise<Response>((resolve) => { resolveWorld = resolve; });
    const worldBody = { ...body, participants: [{ ...body.participants[0], id: "world-participant-loading", division_id: "division-world", display_name: "World courant", composition_eligible: true }], teams: [{ ...body.teams[0], id: "world-team-loading", division_id: "division-world", public_name: "Équipe World courante" }] };
    fetchMock.mockImplementation((input: RequestInfo | URL) => String(input).includes("divisionId=division-world") ? worldProjection : Promise.resolve(new Response(JSON.stringify(body), { status: 200 })));

    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<SpogomiPreparationWorkspace eventId="event-1" section="teams" showHeader={false} />); });
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    const edit = renderer.root.findAllByType("button").find((button) => button.props.children === "Modifier");
    await act(async () => { await edit?.props.onClick?.(); await Promise.resolve(); });
    const staleSave = renderer.root.findAllByType("button").find((button) => button.props.children === "Enregistrer")?.props.onClick as (() => void | Promise<void>) | undefined;

    const worldTab = renderer.root.findAll((node) => node.props.role === "tab").find((node) => node.props.children === "World Cup");
    act(() => { propsOf<TabProps>(worldTab!).onClick?.(); });
    expect(JSON.stringify(renderer.toJSON())).not.toContain("Alpha");
    expect(renderer.root.findAllByType("button").find((button) => button.props.children === "Enregistrer")).toBeUndefined();
    await act(async () => { await staleSave?.(); await Promise.resolve(); });
    expect(fetchCalls().some(([input, init]) => String(input).includes("/teams/") && init?.method === "PATCH")).toBe(false);

    await act(async () => { resolveWorld(new Response(JSON.stringify(worldBody), { status: 200 })); await Promise.resolve(); await Promise.resolve(); });
    expect(JSON.stringify(renderer.toJSON())).toContain("Équipe World courante");
    renderer.unmount();
  });

  it("keeps the new division empty and recoverable when its GET fails", async () => {
    let worldAttempt = 0;
    const worldBody = { ...body, participants: [{ ...body.participants[0], id: "world-participant-error", division_id: "division-world", display_name: "World récupéré", composition_eligible: true }], teams: [{ ...body.teams[0], id: "world-team-error", division_id: "division-world", public_name: "Équipe World récupérée" }] };
    fetchMock.mockImplementation((input: RequestInfo | URL) => {
      if (String(input).includes("divisionId=division-world")) {
        worldAttempt += 1;
        return worldAttempt === 1 ? Promise.reject(new Error("GET World indisponible")) : Promise.resolve(new Response(JSON.stringify(worldBody), { status: 200 }));
      }
      return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
    });

    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<SpogomiPreparationWorkspace eventId="event-1" section="teams" showHeader={false} />); });
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    const worldTab = renderer.root.findAll((node) => node.props.role === "tab").find((node) => node.props.children === "World Cup");
    act(() => { propsOf<TabProps>(worldTab!).onClick?.(); });
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect(JSON.stringify(renderer.toJSON())).not.toContain("Alpha");
    expect(renderer.root.findByProps({ role: "alert" })).toBeTruthy();
    const retry = renderer.root.findAllByType("button").find((button) => button.props.children === "Réessayer");
    expect(retry).toBeTruthy();
    await act(async () => { await retry?.props.onClick?.(); await Promise.resolve(); await Promise.resolve(); });
    expect(JSON.stringify(renderer.toJSON())).toContain("Équipe World récupérée");
    renderer.unmount();
  });

  it("loads the initial division in a single GET request instead of refetching after auto-selecting divisions[0]", async () => {
    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<SpogomiPreparationWorkspace eventId="event-1" section="settings" showHeader={false} />); });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); await Promise.resolve(); });
    expect(fetchCalls()).toHaveLength(1);
    expect(String(fetchCalls()[0]?.[0])).toBe("/api/spogomi/events/event-1");

    const worldTab = renderer.root.findAll((node) => node.props.role === "tab").find((node) => node.props.children === "World Cup");
    act(() => { propsOf<TabProps>(worldTab!).onClick?.(); });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); await Promise.resolve(); });
    expect(fetchCalls()).toHaveLength(2);
    expect(String(fetchCalls()[1]?.[0])).toBe("/api/spogomi/events/event-1?divisionId=division-world");
    renderer.unmount();
  });

  it("refreshes the server projection after a 409 conflict and never confirms a failed refresh", async () => {
    const baseBody = body;
    let getCount = 0;
    let routePostMode: "conflict" | "ok" = "conflict";
    let failNextRefresh = false;

    fetchMock.mockImplementation((input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/teams/lock") || url.includes("/routes")) {
        if (routePostMode === "conflict") {
          return Promise.resolve(new Response(JSON.stringify({ error: "Conflit de révision 409" }), { status: 409 }));
        }
        return Promise.resolve(new Response(JSON.stringify({ compositionRevision: 10 }), { status: 200 }));
      }
      getCount += 1;
      if (failNextRefresh) {
        return Promise.resolve(new Response(JSON.stringify({ error: "Actualisation impossible" }), { status: 500 }));
      }
      const rev = getCount >= 2 ? 9 : 1;
      return Promise.resolve(new Response(JSON.stringify({
        ...baseBody,
        event: { ...baseBody.event, composition_revision: rev },
      }), { status: 200 }));
    });

    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<SpogomiPreparationWorkspace eventId="event-1" section="teams" showHeader={false} />); });
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect(getCount).toBe(1);

    // 1. Trigger a 409 conflict -> workspace must refresh server projection (getCount === 2) and keep error visible
    const lockButton = renderer.root.findAllByType("button").find((button) => String(button.props.children).includes("Verrouiller"));
    expect(lockButton).toBeTruthy();
    await act(async () => {
      await propsOf<ButtonProps>(lockButton!).onClick?.();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(getCount).toBe(2);
    expect(JSON.stringify(renderer.toJSON())).toContain("Conflit de révision 409");
    expect(JSON.stringify(renderer.toJSON())).not.toContain("Opération enregistrée.");

    // 2. Mutation succeeds (HTTP 200) but refresh fails -> must NOT show "Opération enregistrée."
    routePostMode = "ok";
    failNextRefresh = true;
    await act(async () => {
      await propsOf<ButtonProps>(lockButton!).onClick?.();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(JSON.stringify(renderer.toJSON())).toContain("Actualisation impossible");
    expect(JSON.stringify(renderer.toJSON())).not.toContain("Opération enregistrée.");

    // 3. 409 conflict whose automatic refresh fails -> shows explicit retry action and recovers when clicked
    routePostMode = "conflict";
    failNextRefresh = true;
    await act(async () => {
      await propsOf<ButtonProps>(lockButton!).onClick?.();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(JSON.stringify(renderer.toJSON())).toContain("Actualisation impossible");
    const retryRefreshButton = renderer.root.findAllByType("button").find((button) => String(button.props.children).includes("Réessayer l’actualisation"));
    expect(retryRefreshButton).toBeTruthy();

    failNextRefresh = false;
    await act(async () => {
      await propsOf<ButtonProps>(retryRefreshButton!).onClick?.();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(getCount).toBe(5);
    expect(JSON.stringify(renderer.toJSON())).not.toContain("Actualisation impossible");
    renderer.unmount();
  });

  it("preserves route mutation reconciliation and surfaces retry when reload fails after a successful route save", async () => {
    const baseBody = body;
    let getCount = 0;
    let failNextRefresh = false;

    fetchMock.mockImplementation((input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/routes")) {
        return Promise.resolve(new Response(JSON.stringify({
          routeSynchronization: { compositionRevision: 10, routeVersion: 2 },
        }), { status: 200 }));
      }
      getCount += 1;
      if (failNextRefresh) {
        return Promise.resolve(new Response(JSON.stringify({ error: "Rechargement parcours indisponible" }), { status: 500 }));
      }
      const rev = getCount >= 2 ? 10 : 1;
      const routeVer = getCount >= 2 ? 2 : 1;
      return Promise.resolve(new Response(JSON.stringify({
        ...baseBody,
        event: { ...baseBody.event, composition_revision: rev },
        route: {
          id: "route-1",
          event_id: "event-1",
          division_id: null,
          route_version: routeVer,
          source: "manual_reference",
          file_name: "route.geojson",
          point_count: 2,
          reference_distance_km: 1.5,
          inferred_topology: "loop",
          geometry_geojson: { type: "LineString", coordinates: [[2.35, 48.85], [2.36, 48.86]] },
          last_change_reason: null,
          reference_media_id: null,
        },
      }), { status: 200 }));
    });

    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<SpogomiPreparationWorkspace eventId="event-1" section="settings" showHeader={false} />); });
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect(getCount).toBe(1);

    failNextRefresh = true;
    const saveRouteButton = renderer.root.findAllByType("button").find((button) => String(button.props.children).includes("Enregistrer le parcours"));
    expect(saveRouteButton).toBeTruthy();
    await act(async () => {
      await propsOf<ButtonProps>(saveRouteButton!).onClick?.();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(JSON.stringify(renderer.toJSON())).toContain("Rechargement parcours indisponible");
    expect(JSON.stringify(renderer.toJSON())).not.toContain("Opération enregistrée.");

    const retryRefreshButton = renderer.root.findAllByType("button").find((button) => String(button.props.children).includes("Réessayer l’actualisation"));
    expect(retryRefreshButton).toBeTruthy();
    failNextRefresh = false;
    await act(async () => {
      await propsOf<ButtonProps>(retryRefreshButton!).onClick?.();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(getCount).toBe(3);
    expect(JSON.stringify(renderer.toJSON())).not.toContain("Rechargement parcours indisponible");
    renderer.unmount();
  });
});
