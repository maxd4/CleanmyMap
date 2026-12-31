import { beforeEach, describe, expect, it, vi } from "vitest";
import { getSupabaseClerkRlsClient } from "@/lib/supabase/clerk-rls";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import {
  persistChatPostAndNotify,
  type ChatPostPersistenceContext,
} from "./route.post-persistence";
import type { ValidatedChatPost } from "./route.post-validation";

const callbacks = vi.hoisted(() => ({ callbacks: [] as Array<() => Promise<void>> }));
const afterMock = vi.hoisted(() => vi.fn());
const getClerkRlsClientMock = vi.hoisted(() => vi.fn());
const getServerClientMock = vi.hoisted(() => vi.fn());
const evaluateRewardMock = vi.hoisted(() => vi.fn());
const shouldAttemptMock = vi.hoisted(() => vi.fn());
const createNotificationsMock = vi.hoisted(() => vi.fn());
const messageRow = vi.hoisted(() => ({
  id: "synthetic-message-id",
  sender_id: "synthetic-sender",
  recipient_id: "synthetic-owner",
  channel_type: "dm",
  message_kind: "message",
  content: "synthetic-dm-phrase",
}));
const envMock = vi.hoisted(() => ({
  CLERK_IMU_OWNER_USER_ID: "synthetic-owner",
  QUEST_VERIFICATION_SALT: "synthetic-salt",
  QUEST_DM_BONUS_SECRET_HASH: "a".repeat(64),
}));

vi.mock("next/server", () => ({ after: afterMock }));
vi.mock("@/lib/supabase/clerk-rls", () => ({ getSupabaseClerkRlsClient: getClerkRlsClientMock }));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseServerClient: getServerClientMock }));
vi.mock("@/lib/env", () => ({ env: envMock }));
vi.mock("@/lib/gamification/quest/quest-secret-dm", () => ({
  evaluateAndRecordSecretDmReward: evaluateRewardMock,
  shouldAttemptSecretDmEvaluation: shouldAttemptMock,
}));
vi.mock("@/lib/chat/chat-notifications", () => ({ createChatNotificationsForMessage: createNotificationsMock }));
vi.mock("@/lib/http/api-errors", () => ({ handleApiError: vi.fn(() => new Response(null, { status: 500 })) }));
vi.mock("./route.shared", () => ({
  buildChatAttachmentPersistence: vi.fn(() => ({})),
  messageSelect: "id,content",
  normalizeChatMessageRow: vi.fn((row: unknown) => row),
}));
vi.mock("./route.data", () => ({ loadMessageById: vi.fn(), pollCtx: vi.fn(), pollOpts: vi.fn() }));
vi.mock("@/lib/chat/postgrest", () => ({
  isChatRecord: vi.fn(() => false),
  parseChatSingleRow: vi.fn((row: unknown) => row),
  parseChatSupabaseResult: vi.fn((result: unknown) => result),
}));
vi.mock("@/lib/chat/runtime-contracts", () => ({ isChatMessageRuntimeRow: vi.fn(() => true) }));

async function buildContext(overrides: Partial<ChatPostPersistenceContext> = {}) {
  const single = vi.fn().mockResolvedValue({ data: messageRow, error: null });
  const select = vi.fn(() => ({ single }));
  const insert = vi.fn(() => ({ select }));
  const serviceSupabase = { from: vi.fn(() => ({ insert })) };
  const supabase = { from: vi.fn(), rpc: vi.fn() };
  getServerClientMock.mockReturnValue(serviceSupabase);
  getClerkRlsClientMock.mockResolvedValue(supabase);
  const typedServiceSupabase = getSupabaseServerClient();
  const typedSupabase = await getSupabaseClerkRlsClient();
  if (!typedSupabase) throw new Error("Synthetic chat client was not configured.");
  const validated: ValidatedChatPost = {
    data: {
      channelType: "dm",
      messageKind: "message",
      content: "synthetic-dm-phrase",
    },
    topicId: null,
    messageKind: "message",
    isExternalActionShare: false,
    isBuddyContact: false,
  };
  const context: ChatPostPersistenceContext = {
    supabase: typedSupabase,
    serviceSupabase: typedServiceSupabase,
    userId: "synthetic-sender",
    validated,
    feedbackReplyContext: null,
    recipientId: "synthetic-owner",
    actionConversationId: null,
    targetArrondissementId: null,
    targetZoneName: null,
    relatedEvent: null,
    ...overrides,
  };
  return { context, serviceSupabase, insert };
}

describe("persistChatPostAndNotify secret DM hook", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    callbacks.callbacks = [];
    afterMock.mockImplementation((callback: () => Promise<void>) => callbacks.callbacks.push(callback));
    shouldAttemptMock.mockReturnValue(true);
    evaluateRewardMock.mockResolvedValue({ status: "recorded" });
    createNotificationsMock.mockResolvedValue(undefined);
  });

  it("schedules reward evaluation after the message is persisted and absorbs its failure", async () => {
    evaluateRewardMock.mockRejectedValue(new Error("synthetic persistence failure"));
    const warning = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { context, insert } = await buildContext();

    const result = await persistChatPostAndNotify(context);

    expect(result).toBe(messageRow);
    expect(insert).toHaveBeenCalledOnce();
    expect(afterMock).toHaveBeenCalledOnce();
    expect(evaluateRewardMock).not.toHaveBeenCalled();
    expect(createNotificationsMock).toHaveBeenCalledOnce();

    await expect(callbacks.callbacks[0]()).resolves.toBeUndefined();
    expect(evaluateRewardMock).toHaveBeenCalledOnce();
    expect(warning).toHaveBeenCalledWith("[POST /api/chat] Secret DM reward evaluation failed.");
    warning.mockRestore();
  });

  it("does not schedule the hook when the pure DM boundary rejects the context", async () => {
    shouldAttemptMock.mockReturnValue(false);
    const { context } = await buildContext({ recipientId: "synthetic-other" });

    const result = await persistChatPostAndNotify(context);

    expect(result).toBe(messageRow);
    expect(afterMock).not.toHaveBeenCalled();
    expect(evaluateRewardMock).not.toHaveBeenCalled();
  });
});
