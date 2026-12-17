import React from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createInitialFormState } from "../payload";
import { ActionBeforeDeclarationForm } from "./form";
import { useBeforeActionForm } from "./use-before-action-form";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const hookMock = vi.hoisted(() => vi.fn());
vi.mock("./use-before-action-form", () => ({ useBeforeActionForm: hookMock }));
vi.mock("./action-before-form-view", () => ({
  ActionBeforeFormView: (props: {
    onEditDefinition?: (field?: string) => void;
    onCountryCodeChange: (code: "FR") => void;
    onFormalitiesReadiness?: (readiness: { known: boolean; blocked: boolean }) => void;
    onRetryDraftLoad?: () => void;
    onToggleGroupJoinHelp: () => void;
    actionBar: { onPrevious: () => void };
  }) => React.createElement(
    "div",
    null,
    React.createElement("button", { onClick: () => props.onEditDefinition?.() }, "no field"),
    React.createElement("button", { onClick: () => props.onEditDefinition?.("unknownField") }, "unknown field"),
    React.createElement("button", { onClick: () => props.onEditDefinition?.("actionTitle") }, "known field"),
    React.createElement("button", { onClick: () => props.onCountryCodeChange("FR") }, "country"),
    React.createElement("button", { onClick: () => props.onFormalitiesReadiness?.({ known: true, blocked: false }) }, "formalities"),
    React.createElement("button", { onClick: () => props.onRetryDraftLoad?.() }, "retry draft"),
    React.createElement("button", { onClick: props.onToggleGroupJoinHelp }, "toggle join help"),
    React.createElement("button", { onClick: props.actionBar.onPrevious }, "previous"),
  ),
}));
vi.mock("./form-status-views", () => ({
  ActionBeforeHydrationView: () => React.createElement("p", null, "hydrating"),
  ActionBeforeTerminalView: ({ status }: { status: string }) => React.createElement("p", null, `terminal:${status}`),
  ActionBeforePublicationView: ({ createdId, onConfirmPublish }: { createdId: string | null; onConfirmPublish: () => void | Promise<void> }) => React.createElement(
    "div",
    null,
    React.createElement("p", null, `published:${createdId}`),
    React.createElement("button", { onClick: onConfirmPublish }, "confirm publish"),
  ),
}));
vi.mock("./persistence-status", () => ({
  ActionBeforePersistenceStatus: ({ onRetry }: { onRetry?: () => void }) => React.createElement("button", { onClick: onRetry }, "retry persistence"),
}));

const frameCallbacks: FrameRequestCallback[] = [];
const cancelAnimationFrameMock = vi.fn();
const replaceStateMock = vi.fn();
class TestHTMLElement {
  focus = vi.fn();
}
let target: TestHTMLElement | null = null;
const getElementByIdMock = vi.fn(() => target);

function defaultHookResult(overrides: Partial<ReturnType<typeof useBeforeActionForm>> = {}) {
  return {
    form: createInitialFormState("Tester", "action"),
    submissionState: "idle" as const,
    errorMessage: null,
    createdId: null,
    publishedAction: null,
    invitationStatuses: [],
    terminalActionStatus: null,
    publishedAt: null,
    publicationState: "idle" as const,
    publicationError: null,
    publicationConfirmationOpen: false,
    isHydratingAction: false,
    validationIssues: [],
    validationIssueFields: [],
    showGroupJoinHelp: false,
    shareLink: null,
    summaryNote: null,
    setShowGroupJoinHelp: vi.fn(),
    updateField: vi.fn(),
    updateFields: vi.fn(),
    handleSubmit: vi.fn(),
    requestPublish: vi.fn(),
    cancelPublication: vi.fn(),
    confirmPublish: vi.fn(),
    onContinueComplete: vi.fn(),
    persistenceStatus: "clean" as const,
    retryDraftPersistence: vi.fn(),
    ...overrides,
  } satisfies ReturnType<typeof useBeforeActionForm>;
}

function mount(overrides: Partial<ReturnType<typeof useBeforeActionForm>> = {}, props: { initialActionId?: string; onEditDefinition?: (field?: string) => void; onFormalitiesReadiness?: (readiness: { known: boolean; blocked: boolean }) => void } = {}): ReactTestRenderer {
  hookMock.mockReturnValue(defaultHookResult(overrides));
  return create(React.createElement(ActionBeforeDeclarationForm, {
    actorNameOptions: ["Tester"],
    defaultActorName: "Tester",
    isAuthenticated: true,
    userMetadata: { userId: "user-1" },
    onPassToComplete: vi.fn(),
    ...props,
  }));
}

function flushFrames(): void {
  while (frameCallbacks.length > 0) frameCallbacks.shift()?.(0);
}

function clickButton(renderer: ReactTestRenderer, label: string): void {
  const button = renderer.root.findAllByType("button").find((candidate) => candidate.children[0] === label);
  if (!button) throw new Error(`Missing button: ${label}`);
  button.props.onClick();
}

