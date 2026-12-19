import { act, create } from "react-test-renderer";
import { describe, expect, it, vi } from "vitest";
import { ConnectTabs } from "./connect-components";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => { callback(0); return 0; });

describe("ConnectTabs behavior", () => {
  it("keeps tab selection and panel relationships in sync for click and keyboard navigation", async () => {
    const setActiveTab = vi.fn();
    let tree!: ReturnType<typeof create>;
    act(() => { tree = create(<ConnectTabs activeTab="discussions" setActiveTab={setActiveTab} fr />); });
    const tabs = tree.root.findAllByProps({ role: "tab" });
    expect(tabs.map(tab => tab.props["aria-selected"])).toEqual([true, false]);
    expect(tabs[0].props["aria-controls"]).toBe("connect-panel-discussions");
    await act(() => tabs[0].props.onKeyDown({ key: "ArrowRight", preventDefault: vi.fn() }));
    expect(setActiveTab).toHaveBeenCalledWith("dm");
    await act(() => tabs[1].props.onClick());
    expect(setActiveTab).toHaveBeenLastCalledWith("dm");
    await act(() => tabs[1].props.onKeyDown({ key: "Home", preventDefault: vi.fn() }));
    expect(setActiveTab).toHaveBeenLastCalledWith("discussions");
    act(() => tree.unmount());
  });

  it("wraps left navigation and exposes translated labels", async () => {
    const setActiveTab = vi.fn();
    let tree!: ReturnType<typeof create>;
    act(() => { tree = create(<ConnectTabs activeTab="discussions" setActiveTab={setActiveTab} fr={false} />); });
    const tabs = tree.root.findAllByProps({ role: "tab" });
    expect(tree.toJSON()).toBeTruthy();
    expect(tree.root.findByProps({ role: "tablist" }).props["aria-label"]).toBe("Messaging sections");
    await act(() => tabs[0].props.onKeyDown({ key: "ArrowLeft", preventDefault: vi.fn() }));
    expect(setActiveTab).toHaveBeenCalledWith("dm");
    await act(() => tabs[1].props.onKeyDown({ key: "End", preventDefault: vi.fn() }));
    expect(setActiveTab).toHaveBeenLastCalledWith("dm");
    act(() => tree.unmount());
  });
});
