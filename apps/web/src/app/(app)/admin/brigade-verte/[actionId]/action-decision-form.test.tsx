// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ActionDecisionForm } from "./action-decision-form";
import { ActionQualificationForm, ActionRevocationForm } from "./action-decision-forms";

const refreshMock = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: refreshMock }) }));

function setControlValue(element: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(element), "value")?.set;
  setter?.call(element, value);
  element.dispatchEvent(new Event("input", { bubbles: true }));
}

describe("Brigade Verte decision form", () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    vi.clearAllMocks();
    vi.stubGlobal("fetch", vi.fn());
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });

  it("keeps qualification blocked until the action is eligible and the check is confirmed", async () => {
    await act(async () => root.render(<ActionDecisionForm actionId="action-1" isCurrentlyActive={false} isEligible={false} />));
    const submit = host.querySelector("button[type=submit]");
    expect(host.textContent).toContain("ne satisfait pas actuellement tous les critères");
    expect(submit?.hasAttribute("disabled")).toBe(true);
  });

  it("requires a qualification identifier before revocation", async () => {
    await act(async () => root.render(<ActionDecisionForm actionId="action-1" isCurrentlyActive isEligible />));
    const form = host.querySelector("form");
    if (!form) throw new Error("Expected the revocation form.");
    await act(async () => form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
    expect(host.textContent).toContain("Identifiant de qualification manquant.");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("submits a confirmed HTTPS qualification and refreshes the route", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({}) });
    vi.stubGlobal("fetch", fetchMock);
    await act(async () => root.render(<ActionDecisionForm actionId="action-1" isCurrentlyActive={false} isEligible />));
    const url = host.querySelector('input[type="url"]');
    const reason = host.querySelector("textarea");
    const confirmation = host.querySelector('input[type="checkbox"]');
    const form = host.querySelector("form");
    if (!(url instanceof HTMLInputElement) || !(reason instanceof HTMLTextAreaElement)
      || !(confirmation instanceof HTMLInputElement) || !form) {
      throw new Error("Expected the qualification controls.");
    }
    await act(async () => {
      setControlValue(url, "https://example.test/brigade-verte");
      setControlValue(reason, "Convention vérifiée");
      confirmation.click();
    });
    await act(async () => form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
    expect(fetchMock).toHaveBeenCalledWith("/api/admin/brigade-verte", expect.objectContaining({
      method: "POST",
      body: JSON.stringify({
        action: "qualify",
        actionId: "action-1",
        justificationUrl: "https://example.test/brigade-verte",
        qualificationReason: "Convention vérifiée",
      }),
    }));
    expect(refreshMock).toHaveBeenCalledTimes(1);
  });

  it("submits a confirmed revocation with its qualification identifier", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({}) });
    vi.stubGlobal("fetch", fetchMock);
    await act(async () => root.render(<ActionDecisionForm actionId="action-1" isCurrentlyActive qualificationId="qualification-1" isEligible />));
    const reason = host.querySelector("textarea");
    const confirmation = host.querySelector('input[type="checkbox"]');
    const form = host.querySelector("form");
    if (!(reason instanceof HTMLTextAreaElement) || !(confirmation instanceof HTMLInputElement) || !form) {
      throw new Error("Expected revocation controls.");
    }
    await act(async () => {
      setControlValue(reason, "Justificatif invalide");
      confirmation.click();
    });
    await act(async () => form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
    expect(fetchMock).toHaveBeenCalledWith("/api/admin/brigade-verte", expect.objectContaining({
      method: "POST",
      body: JSON.stringify({ action: "revoke", qualificationId: "qualification-1", revocationReason: "Justificatif invalide" }),
    }));
    expect(refreshMock).toHaveBeenCalledTimes(1);
  });

  it("renders both shared form contracts", () => {
    const onConfirmedChange = vi.fn();
    const onSubmit = vi.fn();
    const onReasonChange = vi.fn();
    const onJustificationUrlChange = vi.fn();
    const qualification = <ActionQualificationForm
      justificationUrl=""
      reason=""
      confirmed={false}
      eligible={true}
      requalifying={false}
      isSubmitting={false}
      onJustificationUrlChange={onJustificationUrlChange}
      onReasonChange={onReasonChange}
      onConfirmedChange={onConfirmedChange}
      onSubmit={onSubmit}
    />;
    const revocation = <ActionRevocationForm
      reason=""
      confirmed={false}
      isSubmitting={false}
      onReasonChange={onReasonChange}
      onConfirmedChange={onConfirmedChange}
      onSubmit={onSubmit}
    />;
    expect(renderToStaticMarkup(qualification)).toContain("URL HTTPS justificative");
    expect(renderToStaticMarkup(revocation)).toContain("Motif de révocation motivée");
  });
});