describe("ActionBeforeDeclarationForm behavior", () => {
  beforeEach(() => {
    frameCallbacks.length = 0;
    target = new TestHTMLElement();
    vi.stubGlobal("HTMLElement", TestHTMLElement);
    vi.stubGlobal("document", { getElementById: getElementByIdMock });
    vi.stubGlobal("window", {
      location: { search: "" },
      requestAnimationFrame: (callback: FrameRequestCallback) => { frameCallbacks.push(callback); return frameCallbacks.length; },
      cancelAnimationFrame: cancelAnimationFrameMock,
      history: { replaceState: replaceStateMock },
    });
    vi.clearAllMocks();
  });

  afterEach(() => {
    target = null;
    vi.unstubAllGlobals();
  });

  it("opens the definition and focuses the departure field when no field is provided", async () => {
    const onEditDefinition = vi.fn();
    let renderer!: ReactTestRenderer;
    await act(async () => { renderer = mount({}, { onEditDefinition }); });
    await act(async () => clickButton(renderer, "no field"));
    expect(onEditDefinition).toHaveBeenCalledWith(undefined);
    expect(getElementByIdMock).not.toHaveBeenCalled();
    expect(frameCallbacks).toHaveLength(1);
    await act(async () => flushFrames());
    expect(getElementByIdMock).toHaveBeenCalledWith("before-departure-location");
    expect(target?.focus).toHaveBeenCalledOnce();
    await act(async () => renderer.unmount());
  });

  it("does not query the DOM for an unmapped field", async () => {
    let renderer!: ReactTestRenderer;
    await act(async () => { renderer = mount(); });
    await act(async () => clickButton(renderer, "unknown field"));
    expect(getElementByIdMock).not.toHaveBeenCalled();
    await act(async () => renderer.unmount());
  });

  it("focuses a known field after the two animation frames", async () => {
    let renderer!: ReactTestRenderer;
    await act(async () => { renderer = mount(); });
    await act(async () => clickButton(renderer, "known field"));
    expect(frameCallbacks).toHaveLength(1);
    await act(async () => flushFrames());
    expect(getElementByIdMock).toHaveBeenCalledWith("before-action-title");
    expect(target?.focus).toHaveBeenCalledOnce();
    await act(async () => renderer.unmount());
  });

  it("does not focus a mapped field when it is absent from the document", async () => {
    target = null;
    let renderer!: ReactTestRenderer;
    await act(async () => { renderer = mount(); });
    await act(async () => clickButton(renderer, "known field"));
    await act(async () => flushFrames());
    expect(getElementByIdMock).toHaveBeenCalledWith("before-action-title");
    await act(async () => renderer.unmount());
  });

  it("cleans up the validation focus frame on unmount", async () => {
    let renderer!: ReactTestRenderer;
    await act(async () => { renderer = mount({ validationIssueFields: ["actionTitle"] }); });
    expect(frameCallbacks).toHaveLength(1);
    await act(async () => renderer.unmount());
    expect(cancelAnimationFrameMock).toHaveBeenCalledOnce();
    expect(target?.focus).not.toHaveBeenCalled();
  });

  it("forwards country, formalities, retry, join-help and action-bar interactions", async () => {
    const readiness = vi.fn();
    const retry = vi.fn();
    let renderer!: ReactTestRenderer;
    await act(async () => { renderer = mount({ retryDraftPersistence: retry }, { onFormalitiesReadiness: readiness }); });
    await act(async () => {
      clickButton(renderer, "country");
      clickButton(renderer, "formalities");
      clickButton(renderer, "retry draft");
      clickButton(renderer, "toggle join help");
      clickButton(renderer, "previous");
    });
    expect(readiness).toHaveBeenCalledWith({ known: true, blocked: false });
    expect(retry).toHaveBeenCalledOnce();
    expect(getElementByIdMock).not.toHaveBeenCalled();
    await act(async () => renderer.unmount());
  });

  it("restores the created action URL after successful creation", async () => {
    let renderer!: ReactTestRenderer;
    await act(async () => { renderer = mount({ submissionState: "success", createdId: "action-42", publishedAt: "2026-11-29T12:00:00Z" }); });
    expect(replaceStateMock).toHaveBeenCalledWith(null, "", "/actions/new?from=before&actionId=action-42");
    await act(async () => renderer.unmount());
  });

  it("delegates persistence retry and handles publish rejection at the UI boundary", async () => {
    const retryDraftPersistence = vi.fn();
    const confirmPublish = vi.fn().mockRejectedValue(new Error("publication unavailable"));
    let renderer!: ReactTestRenderer;
    await act(async () => { renderer = mount({ submissionState: "success", retryDraftPersistence, confirmPublish }); });
    await act(async () => {
      clickButton(renderer, "retry persistence");
      clickButton(renderer, "confirm publish");
      await Promise.resolve();
    });
    expect(retryDraftPersistence).toHaveBeenCalledOnce();
    expect(confirmPublish).toHaveBeenCalledOnce();
    await act(async () => renderer.unmount());
  });

  it("does not replace the URL while editing an existing action", async () => {
    let renderer!: ReactTestRenderer;
    await act(async () => { renderer = mount({ submissionState: "success", createdId: "action-42", publishedAt: "2026-11-29T12:00:00Z" }, { initialActionId: "action-42" }); });
    expect(replaceStateMock).not.toHaveBeenCalled();
    await act(async () => renderer.unmount());
  });

  it("renders hydration and terminal states before the editable form", async () => {
    let renderer!: ReactTestRenderer;
    await act(async () => { renderer = mount({ isHydratingAction: true, terminalActionStatus: "rejected" }); });
    expect(renderer.root.findByType("p").children).toEqual(["hydrating"]);
    await act(async () => renderer.unmount());

    await act(async () => { renderer = mount({ terminalActionStatus: "rejected" }); });
    expect(renderer.root.findByType("p").children).toEqual(["terminal:rejected"]);
    await act(async () => renderer.unmount());
  });
});
