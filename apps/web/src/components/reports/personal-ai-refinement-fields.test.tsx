/** @vitest-environment jsdom */
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { expect, it } from "vitest";
import type { PersonalAiDeclarationDraft } from "@/lib/environmental-impact-estimator/personal-ai-usage-normalization";
import { PersonalAiRefinementFields } from "./personal-ai-refinement-fields";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

it("keeps the reference method when opening details and clears the extension when disabled", async () => {
  type Refinement = NonNullable<PersonalAiDeclarationDraft["physicalRefinement"]>;
  let latest: Refinement | null = null;
  const changes: (Refinement | null)[] = [];
  function Form() {
    const [value, setValue] = useState<Refinement | null>(null);
    return <PersonalAiRefinementFields locale="en" value={value} onChange={next => { latest = next; changes.push(next); setValue(next); }} />;
  }
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  try {
    await act(async () => root.render(<Form />));
    const details = host.querySelector("details")!;
    expect(details.open).toBe(false);
    await act(async () => { details.querySelector("summary")!.click(); });
    expect(changes).toHaveLength(0);
    await act(async () => { host.querySelector<HTMLInputElement>("input[type=checkbox]")!.click(); });
    expect(changes[0]).toMatchObject({ version: "cache-aware-v1", allowReferenceShape: false, allowUniformContext: false });
    await act(async () => { host.querySelectorAll<HTMLInputElement>("input[type=checkbox]")[1]!.click(); });
    expect(changes[1]?.allowReferenceShape).toBe(true);
    await act(async () => { host.querySelector<HTMLInputElement>("input[type=checkbox]")!.click(); });
    expect(latest).toBeNull();
  } finally { await act(async () => root.unmount()); host.remove(); }
});
