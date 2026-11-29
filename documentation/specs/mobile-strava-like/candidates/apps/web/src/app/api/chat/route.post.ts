import { auth } from "@clerk/nextjs/server";
import { isNativeChatRequest, resolveNativeChatSession, nativeChatScopeSupported, unsupportedNativeChatScope } from "./native-chat-session";
import { getCurrentUserIdentity } from "@/lib/authz";
import { unauthorizedJsonResponse } from "@/lib/http/auth-responses";
import { handleApiError } from "@/lib/http/api-errors";
import { createServerRateLimitResponse, verifyRateLimit } from "@/lib/rate-limit/server";
import { validateChatPostRequest } from "./route.post-validation";
import { processValidatedChatPost } from "./route.post-execution";
import { getChatSupabaseOrResponse } from "./route.post-support";
export async function POST(request: Request) {
  const writeRateLimit = await verifyRateLimit(request, { limit: 20, window: 60 });
  const writeRateLimitResponse = createServerRateLimitResponse(
    writeRateLimit.allowed,
    writeRateLimit.retryAfter,
    writeRateLimit,
  );
  if (writeRateLimitResponse) {
    return writeRateLimitResponse;
  }
  const native = isNativeChatRequest(request) ? await resolveNativeChatSession(request) : null;
  if (native instanceof Response) return native;
  const { userId } = native ?? await auth();
  if (!userId) return unauthorizedJsonResponse();
  const identity = native?.identity ?? await getCurrentUserIdentity({ userId, syncActiveRole: true });
  if (!identity) return unauthorizedJsonResponse();
  const validation = await validateChatPostRequest(request, userId);
  if (!validation.ok) return validation.response;
  const { data: parsedData, topicId, messageKind, isExternalActionShare, isBuddyContact } = validation.value;

  if (native && (!nativeChatScopeSupported(parsedData.channelType, topicId) || messageKind !== "message"
    || isExternalActionShare || isBuddyContact || parsedData.feedbackId || parsedData.attachmentUrl || parsedData.attachmentPath
    || parsedData.relatedEventId || parsedData.pollOptions !== undefined)) return unsupportedNativeChatScope();

  const supabaseResult = native?.supabase ?? await getChatSupabaseOrResponse();
  if (supabaseResult instanceof Response) return supabaseResult;
  const supabase = supabaseResult;

  try {
    const response = await processValidatedChatPost({ supabase, userId, identity, validated: { data: parsedData, topicId, messageKind, isExternalActionShare, isBuddyContact } });
    if (native) response.headers.set('Cache-Control', 'private, no-store');
    return response;
  } catch (error) {
    return handleApiError(error, "POST /api/chat (general)");
  }
}
