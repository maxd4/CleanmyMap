import React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { commonNativeComponents } from "./support/native-component";
import {
  enableTestRendererActEnvironment,
  findButtonByLabel,
  testTextContent,
} from "./test-renderer-helpers";
const state = vi.hoisted(() => ({
  owner: vi.fn(),
  subscribe: vi.fn(),
  inbox: vi.fn(),
  listener: null as null | ((owner: string | null) => void),
}));
vi.mock("react-native", () => commonNativeComponents());
vi.mock("../shared/lib/supabase", () => ({
  getClerkUserId: state.owner,
  subscribeToClerkIdentityChanges: state.subscribe,
}));
vi.mock("../features/chat/mobile-chat-service", () => ({
  loadMobileChatInbox: state.inbox,
}));
vi.mock("../features/chat/chat-thread-screen", () => ({
  ChatThreadScreen: ({ scope }: { scope: unknown }) =>
    React.createElement("Text", null, `THREAD:${JSON.stringify(scope)}`),
}));
import { MobileChatScreen } from "../features/chat/mobile-chat-screen";
enableTestRendererActEnvironment();

describe("mobile chat navigation and owner transition", () => {
  beforeEach(() => {
    state.owner.mockReset().mockResolvedValue("owner-a");
    state.subscribe
      .mockReset()
      .mockImplementation((listener: (owner: string | null) => void) => {
        state.listener = listener;
        return () => {
          state.listener = null;
        };
      });
    state.inbox
      .mockReset()
      .mockResolvedValue([
        {
          peerId: "peer-a",
          name: "Ada",
          content: "Bonjour",
          createdAt: "2026-11-30T12:00:00Z",
          unread: 1,
        },
      ]);
  });
  it("opens only existing inbox threads and clears the previous owner on identity change", async () => {
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(<MobileChatScreen />);
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(testTextContent(renderer.root)).toContain("Ada");
    expect(testTextContent(renderer.root)).toContain("Appels aux bénévoles");
    const conversation = findButtonByLabel(renderer, "Ada");
    await act(async () => {
      (conversation?.props.onPress as (() => void) | undefined)?.();
    });
    expect(testTextContent(renderer.root)).toContain(
      'THREAD:{"channel":"dm","peerId":"peer-a"}',
    );
    state.inbox.mockResolvedValueOnce([]);
    await act(async () => {
      state.listener?.("owner-b");
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(testTextContent(renderer.root)).not.toContain("owner-a");
    expect(testTextContent(renderer.root)).not.toContain("Bonjour");
    expect(state.inbox).toHaveBeenLastCalledWith("owner-b");
  });
});
