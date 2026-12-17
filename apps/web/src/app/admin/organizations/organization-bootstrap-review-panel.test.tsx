// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OrganizationBootstrapReviewPanel } from "./organization-bootstrap-review-panel";

const application = {
  entryId: "accepted-alpha",
  organizationName: "Entreprise Alpha",
  legalIdentity: "alpha-ref",
  organizationType: "entreprise" as const,
  applicantEmail: "owner@example.test",
  applicantAccountAvailable: true,
};

let host: HTMLDivElement;
let root: Root;
let getApplicationsResponses: Response[];
let getClaimsResponses: Response[];
let postResponses: Response[];

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  getApplicationsResponses = [
    new Response(JSON.stringify({ applications: [application], hasMore: true }), { status: 200 }),
    new Response(JSON.stringify({ applications: [], hasMore: false }), { status: 200 }),
  ];
  getClaimsResponses = [];
  postResponses = [];
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.includes("view=claims")) {
      return getClaimsResponses.shift() ?? new Response(JSON.stringify({ claims: [], hasMore: false }), { status: 200 });
    }
    if (init?.method === "POST") {
      return postResponses.shift() ?? new Response(JSON.stringify({ organizationId: "org-1", founderReportInitialized: false, pendingReportRecovery: false }), { status: 200 });
    }
    return getApplicationsResponses.shift() ?? new Response(JSON.stringify({ applications: [], hasMore: false }), { status: 200 });
  }));
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

