// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OrganizationPublicActionContributions } from "./organization-public-action-contributions";

let root: Root;
let host: HTMLDivElement;
const payload = { totals: { actionCount: 1, wasteKg: { value: 0, known: 1, total: 1 },
  cigaretteButts: { value: null, known: 0, total: 1 }, participants: { value: null, known: 0, total: 1 },
  period: { from: "2026-01-01", to: "2026-01-01" } }, actions: [], offset: 0, pageSize: 20, hasMore: false };

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => payload }));
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe("public organization action contributions", () => {
  it("preserves a declared zero separately from unknown values and requests without cache", async () => {
    await act(async () => root.render(<OrganizationPublicActionContributions entryId="public-entry" fr />));
    expect(await host.textContent).toContain("Contributions publiques vérifiées");
    expect(host.textContent).toContain("0 kg");
    expect(host.textContent).toContain("Donnée inconnue");
    expect(fetch).toHaveBeenCalledWith(expect.stringContaining("view=directory_contributions"), expect.objectContaining({ cache: "no-store" }));
  });
  it("shows a fail closed error when the projection cannot be loaded", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false }));
    await act(async () => root.render(<OrganizationPublicActionContributions entryId="public-entry" fr />));
    expect(host.textContent).toContain("Contributions temporairement indisponibles.");
  });
});
