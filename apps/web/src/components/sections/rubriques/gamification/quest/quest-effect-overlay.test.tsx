/** @vitest-environment jsdom */
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { QuestEffectOverlay } from "./quest-effect-overlay";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement | null = null;
let root: Root | null = null;
let opener: HTMLButtonElement | null = null;

function renderInteractiveOverlay(onClosed: () => void) {
  opener = document.createElement("button");
  opener.textContent = "Open overlay";
  document.body.appendChild(opener);
  opener.focus();
  host = document.createElement("div");
  document.body.appendChild(host);

  function Harness() {
    const [open, setOpen] = useState(true);
    return (
      <QuestEffectOverlay
        open={open}
        title="Interface"
        description="Contenu temporaire"
        closeLabel="Fermer"
        onClose={() => {
          onClosed();
          setOpen(false);
        }}
      >
        <p>Bloc de contenu fourni</p>
      </QuestEffectOverlay>
    );
  }

  act(() => {
    if (!host) throw new Error("overlay host was not initialized");
    root = createRoot(host);
    root.render(<Harness />);
  });
}

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  host?.remove();
  opener?.remove();
  host = null;
  opener = null;
  document.body.style.overflow = "";
});

describe("QuestEffectOverlay", () => {
  it("renders no dialog while closed and exposes an accessible named dialog while open", () => {
    const closed = renderToStaticMarkup(
      <QuestEffectOverlay open={false} title="Interface" closeLabel="Fermer" onClose={() => undefined}>
        <p>Bloc de contenu fourni</p>
      </QuestEffectOverlay>,
    );
    const open = renderToStaticMarkup(
      <QuestEffectOverlay open title="Interface" description="Contenu temporaire" closeLabel="Fermer" onClose={() => undefined}>
        <p>Bloc de contenu fourni</p>
      </QuestEffectOverlay>,
    );

    expect(closed).toBe("");
    expect(open).toContain('role="dialog"');
    expect(open).toContain('aria-modal="true"');
    expect(open).toContain('aria-labelledby=');
    expect(open).toContain('aria-describedby=');
    expect(open).toContain("Bloc de contenu fourni");
    expect(open).toContain(">Fermer</button>");
  });

  it("closes on Escape and restores focus to the opener", () => {
    const onClosed = vi.fn();
    renderInteractiveOverlay(onClosed);

    expect(document.activeElement).toBe(host?.querySelector("button"));
    act(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });

    expect(onClosed).toHaveBeenCalledTimes(1);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it("closes with the explicit button and restores focus to the opener", () => {
    const onClosed = vi.fn();
    renderInteractiveOverlay(onClosed);

    act(() => {
      host?.querySelector<HTMLButtonElement>('button[data-cmm-button-tone="secondary"]')?.click();
    });

    expect(onClosed).toHaveBeenCalledTimes(1);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(opener);
  });
});
