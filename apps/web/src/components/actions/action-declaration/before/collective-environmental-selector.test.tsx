/** @vitest-environment jsdom */
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CollectiveEnvironmentalSelector } from "./collective-environmental-selector";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
let root: Root;
let host: HTMLDivElement;
const id = "00000000-0000-4000-8000-000000000001";
afterEach(async () => {
  if (root) await act(async () => root.unmount());
  host?.remove(); history.replaceState(null, "", "/"); vi.unstubAllGlobals();
});
function Harness() {
  const [value, setValue] = useState<{ reportId: string; publishAggregate: boolean } | null>(null);
  return <><CollectiveEnvironmentalSelector value={value} onChange={setValue} /><output>{JSON.stringify(value)}</output></>;
}
describe("collective action selection", () => {
  it("requires explicit linking and public aggregate consent", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({
      engagements: [{ id, organizationName: "Association", active: true, public: true, open: true }],
    }))));
    host = document.createElement("div"); document.body.appendChild(host); root = createRoot(host);
    await act(async () => root.render(<Harness />));
    const checks = () => [...host.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')];
    expect(host.querySelector("output")?.textContent).toBe("null");
    await act(async () => checks()[0].click());
    expect(JSON.parse(host.querySelector("output")!.textContent!)).toEqual({ reportId: id, publishAggregate: false });
    await act(async () => checks()[1].click());
    expect(JSON.parse(host.querySelector("output")!.textContent!)).toEqual({ reportId: id, publishAggregate: true });
    await act(async () => checks()[0].click());
    expect(host.querySelector("output")?.textContent).toBe("null");
  });
  it("does not link a duplicated action or override a personal report", async () => {
    history.replaceState(null, "", "/actions/new?aiBilan=" + id);
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({
      engagements: [{ id, organizationName: "Association", active: true, public: true, open: true }],
    }))));
    host = document.createElement("div"); document.body.appendChild(host); root = createRoot(host);
    await act(async () => root.render(<Harness />));
    expect(host.querySelector("input")).toBeNull();
    expect(host.querySelector("output")?.textContent).toBe("null");
  });
});
