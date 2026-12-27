/** @vitest-environment jsdom */

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SpogomiVolunteerHelpProposalsPanel } from "./spogomi-volunteer-help-proposals-panel";
const testEmail = ["ada", "example.test"].join("@");

describe("SpogomiVolunteerHelpProposalsPanel", () => {
  beforeEach(() => { vi.clearAllMocks(); vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); });
  afterEach(() => vi.unstubAllGlobals());

  it("loads a private organizer queue and processes a decision without a public route", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ proposals: [{ id: "proposal-1", requesterClerkId: "user-1", contactFirstName: "Ada", contactLastName: "Lovelace", contactEmail: testEmail, contactPhone: null, helpType: "Accueil", motivation: "Aider l’équipe.", usefulSkills: "Organisation", cleanwalkExperience: "", status: "pending", decisionNote: null, createdAt: "2026-11-09T10:00:00.000Z" }] }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ proposal: { id: "proposal-1", requesterClerkId: "user-1", contactFirstName: "Ada", contactLastName: "Lovelace", contactEmail: testEmail, contactPhone: null, helpType: "Accueil", motivation: "Aider l’équipe.", usefulSkills: "Organisation", cleanwalkExperience: "", status: "accepted", decisionNote: null, createdAt: "2026-11-09T10:00:00.000Z" } }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => { root.render(<SpogomiVolunteerHelpProposalsPanel eventId="event-1" />); });
    await act(async () => { await new Promise((resolve) => window.setTimeout(resolve, 10)); });
    expect(container.textContent).toContain("Ada Lovelace");
    await act(async () => { (Array.from(container.querySelectorAll("button")).find((button) => button.textContent === "Retenir") as HTMLButtonElement).click(); });
    expect(fetchMock).toHaveBeenLastCalledWith("/api/spogomi/events/event-1/volunteer-help-proposals/review", expect.objectContaining({ method: "PATCH" }));
    await act(async () => root.unmount());
    container.remove();
  });

  it("shows a bounded load error and leaves a pending proposal unchanged after a refused decision", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: "File privée indisponible" }), { status: 503 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ proposals: [{ id: "proposal-2", requesterClerkId: "user-2", contactFirstName: "Grace", contactLastName: "Hopper", contactEmail: null, contactPhone: null, helpType: "Logistique", motivation: "Aider le jour J", usefulSkills: "Coordination", cleanwalkExperience: "", status: "pending", decisionNote: null, createdAt: "2026-11-09T10:00:00.000Z" }] }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: "Décision refusée" }), { status: 409 }));
    vi.stubGlobal("fetch", fetchMock);
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => { root.render(<SpogomiVolunteerHelpProposalsPanel eventId="event/encoded" />); });
    await act(async () => { await new Promise((resolve) => window.setTimeout(resolve, 10)); });
    expect(container.querySelector('[role="alert"]')?.textContent).toBe("File privée indisponible");
    expect(fetchMock).toHaveBeenCalledWith("/api/spogomi/events/event%2Fencoded/volunteer-help-proposals/review", { cache: "no-store" });

    await act(async () => { root.unmount(); });
    const retryRoot = createRoot(container);
    await act(async () => { retryRoot.render(<SpogomiVolunteerHelpProposalsPanel eventId="event-2" />); });
    await act(async () => { await new Promise((resolve) => window.setTimeout(resolve, 10)); });
    const reject = Array.from(container.querySelectorAll("button")).find((button) => button.textContent === "Refuser");
    await act(async () => { (reject as HTMLButtonElement).click(); await Promise.resolve(); });
    expect(container.querySelector('[role="alert"]')?.textContent).toBe("Décision refusée");
    expect(container.textContent).toContain("À traiter");
    await act(async () => retryRoot.unmount());
    container.remove();
  });

  it("renders a completed rejection note without offering pending-only actions", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ proposals: [{ id: "proposal-3", requesterClerkId: "user-3", contactFirstName: "Katherine", contactLastName: "Johnson", contactEmail: null, contactPhone: null, helpType: "Parcours", motivation: "Aider le public", usefulSkills: "Repérage", cleanwalkExperience: "Une édition", status: "rejected", decisionNote: "Effectif complet", createdAt: "2026-11-09T10:00:00.000Z" }] }), { status: 200 })));
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => { root.render(<SpogomiVolunteerHelpProposalsPanel eventId="event-3" />); });
    await act(async () => { await new Promise((resolve) => window.setTimeout(resolve, 10)); });
    expect(container.textContent).toContain("Refusée");
    expect(container.textContent).toContain("Note : Effectif complet");
    expect(container.querySelectorAll("button")).toHaveLength(0);
    await act(async () => root.unmount());
    container.remove();
  });

  it("falls back safely when list and decision responses are not JSON", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response("not-json", { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ proposals: [{ id: "proposal-4", requesterClerkId: "user-4", contactFirstName: "Dorothy", contactLastName: "Vaughan", contactEmail: null, contactPhone: null, helpType: "Accueil", motivation: "Aider", usefulSkills: "Coordination", cleanwalkExperience: "", status: "pending", decisionNote: null, createdAt: "2026-11-09T10:00:00.000Z" }] }), { status: 200 }))
      .mockResolvedValueOnce(new Response("not-json", { status: 503 }));
    vi.stubGlobal("fetch", fetchMock);
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => { root.render(<SpogomiVolunteerHelpProposalsPanel eventId="event-4" />); });
    await act(async () => { await new Promise((resolve) => window.setTimeout(resolve, 10)); });
    expect(container.textContent).toContain("Aucune proposition reçue.");
    await act(async () => { root.unmount(); });
    const retryRoot = createRoot(container);
    await act(async () => { retryRoot.render(<SpogomiVolunteerHelpProposalsPanel eventId="event-5" />); });
    await act(async () => { await new Promise((resolve) => window.setTimeout(resolve, 10)); });
    const reject = Array.from(container.querySelectorAll("button")).find((button) => button.textContent === "Refuser") as HTMLButtonElement;
    await act(async () => { reject.click(); });
    expect(container.querySelector('[role="alert"]')?.textContent).toBe("La décision n’a pas pu être enregistrée.");
    await act(async () => { retryRoot.unmount(); });
    container.remove();
  });
});
