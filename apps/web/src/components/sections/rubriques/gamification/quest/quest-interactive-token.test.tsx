import * as React from "react";
import type { ReactTestInstance } from "react-test-renderer";
import { describe, expect, it, vi } from "vitest";
import { QuestInteractiveToken } from "./quest-interactive-token";
import { renderQuestTree } from "./quest-test-fixtures";

describe("QuestInteractiveToken", () => {
  it("uses a native keyboard-operable button and invokes its activation callback once", () => {
    const onActivate = vi.fn();
    const renderer = renderQuestTree(
      React.createElement(QuestInteractiveToken, {
        token: "synthetic",
        ariaLabel: "Activate synthetic token",
        locale: "en",
        displayMode: "minimaliste",
        onActivate,
        triggered: false,
      }),
    );
    const button = renderer.root.findByType("button");

    expect(button.props.type).toBe("button");
    expect(button.props["aria-label"]).toBe("Activate synthetic token");
    expect(button.props["aria-pressed"]).toBe(false);
    expect(button.props["data-display-mode"]).toBe("minimaliste");
    expect(button.props.onKeyDown).toBeUndefined();
    activateButton(button);
    expect(onActivate).toHaveBeenCalledTimes(1);
  });

  it("renders the token inline with a localized fallback accessible name", () => {
    const renderer = renderQuestTree(
      React.createElement(QuestInteractiveToken, {
        token: "synthetic",
        ariaLabel: " ",
        locale: "fr",
        displayMode: "sobre",
        onActivate: vi.fn(),
      }),
    );
    const button = renderer.root.findByType("button");

    expect(button.props.className).toContain("inline");
    expect(button.props["aria-label"]).toBe("Activer le mot");
    expect(button.props["aria-pressed"]).toBeUndefined();
  });

  it("keeps the same accessible activation available in every display mode", () => {
    for (const displayMode of ["exhaustif", "minimaliste", "sobre"] as const) {
      const onActivate = vi.fn();
      const renderer = renderQuestTree(
        React.createElement(QuestInteractiveToken, {
          token: "synthetic",
          ariaLabel: "Activate synthetic token",
          locale: "en",
          displayMode,
          onActivate,
        }),
      );
      const button = renderer.root.findByType("button");
      expect(button.props["data-display-mode"]).toBe(displayMode);
      expect(button.props["aria-label"]).toBe("Activate synthetic token");
      activateButton(button);
      expect(onActivate).toHaveBeenCalledTimes(1);
    }
  });
});

function activateButton(button: ReactTestInstance) {
  const handler: unknown = button.props.onClick;
  if (typeof handler !== "function") throw new Error("Expected a native button click handler.");
  Reflect.apply(handler, undefined, []);
}
