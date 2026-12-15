import { useState } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { expect, it, vi } from "vitest";
import { buildActionPreparationContext } from "@/lib/actions/action-preparation-context";
import { buildBeforeActionInitialForm } from "./before-action-form-conversions";
import { usePlannerActionHandoffHydration } from "./preparation-hydration";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

it("does not rehydrate when the parent echoes an equivalent preparation context", async () => {
  const changes = vi.fn();
  function Harness() {
    const [form, setForm] = useState(() => buildBeforeActionInitialForm(["Test"], "Test", "action"));
    const [context, setContext] = useState(() => ({ ...buildActionPreparationContext({}), actionDate: "2030-06-12" }));
    usePlannerActionHandoffHydration({
      form, setForm, preparationContext: context,
      onFormChange: next => {
        changes(next);
        if (changes.mock.calls.length < 8) setContext(current => ({ ...current }));
      },
    });
    return <span>{form.actionDate}</span>;
  }
  let renderer!: ReactTestRenderer;
  await act(async () => { renderer = create(<Harness />); });
  try {
    expect(renderer.toJSON()).toMatchObject({ children: ["2030-06-12"] });
    expect(changes).toHaveBeenCalledTimes(1);
  } finally { await act(async () => renderer.unmount()); }
});

it("applies a genuinely changed preparation context once", async () => {
  const changes = vi.fn();
  const initialContext = { ...buildActionPreparationContext({}), actionDate: "2030-06-12" };
  function Harness({ context }: { context: typeof initialContext }) {
    const [form, setForm] = useState(() => buildBeforeActionInitialForm(["Test"], "Test", "action"));
    usePlannerActionHandoffHydration({ form, setForm, preparationContext: context, onFormChange: changes });
    return <span>{form.materialsProvided}</span>;
  }
  let renderer!: ReactTestRenderer;
  await act(async () => { renderer = create(<Harness context={initialContext} />); });
  try {
    await act(async () => { renderer.update(<Harness context={{ ...initialContext, materialsProvided: "Gants" }} />); });
    expect(renderer.toJSON()).toMatchObject({ children: ["Gants"] });
    expect(changes).toHaveBeenCalledTimes(2);
  } finally { await act(async () => renderer.unmount()); }
});
