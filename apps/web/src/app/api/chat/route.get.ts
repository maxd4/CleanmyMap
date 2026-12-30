import { auth } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { isVerifiedNonE2EClerkUserId } from "@/lib/auth/e2e-account-server";
import { getCurrentUserIdentity } from "@/lib/authz";
import { unauthorizedJsonResponse } from "@/lib/http/auth-responses";
import {
  isChatChannelType,
  getTerritoryFilter,
  type ChatChannelType,
} from "@/lib/chat/channels";
import { mergeRowGroupsById } from "@/lib/chat/postgrest";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { getSupabaseClerkRlsClient } from "@/lib/supabase/clerk-rls";
import { isNativeChatRequest, nativeChatScopeSupported, resolveNativeChatSession, unsupportedNativeChatScope } from "./native-chat-session";
import {
  CHAT_PAGE_SIZE,
  buildChatHistoryCursor,
  buildInclusiveThroughFilter,
  buildStrictBeforeFilter,
  isChatMessageId,
  parseChatHistoryCursor,
  type ChatHistoryCursor,
} from "@/lib/chat/chat-pagination";
import type { ChatMessageRow, ChatQueryResult } from "./route.shared";
import {
  messageSelect,
  parseArrondissement,
  sortChatMessages,
  applyChatTopicFilter,
  getChatTopicIdsFromValidation,
  getChatTopicRequestParam,
  validateTopicRequestForChannel,
  buildChatDirectScopeFactories,
  validateActionChannelParams,
  buildEmptyChatResponse,
} from "./route.shared";
import {
  enrichPollVoteSummaries,
  loadChatAccessContext,
  runMessageQuery,
} from "./route.data";

type ChatScopedQuery = {
  eq: (column: string, value: unknown) => ChatScopedQuery;
  in: (column: string, values: readonly unknown[]) => ChatScopedQuery;
  or: (filter: string) => ChatScopedQuery;
  limit: (count: number) => ChatQueryResult<ChatMessageRow>;
};
type ChatQueryFactory = () => ChatScopedQuery;
type ChatRequester = {
  userId: string;
  identity: NonNullable<Awaited<ReturnType<typeof getCurrentUserIdentity>>>;
  supabase?: NonNullable<Awaited<ReturnType<typeof getSupabaseClerkRlsClient>>>;
};
type ParsedChatGetRequest = Extract<ReturnType<typeof parseChatGetRequest>, { ok: true }>['data'];
type ChatPageValidation = {
  topicId: string | null;
  topicIds: ReturnType<typeof getChatTopicIdsFromValidation>;
} | { response: Response };
type ChatPageClients = {
  supabase: NonNullable<Awaited<ReturnType<typeof getSupabaseClerkRlsClient>>>;
  serviceSupabase: ReturnType<typeof getSupabaseServerClient>;
};

function buildTerritoryScopeQueryFactories({
  createMessageQuery,
  hasExplicitTerritoryContext,
  hasValidZone,
  topicId,
  zoneContext,
  zoneName,
}: {
  createMessageQuery: () => ChatScopedQuery;
  hasExplicitTerritoryContext: boolean;
  hasValidZone: boolean;
  topicId: string | null;
  zoneContext: Parameters<typeof getTerritoryFilter>[0];
  zoneName: string | null;
}): { factories: ChatQueryFactory[]; error: Response | null } {
  if (!hasValidZone) {
    return {
      factories: [],
      error: NextResponse.json(
        {
          error: hasExplicitTerritoryContext ? "Zone invalide" : "Zone manquante",
          hint: hasExplicitTerritoryContext
            ? "Votre zone n'est pas reconnue. Choisissez un arrondissement parisien ou une commune de la région."
            : "Choisissez un arrondissement parisien ou une commune de la région pour ouvrir ce canal.",
        },
        { status: 400 },
      ),
    };
  }

  const territory = getTerritoryFilter(zoneContext);
  const factories: ChatQueryFactory[] = [];
  if (zoneName) {
    factories.push(() => {
      let query = createMessageQuery()
        .eq("channel_type", "territory")
        .eq("zone_name", zoneName);
      if (topicId) query = query.eq("topic_id", topicId);
      return query;
    });
  }
  if (territory.zoneNames && territory.zoneNames.length > 0) {
    factories.push(() => {
      let query = createMessageQuery()
        .eq("channel_type", "territory")
        .in("zone_name", territory.zoneNames ?? []);
      if (topicId) query = query.eq("topic_id", topicId);
      return query;
    });
  }
  if (territory.arrondissementIds && territory.arrondissementIds.length > 0) {
    factories.push(() => {
      let query = createMessageQuery()
        .eq("channel_type", "territory")
        .in("arrondissement_id", territory.arrondissementIds ?? []);
      if (topicId) query = query.eq("topic_id", topicId);
      return query;
    });
  }
  if (factories.length === 0) {
    return {
      factories,
      error: NextResponse.json(
        {
          error: "Zone invalide",
          hint: "Votre zone n'est pas reconnue. Veuillez choisir un arrondissement ou une commune de la région.",
        },
        { status: 400 },
      ),
    };
  }
  return { factories, error: null };
}

