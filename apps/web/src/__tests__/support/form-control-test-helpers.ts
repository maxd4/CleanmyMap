import { act } from "react";

/** Set a native value so React observes the following input or change event. */
export async function setFormControlValue(control: HTMLInputElement | HTMLSelectElement, value: string) {
  const isSelect = control instanceof HTMLSelectElement;
  const prototype = isSelect ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(prototype, "value")!.set!.call(control, value);
    control.dispatchEvent(new Event(isSelect ? "change" : "input", { bubbles: true }));
  });
}
