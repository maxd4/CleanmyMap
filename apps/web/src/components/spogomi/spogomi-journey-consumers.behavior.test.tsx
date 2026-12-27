/** @vitest-environment jsdom */

import * as React from "react";
import { act, create, type ReactTestInstance } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const authState = vi.hoisted(() => ({ isLoaded: true, isSignedIn: true, userId: "user-1" as string | null }));
const routerState = vi.hoisted(() => ({ replace: vi.fn() }));

vi.mock("@clerk/nextjs", () => ({ useAuth: () => authState }));
vi.mock("next/link", () => ({ default: ({ children, ...props }: React.PropsWithChildren<Record<string, unknown>>) => React.createElement("a", props, children) }));
vi.mock("next/navigation", () => ({ useRouter: () => routerState }));
vi.mock("lucide-react", () => ({ Award: () => null, Download: () => null, Gavel: () => null, LockKeyhole: () => null }));
vi.mock("@/components/ui/cmm-button", () => ({ CmmButton: ({ children, href, loading, tone, size, variant, ...props }: React.PropsWithChildren<Record<string, unknown>>) => { void loading; void tone; void size; void variant; return href ? React.createElement("a", { ...props, href }, children) : React.createElement("button", props, children); } }));
vi.mock("@/components/ui/cmm-card", () => ({ CmmCard: ({ children, ...props }: React.PropsWithChildren<Record<string, unknown>>) => React.createElement("div", props, children) }));
vi.mock("@/components/ui/cmm-disclosure", () => ({ CmmDisclosure: ({ children, summary }: React.PropsWithChildren<{ summary: string }>) => React.createElement("details", null, React.createElement("summary", null, summary), children) }));
vi.mock("@/components/ui/page-header", () => ({ PageHeader: ({ title }: { title: string }) => React.createElement("h1", null, title) }));

import { SpogomiTeamApplicationCard } from "./spogomi-team-application-card";
import { SpogomiTeamApplicationsPanel } from "./spogomi-team-applications-panel";
import { SpogomiTeamJoinButton } from "./spogomi-team-join-button";
import { SpogomiAdmissionRequestCard } from "./spogomi-admission-request-card";
import { SpogomiVolunteerContributionsCard } from "./spogomi-volunteer-contributions-card";
import { SpogomiAdmissionRequestsPanel } from "./spogomi-admission-requests-panel";
import { SpogomiIdentityAssistanceInvitation } from "./spogomi-identity-assistance-invitation";
import { SpogomiVolunteerAttestationPanel } from "./spogomi-volunteer-attestation-panel";
import { SpogomiRegistrationQuiz } from "./spogomi-registration-quiz";
import { SpogomiRegistrationReadinessCard } from "./spogomi-registration-readiness-card";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const flush = async () => { await new Promise<void>((resolve) => setTimeout(resolve, 0)); for (let index = 0; index < 8; index += 1) await Promise.resolve(); };
const text = (node: ReactTestInstance) => React.Children.toArray(node.props.children).filter((child): child is string => typeof child === "string").join("");
function button(renderer: ReturnType<typeof create>, label: string) {
  const found = renderer.root.findAll((node) => node.type === "button" && text(node).includes(label))[0];
  expect(found, `button: ${label}; rendered=${JSON.stringify(renderer.toJSON())}`).toBeTruthy();
  return found!;
}
function change(node: ReactTestInstance, value: string) { act(() => { node.props.onChange({ target: { value } }); }); }

afterEach(() => vi.unstubAllGlobals());
beforeEach(() => {
  authState.isLoaded = true;
  authState.isSignedIn = true;
  authState.userId = "user-1";
  routerState.replace.mockReset();
  vi.stubGlobal("window", { setTimeout, clearTimeout, location: { pathname: "/spogomi/event-1", search: "" } });
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, self: globalThis });
});