function buildChatScopeQueryFactories({
  actionConversationId,
  channelType,
  createMessageQuery,
  hasExplicitTerritoryContext,
  hasValidZone,
  recipientId,
  topicId,
  userId,
  zoneContext,
  zoneName,
}: {
  actionConversationId: string | null;
  channelType: ChatChannelType;
  createMessageQuery: () => ChatScopedQuery;
  hasExplicitTerritoryContext: boolean;
  hasValidZone: boolean;
  recipientId: string | null;
  topicId: string | null;
  userId: string;
  zoneContext: Parameters<typeof getTerritoryFilter>[0];
  zoneName: string | null;
}): { factories: ChatQueryFactory[]; error: Response | null } {
  if (channelType === "community") {
    return {
      factories: [() => {
        let query = createMessageQuery().eq("channel_type", "community");
        if (topicId) query = query.eq("topic_id", topicId);
        return query;
      }],
      error: null,
    };
  }
  if (channelType === "dm" && !recipientId) {
    return {
      factories: [],
      error: NextResponse.json(
        { error: "Destinataire requis", hint: "Choisissez un membre pour charger la conversation privée." },
        { status: 400 },
      ),
    };
  }
  if (channelType === "dm" || channelType === "admin_elu") {
    return {
      factories: buildChatDirectScopeFactories({
        channelType,
        createQuery: createMessageQuery,
        userId,
        recipientId: recipientId ?? "",
        topicId,
      }),
      error: null,
    };
  }
  if (channelType === "territory") {
    return buildTerritoryScopeQueryFactories({
      createMessageQuery,
      hasExplicitTerritoryContext,
      hasValidZone,
      topicId,
      zoneContext,
      zoneName,
    });
  }
  if (channelType === "bug_report") {
    return {
      factories: [
        () => createMessageQuery().eq("channel_type", "bug_report").eq("sender_id", userId),
        () => createMessageQuery().eq("channel_type", "bug_report").eq("recipient_id", userId),
      ],
      error: null,
    };
  }
  if (channelType === "action" && actionConversationId) {
    return {
      factories: [() =>
        createMessageQuery()
          .eq("channel_type", "action")
          .eq("conversation_id", actionConversationId)],
      error: null,
    };
  }
  return { factories: [], error: null };
}

