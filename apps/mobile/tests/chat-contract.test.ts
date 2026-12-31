import { describe, expect, it } from "vitest";
import {
  clearPrivateThreadAfterError,
  decodeChatInbox,
  decodeChatMessage,
  decodeChatPage,
  encodeChatText,
  mergeChatMessages,
  type ChatScope,
} from "../features/chat/chat-contract";
const scope: ChatScope = { channel: "dm", peerId: "peer" };
const id = "00000000-0000-4000-8000-000000000001";
const row = {
  id,
  created_at: "2026-11-30T12:00:00Z",
  content: "Bonjour",
  sender_id: "peer",
  recipient_id: "me",
  channel_type: "dm",
  message_kind: "message",
  sender: { display_name: "Ada" },
};
describe("native chat projection", () => {
  it("rejects private messages outside the requested pair and community topic", () => {
    expect(decodeChatMessage(row, "me", scope).mine).toBe(false);
    expect(() =>
      decodeChatMessage({ ...row, recipient_id: "other" }, "me", scope),
    ).toThrow();
    expect(() =>
      decodeChatMessage(
        { ...row, channel_type: "community", topic_id: "spogomi" },
        "me",
        { channel: "community", topic: "appel_aux_benevoles" },
      ),
    ).toThrow();
  });
  it("uses the server cursor and merges pages without duplicating messages", () => {
    const page = decodeChatPage(
      {
        messages: [row],
        previousCursor: { createdAt: row.created_at, id },
        hasMore: true,
      },
      "me",
      scope,
    );
    expect(mergeChatMessages(page.messages, page.messages)).toHaveLength(1);
    expect(() =>
      decodeChatPage(
        { messages: [row], previousCursor: null, hasMore: true },
        "me",
        scope,
      ),
    ).toThrow();
  });
  it("decodes an anonymized DM sender without losing its body or date", () => {
    const deletedMessage = {
      ...row,
      sender_id: null,
      sender_deleted_at: "2026-12-31T12:00:00Z",
      deleted_sender_label: "Utilisateur supprimé le 31/12/2026",
      deleted_sender_thread_id: "00000000-0000-4000-8000-000000000099",
      sender: null,
    };

    expect(decodeChatMessage(deletedMessage, "me", scope)).toMatchObject({
      id,
      createdAt: row.created_at,
      content: row.content,
      author: "Utilisateur supprimé le 31/12/2026",
      senderId: null,
      isDeletedSender: true,
      mine: false,
    });
  });
  it("sends only standard text in the selected scope", () => {
    expect(encodeChatText(scope, " Bonjour ")).toEqual({
      channelType: "dm",
      recipientId: "peer",
      content: "Bonjour",
      messageKind: "message",
    });
    expect(() => encodeChatText(scope, " ")).toThrow();
    expect(() => encodeChatText(scope, "a".repeat(2001))).toThrow();
  });
  it("rejects invalid inbox payload rather than reporting no conversations", () => {
    expect(() => decodeChatInbox({ conversations: null })).toThrow();
    expect(decodeChatInbox({ conversations: [] })).toEqual([]);
  });
  it("decodes a deleted-peer inbox row as a non-actionable anonymized conversation", () => {
    expect(decodeChatInbox({
      conversations: [{
        peer: null,
        deletedSenderThreadId: "00000000-0000-4000-8000-000000000099",
        deletedSenderLabel: "Utilisateur supprimé le 31/12/2026",
        lastMessage: {
          id,
          content: "Bonjour",
          createdAt: row.created_at,
          senderId: null,
          direction: "received",
          isDeletedSender: true,
          deletedSenderLabel: "Utilisateur supprimé le 31/12/2026",
        },
        unreadCount: 0,
      }],
    })).toEqual([{
      peerId: null,
      deletedSenderThreadId: "00000000-0000-4000-8000-000000000099",
      isDeletedPeer: true,
      name: "Utilisateur supprimé le 31/12/2026",
      content: "Bonjour",
      createdAt: row.created_at,
      unread: 0,
    }]);
  });
  it("clears private rows, pagination and draft and blocks composition after an access error", () => {
    expect(clearPrivateThreadAfterError()).toEqual({
      messages: [],
      cursor: null,
      draft: "",
      authorized: false,
    });
  });
});