describe("SPOGOMI candidature collective", () => {
  const config = { enabled: true, maximumSelectedTeams: null, questions: [{ id: "motivation", prompt: "Pourquoi ?", required: true, critical: false, kind: "text" as const }], revision: 3 };

  it("submits the actual team application payload and refreshes the account list", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(json({ applications: [] }))
      .mockResolvedValueOnce(json({ application: { id: "application-1" } }, 201))
      .mockResolvedValueOnce(json({ applications: [{ id: "application-1", team_name: "Équipe Alpha", status: "submitted", submitted_at: "2026-06-01" }] }));
    vi.stubGlobal("fetch", fetchMock);
    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<SpogomiTeamApplicationCard eventId="event-1" divisions={[{ id: "world", label: "World Cup" }, { id: "casual", label: "Casual" }]} config={config} isAuthenticated signInHref="/sign-in" applicationOpen />); });
    await act(flush);
    const inputs = renderer.root.findAllByType("input");
    change(inputs[0]!, "Équipe Alpha");
    change(renderer.root.findByType("select"), "world");
    for (const [index, name] of ["Ada", "Grace", "Katherine"].entries()) change(inputs[index + 1]!, name);
    act(() => { inputs[4]!.props.onChange({ target: { checked: true } }); });
    change(renderer.root.findAllByType("textarea")[0]!, "Une réponse argumentée");
    change(renderer.root.findAllByType("textarea")[1]!, "Défi collectif réalisé");
    const file = new File(["synthetic"], "challenge.webp", { type: "image/webp" });
    act(() => { renderer.root.findAllByType("input").find((input) => input.props.type === "file")!.props.onChange({ target: { files: [file] } }); });
    await act(async () => { renderer.root.findByType("form").props.onSubmit({ preventDefault: vi.fn() }); await flush(); });
    const post = fetchMock.mock.calls.find((call) => (call[1] as RequestInit | undefined)?.method === "POST");
    expect(post).toBeTruthy();
    const payload = (post?.[1] as RequestInit).body as FormData;
    expect(payload.get("divisionId")).toBe("world");
    expect(payload.get("teamName")).toBe("Équipe Alpha");
    expect(JSON.parse(String(payload.get("members"))).map((member: { name: string }) => member.name)).toEqual(["Ada", "Grace", "Katherine"]);
    expect(payload.get("membersConsent")).toBe("yes");
    expect(payload.get("photo")).toBe(file);
    expect(JSON.stringify(renderer.toJSON())).toContain("À examiner");
    await act(async () => { renderer.unmount(); });
  });

  it("blocks missing private evidence and withdraws a submitted application", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(json({ applications: [{ id: "application-1", team_name: "Équipe Alpha", status: "submitted", submitted_at: "2026-06-01" }] }))
      .mockResolvedValueOnce(json({}, 500))
      .mockResolvedValueOnce(json({ ok: true }));
    vi.stubGlobal("fetch", fetchMock);
    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<SpogomiTeamApplicationCard eventId="event-1" divisions={[{ id: "world", label: "World Cup" }]} config={config} isAuthenticated signInHref="/sign-in" applicationOpen />); });
    await act(flush);
    await act(async () => { renderer.root.findByType("form").props.onSubmit({ preventDefault: vi.fn() }); });
    expect(renderer.root.findByProps({ role: "alert" }).props.children).toBe("Ajoutez la photo privée du défi collectif.");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await act(async () => { button(renderer, "Retirer").props.onClick(); await flush(); });
    expect(renderer.root.findByProps({ role: "alert" }).props.children).toBe("La candidature n’a pas pu être envoyée.");
    await act(async () => { button(renderer, "Retirer").props.onClick(); await flush(); });
    expect(fetchMock.mock.calls[1]?.[1]).toMatchObject({ method: "DELETE" });
    expect(JSON.parse(String((fetchMock.mock.calls[1]?.[1] as RequestInit).body))).toEqual({ applicationId: "application-1" });
    expect(JSON.stringify(renderer.toJSON())).toContain("Retirée");
    await act(async () => { renderer.unmount(); });
  });

  it("keeps application form values after an API refusal and uses a safe fallback for malformed errors", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(json({ applications: [] })).mockResolvedValueOnce(json({ error: "Limite de candidatures atteinte" }, 409)).mockResolvedValueOnce(json({}, 500));
    vi.stubGlobal("fetch", fetchMock);
    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<SpogomiTeamApplicationCard eventId="event-1" divisions={[{ id: "world", label: "World Cup" }]} config={config} isAuthenticated signInHref="/sign-in" applicationOpen />); });
    await act(flush);
    const inputs = renderer.root.findAllByType("input");
    change(inputs[0]!, "Équipe Gamma");
    change(inputs[1]!, "Ada"); change(inputs[2]!, "Grace"); change(inputs[3]!, "Katherine");
    act(() => { inputs[4]!.props.onChange({ target: { checked: true } }); });
    change(renderer.root.findAllByType("textarea")[0]!, "Réponse à la question");
    change(renderer.root.findAllByType("textarea")[1]!, "Défi collectif documenté");
    act(() => { renderer.root.findAllByType("input").find((input) => input.props.type === "file")!.props.onChange({ target: { files: [new File(["preuve"], "preuve.png", { type: "image/png" })] } }); });
    await act(async () => { renderer.root.findByType("form").props.onSubmit({ preventDefault: vi.fn() }); await flush(); });
    expect(renderer.root.findByProps({ role: "alert" }).props.children).toBe("Limite de candidatures atteinte");
    expect(renderer.root.findAllByType("input")[0]?.props.value).toBe("Équipe Gamma");
    await act(async () => { renderer.root.findByType("form").props.onSubmit({ preventDefault: vi.fn() }); await flush(); });
    expect(renderer.root.findByProps({ role: "alert" }).props.children).toBe("La candidature n’a pas pu être envoyée.");
    await act(async () => { renderer.unmount(); });
  });

  it("keeps converted and closed applications read-only and reports account status failures", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(json({ applications: [{ id: "application-2", team_name: "Équipe Gamma", status: "converted", submitted_at: "2026-06-01" }] })));
    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<SpogomiTeamApplicationCard eventId="event-1" divisions={[]} config={config} isAuthenticated signInHref="/sign-in" applicationOpen={false} />); });
    await act(flush);
    expect(JSON.stringify(renderer.toJSON())).toContain("Une nouvelle candidature collective n’est pas possible");
    expect(JSON.stringify(renderer.toJSON())).toContain("La période de candidature collective est fermée");
    expect(renderer.root.findAllByType("form")).toHaveLength(0);
    await act(async () => { renderer.unmount(); });
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("Compte indisponible")));
    let failed!: ReturnType<typeof create>;
    act(() => { failed = create(<SpogomiTeamApplicationCard eventId="event-1" divisions={[]} config={config} isAuthenticated signInHref="/sign-in" applicationOpen />); });
    await act(flush);
    expect(failed.root.findByProps({ role: "alert" }).props.children).toBe("Compte indisponible");
    await act(async () => { failed.unmount(); });
    authState.isSignedIn = false;
    let anonymous!: ReturnType<typeof create>;
    act(() => { anonymous = create(<SpogomiTeamApplicationCard eventId="event-1" divisions={[]} config={config} isAuthenticated={false} signInHref="/sign-in" applicationOpen />); });
    expect(JSON.stringify(anonymous.toJSON())).toContain("Connectez-vous pour déposer une candidature collective");
    await act(async () => { anonymous.unmount(); });
  });

  it("keeps review read failures visible and submits configuration and decisions with revision guards", async () => {
    const app = { id: "review-1", divisionId: "world", teamName: "Équipe Beta", referrerClerkId: "synthetic-ref", members: [{ memberId: "m1", name: "Ada" }], answers: {}, questionnaireVersion: "v1", questionnaireSnapshot: [], challengeDurationMinutes: 30, challengeComment: "Défi", challengePhotoUrl: null, challengePhotoDeleted: true, status: "submitted", revision: 4, selectedTeamId: null, rosterMembers: [], submittedAt: "2026-06-01T10:00:00Z", decisions: [{ decision: "submitted", team_challenge_decision: "pending", team_challenge_reason: null, reason: "Dossier reçu", actor_clerk_id: "synthetic-reviewer", decided_at: "2026-06-01T10:01:00Z" }] };
    const appWithPhoto = { ...app, id: "review-2", teamName: "Équipe Delta", challengePhotoUrl: "https://example.test/private-photo", challengePhotoDeleted: false, status: "reviewed" };
    const appWithoutPhoto = { ...app, id: "review-3", teamName: "Équipe Epsilon", challengePhotoDeleted: false, status: "reviewed" };
    const fetchMock = vi.fn()
      .mockRejectedValueOnce(new Error("API indisponible"))
      .mockResolvedValueOnce(json({ config, applications: [app, appWithPhoto, appWithoutPhoto] }))
      .mockResolvedValueOnce(json({ error: "Révision périmée" }, 409))
      .mockResolvedValueOnce(json({ ok: true }))
      .mockResolvedValueOnce(json({ config, applications: [app] }))
      .mockResolvedValueOnce(json({ conversion: { compositionRevision: 9 } }))
      .mockResolvedValueOnce(json({ config, applications: [{ ...app, status: "selected" }] }))
      .mockResolvedValueOnce(json({ conversion: { compositionRevision: 10 } }))
      .mockResolvedValueOnce(json({ config, applications: [{ ...app, status: "selected", selectedTeamId: "team-1" }] }));
    vi.stubGlobal("fetch", fetchMock);
    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<SpogomiTeamApplicationsPanel eventId="event/1" compositionRevision={8} />); });
    await act(flush);
    expect(renderer.root.findByProps({ role: "alert" }).props.children).toBe("API indisponible");
    act(() => { renderer.update(<SpogomiTeamApplicationsPanel eventId="event/2" compositionRevision={8} />); });
    await act(flush);
    expect(JSON.stringify(renderer.toJSON())).toContain("Photo privée supprimée conformément à la durée de conservation.");
    expect(JSON.stringify(renderer.toJSON())).toContain("Photo privée indisponible.");
    expect(JSON.stringify(renderer.toJSON())).toContain('"submitted"');
    expect(JSON.stringify(renderer.toJSON())).toContain("Consulter la photo privée (lien temporaire)");
    expect(renderer.root.findAllByProps({ role: "status" })[0]?.props.children).toBe("Détails du questionnaire non disponibles pour cette ancienne demande.");
    await act(async () => { button(renderer, "Ajouter une question").props.onClick(); });
    const questionFields = renderer.root.findAllByType("textarea");
    change(questionFields[1]!, "Question de sélection");
    expect(button(renderer, "Enregistrer la configuration").props.disabled, `questions=${JSON.stringify(renderer.root.findAllByType("textarea").map((field) => field.props.value))}`).toBe(false);
    const checkboxes = renderer.root.findAllByType("input").filter((input) => input.props.type === "checkbox");
    act(() => { checkboxes[1]!.props.onChange({ target: { checked: false } }); checkboxes[2]!.props.onChange({ target: { checked: true } }); });
    await act(async () => { button(renderer, "Enregistrer la configuration").props.onClick(); await flush(); });
    expect(renderer.root.findByProps({ role: "alert" }).props.children).toBe("Révision périmée");
    await act(async () => { button(renderer, "Enregistrer la configuration").props.onClick(); await flush(); });
    const configure = fetchMock.mock.calls.find((call) => (call[1] as RequestInit | undefined)?.method === "PATCH");
    expect(JSON.parse(String((configure?.[1] as RequestInit).body))).toMatchObject({ operation: "configure", expectedRevision: 3 });
    const appSelect = renderer.root.findAllByType("select").at(-1)!;
    change(appSelect, "approved");
    const decisionTextareas = renderer.root.findAllByType("textarea");
    change(decisionTextareas.at(-2)!, "Défi vérifié auprès de la source");
    change(decisionTextareas.at(-1)!, "Dossier complet et conforme");
    await act(async () => { button(renderer, "Sélectionner").props.onClick(); await flush(); });
    const decision = fetchMock.mock.calls.filter((call) => (call[1] as RequestInit | undefined)?.method === "PATCH")[2];
    expect(JSON.parse(String((decision?.[1] as RequestInit).body))).toMatchObject({ applicationId: "review-1", decision: "selected", expectedRevision: 4 });
    await act(async () => { button(renderer, "Créer l’équipe dans le roster officiel").props.onClick(); await flush(); });
    const convert = fetchMock.mock.calls.filter((call) => (call[1] as RequestInit | undefined)?.method === "PATCH")[3];
    expect(JSON.parse(String((convert?.[1] as RequestInit).body))).toMatchObject({ operation: "convert", applicationId: "review-1", expectedCompositionRevision: 9 });
    expect(JSON.stringify(renderer.toJSON())).toContain("Roster créé · équipe ");
    expect(JSON.stringify(renderer.toJSON())).toContain('"team-1"');
    await act(async () => { renderer.unmount(); });
  });
});

