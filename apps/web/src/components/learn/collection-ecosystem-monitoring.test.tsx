// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import { CollectionEcosystemMonitoring } from "./collection-ecosystem-monitoring";
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
describe("collection monitoring UI", () => {
  it("updates measured density only after explicit protocol confirmation, with no CO2 claim", async () => {
    const host = document.createElement("div"); document.body.appendChild(host); const root = createRoot(host);
    try {
      await act(async () => root.render(<CollectionEcosystemMonitoring isFrench />));
      const input = (label: string) => [...host.querySelectorAll("label")].find(el => el.textContent?.includes(label))!.querySelector("input")!;
      const change = async (label: string, value: string) => { await act(async () => { const el = input(label); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, value); el.dispatchEvent(new Event("input", { bubbles: true })); el.dispatchEvent(new Event("change", { bubbles: true })); }); };
      const reduction = () => [...host.querySelectorAll("dt")].find(el => el.textContent?.includes("Réduction relative"))!.nextElementSibling!.textContent;
      await change("Objets avant", "120"); await change("Objets après", "30"); await change("Surface observée", "60");
      expect(reduction()).toBe("NA");
      await act(async () => input("Même périmètre").click());
      expect(reduction()).toBe("75");
      await change("Objets après", "150");
      expect(reduction()).toBe("-25");
      await change("Objets avant", "0");
      expect(reduction()).toBe("NA");
      expect(host.textContent).toContain("Bénéfice carbone, récupération de biodiversité et valeur des services écosystémiques : NA");
    } finally { await act(async () => root.unmount()); host.remove(); }
  });
});
