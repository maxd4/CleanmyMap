/** @vitest-environment jsdom */

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createInitialFormState } from "../payload";
import { createActionInterventionMode } from "@/lib/actions/intervention-mode";
import { InterventionModeFields } from "./intervention-mode-fields";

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

describe("InterventionModeFields", () => {
  it("keeps the three operational modes separate from the action type choice", () => {
    const form = { ...createInitialFormState("Alice"), interventionMode: createActionInterventionMode("itinerary") };
    const updateFields = vi.fn();
    act(() => root.render(<InterventionModeFields form={form} updateFields={updateFields} />));
    expect(host.querySelector("[data-testid='plogging-checkbox']")).toBeNull();
    expect(host.querySelectorAll("input[type=radio]")).toHaveLength(3);
  });

  it("keeps fixed-area mode separate from action type selection", () => {
    const form = { ...createInitialFormState("Alice"), interventionMode: createActionInterventionMode("fixed_area") };
    act(() => root.render(<InterventionModeFields form={form} updateFields={vi.fn()} />));
    expect(host.querySelector("[data-testid='plogging-checkbox']")).toBeNull();
    expect(host.querySelectorAll("input[type=radio]")).toHaveLength(3);
  });
});
