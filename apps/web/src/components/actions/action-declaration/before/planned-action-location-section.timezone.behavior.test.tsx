/** @vitest-environment jsdom */

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createInitialFormState } from "../payload";

const resolveTimeZoneAtCoordinatesMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/weather/open-meteo-client", () => ({
  resolveTimeZoneAtCoordinates: resolveTimeZoneAtCoordinatesMock,
}));

vi.mock("../action-address-autocomplete", () => ({
  ActionAddressAutocomplete: ({ onChange }: { onChange: (label: string, coordinates: { latitude: number; longitude: number }) => void }) => (
    <button type="button" onClick={() => onChange("Montréal, QC", { latitude: 45.5, longitude: -73.56 })}>
      Choisir Montréal
    </button>
  ),
}));

import { PlannedActionLocationSection } from "./planned-action-location-section";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  resolveTimeZoneAtCoordinatesMock.mockReset().mockResolvedValue("America/Montreal");
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("action location timezone", () => {
  it("resolves the selected location timezone and applies it with its coordinates", async () => {
    const updateFields = vi.fn();
    act(() => root.render(
      <PlannedActionLocationSection
        form={createInitialFormState("Alice", "action")}
        updateField={vi.fn()}
        updateFields={updateFields}
        hasAttemptedSubmit={false}
        validationIssueFields={[]}
      />,
    ));

    await act(async () => {
      host.querySelector("button")!.click();
      await Promise.resolve();
    });

    expect(resolveTimeZoneAtCoordinatesMock).toHaveBeenCalledWith(45.5, -73.56);
    expect(updateFields).toHaveBeenCalledWith(expect.objectContaining({
      latitude: "45.5",
      longitude: "-73.56",
      actionTimezone: "",
    }));
    expect(updateFields).toHaveBeenLastCalledWith({ actionTimezone: "America/Montreal" });
  });
});
