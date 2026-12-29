import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  owner: vi.fn(),
  request: vi.fn(),
}));

vi.mock("../shared/lib/supabase", () => ({ getClerkUserId: mocks.owner }));
vi.mock("../shared/lib/mobile-api-client", () => ({
  mobileRequest: mocks.request,
}));

import {
  loadMobileChatInbox,
  loadMobileChatPage,
  markMobileChatRead,
  sendMobileChatText,
} from "../features/chat/mobile-chat-service";

const messageId = "123e4567-e89b-42d3-a456-426614174000";
const community = { channel: "community", topic: "appel_aux_benevoles" } as const;

function sentMessage(sender = "owner") {
  return {
    id: messageId,
    created_at: "2026-12-01T10:00:00Z",
    content: "Présent",
    sender_id: sender,
    channel_type: "community",
    topic_id: community.topic,
    message_kind: "message",
  };
}

describe("mobile chat service owner and acknowledgements", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.owner.mockResolvedValue("owner");
  });

  it("loads existing inbox and pages with the server cursor", async () => {
    mocks.request.mockResolvedValueOnce({ conversations: [] }).mockResolvedValueOnce({
      messages: [],
      previousCursor: null,
      hasMore: false,
    });
    await expect(loadMobileChatInbox("owner")).resolves.toEqual([]);
    const cursor = { createdAt: "2026-12-01T10:00:00Z", id: messageId };
    await expect(loadMobileChatPage("owner", community, cursor)).resolves.toMatchObject({
      messages: [],
      hasMore: false,
    });
    expect(mocks.request.mock.calls[1][0]).toContain("beforeCreatedAt=");
    expect(mocks.request.mock.calls[1][0]).toContain(`beforeId=${messageId}`);
  });

  it("requires a confirmed sent message and rejects an identity change after transport", async () => {
    mocks.request.mockResolvedValueOnce({ status: "sent", message: sentMessage() });
    await expect(sendMobileChatText("owner", community, "Présent")).resolves.toMatchObject({
      mine: true,
      content: "Présent",
    });
    mocks.request.mockResolvedValueOnce({ status: "accepted", message: sentMessage() });
    await expect(sendMobileChatText("owner", community, "Présent")).rejects.toThrow(
      "Envoi non confirmé.",
    );
    mocks.owner.mockReset().mockResolvedValueOnce("owner").mockResolvedValueOnce("other");
    mocks.request.mockResolvedValueOnce({ status: "sent", message: sentMessage() });
    await expect(sendMobileChatText("owner", community, "Présent")).rejects.toThrow(
      "Session modifiée.",
    );
  });

  it("accepts only a read acknowledgement for the exact peer", async () => {
    mocks.request.mockResolvedValueOnce({
      status: "read",
      peerId: "peer",
      lastReadAt: "2026-12-01T10:00:00Z",
    });
    await expect(markMobileChatRead("owner", "peer")).resolves.toBeUndefined();
    mocks.request.mockResolvedValueOnce({
      status: "read",
      peerId: "other",
      lastReadAt: "2026-12-01T10:00:00Z",
    });
    await expect(markMobileChatRead("owner", "peer")).rejects.toThrow(
      "Lecture non confirmée.",
    );
  });
});