async function resolveActionConversationId({
  channelType,
  requestedActionId,
  supabase,
  userId,
  activeRole,
}: {
  channelType: string;
  requestedActionId: string | null;
  supabase: NonNullable<Awaited<ReturnType<typeof getSupabaseClerkRlsClient>>>;
  userId: string;
  activeRole: NonNullable<Awaited<ReturnType<typeof getCurrentUserIdentity>>>["activeRole"];
}): Promise<{ id: string | null; error: Response | null }> {
  if (channelType !== "action" || !requestedActionId) {
    return { id: null, error: null };
  }
  const serviceSupabase = getSupabaseServerClient(true);
  const { resolveActionDiscussionAccess } =
    await import("@/lib/chat/action-conversations");
  if (typeof serviceSupabase.from === "function") {
    const access = await resolveActionDiscussionAccess(serviceSupabase, requestedActionId, userId, activeRole);
    if (access.state === "excluded") {
      return { id: null, error: NextResponse.json({ error: "Vous êtes exclu de cette discussion." }, { status: 403 }) };
    }
    if (access.state === "forbidden") {
      return {
        id: null,
        error: NextResponse.json(
          { error: "Vous n'êtes pas autorisé à consulter cette discussion." },
          { status: 403 },
        ),
      };
    }
    if (access.state === "unavailable") {
      return { id: null, error: NextResponse.json({ error: "Discussion d'action introuvable." }, { status: 404 }) };
    }
  }
  const { data: conversation, error: conversationError } = await supabase
    .from("action_conversations")
    .select("id")
    .eq("action_id", requestedActionId)
    .maybeSingle();
  if (conversationError) throw conversationError;
  const id = typeof conversation?.id === "string" ? conversation.id : null;
  return id
    ? { id, error: null }
    : { id: null, error: NextResponse.json({ error: "Discussion d'action introuvable." }, { status: 404 }) };
}

type ChatGetRequestData = {
  channelType: ChatChannelType;
  recipientId: string | null;
  requestedTopicId: string | null;
  requestedArrondissement: number | null;
  requestedZoneName: string | null;
  requestedMessageId: string | null;
  requestedActionId: string | null;
  beforeCursor: ChatHistoryCursor | null;
};

function parseChatGetRequest(
  request: Request,
): { ok: true; data: ChatGetRequestData } | { ok: false; response: Response } {
  const { searchParams } = new URL(request.url);
  const channelTypeRaw = searchParams.get("channelType");
  const channelType = isChatChannelType(channelTypeRaw) ? channelTypeRaw : null;
  const requestedTopicId = getChatTopicRequestParam(searchParams);
  const requestedArrondissement = parseArrondissement(searchParams.get("arrondissementId"));
  const requestedZoneName = searchParams.get("zoneName")?.trim() || null;
  const requestedMessageId = searchParams.get("messageId")?.trim() || null;
  const requestedActionId = searchParams.get("actionId")?.trim() || null;
  const beforeCreatedAt = searchParams.get("beforeCreatedAt");
  const beforeId = searchParams.get("beforeId");
  const beforeCursor = parseChatHistoryCursor(beforeCreatedAt, beforeId);
  if ((beforeCreatedAt || beforeId) && !beforeCursor) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Curseur invalide", hint: "Le curseur doit contenir une date et un identifiant de message valides." },
        { status: 400 },
      ),
    };
  }
  if (!channelType) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Canal invalide", hint: "Le paramètre channelType doit être renseigné." },
        { status: 400 },
      ),
    };
  }
  const topicValidation = validateTopicRequestForChannel(channelType, requestedTopicId);
  if (requestedTopicId && topicValidation.error) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Salon invalide", hint: topicValidation.error },
        { status: 400 },
      ),
    };
  }
  return {
    ok: true,
    data: {
      channelType,
      recipientId: searchParams.get("recipientId"),
      requestedTopicId,
      requestedArrondissement,
      requestedZoneName,
      requestedMessageId,
      requestedActionId,
      beforeCursor,
    },
  };
}

async function resolveChatIdentity(request: Request): Promise<
  ChatRequester | Response
> {
  if (isNativeChatRequest(request)) {
    const native = await resolveNativeChatSession(request);
    return native.ok ? { userId: native.userId, identity: native.identity, supabase: native.supabase } : native.response;
  }
  const { userId } = await auth();
  if (!userId) return unauthorizedJsonResponse();
  const identity = await getCurrentUserIdentity({ syncActiveRole: true });
  if (!identity) return unauthorizedJsonResponse();
  return { userId, identity };
}

function nativeScopeError(request: Request, data: ParsedChatGetRequest): Response | null {
  if (!isNativeChatRequest(request)) return null;
  return nativeChatScopeSupported(data.channelType, data.requestedTopicId)
    ? null
    : unsupportedNativeChatScope();
}

