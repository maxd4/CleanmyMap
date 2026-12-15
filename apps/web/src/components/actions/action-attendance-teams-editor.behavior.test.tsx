// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AttendanceRegistryMutationRequest, ActionAttendanceStructureSnapshot } from "@/lib/actions/participation/attendance-registry-http";
import type { ActionAttendanceEntryRow, ActionAttendanceTeamSnapshot } from "@/types/database";
import { ActionAttendanceTeamsEditor } from "./action-attendance-teams-editor";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const entry = (id: string, label: string, origin: string | null = null): ActionAttendanceEntryRow => ({
  id, action_id: "action-1", display_label: label, clerk_user_id: null, provenance: "organizer_entry",
  attendance_status: "unknown", observed_at: null, created_by: "manager", created_at: "2026-11-23T08:00:00.000Z",
  updated_at: "2026-11-23T08:00:00.000Z", updated_by: "manager", revision: 1, planning_structure_key: origin,
  planning_slot_ordinal: null, is_planned_slot: false, demographic_category: null, demographic_category_source: null,
  deleted_at: null, deleted_by: null,
});
const team = (id: string, name: string, member_entry_ids: string[] = [], revision = 1): ActionAttendanceTeamSnapshot => ({
  id, action_id: "action-1", name, normalized_name: name.toLowerCase(), planning_structure_key: null,
  planning_team_ordinal: null, leader_entry_id: null, revision, created_by: "manager", created_at: "2026-11-23T08:00:00.000Z",
  updated_by: "manager", updated_at: "2026-11-23T08:00:00.000Z", member_entry_ids, leader_entry_ids: [],
});
const structures: ActionAttendanceStructureSnapshot[] = [
  { structureKey: "org-a", name: "Association A", organizerType: "association", organizerId: "org-a", expectedParticipants: 1, isPrimary: true, isIndependent: false, isCollectionContributor: true },
  { structureKey: "org-b", name: "Association B", organizerType: "association", organizerId: "org-b", expectedParticipants: 1, isPrimary: false, isIndependent: false, isCollectionContributor: true },
  { structureKey: "00000000-0000-4000-8000-000000000002", name: "À titre individuel", organizerType: null, organizerId: null, expectedParticipants: 1, isPrimary: false, isIndependent: true },
];

let host: HTMLDivElement;
let root: Root;
let mutate: ReturnType<typeof vi.fn<(...args: [Omit<AttendanceRegistryMutationRequest, "requestId">]) => Promise<void>>>;

function render(people = [entry("a", "Alice", "org-a"), entry("b", "Benoît", "org-b"), entry("i", "Inès")], teams = [team("one", "Équipe 1", ["a"]), team("two", "Équipe 2", ["b"])] as ActionAttendanceTeamSnapshot[], expectedTeamCount = 2, availableStructures = structures) {
  mutate = vi.fn(async () => undefined);
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
  act(() => root.render(<ActionAttendanceTeamsEditor entries={people} teams={teams} structures={availableStructures} expectedTeamCount={expectedTeamCount} participantTotal={people.length} busyKey={null} onMutate={async (request) => { await mutate(request); }} />));
  return host;
}

async function setValue(control: HTMLInputElement | HTMLSelectElement, value: string) {
  await act(async () => {
    const prototype = control instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, "value")?.set?.call(control, value);
    control.dispatchEvent(new Event("input", { bubbles: true })); control.dispatchEvent(new Event("change", { bubbles: true })); await Promise.resolve();
  });
}
async function click(button: HTMLButtonElement | null) { if (!button) throw new Error("button not found"); await act(async () => { button.click(); await Promise.resolve(); }); }

afterEach(() => { act(() => root.unmount()); host.remove(); vi.restoreAllMocks(); });

