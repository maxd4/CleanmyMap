/** @vitest-environment jsdom */

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createInitialFormState } from "../payload";
import { EssentialActionSection } from "./essential-action-section";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("action type choices", () => {
  it("maps Cleanwalk and Plogging to existing action preparation fields and links Lieu propre to its short form", () => {
    const form = createInitialFormState("Alice", "action");
    const updateFields = vi.fn();
    act(() => root.render(<EssentialActionSection
      form={form}
      updateField={vi.fn()}
      updateFields={updateFields}
      hasAttemptedSubmit={false}
      validationIssueFields={[]}
      userMetadata={{ userId: "user-1", displayName: "Alice" }}
      showGroupJoinHelp={false}
      onToggleGroupJoinHelp={vi.fn()}
    />));

    const radios = host.querySelectorAll<HTMLInputElement>("input[name='action-type-choice']");
    expect(radios).toHaveLength(2);
    act(() => radios[1]!.click());
    expect(updateFields).toHaveBeenCalledWith({ plannedObjective: "nettoyage", plogging: true });
    expect(host.querySelector("a[href='/signalement']")?.textContent).toContain("Lieu propre");

    form.plogging = true;
    act(() => root.render(<EssentialActionSection
      form={form}
      updateField={vi.fn()}
      updateFields={updateFields}
      hasAttemptedSubmit={false}
      validationIssueFields={[]}
      userMetadata={{ userId: "user-1", displayName: "Alice" }}
      showGroupJoinHelp={false}
      onToggleGroupJoinHelp={vi.fn()}
    />));
    act(() => host.querySelector<HTMLInputElement>("input[name='action-type-choice'][value='cleanwalk']")!.click());
    expect(updateFields).toHaveBeenLastCalledWith({ plannedObjective: "nettoyage", plogging: false });
  });
});
