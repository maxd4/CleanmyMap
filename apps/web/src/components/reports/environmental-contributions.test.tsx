// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EnvironmentalContributions } from "./environmental-contributions";
import { contributionSnapshot } from "@/lib/environmental-impact-estimator/environmental-contribution-contract";

const id = "00000000-0000-4000-8000-000000000001";
const goal = { id: "00000000-0000-4000-8000-000000000002", version: 1, title: "Plan" };
const snapshot = contributionSnapshot({ kind: "funding", status: "declared", date: "2026-12-15", scope: "operational",
  project: "goodplanet", offerId: "goodplanet", currency: "EUR", committedMinor: 10000, paidMinor: 5000 });
let root: Root, host: HTMLDivElement;
beforeEach(() => { host = document.createElement("div"); document.body.appendChild(host); root = createRoot(host); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
function control(label: string) {
  const found = [...host.querySelectorAll("label")].find(node => node.textContent?.startsWith(label));
  const element = found?.querySelector("input,select");
  if (!(element instanceof HTMLInputElement || element instanceof HTMLSelectElement)) throw Error("Missing " + label);
  return element;
}
async function change(label: string, value: string) {
  const element = control(label);
  const prototype = element instanceof HTMLInputElement ? HTMLInputElement.prototype : HTMLSelectElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(prototype, "value")?.set;
  if (!setter) throw Error();
  await act(async () => { setter.call(element, value); element.dispatchEvent(new Event(element instanceof HTMLInputElement ? "input" : "change", { bubbles: true })); });
}
async function click(label: string) {
  const button = [...host.querySelectorAll("button")].find(node => node.textContent?.includes(label));
  if (!button) throw Error("Missing " + label);
  await act(async () => button.click());
}
describe("environmental contributions workspace", () => {
  it("shows the paid amount and requests scoped history without exposing evidence", async () => {
    const fetch = vi.fn(async (url: string, init?: RequestInit) => init?.method === "POST" ? Response.json({ id })
      : url.includes("contribution-history") ? Response.json({ history: [{ version: 1, at: "2026-12-15", value: { status: "declared" } }] })
      : Response.json({ contributions: [{ id, version: 1, goalId: null, goalVersion: null, snapshot }] }));
    vi.stubGlobal("fetch", fetch);
    await act(async () => { root.render(<EnvironmentalContributions scope={{ kind: "organization", id }} locale="fr" goals={[goal]} />); });
    expect(host.textContent).toContain("50.00 EUR");
    expect(host.textContent).toContain("Affecter à Plan");
    expect(fetch.mock.calls[0][0]).toContain("organizationId=" + id);
    const details = host.querySelector("details")!;
    await act(async () => { details.open = true; details.dispatchEvent(new Event("toggle")); });
    expect(host.textContent).toContain("v1");
    expect(fetch.mock.calls.some(([url]) => url.includes("contribution-history"))).toBe(true);
  });
  it("does not submit a mutation without a reason and displays read failures", async () => {
    const fetch = vi.fn(async () => Response.json({}, { status: 403 }));
    vi.stubGlobal("fetch", fetch);
    await act(async () => { root.render(<EnvironmentalContributions scope={{ kind: "personal" }} locale="en" goals={[]} />); });
    expect(host.querySelector('[role="alert"]')).not.toBeNull();
    await act(async () => { host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it("submits a partial payment and preserves its request on a failed retry", async () => {
    let attempts = 0;
    const fetch = vi.fn(async (_url: string, init?: RequestInit) => init?.method === "POST"
      ? Response.json({ id }, { status: ++attempts === 1 ? 409 : 200 })
      : Response.json({ contributions: [] }));
    vi.stubGlobal("fetch", fetch);
    await act(async () => { root.render(<EnvironmentalContributions scope={{ kind: "personal" }} locale="en" goals={[goal]} />); });
    await change("Type", "funding");
    await change("Project tariff reference", "goodplanet");
    await change("Status", "declared");
    await change("Date", "2026-12-15");
    await change("Committed amount", "100");
    await change("Amount paid", "50,25");
    await change("Reason", "Donation");
    const submit = async () => act(async () => { host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
    await submit(); await submit();
    const writes = fetch.mock.calls.filter(([, init]) => init?.method === "POST").map(([, init]) => JSON.parse(String(init?.body)));
    expect(writes).toHaveLength(2);
    expect(writes[0]).toEqual(writes[1]);
    expect(writes[0].command.snapshot).toMatchObject({ kind: "funding", paidMinor: 5025, committedMinor: 10000, offerId: "goodplanet" });
  });
  it("corrects, allocates, revokes and transfers only with an explicit reason", async () => {
    const fetch = vi.fn(async (_url: string, init?: RequestInit) => init?.method === "POST" ? Response.json({ id })
      : Response.json({ contributions: [{ id, version: 1, goalId: null, goalVersion: null, snapshot }] }));
    vi.stubGlobal("fetch", fetch);
    await act(async () => { root.render(<EnvironmentalContributions scope={{ kind: "personal" }} locale="en" goals={[goal]} />); });
    await click("Correct");
    expect(host.textContent).toContain("Save correction");
    await click("Exit correction");
    await change("Reason", "Allocate");
    await click("Allocate to Plan");
    await change("Reason", "Cancel");
    await click("Cancel");
    await change("Destination organization", id);
    await change("Reason", "Transfer");
    await click("Transfer");
    const writes = fetch.mock.calls.filter(([, init]) => init?.method === "POST").map(([, init]) => JSON.parse(String(init?.body)).command);
    expect(writes.map(c => c.operation)).toEqual(["assign", "cancel", "transfer"]);
    expect(writes[2].destination).toEqual({ kind: "organization", id });
  });
  it("records a qualitative procedure and corrects an allocated contribution", async () => {
    const fetch = vi.fn(async (_url: string, init?: RequestInit) => init?.method === "POST" ? Response.json({ id })
      : Response.json({ contributions: [{ id, version: 3, goalId: goal.id, goalVersion: 1, snapshot }] }));
    vi.stubGlobal("fetch", fetch);
    await act(async () => { root.render(<EnvironmentalContributions scope={{ kind: "personal" }} locale="en" goals={[goal]} />); });
    await change("Reason", "Revoke");
    await click("Revoke allocation");
    await click("Correct");
    await change("Amount paid", "75");
    await change("Reason", "Correction");
    await act(async () => { host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
    const writes = fetch.mock.calls.filter(([, init]) => init?.method === "POST").map(([, init]) => JSON.parse(String(init?.body)).command);
    expect(writes[0].operation).toBe("unassign");
    expect(writes[1]).toMatchObject({ operation: "revise", expected: 3, snapshot: { paidMinor: 7500 } });
  });
  it("records a non-financial milestone without an inferred carbon result", async () => {
    const fetch = vi.fn(async (_url: string, init?: RequestInit) => init?.method === "POST" ? Response.json({ id })
      : Response.json({ contributions: [] }));
    vi.stubGlobal("fetch", fetch);
    await act(async () => { root.render(<EnvironmentalContributions scope={{ kind: "personal" }} locale="en" goals={[]} />); });
    await change("Catalogue contribution", "administration.environmental-procedure");
    await change("Status", "declared");
    await change("Milestone", "Submitted");
    await change("Reason", "Completed");
    await act(async () => { host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
    const write = fetch.mock.calls.find(([, init]) => init?.method === "POST");
    const body = JSON.parse(String(write?.[1]?.body));
    expect(body.command.snapshot).toMatchObject({ kind: "action", catalogId: "administration.environmental-procedure", milestone: "Submitted" });
    expect(body.command.snapshot).not.toHaveProperty("tariff");
  });
});
