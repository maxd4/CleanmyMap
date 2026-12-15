/** @vitest-environment jsdom */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MyEnvironmentalEngagements } from "./my-environmental-engagements";
import { PublicEnvironmentalReports } from "./organization-environmental-reports";

const auth = vi.hoisted(() => ({ isLoaded: true, userId: "invited" as string | null }));
vi.mock("@clerk/nextjs", () => ({ useAuth: () => auth }));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
let root: Root;
let host: HTMLDivElement;
const id = "11111111-1111-4111-8111-111111111111";
const row = { id, organizationName: "Private recipient", active: false, open: true, public: false };
function response(data: unknown, status = 200) { return { ok: status === 200, json: async () => data }; }
async function render(element: React.ReactNode) {
  await act(async () => { root.render(element); });
}
async function mount(element: React.ReactNode) {
  host = document.createElement("div"); document.body.appendChild(host); root = createRoot(host);
  await render(element);
}
async function click() {
  const button = host.querySelector("button");
  if (!button) throw Error("missing button");
  await act(async () => { button.click(); });
}
afterEach(async () => {
  if (root) await act(async () => root.unmount());
  host?.remove(); vi.unstubAllGlobals(); auth.userId = "invited"; auth.isLoaded = true;
});
describe("private environmental engagements", () => {
  it("joins and leaves an invitation via the authenticated API", async () => {
    let active = false;
    const fetcher = vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === "POST") { active = JSON.parse(String(init.body)).active; return response({ ok: true }); }
      return response({ engagements: [{ ...row, active }] });
    });
    vi.stubGlobal("fetch", fetcher);
    await mount(<MyEnvironmentalEngagements locale="fr" />);
    expect(host.textContent).toContain("Private recipient");
    await click(); expect(host.textContent).toContain("Quitter cet engagement");
    await click(); expect(host.textContent).toContain("Rejoindre cet engagement");
    expect(fetcher.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(2);
  });
  it("clears private results on account change and sign-out, including revoked invitations", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(response({ engagements: [row] }))
      .mockResolvedValue(response({ engagements: [] })));
    await mount(<MyEnvironmentalEngagements locale="en" />);
    expect(host.textContent).toContain("Private recipient");
    auth.userId = "other"; await render(<MyEnvironmentalEngagements locale="en" />);
    expect(host.textContent).not.toContain("Private recipient");
    auth.userId = null; await render(<MyEnvironmentalEngagements locale="en" />);
    expect(host.textContent).toBe("");
  });
  it("allows leaving a closed active commitment and handles denied requests", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(response({ engagements: [{ ...row, active: true, open: false }] }))
      .mockResolvedValue(response(null, 403)));
    await mount(<MyEnvironmentalEngagements locale="en" />);
    expect(host.textContent).toContain("Leave this commitment");
    await click(); expect(host.querySelector('[role="alert"]')).not.toBeNull();
    expect(host.textContent).not.toContain("Private recipient");
  });
  it("retries a failed read without retaining private rows", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(response(null, 403))
      .mockResolvedValueOnce(response({ engagements: [row] })));
    await mount(<MyEnvironmentalEngagements locale="en" />);
    expect(host.querySelector('[role="alert"]')).not.toBeNull();
    await click();
    expect(host.textContent).toContain("Private recipient");
    expect(host.querySelector('[role="alert"]')).toBeNull();
  });
  it("ignores a late response from the previous account", async () => {
    let finish!: (value: ReturnType<typeof response>) => void;
    const late = new Promise<ReturnType<typeof response>>(resolve => { finish = resolve; });
    vi.stubGlobal("fetch", vi.fn().mockReturnValueOnce(late).mockResolvedValue(response({ engagements: [] })));
    await mount(<MyEnvironmentalEngagements locale="fr" />);
    auth.userId = "other"; await render(<MyEnvironmentalEngagements locale="fr" />);
    await act(async () => { finish(response({ engagements: [row] })); });
    expect(host.textContent).not.toContain("Private recipient");
  });
  it("never fetches private engagements from the public catalogue", async () => {
    const fetcher = vi.fn().mockResolvedValue(response({ reports: [], goals: [] }));
    vi.stubGlobal("fetch", fetcher);
    await mount(<PublicEnvironmentalReports section="engagements" />);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(String(fetcher.mock.calls[0]?.[0])).toContain("/public");
  });
});