describe("ActionAttendanceTeamsEditor", () => {
  it("assigns a preparation structure to the team only and hides the selector for one contributor", async () => {
    const mounted = render();
    const selector = mounted.querySelector<HTMLSelectElement>('select[aria-label="Structure de Équipe 1"]');
    if (!selector) throw new Error("Team structure selector missing");
    await setValue(selector, "org-b");
    expect(mutate).toHaveBeenLastCalledWith({ operation: "team_structure_set", teamId: "one", structureKey: "org-b", expectedRevisions: [{ teamId: "one", revision: 1 }] });
    act(() => root.unmount());
    host.remove();
    const single = render(undefined, undefined, 2, [structures[0]!]);
    expect(single.querySelector('select[aria-label^="Structure de "]')).toBeNull();
  });
  it("renders all team cards and the unassigned area together with origin labels and colors", () => {
    const mounted = render();
    expect(mounted.querySelector('[role="tablist"]')).toBeNull();
    expect(mounted.querySelector('[aria-label="Équipe Équipe 1"]')).not.toBeNull();
    expect(mounted.querySelector('[aria-label="Équipe Équipe 2"]')).not.toBeNull();
    expect(mounted.querySelector('[aria-label="Sans équipe"]')?.textContent).toContain("Inès");
    expect(mounted.textContent).toContain("Association A");
    expect(mounted.textContent).toContain("Association B");
    expect(mounted.textContent).toContain("À titre individuel");
  });

  it("previews and confirms a zero-team distribution for an existing roster", async () => {
    const mounted = render(undefined, [team("one", "Équipe 1", ["a"]), team("two", "Équipe 2", ["b"])], 0);
    await click([...mounted.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent === "Préparer l’aperçu") ?? null);
    await click([...mounted.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent === "Confirmer la répartition") ?? null);
    expect(mutate).toHaveBeenLastCalledWith({
      operation: "auto_distribute",
      teamCount: 0,
      expectedRevisions: [{ teamId: "one", revision: 1 }, { teamId: "two", revision: 1 }],
    });
  });

  it("offers an accessible keyboard exchange control and sends one atomic revision-checked swap", async () => {
    const mounted = render();
    const card = mounted.querySelector('[aria-label="Équipe Équipe 1"]')!;
    const target = card.querySelector<HTMLSelectElement>('select[aria-label="Personne à échanger avec Alice"]')!;
    await setValue(target, "b");
    await click([...card.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent === "Échanger") ?? null);
    expect(mutate).toHaveBeenLastCalledWith({ operation: "member_assign_many", assignments: [{ entryId: "a", targetTeamId: "two" }, { entryId: "b", targetTeamId: "one" }], expectedRevisions: [{ teamId: "one", revision: 1 }, { teamId: "two", revision: 1 }] });
  });

  it("moves one participant to the unassigned area without changing the other team", async () => {
    const mounted = render();
    const selector = mounted.querySelector<HTMLSelectElement>('select[aria-label="Équipe de Alice"]')!;
    await setValue(selector, "");
    expect(mutate).toHaveBeenLastCalledWith({ operation: "member_assign", entryId: "a", targetTeamId: null, expectedRevisions: [{ teamId: "one", revision: 1 }] });
  });

  it("creates a participant from a planned slot with an explicit origin", async () => {
    const mounted = render();
    const card = mounted.querySelector('[aria-label="Équipe Équipe 1"]')!;
    const input = card.querySelector<HTMLInputElement>('.cmm-field input')!;
    await setValue(input, "Camille Durand");
    await click([...card.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent?.includes("Ajouter un participant")) ?? null);
    expect(mutate).toHaveBeenLastCalledWith({ operation: "member_add", teamId: "one", displayLabel: "Camille Durand", structureKey: "00000000-0000-4000-8000-000000000002" });
  });

  it("adds a roster entry without choosing an account or individual structure", async () => {
    const mounted = render([entry("forecast", "Personne prevue")], []);
    const section = mounted.querySelector('section[aria-label="Sans equipe"]') ?? mounted.querySelector('section[aria-label="Sans \u00e9quipe"]');
    expect(mounted.querySelector('input[placeholder="Rechercher un compte"]')).toBeNull();
    expect(mounted.querySelector('select[aria-label^="Origine de la nouvelle"]')).toBeNull();
    const input = mounted.querySelector<HTMLInputElement>('section[aria-label="Sans \u00e9quipe"] .cmm-field input');
    if (!input || !section) throw new Error("Unassigned controls missing");
    await setValue(input, "Creator");
    const button = [...section.querySelectorAll<HTMLButtonElement>("button")].find((item) => item.textContent?.startsWith("Ajouter une personne"));
    await click(button ?? null);
    expect(mutate).toHaveBeenLastCalledWith({ operation: "member_add", displayLabel: "Creator", structureKey: "00000000-0000-4000-8000-000000000002" });
  });

  it("shows source-derived badges and assigns cumulative field roles to an anonymous entry", async () => {
    const person = { ...entry("a", "Alice", "org-a"), field_role_codes: ["equipment_lead", "organizer_primary", "coorganizer"] };
    const mounted = render([person], [team("one", "Équipe 1", ["a"])]);
    expect(mounted.querySelector('[aria-label="Référent matériel"]')).not.toBeNull();
    expect(mounted.querySelector('[aria-label="Organisateur référent"]')).toBeNull();
    expect(mounted.querySelector('[aria-label="Coorganisateur"]')).not.toBeNull();
    const menu = mounted.querySelector<HTMLDetailsElement>('details summary[aria-label="Responsabilités de Alice"]')!;
    await act(async () => { menu.open = true; await Promise.resolve(); });
    expect(mounted.querySelector<HTMLInputElement>('input[aria-label="Coorganisateur — Alice"]')?.checked).toBe(true);
    const role = mounted.querySelector<HTMLInputElement>('input[aria-label="Référent pesée — Alice"]')!;
    await act(async () => { role.click(); await Promise.resolve(); });
    expect(mutate).toHaveBeenLastCalledWith(expect.objectContaining({ operation: "field_roles_set", entryId: "a", expectedRevision: 1, roleCodes: ["equipment_lead", "weighing_lead"] }));
  });

  it("adds another current team lead without replacing the existing leader", async () => {
    const mounted = render([entry("a", "Alice", "org-a"), entry("b", "Benoît", "org-b")], [
      { ...team("one", "Équipe 1", ["a", "b"]), leader_entry_ids: ["a"] },
    ]);
    const menu = mounted.querySelector<HTMLDetailsElement>('details summary[aria-label="Responsabilités de Benoît"]')!;
    await act(async () => { menu.open = true; await Promise.resolve(); });
    const role = mounted.querySelector<HTMLInputElement>('input[aria-label="Chef d’équipe — Benoît"]')!;
    await act(async () => { role.click(); await Promise.resolve(); });
    expect(mutate).toHaveBeenLastCalledWith(expect.objectContaining({ operation: "leader_set", teamId: "one", entryId: "b", isLeader: true, expectedRevisions: [{ teamId: "one", revision: 1 }] }));
  });

  it("removes only the selected leader responsibility", async () => {
    const mounted = render([entry("a", "Alice", "org-a"), entry("b", "Benoît", "org-b")], [
      { ...team("one", "Équipe 1", ["a", "b"]), leader_entry_ids: ["a", "b"] },
    ]);
    const menu = mounted.querySelector<HTMLDetailsElement>('details summary[aria-label="Responsabilités de Alice"]')!;
    await act(async () => { menu.open = true; await Promise.resolve(); });
    const role = mounted.querySelector<HTMLInputElement>('input[aria-label="Chef d’équipe — Alice"]')!;
    expect(role.checked).toBe(true);
    await act(async () => { role.click(); await Promise.resolve(); });
    expect(mutate).toHaveBeenLastCalledWith(expect.objectContaining({ operation: "leader_set", teamId: "one", entryId: "a", isLeader: false, expectedRevisions: [{ teamId: "one", revision: 1 }] }));
  });

  it("shows only the eight current team responsibilities and assigns forecast coorganization", async () => {
    const mounted = render([entry("a", "Alice", "org-a")], [team("one", "Équipe 1", ["a"])]);
    const menu = mounted.querySelector<HTMLDetailsElement>('details summary[aria-label="Responsabilités de Alice"]')!;
    await act(async () => { menu.open = true; await Promise.resolve(); });
    expect(mounted.querySelectorAll('fieldset input[type="checkbox"][aria-label$="— Alice"]')).toHaveLength(8);
    const role = mounted.querySelector<HTMLInputElement>('input[aria-label="Coorganisateur — Alice"]')!;
    await act(async () => { role.click(); await Promise.resolve(); });
    expect(mutate).toHaveBeenLastCalledWith(expect.objectContaining({ operation: "organizer_set", entryId: "a", expectedRevision: 1, isOrganizer: true }));
  });
});