function markNativeResponsePrivate(request: Request, response: Response): Response {
  if (isNativeChatRequest(request) && response.status < 400)
    response.headers.set("Cache-Control", "private, no-store");
  return response;
}

async function findChatTargetCursor(scopeQueryFactories: ChatQueryFactory[], requestedMessageId: string | null) {
  if (!requestedMessageId || !isChatMessageId(requestedMessageId)) return { cursor: null, found: false };
  const targetGroups = await Promise.all(scopeQueryFactories.map((factory) => runMessageQuery(factory().eq("id", requestedMessageId).limit(1))));
  const target = sortChatMessages(mergeRowGroupsById(targetGroups))[0];
  return target ? { cursor: buildChatHistoryCursor(target), found: true } : { cursor: null, found: false };
}

async function executeChatPage({
  supabase,
  serviceSupabase,
  userId,
  channelType,
  topicId,
  topicIds,
  recipientId,
  requestedMessageId,
  requestedActionId,
  beforeCursor,
  hasExplicitTerritoryContext,
  hasValidZone,
  zoneContext,
  zoneName,
  activeRole,
}: {
  supabase: NonNullable<Awaited<ReturnType<typeof getSupabaseClerkRlsClient>>>;
  serviceSupabase: ReturnType<typeof getSupabaseServerClient>;
  userId: string;
  channelType: ChatChannelType;
  topicId: string | null;
  topicIds: ReturnType<typeof getChatTopicIdsFromValidation>;
  recipientId: string | null;
  requestedMessageId: string | null;
  requestedActionId: string | null;
  beforeCursor: ChatHistoryCursor | null;
  hasExplicitTerritoryContext: boolean;
  hasValidZone: boolean;
  zoneContext: Parameters<typeof getTerritoryFilter>[0];
  zoneName: string | null;
  activeRole: NonNullable<Awaited<ReturnType<typeof getCurrentUserIdentity>>>["activeRole"];
}) {
  try {
    const messageSupabase = channelType === "admin_elu" ? serviceSupabase : supabase;
    const actionConversation = await resolveActionConversationId({ channelType, requestedActionId, supabase, userId, activeRole });
    if (actionConversation.error) return actionConversation.error;
    const createMessageQuery = (): ChatScopedQuery => applyChatTopicFilter(messageSupabase.from("app_messages").select(messageSelect).order("created_at", { ascending: false }).order("id", { ascending: false }), topicIds) as unknown as ChatScopedQuery;
    const scope = buildChatScopeQueryFactories({ actionConversationId: actionConversation.id, channelType, createMessageQuery, hasExplicitTerritoryContext, hasValidZone, recipientId, topicId, userId, zoneContext, zoneName });
    if (scope.error) return scope.error;
    if (scope.factories.length === 0) return buildEmptyChatResponse(requestedMessageId);
    const target = await findChatTargetCursor(scope.factories, requestedMessageId);
    const pageGroups = await Promise.all(scope.factories.map((factory) => {
      let query = factory();
      if (target.cursor) query = query.or(buildInclusiveThroughFilter(target.cursor));
      else if (beforeCursor) query = query.or(buildStrictBeforeFilter(beforeCursor));
      return runMessageQuery(query.limit(CHAT_PAGE_SIZE + 1));
    }));
    const mergedRows = mergeRowGroupsById(pageGroups);
    const newestFirst = sortChatMessages(mergedRows).reverse();
    const pageRows = newestFirst.slice(0, CHAT_PAGE_SIZE);
    const messages = await enrichPollVoteSummaries(messageSupabase, serviceSupabase, userId, sortChatMessages(pageRows));
    return NextResponse.json({
      messages,
      previousCursor: messages[0] ? buildChatHistoryCursor(messages[0]) : null,
      hasMore: newestFirst.length > CHAT_PAGE_SIZE || pageGroups.some((group) => group.length > CHAT_PAGE_SIZE),
      ...(requestedMessageId ? { targetMessageId: requestedMessageId, targetStatus: target.found ? ("found" as const) : ("unavailable" as const) } : {}),
    });
  } catch (error) {
    console.error("[GET /api/chat] Database Error:", error);
    return NextResponse.json({
      error: "Erreur Base de Données",
      hint: channelType === "territory" && !hasValidZone
        ? "Choisissez un arrondissement parisien ou une commune de la région."
        : "Vérifiez que la table 'app_messages' existe et que les profils sont synchronisés.",
    }, { status: 500 });
  }
}