async function render(locale: "fr" | "en" = "fr") {
  await act(async () => {
    root.render(<OrganizationBootstrapReviewPanel locale={locale} />);
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

describe("organization mandate review", () => {
  it("shows the bounded queue notice and blocks activation until an account and mandate are verified", async () => {
    await render();
    expect(host.textContent).toContain("Vérification du mandat");
    expect(host.textContent).toContain("Les 100 premières demandes sont affichées.");
    const select = host.querySelector("select") as HTMLSelectElement;
    const setSelect = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set;
    setSelect?.call(select, application.entryId);
    await act(async () => { select.dispatchEvent(new Event("change", { bubbles: true })); });
    const activate = [...host.querySelectorAll("button")].find((button) => button.textContent === "Vérifier et activer");
    expect(activate?.disabled).toBe(true);
    expect(host.textContent).toContain("alpha-ref");

    const checkbox = host.querySelector('input[type="checkbox"]') as HTMLInputElement;
    await act(async () => { checkbox.click(); });
    expect(activate?.disabled).toBe(false);
    await act(async () => {
      activate?.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    const postCall = vi.mocked(fetch).mock.calls.find(([, init]) => init?.method === "POST");
    expect(JSON.parse(String(postCall?.[1]?.body))).toMatchObject({
      entryId: "accepted-alpha", organizerRef: "alpha-ref", mandateVerified: true,
    });
    expect(host.textContent).toContain("Organisation activée.");
    expect(host.textContent).not.toContain("Entreprise Alpha");
  });

  it("does not allow activation when the applicant's Clerk account is unavailable", async () => {
    getApplicationsResponses = [new Response(JSON.stringify({ applications: [{ ...application, applicantAccountAvailable: false, applicantEmail: null }], hasMore: false }), { status: 200 })];
    await render("en");
    const select = host.querySelector("select") as HTMLSelectElement;
    const setSelect = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set;
    setSelect?.call(select, application.entryId);
    await act(async () => { select.dispatchEvent(new Event("change", { bubbles: true })); });
    expect(host.textContent).toContain("Account unavailable");
    expect((host.querySelector('input:not([type="checkbox"])') as HTMLInputElement).disabled).toBe(true);
    expect([...host.querySelectorAll("button")].find((button) => button.textContent === "Verify and activate")?.disabled).toBe(true);
  });

  it("shows a safe failure when the mandate activation is refused", async () => {
    getApplicationsResponses = [
      new Response(JSON.stringify({ applications: [application], hasMore: false }), { status: 200 }),
    ];
    postResponses = [
      new Response("{}", { status: 409 }),
    ];
    await render();
    const select = host.querySelector("select") as HTMLSelectElement;
    const setSelect = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set;
    setSelect?.call(select, application.entryId);
    await act(async () => { select.dispatchEvent(new Event("change", { bubbles: true })); });
    const checkbox = host.querySelector('input[type="checkbox"]') as HTMLInputElement;
    await act(async () => { checkbox.click(); });
    const activate = [...host.querySelectorAll("button")].find((button) => button.textContent === "Vérifier et activer");
    await act(async () => {
      activate?.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("Vérification ou activation refusée");
    expect(host.textContent).toContain("Entreprise Alpha");
  });

  it("keeps CleanMyMap in the refreshed queue when cleanMyMapFounderVerified is false and clears it once recovered", async () => {
    const cmmApplication = {
      entryId: "entry-cmm",
      organizationName: "CleanMyMap",
      legalIdentity: "cmm-ref",
      organizationType: "association" as const,
      applicantEmail: "founder@example.test",
      applicantAccountAvailable: true,
    };
    getApplicationsResponses = [
      new Response(JSON.stringify({ applications: [cmmApplication], hasMore: false }), { status: 200 }),
      new Response(JSON.stringify({ applications: [cmmApplication], hasMore: false }), { status: 200 }),
      new Response(JSON.stringify({ applications: [], hasMore: false }), { status: 200 }),
    ];
    postResponses = [
      new Response(JSON.stringify({ organizationId: "org-cmm", founderReportInitialized: false, pendingReportRecovery: true }), { status: 200 }),
      new Response(JSON.stringify({ organizationId: "org-cmm", founderReportInitialized: true, pendingReportRecovery: false }), { status: 200 }),
    ];

    await render();
    const select = host.querySelector("select") as HTMLSelectElement;
    const setSelect = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set;
    setSelect?.call(select, cmmApplication.entryId);
    await act(async () => { select.dispatchEvent(new Event("change", { bubbles: true })); });

    const checkboxes = [...host.querySelectorAll('input[type="checkbox"]')] as HTMLInputElement[];
    expect(checkboxes).toHaveLength(2);
    // Activate without checking founder checkbox
    await act(async () => { checkboxes[0]?.click(); });
    const activate = [...host.querySelectorAll("button")].find((button) => button.textContent === "Vérifier et activer");
    await act(async () => {
      activate?.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(host.textContent).toContain("le bilan environnemental 2027 reste non initialisé");
    expect(host.textContent).not.toContain("Organisation activée. Le déposant peut accéder à l’espace.");
    expect(host.textContent).toContain("CleanMyMap");

    // Now recover with both mandate and founder checkboxes checked
    const refreshedCheckboxes = [...host.querySelectorAll('input[type="checkbox"]')] as HTMLInputElement[];
    await act(async () => { refreshedCheckboxes[0]?.click(); refreshedCheckboxes[1]?.click(); });
    await act(async () => {
      activate?.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(host.textContent).toContain("Organisation activée. Le déposant peut accéder à l’espace.");
    expect(host.textContent).not.toContain("CleanMyMap · association");
  });

  it("distinguishes POST 200 + refresh failure from activation refusal and rejects malformed GET", async () => {
    getApplicationsResponses = [
      new Response(JSON.stringify({ applications: [application], hasMore: false }), { status: 200 }),
      new Response("{}", { status: 503 }),
    ];
    postResponses = [
      new Response(JSON.stringify({ organizationId: "org-1", founderReportInitialized: false, pendingReportRecovery: false }), { status: 200 }),
    ];

    await render();
    const select = host.querySelector("select") as HTMLSelectElement;
    const setSelect = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set;
    setSelect?.call(select, application.entryId);
    await act(async () => { select.dispatchEvent(new Event("change", { bubbles: true })); });
    const checkbox = host.querySelector('input[type="checkbox"]') as HTMLInputElement;
    await act(async () => { checkbox.click(); });
    const activate = [...host.querySelectorAll("button")].find((button) => button.textContent === "Vérifier et activer");
    await act(async () => {
      activate?.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(host.querySelector('[role="alert"]')?.textContent).toContain("l’actualisation de la file a échoué");
    expect(host.querySelector('[role="alert"]')?.textContent).not.toContain("Vérification ou activation refusée");
    expect(host.textContent).toContain("Entreprise Alpha");
  });

  it("rejects malformed GET on initial load instead of showing empty queue", async () => {
    getApplicationsResponses = [new Response(JSON.stringify({ applications: null }), { status: 200 })];
    await render();
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("Demandes temporairement indisponibles.");
  });

  it("supports directory claim approval with CleanMyMap founder verification and claim rejection", async () => {
    const claimItem = {
      claimId: "claim-1",
      entryId: "entry-cmm",
      name: "CleanMyMap",
      type: "association",
      legalIdentity: "cmm-ref",
      email: "founder@example.test",
      accountAvailable: true,
    };
    getClaimsResponses = [
      new Response(JSON.stringify({ claims: [claimItem], hasMore: false }), { status: 200 }),
    ];
    getApplicationsResponses = [
      new Response(JSON.stringify({ applications: [], hasMore: false }), { status: 200 }),
    ];
    postResponses = [
      new Response(JSON.stringify({ ok: true }), { status: 200 }),
    ];

    await render();
    const claimSelect = host.querySelector("select") as HTMLSelectElement;
    const setSelect = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set;
    setSelect?.call(claimSelect, claimItem.claimId);
    await act(async () => { claimSelect.dispatchEvent(new Event("change", { bubbles: true })); });

    const checkboxes = [...host.querySelectorAll('input[type="checkbox"]')] as HTMLInputElement[];
    await act(async () => { checkboxes[0]?.click(); checkboxes[1]?.click(); });
    const approveBtn = [...host.querySelectorAll("button")].find((button) => button.textContent === "Approuver");
    await act(async () => {
      approveBtn?.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    const postCall = vi.mocked(fetch).mock.calls.find(([, init]) => init?.method === "POST");
    expect(JSON.parse(String(postCall?.[1]?.body))).toMatchObject({
      claimId: "claim-1", approve: true, founderVerified: true, organizerRef: "cmm-ref",
    });
    expect(host.textContent).not.toContain("cmm-ref");
  });
});
