import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "./route";
import { isChatChannelType } from "@/lib/chat/channels";
import { isChatMessageKind } from "@/lib/chat/announcements";
import { isChatTopicId } from "@/lib/chat/topics";
import type { ChatSearchResponse } from "@/lib/chat/chat-search";

type SearchRow = {
  id: string;
  created_at: string;
  content: string;
  channel_type: string;
  topic_id: string | null;
  message_kind: string;
  sender_id: string;
  recipient_id: string | null;
  arrondissement_id: number | null;
  zone_name: string | null;
  sender: Array<{ display_name: string; handle: string; avatar_url: string | null }>;
};

const authMock = vi.hoisted(() => vi.fn());
const identityMock = vi.hoisted(() => vi.fn());
const rlsClientMock = vi.hoisted(() => vi.fn());
const serverClientMock = vi.hoisted(() => vi.fn());

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isChatSearchResponse(value: unknown): value is ChatSearchResponse {
  if (
    !isRecord(value) ||
    !Array.isArray(value.results) ||
    typeof value.hasMore !== "boolean" ||
    typeof value.query !== "string"
  ) {
    return false;
  }

  const hasValidCursor =
    value.nextCursor === null ||
    (isRecord(value.nextCursor) &&
      typeof value.nextCursor.createdAt === "string" &&
      typeof value.nextCursor.id === "string");

  return (
    hasValidCursor &&
    value.results.every((result) => {
      if (
        !isRecord(result) ||
        typeof result.messageId !== "string" ||
        typeof result.excerpt !== "string" ||
        typeof result.createdAt !== "string" ||
        !isChatChannelType(typeof result.channelType === "string" ? result.channelType : null) ||
        !isChatMessageKind(typeof result.messageKind === "string" ? result.messageKind : null) ||
        (result.topicId !== null &&
          (typeof result.topicId !== "string" || !isChatTopicId(result.topicId))) ||
        !isRecord(result.author) ||
        typeof result.author.displayName !== "string" ||
        typeof result.author.handle !== "string" ||
        (result.author.avatarUrl !== null && typeof result.author.avatarUrl !== "string")
      ) {
        return false;
      }
      return true;
    })
  );
}

async function readSearchResponse(response: Response): Promise<ChatSearchResponse> {
  const value: unknown = await response.json();
  if (!isChatSearchResponse(value)) {
    throw new Error("Unexpected chat search response body");
  }
  return value;
}

vi.mock("@clerk/nextjs/server", () => ({ auth: authMock }));
vi.mock("@/lib/authz", () => ({ getCurrentUserIdentity: identityMock }));
vi.mock("@/lib/supabase/clerk-rls", () => ({
  getSupabaseClerkRlsClient: rlsClientMock,
}));
vi.mock("@/lib/supabase/server", () => ({
  getSupabaseServerClient: serverClientMock,
}));

