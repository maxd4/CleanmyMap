import * as React from "react";
import { act, create, type ReactTestInstance, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const authState = vi.hoisted(() => ({ isLoaded: true, isSignedIn: true, userId: "user-a" }));
const fetchMock = vi.hoisted(() => vi.fn());

vi.mock("@clerk/nextjs", () => ({ useAuth: () => authState }));
vi.mock("next/link", () => ({
  default: ({ children, ...props }: React.PropsWithChildren<Record<string, unknown>>) =>
    React.createElement("a", props, children),
}));
vi.mock("lucide-react", () => ({ Link2: () => null, Users: () => null, BadgeCheck: () => null, CircleHelp: () => null, Clock3: () => null, KeyRound: () => null, LockKeyhole: () => null, LogIn: () => null }));
vi.mock("@/components/ui/cmm-button", () => ({
  CmmButton: ({ children, href, ...props }: React.PropsWithChildren<Record<string, unknown>>) =>
    href ? React.createElement("a", { ...props, href }, children) : React.createElement("button", props, children),
}));
vi.mock("@/components/ui/cmm-card", () => ({
  CmmCard: ({ children, ...props }: React.PropsWithChildren<Record<string, unknown>>) =>
    React.createElement("div", props, children),
}));
vi.mock("@/lib/spogomi/collection", () => ({
  getSpogomiBadgePresentation: () => ({ label: "Badge synthétique", roleOrRank: "Participant" }),
}));

import { SpogomiIdentityLinkCard } from "./spogomi-identity-link-card";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const eventId = "event-1";
const identityUrl = `/api/spogomi/events/${eventId}/identity-link`;

type TestNode<Props> = ReactTestInstance & { props: Props };
type ButtonProps = { children?: React.ReactNode; disabled?: boolean; onClick: () => void };
type InputProps = { id?: string; onChange: (event: { target: { value: string } }) => void };
type FormProps = { onSubmit: (event: { preventDefault: () => void }) => Promise<void> };
type TextNodeProps = { children?: React.ReactNode };

type Deferred<T> = {
  promise: Promise<T>;
  resolve: (value: T) => void;
};

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function findButton(renderer: ReactTestRenderer, text: string) {
  const button = renderer.root.findAllByType("button").find((node) => String((node as TestNode<ButtonProps>).props.children).includes(text));
  if (!button) throw new Error(`Button not found: ${text}`);
  return button as TestNode<ButtonProps>;
}

function findForm(renderer: ReactTestRenderer): TestNode<FormProps> {
  return renderer.root.findByType("form") as TestNode<FormProps>;
}

function findInput(renderer: ReactTestRenderer, id: string): TestNode<InputProps> {
  return renderer.root.findByProps({ id }) as TestNode<InputProps>;
}

function findText(renderer: ReactTestRenderer, text: string) {
  const node = renderer.root.findAll((candidate) => {
    const children = (candidate as TestNode<TextNodeProps>).props.children;
    const value = Array.isArray(children) ? children.join("") : children;
    return typeof value === "string" && value.includes(text);
  })[0];
  if (!node) throw new Error(`Text not found: ${text}`);
  return node;
}

function renderCard(nextEventId = eventId) {
  let renderer!: ReactTestRenderer;
  act(() => {
    renderer = create(<SpogomiIdentityLinkCard eventId={nextEventId} signInHref={`/sign-in?event=${nextEventId}`} />);
  });
  return renderer;
}

async function settleTimers() {
  await act(async () => {
    await vi.runAllTimersAsync();
    await flushPromises();
  });
}

async function flushPromises() {
  for (let index = 0; index < 5; index += 1) {
    await Promise.resolve();
  }
}

function initialState(overrides: Record<string, unknown> = {}) {
  return {
    state: "identity_unlinked",
    recognition: null,
    team: null,
    assistance: null,
    ...overrides,
  };
}

function assistance(status: "pending" | "treated" | "rejected" | "cancelled") {
  return {
    id: `request-${status}`,
    status,
    providedContext: "Contexte synthétique",
    createdAt: "2026-10-20T10:00:00.000Z",
  };
}

const richTeam = {
  teamId: "team-1",
  divisionId: "division-1",
  publicName: "Équipe Alpha",
  teamNumber: 7,
  divisionType: "world_cup",
  attendanceStatus: "present",
  participationStatus: "confirmed",
  publishedResults: {
    sport: { rank: 2, score: 42, status: "certified" },
    butts: { rank: null, ratio: 3.5, status: "provisional" },
  },
};

describe("SpogomiIdentityLinkCard behavior", () => {
  const activeRenderers: ReactTestRenderer[] = [];

  beforeEach(() => {
    vi.resetAllMocks();
    vi.useFakeTimers();
    authState.isLoaded = true;
    authState.isSignedIn = true;
    authState.userId = "user-a";
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal("window", { setTimeout, clearTimeout });
  });

  afterEach(() => {
    for (const renderer of activeRenderers.splice(0)) {
      act(() => renderer.unmount());
    }
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("renders Clerk loading and signed-out states without fetching", async () => {
    authState.isLoaded = false;
    authState.isSignedIn = false;
    const loading = renderCard();
    activeRenderers.push(loading);
    expect(loading.root.findByProps({ children: "Vérification de la session…" })).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();

    authState.isLoaded = true;
    act(() => {
      loading.update(<SpogomiIdentityLinkCard eventId={eventId} signInHref="/sign-in" />);
    });
    await settleTimers();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(loading.root.findAllByType("a").find((node) => node.props.href === "/sign-in")?.props.href).toBe("/sign-in");
    expect(loading.root.findByProps({ children: "Se connecter" })).toBeTruthy();
  });

  it("loads an anonymous identity state, blocks short codes, and sends the exact link payload", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(initialState()));
    const renderer = renderCard();
    activeRenderers.push(renderer);
    await settleTimers();

    const codeInput = findInput(renderer, "spogomi-identity-code");
    expect(codeInput.props.autoComplete).toBe("one-time-code");
    expect(findButton(renderer, "Relier le compte").props.disabled).toBe(true);
    await act(() => codeInput.props.onChange({ target: { value: "SPOGOMI-1234567" } }));
    expect(findButton(renderer, "Relier le compte").props.disabled).toBe(true);

    await act(() => codeInput.props.onChange({ target: { value: "SPOGOMI-1234567890123456" } }));
    fetchMock.mockResolvedValueOnce(jsonResponse({ state: "identity_verified", recognition: null, team: null }));
    await act(async () => {
      await findForm(renderer).props.onSubmit({ preventDefault: vi.fn() });
      await flushPromises();
    });

    expect(fetchMock).toHaveBeenLastCalledWith(identityUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code: "SPOGOMI-1234567890123456" }),
    });
    expect(findText(renderer, "Identité vérifiée. Votre liaison ne confirme pas votre présence")).toBeTruthy();
  });

  it("surfaces a refused initial GET and a failed link mutation", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ error: "Lecture refusée" }, 403));
    const renderer = renderCard();
    activeRenderers.push(renderer);
    await settleTimers();
    expect(renderer.root.findByProps({ role: "alert" }).props.children).toBe("Lecture refusée");
    expect(findText(renderer, "Vérification indisponible")).toBeTruthy();
    expect(renderer.root.findAllByProps({ children: "Accès autorisé" })).toHaveLength(0);
    fetchMock.mockResolvedValueOnce(jsonResponse(initialState()));
    await act(async () => {
      findButton(renderer, "Réessayer").props.onClick();
      await settleTimers();
    });

    await act(() => findInput(renderer, "spogomi-identity-code").props.onChange({ target: { value: "SPOGOMI-1234567890123456" } }));
    fetchMock.mockResolvedValueOnce(jsonResponse({ error: "Code invalide" }, 400));
    await act(async () => {
      await findForm(renderer).props.onSubmit({ preventDefault: vi.fn() });
      await flushPromises();
    });
    expect(renderer.root.findByProps({ role: "alert" }).props.children).toBe("Code invalide");
  });

  it("covers incomplete team results, recognition states, participation errors, and safe fallbacks", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({
      state: "identity_verified",
      recognition: { status: "pending_certification", awards: [] },
      team: {
        teamId: "team-1",
        divisionId: "division-1",
        publicName: "Équipe sans présence attestée",
        teamNumber: 9,
        divisionType: "casual",
        attendanceStatus: "absent",
        participationStatus: "unavailable",
        publishedResults: { sport: { rank: null, score: null, status: "provisional" }, butts: null },
      },
    }));
    const renderer = renderCard();
    activeRenderers.push(renderer);
    await settleTimers();

    expect(findText(renderer, "Division Casual")).toBeTruthy();
    expect(findText(renderer, "Absence attestée · Demande indisponible")).toBeTruthy();
    expect(findText(renderer, "rang non publié · provisoire")).toBeTruthy();
    expect(findText(renderer, "Les badges apparaîtront après certification")).toBeTruthy();

    fetchMock.mockResolvedValueOnce(new Response("not-json", { status: 503 }));
    await act(async () => {
      findButton(renderer, "Demander ma participation").props.onClick();
      await flushPromises();
    });
    expect(renderer.root.findByProps({ role: "alert" }).props.children).toBe("La demande de participation n’a pas pu être envoyée.");

    fetchMock.mockResolvedValueOnce(jsonResponse({
      state: "participation_cancelled",
      recognition: { status: "no_awards", awards: [] },
      team: null,
    }));
    await act(async () => {
      findButton(renderer, "Demander ma participation").props.onClick();
      await flushPromises();
    });
    expect(findText(renderer, "Cette demande de participation a été refusée ou annulée")).toBeTruthy();
    expect(findText(renderer, "Aucune distinction certifiée")).toBeTruthy();
    expect(findText(renderer, "Équipe non renseignée.")).toBeTruthy();

    fetchMock.mockReset();
    fetchMock.mockResolvedValueOnce(jsonResponse(initialState()));
    const assistanceRenderer = renderCard("event-assistance-error");
    activeRenderers.push(assistanceRenderer);
    await settleTimers();
    await act(async () => {
      findButton(assistanceRenderer, "Je n’ai pas de code").props.onClick();
      await flushPromises();
    });
    fetchMock.mockResolvedValueOnce(jsonResponse({ error: "Assistance refusée" }, 400));
    await act(async () => {
      await findForm(assistanceRenderer).props.onSubmit({ preventDefault: vi.fn() });
      await flushPromises();
    });
    expect(assistanceRenderer.root.findByProps({ role: "alert" }).props.children).toBe("Assistance refusée");

    fetchMock.mockReset();
    fetchMock.mockResolvedValueOnce(jsonResponse(initialState({ assistance: assistance("pending") })));
    const cancelRenderer = renderCard("event-cancel-error");
    activeRenderers.push(cancelRenderer);
    await settleTimers();
    fetchMock.mockResolvedValueOnce(jsonResponse({ error: "Annulation refusée" }, 409));
    await act(async () => {
      findButton(cancelRenderer, "Annuler la demande").props.onClick();
      await flushPromises();
    });
    expect(cancelRenderer.root.findByProps({ role: "alert" }).props.children).toBe("Annulation refusée");
  });

  it("keeps identity linking separate from participation and renders team and recognition data only when supplied", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(initialState()));
    const renderer = renderCard();
    activeRenderers.push(renderer);
    await settleTimers();

    await act(() => findInput(renderer, "spogomi-identity-code").props.onChange({ target: { value: "SPOGOMI-1234567890123456" } }));
    fetchMock.mockResolvedValueOnce(jsonResponse({
      state: "identity_verified",
      team: richTeam,
      recognition: {
        status: "available",
        awards: [{ id: "award-1", badgeTypeId: "badge-1", eventYear: 2026, eventLocalDate: "2026-10-20", status: "active" }],
      },
    }));
    await act(async () => {
      await findForm(renderer).props.onSubmit({ preventDefault: vi.fn() });
      await flushPromises();
    });

    expect(findText(renderer, "Équipe Alpha · Équipe 7")).toBeTruthy();
    expect(findText(renderer, "Division World Cup")).toBeTruthy();
    expect(findText(renderer, "Classement sportif : #2 · 42 points · certifié")).toBeTruthy();
    expect(findText(renderer, "Classement mégots/participant : rang non publié · 3.5 · provisoire")).toBeTruthy();
    expect(findText(renderer, "Badge synthétique")).toBeTruthy();

    fetchMock.mockResolvedValueOnce(jsonResponse({ state: "participation_pending", team: richTeam, recognition: null }));
    await act(async () => {
      findButton(renderer, "Demander ma participation").props.onClick();
      await flushPromises();
    });
    expect(fetchMock).toHaveBeenLastCalledWith(identityUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({}),
    });
    expect(findText(renderer, "Votre demande de participation CleanMyMap est en attente de validation")).toBeTruthy();
    expect(renderer.root.findAllByProps({ children: "Badge synthétique" })).toHaveLength(0);
  });

  it("offers a retry for unavailable participation and displays every assistance status", async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse(initialState({ state: "participation_unavailable" })))
      .mockResolvedValueOnce(jsonResponse({ state: "participation_confirmed", team: null, recognition: null }));
    const renderer = renderCard();
    activeRenderers.push(renderer);
    await settleTimers();
    expect(renderer.root.findByProps({ children: "Vérifier à nouveau" })).toBeTruthy();

    await act(async () => {
      findButton(renderer, "Vérifier à nouveau").props.onClick();
      await flushPromises();
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(findText(renderer, "Votre participation CleanMyMap est confirmée")).toBeTruthy();

    for (const [status, text] of [
      ["pending", "Demande en attente de vérification par l’organisateur."],
      ["treated", "Demande traitée : attendez la remise directe du code."],
      ["rejected", "Demande refusée par l’organisateur."],
      ["cancelled", "Demande annulée."],
    ] as const) {
      fetchMock.mockReset();
      fetchMock.mockResolvedValueOnce(jsonResponse(initialState({ state: "identity_unlinked", assistance: assistance(status) })));
      const statusRenderer = renderCard(`${eventId}-${status}`);
      await settleTimers();
      expect(statusRenderer.root.findByProps({ children: text })).toBeTruthy();
      act(() => statusRenderer.unmount());
    }
  });

  it("hides event A identity, team, distinctions, and participation actions immediately during an event B load", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({
      state: "identity_verified",
      recognition: {
        status: "available",
        awards: [{ id: "award-a", badgeTypeId: "badge-a", eventYear: 2026, eventLocalDate: "2026-10-20", status: "active" }],
      },
      team: richTeam,
    }));
    const renderer = renderCard("event-a");
    activeRenderers.push(renderer);
    await settleTimers();
    expect(findText(renderer, "Équipe Alpha · Équipe 7")).toBeTruthy();
    expect(findText(renderer, "Badge synthétique")).toBeTruthy();
    expect(findButton(renderer, "Demander ma participation")).toBeTruthy();

    const eventB = deferred<Response>();
    fetchMock.mockReturnValueOnce(eventB.promise);
    act(() => {
      renderer.update(<SpogomiIdentityLinkCard eventId="event-b" signInHref="/sign-in" />);
    });
    expect(renderer.root.findAllByProps({ children: "Équipe Alpha · Équipe 7" })).toHaveLength(0);
    expect(renderer.root.findAllByProps({ children: "Badge synthétique" })).toHaveLength(0);
    expect(renderer.root.findAllByProps({ children: "Demander ma participation" })).toHaveLength(0);
    expect(renderer.root.findAll((node) => String(node.props.children ?? "").includes("Identité vérifiée")).length).toBe(0);

    await settleTimers();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    eventB.resolve(jsonResponse(initialState()));
    await act(async () => {
      await flushPromises();
    });
    expect(renderer.root.findAllByProps({ children: "Équipe Alpha · Équipe 7" })).toHaveLength(0);
    expect(renderer.root.findAllByProps({ children: "Badge synthétique" })).toHaveLength(0);
  });

  it("does not restore event A data when event B state loading fails", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({
      state: "identity_verified",
      recognition: {
        status: "available",
        awards: [{ id: "award-a", badgeTypeId: "badge-a", eventYear: 2026, eventLocalDate: "2026-10-20", status: "active" }],
      },
      team: richTeam,
    }));
    const renderer = renderCard("event-a-error");
    activeRenderers.push(renderer);
    await settleTimers();
    expect(findText(renderer, "Équipe Alpha · Équipe 7")).toBeTruthy();

    const eventB = deferred<Response>();
    fetchMock.mockReturnValueOnce(eventB.promise);
    act(() => {
      renderer.update(<SpogomiIdentityLinkCard eventId="event-b-error" signInHref="/sign-in" />);
    });
    await settleTimers();
    eventB.resolve(jsonResponse({ error: "Lecture B refusée" }, 403));
    await act(async () => {
      await flushPromises();
    });

    expect(renderer.root.findByProps({ role: "alert" }).props.children).toBe("Lecture B refusée");
    expect(renderer.root.findAllByProps({ children: "Équipe Alpha · Équipe 7" })).toHaveLength(0);
    expect(renderer.root.findAllByProps({ children: "Badge synthétique" })).toHaveLength(0);
    expect(renderer.root.findAllByProps({ children: "Demander ma participation" })).toHaveLength(0);
  });

  it("keeps valid same-event data visible while a refresh is pending", async () => {
    const refresh = deferred<Response>();
    fetchMock.mockResolvedValueOnce(jsonResponse({
      state: "participation_unavailable",
      recognition: null,
      team: richTeam,
    })).mockReturnValueOnce(refresh.promise);
    const renderer = renderCard("event-refresh");
    activeRenderers.push(renderer);
    await settleTimers();
    expect(findText(renderer, "Équipe Alpha · Équipe 7")).toBeTruthy();
    expect(findButton(renderer, "Vérifier à nouveau")).toBeTruthy();

    await act(() => findButton(renderer, "Vérifier à nouveau").props.onClick());
    await flushPromises();
    expect(renderer.root.findAllByProps({ children: "Équipe Alpha · Équipe 7" })).toHaveLength(0);
    expect(renderer.root.findAllByProps({ children: "Badge synthétique" })).toHaveLength(0);
    expect(findText(renderer, "Vérification de votre liaison…")).toBeTruthy();

    refresh.resolve(jsonResponse({ state: "participation_confirmed", team: null, recognition: null }));
    await act(async () => {
      await flushPromises();
    });
    expect(findText(renderer, "Votre participation CleanMyMap est confirmée")).toBeTruthy();
    expect(renderer.root.findAllByProps({ children: "Équipe Alpha · Équipe 7" })).toHaveLength(0);
  });

  it("submits assistance with its context, prevents duplicate UI submission, and cancels pending requests", async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse(initialState()))
      .mockResolvedValueOnce(jsonResponse({ assistance: assistance("pending") }))
      .mockResolvedValueOnce(jsonResponse({ request: assistance("cancelled") }));
    const renderer = renderCard();
    activeRenderers.push(renderer);
    await settleTimers();

    await act(async () => {
      findButton(renderer, "Je n’ai pas de code").props.onClick();
      await flushPromises();
    });
    const context = findInput(renderer, "spogomi-identity-assistance-context");
    await act(() => context.props.onChange({ target: { value: "Présence confirmée par l’équipe terrain." } }));
    await act(async () => {
      await findForm(renderer).props.onSubmit({ preventDefault: vi.fn() });
      await flushPromises();
    });

    expect(fetchMock).toHaveBeenLastCalledWith(identityUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ assistance: true, context: "Présence confirmée par l’équipe terrain." }),
    });
    expect(renderer.root.findByProps({ children: "Demande en attente de vérification par l’organisateur." })).toBeTruthy();
    expect(findButton(renderer, "Annuler la demande").props.disabled).toBe(false);

    await act(async () => {
      findButton(renderer, "Annuler la demande").props.onClick();
      await flushPromises();
    });
    expect(fetchMock).toHaveBeenLastCalledWith(`/api/spogomi/events/${eventId}/identity-assistance`, { method: "DELETE" });
    expect(renderer.root.findAllByProps({ children: "Demande annulée." })).not.toHaveLength(0);
  });

  it("disables the assistance submit action while the request is pending", async () => {
    const pending = deferred<Response>();
    fetchMock.mockResolvedValueOnce(jsonResponse(initialState())).mockReturnValueOnce(pending.promise);
    const renderer = renderCard("event-assistance-pending");
    activeRenderers.push(renderer);
    await settleTimers();

    await act(async () => {
      findButton(renderer, "Je n’ai pas de code").props.onClick();
      await flushPromises();
    });
    await act(() => findInput(renderer, "spogomi-identity-assistance-context").props.onChange({ target: { value: "Contexte" } }));
    await act(() => findForm(renderer).props.onSubmit({ preventDefault: vi.fn() }));
    await act(async () => {
      await flushPromises();
    });
    expect(findButton(renderer, "Transmission…").props.disabled).toBe(true);

    pending.resolve(jsonResponse({ assistance: assistance("pending") }));
    await act(async () => {
      await flushPromises();
    });
    expect(findButton(renderer, "Annuler la demande")).toBeTruthy();
  });

  it("ignores a late state response after an event change and after unmount", async () => {
    const first = deferred<Response>();
    const second = deferred<Response>();
    fetchMock.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const renderer = renderCard("event-old");
    activeRenderers.push(renderer);
    await act(async () => {
      await vi.runAllTimersAsync();
    });

    act(() => {
      renderer.update(<SpogomiIdentityLinkCard eventId="event-new" signInHref="/sign-in" />);
    });
    await settleTimers();
    second.resolve(jsonResponse({ state: "participation_unavailable", team: null, recognition: null }));
    await act(async () => {
      await flushPromises();
    });
    first.resolve(jsonResponse({ state: "identity_unlinked" }));
    await act(async () => {
      await flushPromises();
    });
    expect(findButton(renderer, "Vérifier à nouveau")).toBeTruthy();

    const late = deferred<Response>();
    fetchMock.mockReturnValueOnce(late.promise);
    await act(() => findButton(renderer, "Vérifier à nouveau").props.onClick());
    await flushPromises();
    expect(fetchMock).toHaveBeenCalledTimes(3);
    act(() => renderer.unmount());
    late.resolve(jsonResponse({ state: "identity_unlinked" }));
    await act(async () => {
      await flushPromises();
    });
  });

  it("clears private data across sign-out and account changes without remounting", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({
      state: "identity_verified",
      recognition: { status: "available", awards: [{ id: "award-a", badgeTypeId: "badge-a", eventYear: 2026, eventLocalDate: "2026-10-20", status: "active" }] },
      team: richTeam,
    }));
    const renderer = renderCard("event-account-switch");
    activeRenderers.push(renderer);
    await settleTimers();
    expect(findText(renderer, "Équipe Alpha · Équipe 7")).toBeTruthy();

    authState.isSignedIn = false;
    act(() => { renderer.update(<SpogomiIdentityLinkCard eventId="event-account-switch" signInHref="/sign-in" />); });
    expect(renderer.root.findAllByProps({ children: "Équipe Alpha · Équipe 7" })).toHaveLength(0);
    expect(renderer.root.findAllByProps({ children: "Badge synthétique" })).toHaveLength(0);

    const accountB = deferred<Response>();
    authState.isSignedIn = true;
    authState.userId = "user-b";
    fetchMock.mockReturnValueOnce(accountB.promise);
    act(() => { renderer.update(<SpogomiIdentityLinkCard eventId="event-account-switch" signInHref="/sign-in" />); });
    expect(renderer.root.findAllByProps({ children: "Équipe Alpha · Équipe 7" })).toHaveLength(0);
    expect(renderer.root.findAllByProps({ children: "Badge synthétique" })).toHaveLength(0);
    accountB.resolve(jsonResponse({ state: "identity_verified", recognition: null, team: { ...richTeam, publicName: "Équipe Beta" } }));
    await settleTimers();
    expect(renderer.root.findAllByProps({ children: "Équipe Alpha · Équipe 7" })).toHaveLength(0);
    expect(findText(renderer, "Équipe Beta · Équipe 7")).toBeTruthy();
  });

  it("does not reuse account A private data across sign-out and the same account reconnect", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ state: "identity_verified", recognition: { status: "available", awards: [{ id: "award-old", badgeTypeId: "badge-old", eventYear: 2026, eventLocalDate: "2026-10-20", status: "active" }] }, team: richTeam }));
    const renderer = renderCard("event-same-account");
    activeRenderers.push(renderer);
    await settleTimers();
    expect(findText(renderer, "Équipe Alpha · Équipe 7")).toBeTruthy();
    expect(findText(renderer, "Badge synthétique")).toBeTruthy();

    authState.isSignedIn = false;
    act(() => { renderer.update(<SpogomiIdentityLinkCard eventId="event-same-account" signInHref="/sign-in" />); });
    expect(renderer.root.findAllByProps({ children: "Équipe Alpha · Équipe 7" })).toHaveLength(0);
    expect(renderer.root.findAllByProps({ children: "Badge synthétique" })).toHaveLength(0);

    const reconnect = deferred<Response>();
    authState.isSignedIn = true;
    fetchMock.mockReturnValueOnce(reconnect.promise);
    act(() => { renderer.update(<SpogomiIdentityLinkCard eventId="event-same-account" signInHref="/sign-in" />); });
    await settleTimers();
    expect(renderer.root.findAllByProps({ children: "Équipe Alpha · Équipe 7" })).toHaveLength(0);
    expect(renderer.root.findAllByProps({ children: "Badge synthétique" })).toHaveLength(0);
    expect(findText(renderer, "Vérification de votre liaison…")).toBeTruthy();

    reconnect.resolve(jsonResponse({ state: "identity_verified", recognition: null, team: { ...richTeam, publicName: "Équipe Révoquée" } }));
    await act(async () => { await flushPromises(); });
    expect(renderer.root.findAllByProps({ children: "Équipe Alpha · Équipe 7" })).toHaveLength(0);
    expect(findText(renderer, "Équipe Révoquée · Équipe 7")).toBeTruthy();
    expect(renderer.root.findAllByProps({ children: "Badge synthétique" })).toHaveLength(0);
  });

  it("shows unavailable verification after the same account reconnects with a failed GET", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ state: "identity_verified", recognition: null, team: richTeam }));
    const renderer = renderCard("event-same-account-error");
    activeRenderers.push(renderer);
    await settleTimers();
    expect(findText(renderer, "Équipe Alpha · Équipe 7")).toBeTruthy();

    authState.isSignedIn = false;
    act(() => { renderer.update(<SpogomiIdentityLinkCard eventId="event-same-account-error" signInHref="/sign-in" />); });
    authState.isSignedIn = true;
    fetchMock.mockResolvedValueOnce(jsonResponse({ error: "Nouvelle lecture indisponible" }, 503));
    act(() => { renderer.update(<SpogomiIdentityLinkCard eventId="event-same-account-error" signInHref="/sign-in" />); });
    await settleTimers();

    expect(renderer.root.findByProps({ role: "alert" }).props.children).toBe("Nouvelle lecture indisponible");
    expect(findText(renderer, "Vérification indisponible")).toBeTruthy();
    expect(renderer.root.findAllByProps({ children: "Accès autorisé" })).toHaveLength(0);
    expect(renderer.root.findAllByProps({ children: "Équipe Alpha · Équipe 7" })).toHaveLength(0);
  });

  it("requires a fresh GET when returning from event E2 to event E1", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ state: "identity_verified", recognition: null, team: richTeam }));
    const renderer = renderCard("event-e1");
    activeRenderers.push(renderer);
    await settleTimers();
    expect(findText(renderer, "Équipe Alpha · Équipe 7")).toBeTruthy();

    fetchMock.mockResolvedValueOnce(jsonResponse({ state: "identity_unlinked", recognition: null, team: null }));
    act(() => { renderer.update(<SpogomiIdentityLinkCard eventId="event-e2" signInHref="/sign-in" />); });
    await settleTimers();
    expect(renderer.root.findAllByProps({ children: "Équipe Alpha · Équipe 7" })).toHaveLength(0);

    const e1Refresh = deferred<Response>();
    fetchMock.mockReturnValueOnce(e1Refresh.promise);
    act(() => { renderer.update(<SpogomiIdentityLinkCard eventId="event-e1" signInHref="/sign-in" />); });
    await settleTimers();
    expect(renderer.root.findAllByProps({ children: "Équipe Alpha · Équipe 7" })).toHaveLength(0);
    expect(findText(renderer, "Vérification de votre liaison…")).toBeTruthy();
    e1Refresh.resolve(jsonResponse({ state: "identity_verified", recognition: null, team: { ...richTeam, publicName: "Équipe E1 fraîche" } }));
    await act(async () => { await flushPromises(); });
    expect(findText(renderer, "Équipe E1 fraîche · Équipe 7")).toBeTruthy();
    expect(renderer.root.findAllByProps({ children: "Équipe Alpha · Équipe 7" })).toHaveLength(0);
  });

  it("ignores a late response from account A after account B becomes current", async () => {
    const accountA = deferred<Response>();
    const accountB = deferred<Response>();
    fetchMock.mockReturnValueOnce(accountA.promise);
    const renderer = renderCard("event-late-account");
    activeRenderers.push(renderer);
    await settleTimers();

    authState.userId = "user-b";
    fetchMock.mockReturnValueOnce(accountB.promise);
    act(() => { renderer.update(<SpogomiIdentityLinkCard eventId="event-late-account" signInHref="/sign-in" />); });
    await settleTimers();
    accountB.resolve(jsonResponse({ state: "identity_verified", recognition: null, team: { ...richTeam, publicName: "Équipe Beta" } }));
    await act(async () => { await flushPromises(); });
    expect(findText(renderer, "Équipe Beta · Équipe 7")).toBeTruthy();

    accountA.resolve(jsonResponse({ state: "identity_verified", recognition: { status: "available", awards: [{ id: "award-a", badgeTypeId: "badge-a", eventYear: 2026, eventLocalDate: "2026-10-20", status: "active" }] }, team: richTeam }));
    await act(async () => { await flushPromises(); });
    expect(renderer.root.findAllByProps({ children: "Équipe Alpha · Équipe 7" })).toHaveLength(0);
    expect(renderer.root.findAllByProps({ children: "Badge synthétique" })).toHaveLength(0);
  });
});
