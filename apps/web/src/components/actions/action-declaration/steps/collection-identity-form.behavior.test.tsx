// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createInitialFormState } from "../model";
import { ActionOrganizationalRelationsSection } from "./action-organizational-relations-section";
import { useCollectionDirectoryIdentities } from "@/lib/actions/participation/use-collection-directory-identities";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
function Harness() {
  const form = createInitialFormState("Test", "action");
  form.organizerName = "Principal";
  form.organizerId = "org";
  form.organizerType = "association";
  form.organizationalRelations = {
    coorganizers: [{ structureKey: "11111111-1111-4111-8111-111111111111", organizerId: "org", organizerType: "association", name: "Alias", expectedParticipants: 0 }],
    partners: [{ structureKey: "22222222-2222-4222-8222-222222222222", directoryEntryId: "dir", organizerType: "association", name: "Partenaire", role: "other" }],
    collectionContributorKeys: ["11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222"],
  };
  const directory = useCollectionDirectoryIdentities(form.organizerId, form.organizationalRelations);
  return <ActionOrganizationalRelationsSection form={form} directory={directory} updateField={vi.fn()} />;
}
afterEach(() => { vi.unstubAllGlobals(); document.body.replaceChildren(); });

describe("collection identity form", () => {
  it("uses the directory bridge for historical aliases and the displayed denominator", async () => {
    const fetch = vi.fn(async () => ({ ok: true, json: async () => ({ identities: { org: "dir" } }) }));
    vi.stubGlobal("fetch", fetch);
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    await act(async () => { root.render(<Harness />); });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith(expect.stringContaining("organizerId=org"), expect.any(Object));
    expect(container.textContent).toContain("1/1");
    expect(container.textContent).toContain("Même structure");
    expect(container.textContent).not.toContain("1/2");
    await act(async () => root.unmount());
  });
  it("keeps the selection unavailable when directory lookup fails", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false })));
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    await act(async () => { root.render(<Harness />); });
    expect(container.textContent).toContain("Annuaire indisponible");
    expect(container.textContent).not.toContain("1/1");
    expect([...container.querySelectorAll('fieldset input[type="checkbox"]')].every((input) => (input as HTMLInputElement).disabled)).toBe(true);
    await act(async () => root.unmount());
  });
});