function buildSupabaseMock({
  rows,
  arrondissement = null,
  metadata = null,
  errors = {},
}: {
  rows: SearchRow[];
  arrondissement?: number | null;
  metadata?: Record<string, unknown> | null;
  errors?: { profile?: string; messages?: string };
}) {
  const profileQuery = {
    select: vi.fn(() => profileQuery),
    eq: vi.fn(() => profileQuery),
    maybeSingle: vi.fn().mockResolvedValue({
      data: {
        id: "user-1",
        display_name: "Alex",
        handle: "alex",
        paris_arrondissement: arrondissement,
        role_label: null,
        metadata,
      },
      error: errors.profile ? { message: errors.profile } : null,
    }),
  };
  const table = {
    select: vi.fn(),
  };
  const calls = {
    ilike: vi.fn(),
    eq: vi.fn(),
    in: vi.fn(),
    or: vi.fn(),
    limit: vi.fn(),
  };
  table.select.mockImplementation(() => {
    const eqFilters: Array<[string, unknown]> = [];
    const inFilters: Array<[string, unknown[]]> = [];
    const likeFilters: Array<[string, string]> = [];
    const keysetFilters: string[] = [];
    const query = {
      ilike: vi.fn((field: string, value: string) => {
        likeFilters.push([field, value]);
        calls.ilike(field, value);
        return query;
      }),
      order: vi.fn(() => query),
      eq: vi.fn((field: string, value: unknown) => {
        eqFilters.push([field, value]);
        calls.eq(field, value);
        return query;
      }),
      in: vi.fn((field: string, value: unknown[]) => {
        inFilters.push([field, value]);
        calls.in(field, value);
        return query;
      }),
      or: vi.fn((expression: string) => {
        keysetFilters.push(expression);
        calls.or(expression);
        return query;
      }),
      limit: vi.fn((value: number) => {
        calls.limit(value);
        return query;
      }),
      then: (
        resolve: (value: { data: SearchRow[]; error: { message: string } | null }) => unknown,
        reject: (reason?: unknown) => unknown,
      ) => {
        const filtered = rows.filter((row) => {
          const matchesEq = eqFilters.every(([field, value]) => row[field as keyof SearchRow] === value);
          const matchesIn = inFilters.every(([field, values]) => values.includes(row[field as keyof SearchRow]));
          const matchesLike = likeFilters.every(([, pattern]) => {
            const needle = pattern.replace(/^%|%$/g, "").replace(/\\([_%])/g, "$1").toLocaleLowerCase();
            return row.content.toLocaleLowerCase().includes(needle);
          });
          const matchesKeyset = keysetFilters.every((expression) => {
            const match = expression.match(
              /^created_at\.lt\.([^,]+),and\(created_at\.eq\.([^,]+),id\.lt\.([^\)]+)\)$/,
            );
            if (!match) return false;
            const rowTime = Date.parse(row.created_at);
            const cursorTime = Date.parse(match[1]);
            return rowTime < cursorTime || (rowTime === cursorTime && row.id.localeCompare(match[3]) < 0);
          });
          return matchesEq && matchesIn && matchesLike && matchesKeyset;
        });
        return Promise.resolve({
          data: errors.messages ? [] : filtered,
          error: errors.messages ? { message: errors.messages } : null,
        }).then(resolve, reject);
      },
    };
    return query;
  });

  return {
    supabase: {
      from: vi.fn((tableName: string) => {
        if (tableName === "profiles") return profileQuery;
        if (tableName === "app_messages") return table;
        throw new Error(`Unexpected table ${tableName}`);
      }),
    },
    calls,
  };
}

function buildRow(index: number, overrides: Partial<SearchRow> = {}): SearchRow {
  return {
    id: `11111111-1111-4111-8111-${index.toString(16).padStart(12, "0")}`,
    created_at: `2026-05-01T${String(9 + Math.floor(index / 60)).padStart(2, "0")}:${String(index % 60).padStart(2, "0")}:00.000Z`,
    content: `Message de recherche ${index}`,
    channel_type: "community",
    topic_id: null,
    message_kind: "message",
    sender_id: "user-2",
    recipient_id: null,
    arrondissement_id: null,
    zone_name: null,
    sender: [{ display_name: "Alex", handle: "alex", avatar_url: null }],
    ...overrides,
  };
}

