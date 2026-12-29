import React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { commonNativeComponents } from "./support/native-component";
import {
  enableTestRendererActEnvironment,
  findButtonByLabel,
  testTextContent,
} from "./test-renderer-helpers";

const mocks = vi.hoisted(() => ({
  loadPage: vi.fn(),
  sendText: vi.fn(),
  markRead: vi.fn(),
}));

vi.mock("react-native", () => commonNativeComponents());
vi.mock("../features/chat/mobile-chat-service", () => ({
  loadMobileChatPage: mocks.loadPage,
  sendMobileChatText: mocks.sendText,
  markMobileChatRead: mocks.markRead,
}));

import { ChatThreadScreen } from "../features/chat/chat-thread-screen";

enableTestRendererActEnvironment();

const privateMessage = {
  id: "123e4567-e89b-42d3-a456-426614174000",
  createdAt: "2026-12-01T10:00:00Z",
  content: "Message privé préchargé",
  author: "Membre",
  mine: false,
  extra: false,
};

describe("mobile chat thread privacy after failed writes", () => {
  beforeEach(() => {
    mocks.loadPage.mockReset().mockResolvedValue({
      messages: [privateMessage],
      previousCursor: null,
      hasMore: false,
    });
    mocks.sendText.mockReset();
    mocks.markRead.mockReset();
  });

  it("clears private messages and the draft after an ambiguous send, then blocks retry", async () => {
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(
        <ChatThreadScreen
          owner="owner"
          scope={{ channel: "community", topic: "appel_aux_benevoles" }}
          title="Appels aux bénévoles"
          onClose={vi.fn()}
        />,
      );
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    const input = renderer.root.findByProps({ accessibilityLabel: "Votre message" });
    await act(async () => {
      await input.props.onChangeText("Message à envoyer");
    });
    mocks.sendText.mockRejectedValueOnce(new Error("Serveur indisponible."));
    await act(async () => {
      await findButtonByLabel(renderer, "Envoyer")?.props.onPress();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(testTextContent(renderer.root)).not.toContain(privateMessage.content);
    expect(renderer.root.findByProps({ accessibilityLabel: "Votre message" })).toMatchObject({
      props: { editable: false, value: "" },
    });
    expect(findButtonByLabel(renderer, "Envoyer")).toBeUndefined();
    expect(testTextContent(renderer.root)).toContain("Actualisez avant de décider de renvoyer.");
    expect(mocks.sendText).toHaveBeenCalledTimes(1);
    act(() => renderer.unmount());
  });

  it("clears a private DM after its read acknowledgement fails", async () => {
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(
        <ChatThreadScreen
          owner="owner"
          scope={{ channel: "dm", peerId: "peer" }}
          title="Membre"
          onClose={vi.fn()}
        />,
      );
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    mocks.markRead.mockRejectedValueOnce(new Error("Lecture non confirmée."));
    await act(async () => {
      await findButtonByLabel(renderer, "Marquer la conversation comme lue")?.props.onPress();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(testTextContent(renderer.root)).not.toContain(privateMessage.content);
    expect(renderer.root.findByProps({ accessibilityLabel: "Votre message" })).toMatchObject({
      props: { editable: false, value: "" },
    });
    expect(mocks.markRead).toHaveBeenCalledWith("owner", "peer");
    act(() => renderer.unmount());
  });
});
