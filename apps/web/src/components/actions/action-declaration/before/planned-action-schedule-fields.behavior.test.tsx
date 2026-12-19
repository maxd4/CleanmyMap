/** @vitest-environment jsdom */

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createInitialFormState } from "../payload";
import type { FormState } from "../model";
import { ScheduleFields } from "./planned-action-schedule-fields";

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

describe("ScheduleFields duration controls", () => {
  it("converts accessible hour and minute fields to the existing total-minute value", () => {
    const form: FormState = { ...createInitialFormState("Alice"), durationMinutes: "" };
    const updateField = vi.fn();
    act(() => root.render(<ScheduleFields form={form} updateField={updateField} validationIssueFields={[]} />));

    expect(host.querySelector("input[type=range]")).toBeNull();
    expect(host.querySelector("#before-action-timezone")).toBeNull();
    expect(host.querySelector("#before-action-event-start")).toBeNull();
    expect(host.querySelector("#before-action-event-end")).toBeNull();
    const hours = host.querySelector<HTMLInputElement>("#before-duration-minutes-hours");
    const minutes = host.querySelector<HTMLInputElement>("#before-duration-minutes-minutes");
    expect(hours?.getAttribute("aria-label")).toBeNull();
    expect(host.querySelector(`label[for="${hours?.id}"]`)?.textContent).toBe("Heures");
    expect(host.querySelector(`label[for="${minutes?.id}"]`)?.textContent).toBe("Minutes");

    act(() => Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(hours, "1"));
    act(() => { hours!.dispatchEvent(new Event("change", { bubbles: true })); });
    expect(updateField).toHaveBeenLastCalledWith("durationMinutes", "60");
  });

  it("allows clearing an entered one-hour duration instead of converting it to zero", () => {
    const form: FormState = { ...createInitialFormState("Alice"), durationMinutes: "60" };
    const updateField = vi.fn();
    act(() => root.render(<ScheduleFields form={form} updateField={updateField} validationIssueFields={[]} />));
    const hours = host.querySelector<HTMLInputElement>("#before-duration-minutes-hours")!;

    act(() => Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(hours, ""));
    act(() => { hours.dispatchEvent(new Event("change", { bubbles: true })); });

    expect(updateField).toHaveBeenLastCalledWith("durationMinutes", "");
  });
});