describe("GET /api/chat/search", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authMock.mockResolvedValue({ userId: "user-1" });
    identityMock.mockResolvedValue({ role: "member" });
  });

  it("requires an authenticated current user before resolving a search client", async () => {
    authMock.mockResolvedValueOnce({ userId: null });

    const response = await GET(
      new Request("http://localhost/api/chat/search?channelType=community&q=message"),
    );

    expect(response.status).toBe(401);
    expect(identityMock).not.toHaveBeenCalled();
    expect(rlsClientMock).not.toHaveBeenCalled();
  });

  it("rejects short, overlong and malformed cursors before querying messages", async () => {
    const shortResponse = await GET(new Request("http://localhost/api/chat/search?channelType=community&q=a"));
    expect(shortResponse.status).toBe(400);
    expect(rlsClientMock).not.toHaveBeenCalled();

    const longResponse = await GET(
      new Request(`http://localhost/api/chat/search?channelType=community&q=${"a".repeat(121)}`),
    );
    expect(longResponse.status).toBe(400);

    const cursorResponse = await GET(
      new Request("http://localhost/api/chat/search?channelType=community&q=ok&beforeId=invalid"),
    );
    expect(cursorResponse.status).toBe(400);
  });

  it("rejects missing channels, invalid topics and missing DM recipients", async () => {
    expect((await GET(new Request("http://localhost/api/chat/search?q=message"))).status).toBe(400);
    expect((await GET(new Request("http://localhost/api/chat/search?channelType=community&topicId=not-a-topic&q=message"))).status).toBe(400);

    const supabaseMock = buildSupabaseMock({ rows: [] });
    rlsClientMock.mockResolvedValue(supabaseMock.supabase);
    serverClientMock.mockReturnValue(supabaseMock.supabase);
    const missingRecipient = await GET(new Request("http://localhost/api/chat/search?channelType=dm&q=message"));
    expect(missingRecipient.status).toBe(400);
    expect(supabaseMock.calls.ilike).not.toHaveBeenCalled();
  });

  it("returns an empty, stable result for an authorized search with no matches", async () => {
    const supabaseMock = buildSupabaseMock({ rows: [] });
    rlsClientMock.mockResolvedValue(supabaseMock.supabase);
    serverClientMock.mockReturnValue(supabaseMock.supabase);

    const response = await GET(new Request("http://localhost/api/chat/search?channelType=community&q=absent"));
    const body = await readSearchResponse(response);

    expect(response.status).toBe(200);
    expect(body).toEqual({ results: [], nextCursor: null, hasMore: false, query: "absent" });
  });

  it("normalizes incomplete sender and message metadata without disclosing provider errors", async () => {
    const supabaseMock = buildSupabaseMock({
      rows: [{
        ...buildRow(1, { content: "Donnée publique", topic_id: "not-a-topic", message_kind: "unexpected" }),
        sender: [],
      }],
    });
    rlsClientMock.mockResolvedValue(supabaseMock.supabase);
    serverClientMock.mockReturnValue(supabaseMock.supabase);

    const response = await GET(new Request("http://localhost/api/chat/search?channelType=community&q=publique"));
    const body = await readSearchResponse(response);

    expect(response.status).toBe(200);
    expect(body.results[0]).toMatchObject({
      messageKind: "message",
      topicId: null,
      author: { displayName: "Membre", handle: "membre", avatarUrl: null },
    });

    const failedSupabase = buildSupabaseMock({ rows: [], errors: { messages: "search provider detail" } });
    rlsClientMock.mockResolvedValue(failedSupabase.supabase);
    serverClientMock.mockReturnValue(failedSupabase.supabase);
    const failed = await GET(new Request("http://localhost/api/chat/search?channelType=community&q=publique"));
    expect(failed.status).toBe(500);
    const failedBody = await failed.json();
    expect(JSON.stringify(failedBody)).not.toContain("search provider detail");
  });

  it("fails closed when the profile dependency returns an error", async () => {
    const supabaseMock = buildSupabaseMock({ rows: [], errors: { profile: "profile provider detail" } });
    rlsClientMock.mockResolvedValue(supabaseMock.supabase);
    serverClientMock.mockReturnValue(supabaseMock.supabase);

    const response = await GET(new Request("http://localhost/api/chat/search?channelType=community&q=message"));

    expect(response.status).toBe(500);
    const body = await response.json();
    expect(JSON.stringify(body)).not.toContain("profile provider detail");
  });

  it("fails closed when the identity or Clerk RLS client is unavailable", async () => {
    identityMock.mockResolvedValueOnce(null);
    expect((await GET(new Request("http://localhost/api/chat/search?channelType=community&q=message"))).status).toBe(401);

    rlsClientMock.mockResolvedValueOnce(null);
    expect((await GET(new Request("http://localhost/api/chat/search?channelType=community&q=message"))).status).toBe(503);
  });

  it("searches only the selected community topic and returns compact metadata", async () => {
    const supabaseMock = buildSupabaseMock({
      rows: [
        buildRow(1, { content: "Relais important", topic_id: "relais_associatif" }),
        buildRow(2, { content: "Relais important ailleurs", topic_id: "appel_aux_benevoles" }),
      ],
    });
    rlsClientMock.mockResolvedValue(supabaseMock.supabase);
    serverClientMock.mockReturnValue(supabaseMock.supabase);

    const response = await GET(
      new Request("http://localhost/api/chat/search?channelType=community&topicId=relais_associatif&q=important"),
    );
    const body = await readSearchResponse(response);

    expect(response.status).toBe(200);
    expect(body.results).toHaveLength(1);
    const [result] = body.results;
    expect(result?.messageId).toBeTruthy();
    expect(result?.excerpt).toBe("Relais important");
    expect(result?.messageKind).toBe("message");
    expect(result?.topicId).toBe("relais_associatif");
    expect(result?.author).toEqual({ displayName: "Alex", handle: "alex", previousHandle: null, avatarUrl: null });
    expect(supabaseMock.calls.ilike).toHaveBeenCalledWith("content", "%important%");
  });

  it("searches only the selected admin_elu topic", async () => {
    identityMock.mockResolvedValueOnce({ activeRole: "elu" });
    const supabaseMock = buildSupabaseMock({
      rows: [
        buildRow(1, {
          channel_type: "admin_elu",
          topic_id: "arbitrages",
          content: "Arbitrage important",
        }),
        buildRow(2, {
          channel_type: "admin_elu",
          topic_id: "priorites",
          content: "Priorité importante",
        }),
      ],
    });
    rlsClientMock.mockResolvedValue(supabaseMock.supabase);
    serverClientMock.mockReturnValue(supabaseMock.supabase);

    const response = await GET(
      new Request(
        "http://localhost/api/chat/search?channelType=admin_elu&topicId=arbitrages&q=important",
      ),
    );
    const body = await readSearchResponse(response);

    expect(response.status).toBe(200);
    expect(body.results).toHaveLength(1);
    expect(body.results[0]).toMatchObject({
      excerpt: "Arbitrage important",
      topicId: "arbitrages",
    });
    expect(supabaseMock.calls.eq).toHaveBeenCalledWith("channel_type", "admin_elu");
    expect(supabaseMock.calls.eq).toHaveBeenCalledWith("topic_id", "arbitrages");
  });

  it("searches all persisted topics in an aggregate group", async () => {
    const supabaseMock = buildSupabaseMock({
      rows: [
        buildRow(1, { channel_type: "admin_elu", content: "Arbitrage important", topic_id: "arbitrages" }),
        buildRow(2, { channel_type: "admin_elu", content: "Priorité importante", topic_id: "priorites" }),
        buildRow(3, { channel_type: "admin_elu", content: "Suivi important", topic_id: "suivi_decisions" }),
      ],
    });
    identityMock.mockResolvedValueOnce({ activeRole: "elu" });
    rlsClientMock.mockResolvedValue(supabaseMock.supabase);
    serverClientMock.mockReturnValue(supabaseMock.supabase);

    const response = await GET(
      new Request(
        "http://localhost/api/chat/search?channelType=admin_elu&topicIds=arbitrages,priorites&q=important",
      ),
    );
    const body = await readSearchResponse(response);

    expect(response.status).toBe(200);
    expect(body.results).toHaveLength(2);
    expect(body.results.map((result) => result.topicId)).toEqual([
      "priorites",
      "arbitrages",
    ]);
    expect(supabaseMock.calls.in).toHaveBeenCalledWith("topic_id", ["arbitrages", "priorites"]);
  });

  it("keeps DM search inside the selected conversation", async () => {
    const supabaseMock = buildSupabaseMock({
      rows: [
        buildRow(1, { channel_type: "dm", sender_id: "user-1", recipient_id: "user-2", content: "Plan partagé" }),
        buildRow(2, { channel_type: "dm", sender_id: "user-2", recipient_id: "user-1", content: "Plan reçu" }),
        buildRow(3, { channel_type: "dm", sender_id: "user-1", recipient_id: "user-3", content: "Plan tiers" }),
      ],
    });
    rlsClientMock.mockResolvedValue(supabaseMock.supabase);
    serverClientMock.mockReturnValue(supabaseMock.supabase);

    const response = await GET(
      new Request("http://localhost/api/chat/search?channelType=dm&recipientId=user-2&q=plan"),
    );
    const body = await readSearchResponse(response);

    expect(response.status).toBe(200);
    expect(body.results.map((result: { messageId: string }) => result.messageId)).toEqual([
      "11111111-1111-4111-8111-000000000002",
      "11111111-1111-4111-8111-000000000001",
    ]);
  });

  it("keeps bug report search limited to messages sent or received by the current user", async () => {
    const supabaseMock = buildSupabaseMock({
      rows: [
        buildRow(1, {
          channel_type: "bug_report",
          sender_id: "user-1",
          recipient_id: "admin-1",
          content: "Mon signalement envoyé",
        }),
        buildRow(2, {
          channel_type: "bug_report",
          sender_id: "admin-1",
          recipient_id: "user-1",
          content: "Réponse à mon signalement",
        }),
        buildRow(3, {
          channel_type: "bug_report",
          sender_id: "user-2",
          recipient_id: "admin-1",
          content: "Signalement d'un autre compte",
        }),
      ],
    });
    rlsClientMock.mockResolvedValue(supabaseMock.supabase);
    serverClientMock.mockReturnValue(supabaseMock.supabase);

    const response = await GET(
      new Request("http://localhost/api/chat/search?channelType=bug_report&q=signalement"),
    );
    const body = await readSearchResponse(response);

    expect(response.status).toBe(200);
    expect(body.results.map((result: { messageId: string }) => result.messageId)).toEqual([
      "11111111-1111-4111-8111-000000000002",
      "11111111-1111-4111-8111-000000000001",
    ]);
  });

  it("denies admin_elu search to a non-authorized role", async () => {
    identityMock.mockResolvedValueOnce({ role: "benevole" });
    const supabaseMock = buildSupabaseMock({ rows: [] });
    rlsClientMock.mockResolvedValue(supabaseMock.supabase);
    serverClientMock.mockReturnValue(supabaseMock.supabase);

    const response = await GET(
      new Request("http://localhost/api/chat/search?channelType=admin_elu&q=secret"),
    );

    expect(response.status).toBe(403);
    expect(supabaseMock.calls.ilike).not.toHaveBeenCalled();
  });

  it("uses the explicitly requested territory instead of the profile default", async () => {
    const supabaseMock = buildSupabaseMock({
      arrondissement: 11,
      rows: [
        buildRow(1, {
          channel_type: "territory",
          arrondissement_id: 11,
          content: "Besoin autorisé dans mon territoire",
        }),
        buildRow(2, {
          channel_type: "territory",
          arrondissement_id: 1,
          content: "Besoin hors territoire",
        }),
      ],
    });
    rlsClientMock.mockResolvedValue(supabaseMock.supabase);
    serverClientMock.mockReturnValue(supabaseMock.supabase);

    const response = await GET(
      new Request(
        "http://localhost/api/chat/search?channelType=territory&zoneName=Paris%201er%20arrondissement&arrondissementId=1&q=Besoin",
      ),
    );
    const body = await readSearchResponse(response);

    expect(response.status).toBe(200);
    expect(body.results.map((result: { messageId: string }) => result.messageId)).toEqual([
      "11111111-1111-4111-8111-000000000002",
    ]);
    expect(supabaseMock.calls.eq).toHaveBeenCalledWith(
      "zone_name",
      "Paris 1er arrondissement",
    );
    expect(supabaseMock.calls.in).toHaveBeenCalledWith(
      "arrondissement_id",
      expect.arrayContaining([1, 2, 3, 4, 5, 6, 7, 8, 9]),
    );
  });

  it("allows a connected member without a profile territory to search a chosen zone", async () => {
    const supabaseMock = buildSupabaseMock({
      rows: [buildRow(1, { channel_type: "territory", arrondissement_id: 15, content: "Besoin local" })],
    });
    rlsClientMock.mockResolvedValue(supabaseMock.supabase);
    serverClientMock.mockReturnValue(supabaseMock.supabase);

    const response = await GET(
      new Request("http://localhost/api/chat/search?channelType=territory&arrondissementId=15&q=local"),
    );

    expect(response.status).toBe(200);
    expect((await readSearchResponse(response)).results).toHaveLength(1);
  });

  it("rejects an explicitly invalid territory", async () => {
    const supabaseMock = buildSupabaseMock({ rows: [] });
    rlsClientMock.mockResolvedValue(supabaseMock.supabase);
    serverClientMock.mockReturnValue(supabaseMock.supabase);

    const response = await GET(
      new Request("http://localhost/api/chat/search?channelType=territory&zoneName=Atlantis&q=local"),
    );

    expect(response.status).toBe(400);
    expect(supabaseMock.calls.ilike).not.toHaveBeenCalled();
  });

  it("paginates search results with the same stable keyset and keeps territory scope", async () => {
    const rows = Array.from({ length: 21 }, (_, index) =>
      buildRow(index, {
        channel_type: "territory",
        arrondissement_id: 11,
        content: `Besoin local ${index}`,
      }),
    );
    rows.push(buildRow(99, { channel_type: "territory", arrondissement_id: 1, content: "Besoin local hors scope" }));
    const supabaseMock = buildSupabaseMock({ rows, arrondissement: 11 });
    rlsClientMock.mockResolvedValue(supabaseMock.supabase);
    serverClientMock.mockReturnValue(supabaseMock.supabase);

    const firstResponse = await GET(
      new Request("http://localhost/api/chat/search?channelType=territory&q=local"),
    );
    const firstBody = await readSearchResponse(firstResponse);
    expect(firstResponse.status).toBe(200);
    expect(firstBody.results).toHaveLength(20);
    expect(firstBody.hasMore).toBe(true);
    if (!firstBody.nextCursor) {
      throw new Error("Expected a pagination cursor for the first search page");
    }
    expect(firstBody.nextCursor.id).toBeTruthy();

    const secondResponse = await GET(
      new Request(
        `http://localhost/api/chat/search?channelType=territory&q=local&beforeCreatedAt=${encodeURIComponent(firstBody.nextCursor.createdAt)}&beforeId=${firstBody.nextCursor.id}`,
      ),
    );
    const secondBody = await readSearchResponse(secondResponse);
    expect(secondResponse.status).toBe(200);
    expect(secondBody.results).toHaveLength(1);
    expect(secondBody.results[0].excerpt).toContain("Besoin local");
    expect(secondBody.hasMore).toBe(false);
    expect(supabaseMock.calls.limit).toHaveBeenCalledWith(21);
  });
});