describe("SPOGOMI demandes d’inscription", () => {
  it("keeps join actions usable when the server returns unreadable JSON", async () => {
    const unreadable = { ok: true, json: () => Promise.reject(new Error("JSON invalide")) };
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(unreadable).mockResolvedValueOnce(unreadable));
    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<SpogomiTeamJoinButton eventId="event-1" teamId="team-1" availablePlaces={2} signInHref="/sign-in" />); });
    await act(flush);
    await act(async () => { button(renderer, "Rejoindre cette équipe").props.onClick(); await flush(); });
    expect(button(renderer, "Rejoindre cette équipe")).toBeTruthy();
    expect(renderer.root.findAll((node) => node.props.role === "alert")).toHaveLength(0);
    await act(async () => { renderer.unmount(); });

    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(json({ request: { id: "join-2", status: "pending" } })).mockResolvedValueOnce(unreadable));
    act(() => { renderer = create(<SpogomiTeamJoinButton eventId="event-1" teamId="team-2" availablePlaces={2} signInHref="/sign-in" />); });
    await act(flush);
    await act(async () => { button(renderer, "Annuler la demande").props.onClick(); await flush(); });
    expect(JSON.stringify(renderer.toJSON())).not.toContain("En attente de validation administrative");
    await act(async () => { renderer.unmount(); });
  });

  it("treats an unreadable admission-list response as an empty list", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: () => Promise.reject(new Error("JSON invalide")) }));
    let renderer!: ReturnType<typeof create>;
    act(() => {
      renderer = create(<SpogomiAdmissionRequestCard eventId="event-1" lifecycle="upcoming" signInHref="/sign-in" registrationReadinessReady={false} initialQuizProofs={{ world: "quiz-v2", casual: "quiz-v1" }} initialQuizProofsOwnerId="user-1" divisions={[{ id: "casual", type: "casual", directRegistrationAvailable: true }, { id: "world", type: "world_cup", directRegistrationAvailable: true }]} />);
    });
    await act(flush);
    expect(JSON.stringify(renderer.toJSON())).toContain("inscriptions ne peuvent pas être ouvertes");
    expect(renderer.root.findAll((node) => node.props.role === "alert")).toHaveLength(0);
    await act(async () => { renderer.unmount(); });
  });
});