async function validateChatPageRequest(data: ParsedChatGetRequest): Promise<ChatPageValidation> {
  const { channelType, requestedTopicId, recipientId, requestedActionId } = data;
  if (channelType === "community" && requestedTopicId === "spogomi") {
    return { response: NextResponse.json({ error: "Le salon global SPOGOMI a été remplacé par les salons de chaque événement." }, { status: 404 }) };
  }
  const topicValidation = validateTopicRequestForChannel(channelType, requestedTopicId);
  if (channelType === "dm" && recipientId) {
    try {
      if (!(await isVerifiedNonE2EClerkUserId(recipientId))) {
        return { response: NextResponse.json({ error: "Conversation indisponible" }, { status: 404 }) };
      }
    } catch {
      return { response: NextResponse.json({ error: "Connexion sécurisée indisponible" }, { status: 503 }) };
    }
  }
  const actionChannelError = validateActionChannelParams(channelType, requestedActionId);
  if (actionChannelError) return { response: actionChannelError };
  return { topicId: topicValidation.topicId, topicIds: getChatTopicIdsFromValidation(topicValidation) };
}

async function resolveChatPageClients(request: Request, nativeSupabase?: ChatRequester["supabase"]): Promise<ChatPageClients | Response> {
  const supabase = isNativeChatRequest(request) ? nativeSupabase : await getSupabaseClerkRlsClient();
  if (!supabase) {
    return NextResponse.json(
      {
        error: "Connexion sécurisée indisponible",
        hint: "Activez l'intégration native Clerk/Supabase dans Supabase et vérifiez que la session Clerk est disponible.",
      },
      { status: 503 },
    );
  }
  return { supabase, serviceSupabase: getSupabaseServerClient(true) };
}

async function parseSupportedChatRequest(request: Request) {
  const parsed = parseChatGetRequest(request);
  if (!parsed.ok) return parsed;
  const nativeError = nativeScopeError(request, parsed.data);
  return nativeError ? { ok: false as const, response: nativeError } : parsed;
}

export async function GET(request: Request): Promise<Response> {
  const requester = await resolveChatIdentity(request);
  if (requester instanceof Response) return requester;
  const { userId, identity } = requester;
  const parsedRequest = await parseSupportedChatRequest(request);
  if (!parsedRequest.ok) return parsedRequest.response;
  const validation = await validateChatPageRequest(parsedRequest.data);
  if ("response" in validation) return validation.response;
  const clients = await resolveChatPageClients(request, requester.supabase);
  if (clients instanceof Response) return clients;
  const { channelType, recipientId, requestedMessageId, requestedActionId, requestedArrondissement, requestedZoneName, beforeCursor } = parsedRequest.data;

  const accessContext = await loadChatAccessContext(clients.serviceSupabase, userId, {
    requestedZoneName,
    requestedArrondissement,
    channelType,
    roleLabel: identity.activeRole,
  });
  if (accessContext.error) return accessContext.error;
  const {
    hasExplicitTerritoryContext,
    zoneContext,
    zoneName,
    hasValidZone,
  } = accessContext;

  const response = await executeChatPage({
    ...clients,
    userId,
    channelType,
    topicId: validation.topicId,
    topicIds: validation.topicIds,
    recipientId,
    requestedMessageId,
    requestedActionId,
    beforeCursor,
    hasExplicitTerritoryContext,
    hasValidZone,
    zoneContext,
    zoneName,
    activeRole: identity.activeRole,
  });
  return markNativeResponsePrivate(request, response);
}
