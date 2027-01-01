import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET, PATCH } from "./route";

const authMock = vi.hoisted(() => vi.fn());
const getCurrentUserIdentityMock = vi.hoisted(() => vi.fn());
const getSupabaseClerkRlsClientMock = vi.hoisted(() => vi.fn());
const rpcMock = vi.hoisted(() => vi.fn());
const profileRows = vi.hoisted(() => ({ data: [] as Array<{ id: string; previous_handle: string | null }>, error: null as { message?: string } | null }));
const fromMock = vi.hoisted(() => vi.fn());

vi.mock("@clerk/nextjs/server", () => ({ auth: authMock }));
vi.mock("@/lib/authz", () => ({ getCurrentUserIdentity: getCurrentUserIdentityMock }));
vi.mock("@/lib/supabase/clerk-rls", () => ({
  getSupabaseClerkRlsClient: getSupabaseClerkRlsClientMock,
}));

function assertResponse(response: Response): Response {
  if (!response) {
    throw new Error("Expected a route response");
  }
  return response;
}

describe("/api/chat/inbox", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authMock.mockResolvedValue({ userId: "user-1" });
    getCurrentUserIdentityMock.mockResolvedValue({ userId: "user-1" });
    profileRows.data = [];
    profileRows.error = null;
    fromMock.mockImplementation(() => {
      const query = {
        select: () => query,
        in: async () => profileRows,
      };
      return query;
    });
    getSupabaseClerkRlsClientMock.mockResolvedValue({ rpc: rpcMock, from: fromMock });
  });

  it("returns normalized conversations from the RLS-scoped RPC", async () => {
    rpcMock.mockResolvedValue({
      data: [
        {
          peer_id: "peer-1",
          peer_display_name: " Alex ",
          peer_handle: "alex",
          peer_avatar_url: null,
          last_message_id: "message-1",
          last_message_content: "Bonjour",
          last_message_created_at: "2026-08-25T12:00:00.000Z",
          last_message_sender_id: "peer-1",
          last_message_direction: "received",
          unread_count: "2",
          deleted_sender_thread_id: null,
          deleted_sender_label: null,
        },
      ],
      error: null,
    });
    profileRows.data = [{ id: "peer-1", previous_handle: "ancien_alex" }];

    const response = assertResponse(await GET(new Request("http://localhost/api/chat/inbox")));
    const body = (await response.json()) as {
      conversations: Array<{
        peer: { id: string; display_name: string; handle: string; previous_handle: string | null };
        lastMessage: { direction: string };
        unreadCount: number;
      }>;
    };

    expect(response.status).toBe(200);
    expect(body.conversations[0]).toMatchObject({
      peer: { id: "peer-1", display_name: "Alex", handle: "alex", previous_handle: "ancien_alex" },
      lastMessage: { direction: "received" },
      unreadCount: 2,
    });
    expect(rpcMock).toHaveBeenCalledWith("list_my_dm_conversations");
  });

  it("projects an anonymized sender without profile identity or avatar", async () => {
    rpcMock.mockResolvedValue({
      data: [{
        peer_id: null,
        peer_display_name: "Utilisateur supprimé le 31/12/2026",
        peer_handle: null,
        peer_avatar_url: null,
        last_message_id: "message-deleted-sender",
        last_message_content: "Message conservé",
        last_message_created_at: "2026-12-31T12:00:00.000Z",
        last_message_sender_id: null,
        last_message_direction: "received",
        unread_count: 0,
        deleted_sender_thread_id: "00000000-0000-4000-8000-000000000099",
        deleted_sender_label: "Utilisateur supprimé le 31/12/2026",
      }],
      error: null,
    });

    const response = assertResponse(await GET(new Request("http://localhost/api/chat/inbox")));
    const body = await response.json() as { conversations: Array<Record<string, unknown>> };

    expect(response.status).toBe(200);
    expect(body.conversations[0]).toMatchObject({
      peer: null,
      deletedSenderThreadId: "00000000-0000-4000-8000-000000000099",
      deletedSenderLabel: "Utilisateur supprimé le 31/12/2026",
      lastMessage: {
        senderId: null,
        isDeletedSender: true,
        deletedSenderLabel: "Utilisateur supprimé le 31/12/2026",
        content: "Message conservé",
        createdAt: "2026-12-31T12:00:00.000Z",
      },
    });
    expect(JSON.stringify(body)).not.toContain("peer-avatar");
    expect(JSON.stringify(body)).not.toContain("peer_handle");
  });

  it("marks only the requested peer through the idempotent read RPC", async () => {
    rpcMock.mockResolvedValue({
      data: "2026-08-25T12:00:00.000Z",
      error: null,
    });

    const response = assertResponse(await PATCH(
      new Request("http://localhost/api/chat/inbox", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ peerId: "peer-1" }),
      }),
    ));
    const body = (await response.json()) as { peerId: string; status: string };

    expect(response.status).toBe(200);
    expect(body).toMatchObject({ peerId: "peer-1", status: "read" });
    expect(rpcMock).toHaveBeenCalledWith("mark_my_dm_conversation_read", {
      p_peer_id: "peer-1",
    });
  });

  it("rejects an invalid read cursor target before contacting Supabase", async () => {
    const response = assertResponse(await PATCH(
      new Request("http://localhost/api/chat/inbox", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ peerId: "" }),
      }),
    ));

    expect(response.status).toBe(422);
    expect(rpcMock).not.toHaveBeenCalled();
  });

  it("maps an invalid DM peer RPC error to HTTP 422 without leaking provider details", async () => {
    rpcMock.mockResolvedValue({
      data: null,
      error: {
        message: "Invalid DM peer",
        code: "P0001",
        details: "internal permission boundary",
        hint: "internal hint",
      },
    });

    const response = assertResponse(await PATCH(
      new Request("http://localhost/api/chat/inbox", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ peerId: "peer-1" }),
      }),
    ));
    const body = (await response.json()) as { error?: string };

    expect(response.status).toBe(422);
    expect(body.error).toBe("Certains champs doivent être corrigés avant de continuer.");
    expect(JSON.stringify(body)).not.toContain("internal permission boundary");
    expect(JSON.stringify(body)).not.toContain("internal hint");
  });

  it("maps a missing DM peer RPC error to HTTP 404", async () => {
    rpcMock.mockResolvedValue({
      data: null,
      error: { message: "DM peer not found", code: "P0001" },
    });

    const response = assertResponse(await PATCH(
      new Request("http://localhost/api/chat/inbox", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ peerId: "peer-1" }),
      }),
    ));

    expect(response.status).toBe(404);
  });

  it("keeps permission errors classified without exposing Supabase details", async () => {
    rpcMock.mockResolvedValue({
      data: null,
      error: {
        message: "permission denied",
        code: "42501",
        details: "internal RLS policy detail",
      },
    });

    const response = assertResponse(await PATCH(
      new Request("http://localhost/api/chat/inbox", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ peerId: "peer-1" }),
      }),
    ));
    const body = (await response.json()) as { error?: string };

    expect(response.status).toBe(403);
    expect(body.error).toBe("Vous n'avez pas accès à cette page.");
    expect(JSON.stringify(body)).not.toContain("internal RLS policy detail");
  });

  it("fails closed when the inbox projection is malformed", async () => {
    rpcMock.mockResolvedValue({
      data: [{ peer_id: "peer-1", last_message_direction: "unknown" }],
      error: null,
    });

    const response = assertResponse(await GET(new Request("http://localhost/api/chat/inbox")));
    const body = await response.json();

    expect(response.status).toBe(422);
    expect(body.error).toBe("Certains champs doivent être corrigés avant de continuer.");
    expect(JSON.stringify(body)).not.toContain("peer-1");
  });

  it("fails closed when the read RPC returns a non-string timestamp", async () => {
    rpcMock.mockResolvedValue({ data: 42, error: null });

    const response = assertResponse(await PATCH(
      new Request("http://localhost/api/chat/inbox", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ peerId: "peer-1" }),
      }),
    ));

    expect(response.status).toBe(422);
  });
});