describe("SPOGOMI parcours utilisateur", () => {
  it("keeps registration opening gated, navigates to the matching division and saves only the edited policy", async () => {
    const action = vi.fn().mockResolvedValue({ ok: true });
    const navigateChecklist = vi.fn();
    const readiness = {
      eventId: "event-1", ready: true, policy: { minorsApplicable: false, capacity: null, safetyInstructions: "", safetyInstructionsVerified: false, organizationContact: "", organizationContactVerified: false, assistanceProcedure: "", assistanceProcedureVerified: false, minorInformation: "", minorInformationVerified: false },
      editionItems: [{ id: "safety", label: "Consignes", status: "complete" as const, required: true, href: "#safety" }],
      divisions: [{ divisionId: "world", divisionType: "world_cup" as const, ready: true, items: [{ id: "schedule", label: "Horaires", status: "complete" as const, required: true, href: "#schedule" }] }],
    };
    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<SpogomiRegistrationReadinessCard eventId="event-1" state="draft" publicVisibility="published" readiness={readiness} busy={false} action={action} navigateChecklist={navigateChecklist} />); });
    const checklistLink = renderer.root.findAllByType("a").find((link) => link.props.href === "#schedule")!;
    act(() => { checklistLink.props.onClick({ preventDefault: vi.fn() }); });
    expect(navigateChecklist).toHaveBeenCalledWith("#schedule", "world");
    const inputs = renderer.root.findAllByType("input");
    change(inputs[0]!, "18");
    act(() => { inputs[1]!.props.onChange({ target: { checked: true } }); });
    expect(renderer.root.findAllByType("textarea")).toHaveLength(4);
    const policyFields = renderer.root.findAllByType("textarea");
    change(policyFields[0]!, "Porter un gilet visible");
    change(policyFields[1]!, "Contacter l’équipe organisatrice");
    change(policyFields[2]!, "Appeler le point d’accueil");
    change(policyFields[3]!, "Autorisation du représentant légal");
    const verified = renderer.root.findAllByType("input").filter((input) => input.props.type === "checkbox");
    act(() => { verified.forEach((input) => input.props.onChange({ target: { checked: true } })); });
    await act(async () => { button(renderer, "Ouvrir les inscriptions").props.onClick(); await flush(); });
    expect(action).toHaveBeenCalledWith("/api/spogomi/events/event-1/registration/open", { method: "POST" });
    await act(async () => { button(renderer, "Enregistrer la préparation").props.onClick(); await flush(); });
    const saved = action.mock.calls.find((call) => String(call[0]).endsWith("/events/event-1"));
    expect(saved?.[1]).toMatchObject({ method: "PATCH" });
    expect(JSON.parse(String(saved?.[1]?.body)).registrationPolicy).toMatchObject({ capacity: "18", safetyInstructions: "Porter un gilet visible", organizationContact: "Contacter l’équipe organisatrice", assistanceProcedure: "Appeler le point d’accueil", minorInformation: "Autorisation du représentant légal", minorsApplicable: true, safetyInstructionsVerified: true, organizationContactVerified: true, assistanceProcedureVerified: true, minorInformationVerified: true });
    await act(async () => { renderer.unmount(); });
  });

  it("loads, sends and cancels a team join request and exposes the closed-team state", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(json({ request: null })).mockResolvedValueOnce(json({ request: { id: "join-1", status: "pending" } })).mockResolvedValueOnce(json({ request: { id: "join-1", status: "cancelled" } })).mockResolvedValueOnce(json({ request: { id: "join-1", status: "approved" } }));
    vi.stubGlobal("fetch", fetchMock);
    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<SpogomiTeamJoinButton eventId="event/1" teamId="team 1" availablePlaces={1} signInHref="/sign-in" />); });
    await act(flush);
    await act(async () => { button(renderer, "Rejoindre cette équipe").props.onClick(); await flush(); });
    expect(JSON.stringify(renderer.toJSON())).toContain("En attente de validation administrative");
    await act(async () => { button(renderer, "Annuler la demande").props.onClick(); await flush(); });
    expect(fetchMock.mock.calls.map((call) => (call[1] as RequestInit | undefined)?.method ?? "GET")).toEqual(["GET", "POST", "DELETE"]);
    expect(JSON.stringify(renderer.toJSON())).toContain("Rejoindre cette équipe");
    await act(async () => { button(renderer, "Rejoindre cette équipe").props.onClick(); await flush(); });
    expect(fetchMock.mock.calls.map((call) => (call[1] as RequestInit | undefined)?.method ?? "GET")).toEqual(["GET", "POST", "DELETE", "POST"]);
    expect(renderer.root.findByProps({ role: "status" }).props.children).toBe("Rattachement accepté");
    await act(async () => { renderer.unmount(); });
    let closed!: ReturnType<typeof create>;
    act(() => { closed = create(<SpogomiTeamJoinButton eventId="event-1" teamId="team-1" availablePlaces={0} signInHref="/sign-in" />); });
    expect(closed.root.findByProps({ role: "status" }).props.children).toBe("Cette équipe n’a plus de place disponible.");
    await act(async () => { closed.unmount(); });
  });

  it("renders each terminal team-join state and announces a failed status load", async () => {
    authState.isLoaded = false;
    let loading!: ReturnType<typeof create>;
    act(() => { loading = create(<SpogomiTeamJoinButton eventId="event-1" teamId="team-1" availablePlaces={null} signInHref="/sign-in" />); });
    expect(loading.root.findByType("button").props.disabled).toBe(true);
    await act(async () => { loading.unmount(); });
    authState.isLoaded = true;
    for (const [status, label] of [["approved", "Rattachement accepté"], ["rejected", "Demande refusée"]] as const) {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue(json({ request: { id: "join-1", status } })));
      let renderer!: ReturnType<typeof create>;
      act(() => { renderer = create(<SpogomiTeamJoinButton eventId="event-1" teamId="team-1" availablePlaces={null} signInHref="/sign-in" />); });
      await act(flush);
      expect(renderer.root.findByProps({ role: "status" }).props.children).toBe(label);
      await act(async () => { renderer.unmount(); });
    }
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("Lecture impossible")));
    let failed!: ReturnType<typeof create>;
    act(() => { failed = create(<SpogomiTeamJoinButton eventId="event-1" teamId="team-1" availablePlaces={null} signInHref="/sign-in" />); });
    await act(flush);
    expect(failed.root.findByProps({ role: "alert" }).props.children).toBe("Lecture impossible");
    await act(async () => { button(failed, "Rejoindre cette équipe").props.onClick(); await flush(); });
    expect(failed.root.findByProps({ role: "alert" }).props.children).toBe("Lecture impossible");
    await act(async () => { failed.unmount(); });
  });

  it("keeps a pending join request pending after a failed cancellation and retries it", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(json({ request: { id: "join-2", status: "pending" } })).mockResolvedValueOnce(json({}, 503)).mockResolvedValueOnce(json({ request: { id: "join-2", status: "cancelled" } }));
    vi.stubGlobal("fetch", fetchMock);
    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<SpogomiTeamJoinButton eventId="event-1" teamId="team-2" availablePlaces={2} signInHref="/sign-in" />); });
    await act(flush);
    await act(async () => { button(renderer, "Annuler la demande").props.onClick(); await flush(); });
    expect(JSON.stringify(renderer.toJSON())).toContain("En attente de validation administrative");
    await act(async () => { button(renderer, "Annuler la demande").props.onClick(); await flush(); });
    expect(JSON.stringify(renderer.toJSON())).toContain("Rejoindre cette équipe");
    await act(async () => { renderer.unmount(); });
  });

  it("generates and downloads a volunteer certificate, then announces a server error on failure", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(json({ status: "certificate_available", event: { eventName: "Course synthétique", eventDate: "2026-06-01", locationLabel: "Paris", missions: [{ id: "mission-1", kind: "collector", certificationVersion: "v1" }] } }))
      .mockResolvedValueOnce(json({ certificate: { certificateReference: "ref/one" } }, 201))
      .mockResolvedValueOnce(json({ status: "certificate_current" }))
      .mockResolvedValueOnce(json({ error: "Nouvelle preuve requise" }, 409));
    vi.stubGlobal("fetch", fetchMock);
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<SpogomiVolunteerContributionsCard eventId="event/1" signInHref="/sign-in" />); });
    await act(flush);
    expect(JSON.stringify(renderer.toJSON())).toContain("Collecte terrain");
    await act(async () => { button(renderer, "Télécharger mon attestation").props.onClick(); await flush(); });
    expect(click).toHaveBeenCalledOnce();
    expect(fetchMock.mock.calls[1]?.[0]).toBe("/api/spogomi/certificates");
    expect(fetchMock.mock.calls[2]?.[0]).toBe("/api/spogomi/events/event%2F1/contributions");
    await act(async () => { button(renderer, "Télécharger mon attestation").props.onClick(); await flush(); });
    expect(renderer.root.findByProps({ role: "alert" }).props.children).toBe("Nouvelle preuve requise");
    click.mockRestore();
    await act(async () => { renderer.unmount(); });
  });

  it("shows non-downloadable volunteer states without exposing a certificate action", async () => {
    const cases = [
      ["identity_unlinked", "Identité non reliée", false],
      ["presence_not_confirmed", "Présence non confirmée", false],
      ["validation_pending", "Validation en attente", false],
      ["certificate_reissue_available", "Nouvelle attestation disponible", true],
      ["certificate_revoked", "Attestation révoquée", false],
    ] as const;
    for (const [status, label, hasButton] of cases) {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue(json({ status })));
      let renderer!: ReturnType<typeof create>;
      act(() => { renderer = create(<SpogomiVolunteerContributionsCard eventId="event-1" signInHref="/sign-in" />); });
      await act(flush);
      expect(JSON.stringify(renderer.toJSON())).toContain(label);
      expect(renderer.root.findAllByType("button").length > 0).toBe(hasButton);
      await act(async () => { renderer.unmount(); });
    }
  });

  it("uses bounded fallbacks when contribution and certificate responses are not JSON", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, json: async () => { throw new Error("not json"); } }));
    let failedLoad!: ReturnType<typeof create>;
    act(() => { failedLoad = create(<SpogomiVolunteerContributionsCard eventId="event-1" signInHref="/sign-in" />); });
    await act(flush);
    expect(failedLoad.root.findByProps({ role: "alert" }).props.children).toBe("Les contributions ne sont pas disponibles.");
    await act(async () => { failedLoad.unmount(); });
    const fetchMock = vi.fn().mockResolvedValueOnce(json({ status: "certificate_current" })).mockResolvedValueOnce({ ok: true, json: async () => { throw new Error("not json"); } });
    vi.stubGlobal("fetch", fetchMock);
    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<SpogomiVolunteerContributionsCard eventId="event-1" signInHref="/sign-in" />); });
    await act(flush);
    await act(async () => { button(renderer, "Télécharger mon attestation").props.onClick(); await flush(); });
    expect(renderer.root.findByProps({ role: "alert" }).props.children).toBe("L’attestation n’a pas pu être générée.");
    await act(async () => { renderer.unmount(); });
  });

  it("loads only valid admission requests and requires an independent proof before approval", async () => {
    const request = { id: "request-1", requestKind: "registration", requesterClerkId: "user-synthetic", status: "pending", providedContext: "Contexte volontaire", verificationNote: null, resolutionNote: null, decisionMessage: null, createdAt: "2026-06-01T09:00:00Z" };
    const fetchMock = vi.fn().mockResolvedValueOnce(json({ requests: [request] })).mockResolvedValueOnce(json({ ok: true })).mockResolvedValueOnce(json({ requests: [{ ...request, status: "approved", decisionMessage: "Vérifiée" }] }));
    vi.stubGlobal("fetch", fetchMock);
    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<SpogomiAdmissionRequestsPanel eventId="event/1" />); });
    await act(flush);
    expect(button(renderer, "Accepter").props.disabled).toBe(true);
    change(renderer.root.findAllByType("textarea")[0]!, "Vérification indépendante documentée");
    expect(button(renderer, "Accepter").props.disabled).toBe(false);
    await act(async () => { button(renderer, "Accepter").props.onClick(); await flush(); });
    expect(JSON.parse(String((fetchMock.mock.calls[1]?.[1] as RequestInit).body))).toMatchObject({ requestId: "request-1", status: "approved", verificationNote: "Vérification indépendante documentée" });
    expect(JSON.stringify(renderer.toJSON())).toContain("Vérifiée");
    await act(async () => { renderer.unmount(); });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(json({ requests: [{ ...request, status: "unknown" }] })));
    let invalid!: ReturnType<typeof create>;
    act(() => { invalid = create(<SpogomiAdmissionRequestsPanel eventId="event-1" />); });
    await act(flush);
    expect(invalid.root.findByProps({ role: "alert" }).props.children).toContain("réponse invalide");
    await act(async () => { invalid.unmount(); });
  });

  it("submits a rejection with optional notes and shows a fallback for failed admission loads", async () => {
    const request = { id: "request-2", requestKind: "presence_regularization", requesterClerkId: "user-synthetic", status: "pending", providedContext: "Présence à vérifier", verificationNote: null, resolutionNote: null, decisionMessage: null, createdAt: "2026-06-02T09:00:00Z" };
    const fetchMock = vi.fn().mockResolvedValueOnce(json({ requests: [request] })).mockResolvedValueOnce(json({}, 503)).mockResolvedValueOnce(json({ ok: true })).mockResolvedValueOnce(json({ requests: [{ ...request, status: "rejected", decisionMessage: "Preuve insuffisante" }] }));
    vi.stubGlobal("fetch", fetchMock);
    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<SpogomiAdmissionRequestsPanel eventId="event-2" />); });
    await act(flush);
    const fields = renderer.root.findAllByType("textarea");
    change(fields[0]!, "Pièce de contrôle consultée hors bande");
    change(fields[1]!, "Information communiquée au demandeur");
    change(fields[2]!, "Trace interne, sans donnée sensible");
    await act(async () => { button(renderer, "Refuser").props.onClick(); await flush(); });
    expect(renderer.root.findByProps({ role: "alert" }).props.children).toBe("La décision n’a pas pu être enregistrée.");
    await act(async () => { button(renderer, "Refuser").props.onClick(); await flush(); });
    expect(JSON.parse(String((fetchMock.mock.calls[2]?.[1] as RequestInit).body))).toMatchObject({ requestId: "request-2", status: "rejected", verificationNote: "Pièce de contrôle consultée hors bande", decisionMessage: "Information communiquée au demandeur", resolutionNote: "Trace interne, sans donnée sensible" });
    expect(JSON.stringify(renderer.toJSON())).toContain("Preuve insuffisante");
    await act(async () => { renderer.unmount(); });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(json({ error: "Service interrompu" }, 503)));
    let failed!: ReturnType<typeof create>;
    act(() => { failed = create(<SpogomiAdmissionRequestsPanel eventId="event-2" />); });
    await act(flush);
    expect(failed.root.findByProps({ role: "alert" }).props.children).toBe("Service interrompu");
    await act(async () => { failed.unmount(); });
  });

  it("sends an invitation assistance request, reports failures and confirms success accessibly", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(json({ error: "Invitation expirée" }, 410)).mockResolvedValueOnce(json({ ok: true }));
    vi.stubGlobal("fetch", fetchMock);
    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<SpogomiIdentityAssistanceInvitation eventId="event/1" token="private-token" signInHref="/sign-in" />); });
    change(renderer.root.findByType("textarea"), "Présence à vérifier");
    await act(async () => { renderer.root.findByType("form").props.onSubmit({ preventDefault: vi.fn() }); await flush(); });
    expect(renderer.root.findByProps({ role: "alert" }).props.children).toBe("Invitation expirée");
    await act(async () => { renderer.root.findByType("form").props.onSubmit({ preventDefault: vi.fn() }); await flush(); });
    expect(renderer.root.findByProps({ role: "status" }).props.children).toContain("Demande transmise");
    expect(JSON.parse(String((fetchMock.mock.calls[0]?.[1] as RequestInit).body))).toMatchObject({ assistance: true, context: "Présence à vérifier", invitationToken: "private-token" });
    await act(async () => { renderer.unmount(); });
  });

  it("requires a reason to revoke a volunteer attestation and records division-scoped proof", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(json({ error: "Référence déjà utilisée" }, 409)).mockResolvedValueOnce(json({ ok: true }));
    vi.stubGlobal("fetch", fetchMock);
    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<SpogomiVolunteerAttestationPanel eventId="event/1" divisionId="world" participants={[{ id: "participant-1", display_name: null, attendance_status: "present", account_link_status: "unlinked" }]} />); });
    change(renderer.root.findAllByType("select")[0]!, "participant-1");
    change(renderer.root.findAllByType("select")[2]!, "revoked");
    expect(button(renderer, "Enregistrer la décision").props.disabled).toBe(true);
    change(renderer.root.findAllByType("input")[0]!, "registre de présence");
    change(renderer.root.findAllByType("input")[1]!, "Correction vérifiée");
    expect(button(renderer, "Enregistrer la décision").props.disabled).toBe(false);
    await act(async () => { button(renderer, "Enregistrer la décision").props.onClick(); await flush(); });
    expect(renderer.root.findByProps({ role: "alert" }).props.children).toBe("Référence déjà utilisée");
    await act(async () => { button(renderer, "Enregistrer la décision").props.onClick(); await flush(); });
    expect(renderer.root.findByProps({ role: "status" }).props.children).toContain("preuve certifiée");
    expect(JSON.parse(String((fetchMock.mock.calls[0]?.[1] as RequestInit).body))).toMatchObject({ participantId: "participant-1", kind: "collector", status: "revoked", divisionId: "world", reason: "Correction vérifiée" });
    await act(async () => { renderer.unmount(); });
  });

  it("validates and retries a registration quiz without accepting a failed evaluation", async () => {
    const quiz = { eventId: "event-1", divisionId: "world", regulationVersion: "rules-v1", quizVersion: "quiz-v1", available: true, sourceReference: null, missing: [], questions: [{ id: "q1", prompt: "Quelle règle ?", critical: true, options: [{ id: "a", label: "Option A" }, { id: "b", label: "Option B" }] }] };
    let resolveQuiz!: (response: { ok: boolean; json: () => Promise<unknown> }) => void;
    const quizLoad = new Promise<{ ok: boolean; json: () => Promise<unknown> }>((resolve) => { resolveQuiz = resolve; });
    const fetchMock = vi.fn().mockReturnValueOnce(quizLoad).mockResolvedValueOnce(json({ error: "Service quiz indisponible" }, 503)).mockResolvedValueOnce(json({ evaluation: { passed: false, quizVersion: "quiz-v1", score: 0, totalQuestions: 1, criticalCorrect: 0, criticalTotal: 1, otherCorrect: 0, otherTotal: 0, errors: [{ questionId: "q1", explanation: "Relisez le règlement." }], proofId: null } })).mockResolvedValueOnce(json({ evaluation: { passed: true, quizVersion: "quiz-v1", score: 100, totalQuestions: 1, criticalCorrect: 1, criticalTotal: 1, otherCorrect: 0, otherTotal: 0, errors: [], proofId: "proof-1" } }));
    vi.stubGlobal("fetch", fetchMock);
    const passed = vi.fn();
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = (await import("react-dom/client")).createRoot(container);
    await React.act(async () => { root.render(<SpogomiRegistrationQuiz eventId="event/1" divisionId="world" divisionLabel="World Cup" onPassed={passed} />); });
    expect(fetchMock).toHaveBeenCalledOnce();
    await React.act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    resolveQuiz({ ok: true, json: async () => ({ quiz }) });
    await React.act(flush);
    const verify = () => {
      const found = Array.from(container.querySelectorAll("button")).find((item) => item.textContent?.includes("Vérifier mes réponses"));
      if (!found) throw new Error(`Quiz still unavailable: ${container.textContent}; fetch=${fetchMock.mock.calls.length}`);
      return found;
    };
    expect(verify().disabled).toBe(true);
    await React.act(async () => { (container.querySelector('input[type="radio"]') as HTMLInputElement).click(); });
    const experienceSelect = container.querySelector("select") as HTMLSelectElement;
    experienceSelect.value = "yes";
    experienceSelect.dispatchEvent(new Event("change", { bubbles: true }));
    const experienceDescription = container.querySelector("textarea") as HTMLTextAreaElement;
    await React.act(async () => {
      const descriptionSetter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
      descriptionSetter?.call(experienceDescription, "Expérience synthétique de terrain");
      experienceDescription.dispatchEvent(new Event("input", { bubbles: true }));
      experienceDescription.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await React.act(async () => { verify().click(); await flush(); });
    expect(container.querySelector('[role="alert"]')?.textContent).toBe("Service quiz indisponible");
    expect(JSON.parse(String((fetchMock.mock.calls[1]?.[1] as RequestInit).body))).toMatchObject({ divisionId: "world", experience: "yes", experienceDescription: "" });
    await React.act(async () => { verify().click(); await flush(); });
    expect(container.textContent).toContain("Relisez le règlement.");
    expect(passed).not.toHaveBeenCalled();
    await React.act(async () => { verify().click(); await flush(); });
    expect(passed).toHaveBeenCalledWith("quiz-v1");
    expect(container.querySelector('[role="status"]')?.textContent).toContain("Quiz validé");
    await React.act(async () => { root.unmount(); });
    container.remove();
  });
});
