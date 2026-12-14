/** @vitest-environment jsdom */

import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { TokenVolumeInput } from "./token-volume-input";
import { formatTokenVolume, parseTokenVolume, readableTokenUnit } from "./token-volume";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let root: Root | undefined;
let host: HTMLDivElement | undefined;
afterEach(async () => { if (root) await act(async () => root!.unmount()); host?.remove(); root = undefined; host = undefined; });

describe("token volume input", () => {
  it("converts decimal units exactly, accepts comma decimals, and distinguishes zero from unknown", () => {
    expect(parseTokenVolume("1,25", "MILLIONS", null)).toBe(1_250_000);
    expect(parseTokenVolume("0.0001", "MILLIONS", null)).toBe(100);
    expect(parseTokenVolume("", "TOKENS", null)).toBeNull();
    expect(parseTokenVolume("0", "TOKENS", null)).toBe(0);
    expect(() => parseTokenVolume("0.1", "TOKENS", null)).toThrow("FRACTIONAL_TOKEN_COUNT");
    expect(() => parseTokenVolume("0,0001", "THOUSANDS", null)).toThrow("FRACTIONAL_TOKEN_COUNT");
    expect(() => parseTokenVolume("1,2.3", "MILLIONS", null)).toThrow("INVALID_TOKEN_VOLUME");
    expect(() => parseTokenVolume("9007199254740992", "TOKENS", null)).toThrow("TOKEN_COUNT_EXCEEDS_SAFE_INTEGER");
    expect(() => parseTokenVolume("9007199.254740992", "BILLIONS", null)).toThrow("TOKEN_COUNT_EXCEEDS_SAFE_INTEGER");
    expect(parseTokenVolume("9007199.254740991", "BILLIONS", null)).toBe(Number.MAX_SAFE_INTEGER);
  });

  it("restores readable units, preserves the exact count on unit changes, and recalculates percentages with their denominator", async () => {
    function Harness() {
      const [total, setTotal] = useState(1_500_000);
      const [current, setCurrent] = useState<number | null>(1_500_000);
      const [sourceKey, setSourceKey] = useState("new");
      return <><button onClick={() => setTotal(2_000_000)}>Change total</button><button onClick={() => { setCurrent(12_000_000); setSourceKey("edit"); }}>Restore another declaration</button><TokenVolumeInput label="Input count" value={current} onChange={setCurrent} allowPercent referenceTotal={total} denominatorLabel="% of input tokens" sourceKey={sourceKey}/></>;
    }
    host = document.createElement("div"); document.body.appendChild(host); root = createRoot(host);
    await act(async () => { root!.render(<Harness/>); });
    const amount = () => host!.querySelector<HTMLInputElement>("[data-token-volume] input")!;
    const unit = () => host!.querySelector<HTMLSelectElement>("[data-token-volume] select")!;
    expect(unit().value).toBe("MILLIONS");
    expect(amount().value).toBe("1.5");
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(unit(), "THOUSANDS"); unit().dispatchEvent(new Event("change", { bubbles: true })); });
    expect(amount().value).toBe("1500");
    expect(amount().value).toBe("1500");
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(unit(), "PERCENT"); unit().dispatchEvent(new Event("change", { bubbles: true })); });
    expect(host!.textContent).toContain("% of input tokens");
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(amount(), "12,5"); amount().dispatchEvent(new Event("change", { bubbles: true })); });
    expect(host!.textContent).toMatch(/187.?500/);
    await act(async () => { [...host!.querySelectorAll("button")][0]!.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    expect(amount().value).toBe("12,5");
    expect(host!.textContent).toMatch(/250.?000/);
    await act(async () => { [...host!.querySelectorAll("button")][1]!.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    expect(unit().value).toBe("MILLIONS");
    expect(amount().value).toBe("12");
  });

  it("formats values with an exact human readable unit", () => {
    expect(readableTokenUnit(0)).toBe("TOKENS");
    expect(formatTokenVolume(1_234_500, "THOUSANDS")).toBe("1234.5");
  });
});
