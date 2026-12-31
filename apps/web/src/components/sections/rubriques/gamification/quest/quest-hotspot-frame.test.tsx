import type { ReactTestInstance } from "react-test-renderer";
import { describe, expect, it, vi } from "vitest";
import { QuestHotspotFrame } from "./quest-hotspot-frame";
import { renderQuestTree } from "./quest-test-fixtures";

describe("QuestHotspotFrame", () => {
  it("renders a labeled, touch-sized native button at the target and activates once", () => {
    const onActivate = vi.fn();
    const renderer = renderQuestTree(
      <QuestHotspotFrame
        target={{ xPercent: 42, yPercent: 64, label: "Synthetic target" }}
        locale="en"
        displayMode="exhaustif"
        onActivate={onActivate}
      >
        <span role="img" aria-label="Synthetic illustration">synthetic illustration</span>
      </QuestHotspotFrame>,
    );
    const button = renderer.root.findByType("button");

    expect(button.props.type).toBe("button");
    expect(button.props["aria-label"]).toBe("Synthetic target");
    expect(button.props.style).toMatchObject({ left: "42%", top: "64%", minWidth: 44, minHeight: 44 });
    expect(button.props.className).toContain("focus-visible:outline");
    activateButton(button);
    expect(onActivate).toHaveBeenCalledTimes(1);
  });

  it("keeps invalid coordinates in the frame and supplies a localized fallback label", () => {
    const renderer = renderQuestTree(
      <QuestHotspotFrame
        target={{ xPercent: Number.NaN, yPercent: 101, label: " " }}
        locale="fr"
        displayMode="sobre"
        onActivate={vi.fn()}
      >
        <span>synthetic illustration</span>
      </QuestHotspotFrame>,
    );
    const button = renderer.root.findByType("button");

    expect(button.props["aria-label"]).toBe("Activer cette zone");
    expect(button.props.style).toMatchObject({ left: "50%", top: "100%", minWidth: 44, minHeight: 44 });
  });

  it("keeps a labeled native hotspot available in all display modes", () => {
    for (const displayMode of ["exhaustif", "minimaliste", "sobre"] as const) {
      const onActivate = vi.fn();
      const renderer = renderQuestTree(
        <QuestHotspotFrame
          target={{ xPercent: 50, yPercent: 50, label: "Synthetic target" }}
          locale="fr"
          displayMode={displayMode}
          onActivate={onActivate}
        >
          <span>synthetic illustration</span>
        </QuestHotspotFrame>,
      );
      const button = renderer.root.findByType("button");
      expect(renderer.root.findByProps({ "data-display-mode": displayMode }).type).toBe("div");
      expect(button.props["aria-label"]).toBe("Synthetic target");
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
