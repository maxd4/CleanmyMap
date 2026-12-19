// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { HarvestWasteSection } from "./harvest-waste-section";
import { createCollectionDraft, getDraftCollectionTotal } from "../collection-draft";

function Harness() {
  const [draft, setDraft] = useState(createCollectionDraft);
  const [simple, setSimple] = useState({ wasteKg: "", wasteRecyclablesKg: "", wasteGlassKg: "", wasteHouseholdKg: "" });
  return <HarvestWasteSection {...simple} collectionDraft={draft} onCollectionDraftChange={setDraft}
    onWasteKgChange={() => undefined} wasteMeasurementMethod="" onMeasurementMethodChange={() => undefined}
    wasteOtherKg="" wasteUnusualObjects="" wasteSpecialHandlingWaste="" notes=""
    onTriChange={(key, value) => setSimple(current => ({ ...current, [key]: value }))}
    wasteCurrentPerVolunteer={null} wasteBenchmarkPerVolunteer={null} validationIssues={[]} />;
}

let root: ReturnType<typeof createRoot> | undefined;
afterEach(() => {
  if (root) act(() => root?.unmount());
  root = undefined;
  document.body.replaceChildren();
});

function mount() {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() => root?.render(<Harness />));
  return container;
}
function enter(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  act(() => {
    setter?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
}
function mode(container: HTMLElement, value: "simple" | "detailed") {
  const radio = container.querySelector<HTMLInputElement>(`input[type="radio"][value="${value}"]`);
  if (!radio) throw new Error("Mode absent");
  act(() => radio.click());
}

describe("HarvestWasteSection", () => {
  it("requires three explicit masses and calculates a read-only total", () => {
    const container = mount();
    const total = container.querySelector<HTMLInputElement>("#harvest-waste-kg")!;
    expect(total.readOnly).toBe(true);
    expect(total.value).toBe("");
    enter(container.querySelector<HTMLInputElement>("#harvest-waste-recyclables-kg")!, "2.1");
    enter(container.querySelector<HTMLInputElement>("#harvest-waste-glass-kg")!, "0");
    expect(total.value).toBe("");
    enter(container.querySelector<HTMLInputElement>("#harvest-waste-household-kg")!, "1.2");
    expect(total.value).toBe("3.3");
    expect(container.querySelectorAll('[data-testid="waste-measurement-visual"]')).toHaveLength(1);
  });

  it("keeps simple and detailed drafts independent when switching modes", () => {
    const container = mount();
    enter(container.querySelector<HTMLInputElement>("#harvest-waste-recyclables-kg")!, "3");
    enter(container.querySelector<HTMLInputElement>("#harvest-waste-glass-kg")!, "0");
    enter(container.querySelector<HTMLInputElement>("#harvest-waste-household-kg")!, "1");
    mode(container, "detailed");
    expect(container.querySelector<HTMLInputElement>("#harvest-waste-kg")?.value).toBe("");
    const toggle = container.querySelector<HTMLInputElement>("#harvest-waste-characterization-toggle")!;
    if (!toggle.checked) act(() => toggle.click());
    const plastic = container.querySelector<HTMLInputElement>("#harvest-waste-characterization-plastic")!;
    act(() => plastic.click());
    enter(container.querySelector<HTMLInputElement>("#harvest-waste-characterization-plastic-kg")!, "2");
    const remainder = [...container.querySelectorAll("label")].find(label => label.textContent?.includes("Reliquat non caractérisé"))?.querySelector("input");
    enter(remainder!, "0.5");
    expect(container.querySelector<HTMLInputElement>("#harvest-waste-kg")?.value).toBe("2.5");
    mode(container, "simple");
    expect(container.querySelector<HTMLInputElement>("#harvest-waste-kg")?.value).toBe("4");
    mode(container, "detailed");
    expect(container.querySelector<HTMLInputElement>("#harvest-waste-kg")?.value).toBe("2.5");
  });

  it("updates special masses, notes, routing and measurement method", () => {
    const container = mount();
    const selects = container.querySelectorAll("select");
    act(() => {
      selects[0]!.value = "balance_au_sol";
      selects[0]!.dispatchEvent(new Event("change", { bubbles: true }));
      selects[1]!.value = "planned";
      selects[1]!.dispatchEvent(new Event("change", { bubbles: true }));
    });
    const special = [...container.querySelectorAll("label")].find(label => label.textContent?.includes("Déchets particuliers admissibles"))!.querySelector("input")!;
    enter(special, "0.5");
    enter(container.querySelector<HTMLInputElement>("#harvest-waste-recyclables-kg")!, "0");
    enter(container.querySelector<HTMLInputElement>("#harvest-waste-glass-kg")!, "0");
    enter(container.querySelector<HTMLInputElement>("#harvest-waste-household-kg")!, "1");
    expect(container.querySelector<HTMLInputElement>("#harvest-waste-kg")?.value).toBe("1.5");
    expect(container.textContent).toContain("Destination");
  });

  it("keeps an absent mass distinct from explicit zero", () => {
    const draft = createCollectionDraft();
    const simple = { wasteKg: "99", wasteRecyclablesKg: "0", wasteGlassKg: "", wasteHouseholdKg: "0" };
    expect(getDraftCollectionTotal(draft, simple)).toBeNull();
    expect(getDraftCollectionTotal(draft, { ...simple, wasteGlassKg: "0" })).toBe(0);
    expect(getDraftCollectionTotal(null, simple)).toBe(99);
  });
});
