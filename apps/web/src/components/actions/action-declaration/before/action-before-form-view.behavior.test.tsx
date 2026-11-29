// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { initialState } from "../model";
import { ActionBeforeFormView } from "./action-before-form-view";

vi.mock("./action-before-sectioned-content", () => ({ ActionBeforeSectionedContent: () => <output data-testid="sectioned" /> }));
vi.mock("./planned-action-section", () => ({ PlannedActionSection: () => <output data-testid="planned" /> }));
vi.mock("./preparation-and-safety-section", () => ({ PreparationAndSafetySection: () => <output data-testid="safety" /> }));
vi.mock("./action-search-country-field", () => ({ ActionSearchCountryField: () => <output data-testid="country" /> }));
vi.mock("./persistence-status", () => ({ ActionBeforePersistenceStatus: ({ status, onRetry }: { status: string; onRetry?: () => void }) => <button data-testid="persistence" onClick={onRetry}>{status}</button> }));
vi.mock("../../action-creation-action-bar", () => ({ ActionCreationActionBar: () => <output data-testid="action-bar" /> }));
vi.mock("./identity-and-sharing-section", () => ({ IdentityAndSharingSection: () => <output data-testid="identity" /> }));

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); });

function view(overrides: Partial<Parameters<typeof ActionBeforeFormView>[0]> = {}) {
  return {
    activeSection: "all" as const,
    form: { ...initialState },
    submissionState: "idle" as const,
    validationIssues: [],
    validationIssueFields: [],
    errorMessage: null,
    onCountryCodeChange: vi.fn(),
    userMetadata: { userId: "user-1" },
    updateField: vi.fn(),
    updateFields: vi.fn(),
    showGroupJoinHelp: false,
    onToggleGroupJoinHelp: vi.fn(),
    invitationStatuses: [],
    handleSubmit: vi.fn(async () => undefined),
    guidedReadiness: "unknown" as const,
    persistenceStatus: "clean" as const,
    actionId: null,
    actionBar: { actionId: null, onPrevious: vi.fn(), previousDisabled: true, isFinalStep: false, isAuthenticated: true },
    ...overrides,
  };
}

describe("ActionBeforeFormView presentation states", () => {
  it("renders the all-fields state, publishes validation feedback and handles submit", async () => {
    const props = view({ validationIssues: ["Titre requis"], validationIssueFields: ["actionTitle"] });
    await act(async () => root.render(createElement(ActionBeforeFormView, props)));
    expect(host.querySelector('[data-testid="identity"]')).not.toBeNull();
    expect(host.querySelector('[data-testid="planned"]')).not.toBeNull();
    expect(host.textContent).toContain("Titre requis");
    await act(async () => host.querySelector("form")?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
    expect(props.handleSubmit).toHaveBeenCalledTimes(1);
  });

  it("renders a sectioned state and retries a failed draft read", async () => {
    const retry = vi.fn();
    await act(async () => root.render(createElement(ActionBeforeFormView, view({
      activeSection: "preparer", persistenceStatus: "read-error", onRetryDraftLoad: retry,
      submissionState: "pending",
    }))));
    expect(host.querySelector('[data-testid="sectioned"]')).not.toBeNull();
    expect(host.querySelector('[data-testid="identity"]')).toBeNull();
    expect(host.textContent).toContain("read-error");
    await act(async () => (host.querySelector('[data-testid="persistence"]') as HTMLButtonElement).click());
    expect(retry).toHaveBeenCalledTimes(1);
  });
});
