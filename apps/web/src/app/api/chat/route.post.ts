import { auth } from "@clerk/nextjs/server";
import { getCurrentUserIdentity } from "@/lib/authz";
import { unauthorizedJsonResponse } from "@/lib/http/auth-responses";
import { handleApiError } from "@/lib/http/api-errors";
import {
  createServerRateLimitResponse,
  verifyRateLimit,
} from "@/lib/rate-limit/server";
import { validateChatPostRequest } from "./route.post-validation";
import { processValidatedChatPost } from "./route.post-execution";
import { getChatSupabaseOrResponse } from "./route.post-support";
import {
  isNativeChatRequest,
  nativeChatScopeSupported,
  resolveNativeChatSession,
  unsupportedNativeChatScope,
  type AuthenticatedChatIdentity,
} from "./native-chat-session";
import type { ValidatedChatPost } from "./route.post-validation";
type ChatPostRequester =
  | ({ ok: true } & AuthenticatedChatIdentity & {
      supabase: Awaited<ReturnType<typeof getChatSupabaseOrResponse>> | null;
    })
  | { ok: false; response: Response };

async function resolveChatPostRequester(
  request: Request,
): Promise<ChatPostRequester> {
  if (isNativeChatRequest(request)) {
    const native = await resolveNativeChatSession(request);
    if (!native.ok) return { ok: false, response: native.response };
    return {
      ok: true,
      userId: native.userId,
      identity: native.identity,
      supabase: native.supabase,
    };
  }
  const { userId } = await auth();
  if (!userId) return { ok: false, response: unauthorizedJsonResponse() };
  const identity = await getCurrentUserIdentity({
    userId,
    syncActiveRole: true,
  });
  return identity
    ? { ok: true, userId, identity, supabase: null }
    : { ok: false, response: unauthorizedJsonResponse() };
}

function nativeTextScopeSupported(value: ValidatedChatPost): boolean {
  const { data, topicId, messageKind } = value;
  const textOnly =
    messageKind === "message" &&
    !data.attachmentUrl &&
    !data.attachmentType &&
    data.pollOptions === undefined &&
    !data.relatedEventId;
  const actionReferenceIsScoped =
    !data.actionId || data.channelType === "action";
  const recipientIsScoped = !data.recipientId || data.channelType === "dm";
  const hasUnsupportedContext = Boolean(
    data.feedbackId ||
    data.buddyRequestId ||
    data.operationId ||
    data.zoneName ||
    data.arrondissementId,
  );
  return (
    nativeChatScopeSupported(data.channelType, topicId) &&
    textOnly &&
    actionReferenceIsScoped &&
    recipientIsScoped &&
    !hasUnsupportedContext
  );
}

export async function POST(request: Request): Promise<Response> {
  const writeRateLimit = await verifyRateLimit(request, {
    limit: 20,
    window: 60,
  });
  const writeRateLimitResponse = createServerRateLimitResponse(
    writeRateLimit.allowed,
    writeRateLimit.retryAfter,
    writeRateLimit,
  );
  if (writeRateLimitResponse) return writeRateLimitResponse;
  const nativeRequest = isNativeChatRequest(request);
  const requester = await resolveChatPostRequester(request);
  if (!requester.ok) return requester.response;
  const { userId } = requester;
  const validation = await validateChatPostRequest(request, userId);
  if (!validation.ok) return validation.response;
  if (nativeRequest && !nativeTextScopeSupported(validation.value))
    return unsupportedNativeChatScope();
  return processChatPost(requester, validation.value, nativeRequest);
}

async function processChatPost(
  requester: Extract<ChatPostRequester, { ok: true }>,
  validated: ValidatedChatPost,
  nativeRequest: boolean,
): Promise<Response> {
  const { userId, identity } = requester;
  const supabaseResult =
    requester.supabase ?? (await getChatSupabaseOrResponse());
  if (supabaseResult instanceof Response) return supabaseResult;
  const supabase = supabaseResult;

  try {
    const response = await processValidatedChatPost({
      supabase,
      userId,
      identity,
      validated,
    });
    if (nativeRequest)
      response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error) {
    return handleApiError(error, "POST /api/chat (general)");
  }
}
