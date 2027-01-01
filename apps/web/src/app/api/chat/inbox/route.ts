import { auth } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUserIdentity } from "@/lib/authz";
import { handleApiError, validationErrorResponse } from "@/lib/http/api-errors";
import { unauthorizedJsonResponse } from "@/lib/http/auth-responses";
import { getSupabaseClerkRlsClient } from "@/lib/supabase/clerk-rls";
import {
  isNativeChatRequest,
  resolveNativeChatSession,
} from "../native-chat-session";
import type { DmConversation, ChatUser } from "@/components/chat/chat-types";
import { parseChatRows, parseChatSupabaseResult } from "@/lib/chat/postgrest";
import {
  isDmInboxRuntimeRow,
  type DmInboxRuntimeRow,
} from "@/lib/chat/runtime-contracts";

const markReadSchema = z.object({
  peerId: z.string().trim().min(1).max(256),
});

// Cache/no-store justification: l’inbox DM et son état de lecture sont privés, spécifiques à l’utilisateur et mutables.
const PRIVATE_NO_STORE_HEADERS = {
  "Cache-Control": "private, no-store",
};

function normalizeConversation(row: DmInboxRuntimeRow, previousHandle: string | null = null): DmConversation {
  const peer: ChatUser | null = row.peer_id === null ? null : {
    id: row.peer_id,
    display_name: row.peer_display_name?.trim() || row.peer_handle?.trim() || "Membre",
    handle: row.peer_handle?.trim() || row.peer_id,
    previous_handle: previousHandle,
    avatar_url: row.peer_avatar_url,
  };
  const deletedSenderLabel = row.deleted_sender_label?.trim() || null;

  return {
    peer,
    deletedSenderThreadId: row.deleted_sender_thread_id,
    deletedSenderLabel,
    lastMessage: {
      id: row.last_message_id,
      content: row.last_message_content,
      createdAt: row.last_message_created_at,
      senderId: row.last_message_sender_id,
      direction: row.last_message_direction === "sent" ? "sent" : "received",
      isDeletedSender: row.last_message_sender_id === null,
      deletedSenderLabel: row.last_message_sender_id === null ? deletedSenderLabel ?? "Utilisateur supprimé" : null,
    },
    unreadCount: Math.max(0, Number(row.unread_count ?? 0) || 0),
  };
}

type AuthenticatedRlsClient =
  | {
      ok: true;
      supabase: NonNullable<
        Awaited<ReturnType<typeof getSupabaseClerkRlsClient>>
      >;
    }
  | { ok: false; response: Response };

async function getAuthenticatedRlsClient(
  request: Request,
): Promise<AuthenticatedRlsClient> {
  if (isNativeChatRequest(request)) {
    const native = await resolveNativeChatSession(request);
    if (!native.ok) return { ok: false, response: native.response };
    return { ok: true, supabase: native.supabase };
  }
  const { userId } = await auth();
  if (!userId) {
    return { ok: false, response: unauthorizedJsonResponse() };
  }

  const identity = await getCurrentUserIdentity();
  if (!identity) {
    return { ok: false, response: unauthorizedJsonResponse() };
  }

  const supabase = await getSupabaseClerkRlsClient();
  if (!supabase) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          error: "Connexion sécurisée indisponible",
          hint: "Activez l'intégration native Clerk/Supabase dans Supabase et vérifiez que la session Clerk est disponible.",
        },
        { status: 503, headers: PRIVATE_NO_STORE_HEADERS },
      ),
    };
  }

  return { ok: true, supabase };
}

export async function GET(request: Request): Promise<Response> {
  const client = await getAuthenticatedRlsClient(request);
  if (!client.ok) {
    return client.response;
  }

  try {
    const rawResult: unknown = await client.supabase.rpc(
      "list_my_dm_conversations",
    );
    const result = parseChatSupabaseResult(rawResult);
    if (result.error)
      return handleApiError(result.error, "GET /api/chat/inbox");
    const rows = parseChatRows(result.data, isDmInboxRuntimeRow);
    if (!rows) throw new Error("La réponse de l'inbox DM est invalide.");
    const peerIds = [...new Set(rows.map((row) => row.peer_id).filter((id): id is string => Boolean(id)))];
    const previousHandles = new Map<string, string | null>();
    if (peerIds.length > 0) {
      const profiles = await client.supabase
        .from("public_profiles")
        .select("id, previous_handle")
        .in("id", peerIds);
      if (profiles.error) throw profiles.error;
      for (const profile of profiles.data ?? []) previousHandles.set(profile.id, profile.previous_handle);
    }

    return NextResponse.json(
      {
        conversations: rows.map((row) => normalizeConversation(row, row.peer_id ? previousHandles.get(row.peer_id) ?? null : null)),
      },
      { headers: PRIVATE_NO_STORE_HEADERS },
    );
  } catch (error) {
    return handleApiError(error, "GET /api/chat/inbox");
  }
}

export async function PATCH(request: Request): Promise<Response> {
  const client = await getAuthenticatedRlsClient(request);
  if (!client.ok) {
    return client.response;
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = markReadSchema.safeParse(payload);
  if (!parsed.success) {
    return validationErrorResponse(parsed.error.flatten().fieldErrors);
  }

  try {
    const rawResult: unknown = await client.supabase.rpc(
      "mark_my_dm_conversation_read",
      { p_peer_id: parsed.data.peerId },
    );
    const result = parseChatSupabaseResult(rawResult);
    if (result.error)
      return handleApiError(result.error, "PATCH /api/chat/inbox");
    if (typeof result.data !== "string") {
      throw new Error("La réponse de marquage de lecture est invalide.");
    }

    return NextResponse.json(
      {
        status: "read",
        peerId: parsed.data.peerId,
        lastReadAt: result.data,
      },
      { headers: PRIVATE_NO_STORE_HEADERS },
    );
  } catch (error) {
    return handleApiError(error, "PATCH /api/chat/inbox");
  }
}
