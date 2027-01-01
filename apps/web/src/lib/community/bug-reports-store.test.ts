import { beforeEach, describe, expect, it, vi } from "vitest";

const canUseSupabaseServerPersistenceMock = vi.hoisted(() => vi.fn());
const readLocalRecordStoreMock = vi.hoisted(() => vi.fn());
const getSupabaseServerClientMock = vi.hoisted(() => vi.fn());
const deleteAndPersistRecordMock = vi.hoisted(() => vi.fn());
const findRecordInListMock = vi.hoisted(() => vi.fn());
const writeLocalRecordStoreMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/persistence/runtime-store", () => ({
  assertPersistenceAvailable: vi.fn(),
  canUseSupabaseServerPersistence: canUseSupabaseServerPersistenceMock,
  deleteAndPersistRecord: deleteAndPersistRecordMock,
  deleteSupabaseRecordById: vi.fn(),
  findRecordInList: findRecordInListMock,
  persistSupabaseRecord: vi.fn(),
  readSupabaseRecord: vi.fn(),
  readSupabaseRecords: vi.fn(),
  replaceAndPersistRecord: vi.fn(),
}));
vi.mock("@/lib/persistence/local-record-store", () => ({
  readLocalRecordStore: readLocalRecordStoreMock,
  writeLocalRecordStore: writeLocalRecordStoreMock,
}));
vi.mock("@/lib/supabase/server", () => ({
  getSupabaseServerClient: getSupabaseServerClientMock,
}));

const baseRecord = {
  submittedByDisplayName: "Owner",
  submittedByEmail: null,
  submittedByRole: "benevole",
  reportType: "bug" as const,
  description: "A sufficiently detailed feedback message.",
  pagePath: "/sections/feedback",
  source: "feedback_section" as const,
  status: "open" as const,
};

const ownerRecords = [
  {
    ...baseRecord,
    id: "responded",
    createdAt: "2026-08-27T11:00:00.000Z",
    submittedByUserId: "owner-1",
    title: "Réponse envoyée",
    creatorState: "responded" as const,
  },
  {
    ...baseRecord,
    id: "treated",
    createdAt: "2026-08-27T10:00:00.000Z",
    submittedByUserId: "owner-1",
    title: "Retour traité",
    creatorState: "treated" as const,
  },
  {
    ...baseRecord,
    id: "archived",
    createdAt: "2026-08-27T09:00:00.000Z",
    submittedByUserId: "owner-1",
    title: "Retour archivé",
    creatorState: "archived" as const,
  },
];

const {
  listCommunityBugReportsForUser,
  buildCommunityBugReportHistoryCursor,
  parseCommunityBugReportHistoryCursor,
} = await import("./bug-reports-store");

describe("community bug report personal history", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    canUseSupabaseServerPersistenceMock.mockReturnValue(false);
    readLocalRecordStoreMock.mockResolvedValue({
      updatedAt: "2026-08-27T12:00:00.000Z",
      records: [...ownerRecords, { ...ownerRecords[0], id: "other-user", submittedByUserId: "owner-2" }],
    });
  });

  it("filters by the server owner and paginates by created date plus id", async () => {
    const firstPage = await listCommunityBugReportsForUser({
      submittedByUserId: " owner-1 ",
      limit: 2,
    });

    expect(firstPage.items.map((item) => item.id)).toEqual(["responded", "treated"]);
    expect(firstPage.items.map((item) => item.creatorState)).toEqual([
      "responded",
      "treated",
    ]);
    expect(firstPage.hasMore).toBe(true);
    expect(firstPage.nextCursor).toEqual({
      createdAt: "2026-08-27T10:00:00.000Z",
      id: "treated",
    });

    const secondPage = await listCommunityBugReportsForUser({
      submittedByUserId: "owner-1",
      limit: 2,
      beforeCursor: firstPage.nextCursor,
    });

    expect(secondPage.items.map((item) => item.id)).toEqual(["archived"]);
    expect(secondPage.items[0]?.creatorState).toBe("archived");
    expect(secondPage.hasMore).toBe(false);
  });

  it("keeps valid records first across pages without leaking malformed records from another owner", async () => {
    const equivalentAndMalformed = [
      {
        ...ownerRecords[0],
        id: "valid-z",
        createdAt: "2026-10-27T10:00:00.000Z",
        submittedByUserId: "owner-1",
      },
      {
        ...ownerRecords[0],
        id: "valid-a",
        createdAt: "2026-10-27T12:00:00+02:00",
        submittedByUserId: "owner-1",
      },
      {
        ...ownerRecords[0],
        id: "invalid-x",
        createdAt: "2026-10-27T11:00:00-invalid",
        submittedByUserId: "owner-1",
      },
      {
        ...ownerRecords[0],
        id: "valid-old",
        createdAt: "2026-10-27T09:00:00.000Z",
        submittedByUserId: "owner-1",
      },
      {
        ...ownerRecords[0],
        id: "other-owner-newer",
        createdAt: "2026-10-27T13:00:00.000Z",
        submittedByUserId: "owner-2",
      },
    ];
    readLocalRecordStoreMock.mockResolvedValue({
      updatedAt: "2026-10-27T13:00:00.000Z",
      records: equivalentAndMalformed,
    });

    const firstPage = await listCommunityBugReportsForUser({
      submittedByUserId: "owner-1",
      limit: 2,
    });

    expect(firstPage.items.map((item) => item.id)).toEqual(["valid-z", "valid-a"]);
    expect(firstPage.hasMore).toBe(true);
    expect(firstPage.nextCursor).toEqual({
      createdAt: "2026-10-27T12:00:00+02:00",
      id: "valid-a",
    });

    const secondPage = await listCommunityBugReportsForUser({
      submittedByUserId: "owner-1",
      limit: 2,
      beforeCursor: firstPage.nextCursor,
    });

    expect(secondPage.items.map((item) => item.id)).toEqual(["valid-old", "invalid-x"]);
    expect(secondPage.hasMore).toBe(false);
    expect([...firstPage.items, ...secondPage.items].map((item) => item.id)).toEqual([
      "valid-z",
      "valid-a",
      "valid-old",
      "invalid-x",
    ]);
    expect([...firstPage.items, ...secondPage.items].map((item) => item.id)).toHaveLength(4);
  });

  it("returns an empty page when the owner has no remaining reports", async () => {
    readLocalRecordStoreMock.mockResolvedValueOnce({
      updatedAt: "2026-08-27T12:00:00.000Z",
      records: [{ ...ownerRecords[0], submittedByUserId: "other-user" }],
    });

    await expect(
      listCommunityBugReportsForUser({ submittedByUserId: "owner-1" }),
    ).resolves.toEqual({ items: [], nextCursor: null, hasMore: false });
  });

  it("rejects cursor values that could alter the owner query filter", () => {
    expect(
      parseCommunityBugReportHistoryCursor(
        "2026-08-27T10:00:00.000Z|id.or(submitted_by_user_id.eq.other-user)",
      ),
    ).toBeNull();
    expect(
      parseCommunityBugReportHistoryCursor("2026-10-27T11:00:00-invalid|id"),
    ).toBeNull();
  });

  it("continues local history through multiple malformed dates without omission or duplication", async () => {
    const records = [
      { ...ownerRecords[0], id: "valid", createdAt: "2026-10-27T13:00:00.000Z", submittedByUserId: "owner-1" },
      { ...ownerRecords[0], id: "invalid-a", createdAt: "invalid-a", submittedByUserId: "owner-1" },
      { ...ownerRecords[0], id: "invalid-b", createdAt: "invalid-b", submittedByUserId: "owner-1" },
      { ...ownerRecords[0], id: "invalid-c", createdAt: "invalid-c", submittedByUserId: "owner-1" },
      { ...ownerRecords[0], id: "other-owner", createdAt: "invalid-z", submittedByUserId: "owner-2" },
    ];
    readLocalRecordStoreMock.mockResolvedValue({
      updatedAt: "2026-10-27T13:00:00.000Z",
      records,
    });

    const seen: string[] = [];
    let beforeCursor: Parameters<typeof listCommunityBugReportsForUser>[0]["beforeCursor"] = null;
    const cursors: string[] = [];
    for (let pageNumber = 0; pageNumber < 4; pageNumber += 1) {
      const page = await listCommunityBugReportsForUser({
        submittedByUserId: "owner-1",
        limit: 1,
        beforeCursor,
      });
      seen.push(...page.items.map((item) => item.id));
      expect(page.items).toHaveLength(1);
      expect(page.hasMore).toBe(pageNumber < 3);
      if (page.nextCursor) {
        const encoded = buildCommunityBugReportHistoryCursor(page.nextCursor);
        cursors.push(encoded);
        beforeCursor = parseCommunityBugReportHistoryCursor(encoded);
      } else {
        beforeCursor = null;
      }
    }

    expect(seen).toEqual(["valid", "invalid-c", "invalid-b", "invalid-a"]);
    expect(new Set(seen).size).toBe(seen.length);
    expect(cursors[0]).toBe("2026-10-27T13:00:00.000Z|valid");
    expect(parseCommunityBugReportHistoryCursor(cursors[1])).toMatchObject({
      version: 1,
      kind: "historical",
      createdAt: "invalid-c",
      id: "invalid-c",
    });
    expect(cursors).toHaveLength(3);
  });

  it("accepts only strict versioned historical cursors and preserves valid cursor compatibility", () => {
    const historical = { version: 1 as const, kind: "historical" as const, createdAt: "invalid-c", id: "invalid-c" };
    const encoded = buildCommunityBugReportHistoryCursor(historical);

    expect(parseCommunityBugReportHistoryCursor(encoded)).toEqual(historical);
    expect(parseCommunityBugReportHistoryCursor(`${encoded}x`)).toBeNull();
    expect(parseCommunityBugReportHistoryCursor(
      Buffer.from(JSON.stringify({ version: 2, kind: "historical", createdAt: "invalid-c", id: "invalid-c" }), "utf8").toString("base64url"),
    )).toBeNull();
    expect(parseCommunityBugReportHistoryCursor("2026-10-27T12:00:00+02:00|valid")).toEqual({
      createdAt: "2026-10-27T10:00:00.000Z",
      id: "valid",
    });
  });

  it("delegates qualification to the transactional RPC with the actor and operation", async () => {
    canUseSupabaseServerPersistenceMock.mockReturnValue(true);
    const rpcMock = vi.fn().mockResolvedValue({
      data: {
        status: "updated",
        item: {
          id: "feedback-1",
          created_at: "2026-08-27T11:00:00.000Z",
          submitted_by_user_id: "owner-1",
          submitted_by_display_name: "Owner",
          submitted_by_email: null,
          submitted_by_role: "benevole",
          report_type: "bug",
          title: "Bug",
          description: "A sufficiently detailed feedback message.",
          page_path: "/sections/feedback",
          source: "feedback_section",
          status: "open",
          creator_state: "new",
          screenshot_upload_state: null,
          qualification_status: "accepted",
          qualification_reason: "Retour pertinent.",
          qualification_decided_at: "2026-08-27T12:00:00.000Z",
          qualification_decided_by_user_id: "max-owner",
          qualification_duplicate_feedback_id: null,
        },
      },
      error: null,
    });
    getSupabaseServerClientMock.mockReturnValue({ rpc: rpcMock });

    const { qualifyCommunityBugReport } = await import("./bug-reports-store");
    await expect(
      qualifyCommunityBugReport({
        reportId: "feedback-1",
        decision: "accepted",
        reason: "Retour pertinent.",
        duplicateFeedbackId: null,
        actorUserId: "max-owner",
        operationId: "operation-1",
      }),
    ).resolves.toMatchObject({
      status: "updated",
      record: { qualificationStatus: "accepted" },
    });
    expect(rpcMock).toHaveBeenCalledWith("qualify_community_bug_report", {
      p_feedback_id: "feedback-1",
      p_decision: "accepted",
      p_reason: "Retour pertinent.",
      p_duplicate_feedback_id: null,
      p_actor_user_id: "max-owner",
      p_operation_id: "operation-1",
    });
  });

  it("fails closed instead of recording an unaudited local qualification", async () => {
    canUseSupabaseServerPersistenceMock.mockReturnValue(false);
    const { qualifyCommunityBugReport } = await import("./bug-reports-store");

    await expect(
      qualifyCommunityBugReport({
        reportId: "feedback-1",
        decision: "accepted",
        reason: "Retour pertinent.",
        duplicateFeedbackId: null,
        actorUserId: "max-owner",
        operationId: "operation-2",
      }),
    ).rejects.toThrow("transactional Supabase persistence");
    expect(readLocalRecordStoreMock).not.toHaveBeenCalled();
  });

  it("rejects malformed transactional qualification and tracking responses", async () => {
    canUseSupabaseServerPersistenceMock.mockReturnValue(true);
    const rpcMock = vi.fn().mockResolvedValue({ data: { status: "unknown", item: null }, error: null });
    getSupabaseServerClientMock.mockReturnValue({ rpc: rpcMock });
    const { qualifyCommunityBugReport, updateCommunityBugReportTracking, listCommunityBugReportsForUser } = await import("./bug-reports-store");
    await expect(qualifyCommunityBugReport({ reportId: "feedback-1", decision: "accepted", reason: null, duplicateFeedbackId: null, actorUserId: "admin", operationId: "operation-3" })).rejects.toThrow("Invalid feedback qualification result");
    await expect(updateCommunityBugReportTracking({ reportId: "feedback-1", trackingStatus: "shipped", publicSummary: null, reference: null, shippedOn: null, actorUserId: "admin", operationId: "operation-4" })).rejects.toThrow("Invalid feedback tracking result");
    rpcMock.mockResolvedValue({ data: null, error: { message: "rpc failed" } });
    await expect(qualifyCommunityBugReport({ reportId: "feedback-1", decision: "rejected", reason: null, duplicateFeedbackId: null, actorUserId: "admin", operationId: "operation-5" })).rejects.toThrow("rpc failed");
    await expect(updateCommunityBugReportTracking({ reportId: "feedback-1", trackingStatus: "not_planned", publicSummary: null, reference: null, shippedOn: null, actorUserId: "admin", operationId: "operation-6" })).rejects.toThrow("rpc failed");
    await expect(listCommunityBugReportsForUser({ submittedByUserId: "   " })).rejects.toThrow("owner id is required");
  });

  it("delegates product tracking to the transactional RPC without using the local store", async () => {
    canUseSupabaseServerPersistenceMock.mockReturnValue(true);
    const rpcMock = vi.fn().mockResolvedValue({
      data: {
        status: "updated",
        item: {
          id: "feedback-1",
          created_at: "2026-08-27T11:00:00.000Z",
          submitted_by_user_id: "owner-1",
          submitted_by_display_name: "Owner",
          submitted_by_email: null,
          submitted_by_role: "benevole",
          report_type: "bug",
          title: "Bug",
          description: "A sufficiently detailed feedback message.",
          page_path: "/sections/feedback",
          source: "feedback_section",
          status: "open",
          creator_state: "new",
          tracking_status: "shipped",
          tracking_public_summary: "Le problème de carte est corrigé.",
          tracking_reference: "2026.10",
          tracking_shipped_on: "2026-10-16",
          tracking_shipped_notification_at: "2026-10-16T12:00:00.000Z",
          tracking_updated_at: "2026-10-16T12:00:00.000Z",
          tracking_updated_by_user_id: "max-owner",
        },
      },
      error: null,
    });
    getSupabaseServerClientMock.mockReturnValue({ rpc: rpcMock });

    const { updateCommunityBugReportTracking } = await import("./bug-reports-store");
    await expect(
      updateCommunityBugReportTracking({
        reportId: "feedback-1",
        trackingStatus: "shipped",
        publicSummary: "Le problème de carte est corrigé.",
        reference: "2026.10",
        shippedOn: "2026-10-16",
        actorUserId: "max-owner",
        operationId: "operation-tracking-1",
      }),
    ).resolves.toMatchObject({ status: "updated", record: { tracking: { status: "shipped" } } });
    expect(rpcMock).toHaveBeenCalledWith("update_community_bug_report_tracking", {
      p_feedback_id: "feedback-1",
      p_tracking_status: "shipped",
      p_public_summary: "Le problème de carte est corrigé.",
      p_reference: "2026.10",
      p_shipped_on: "2026-10-16",
      p_actor_user_id: "max-owner",
      p_operation_id: "operation-tracking-1",
    });
    expect(readLocalRecordStoreMock).not.toHaveBeenCalled();
  });

  it("computes real local follow-up metrics and never invents missing records", async () => {
    readLocalRecordStoreMock.mockResolvedValueOnce({
      updatedAt: "2026-10-16T12:00:00.000Z",
      records: [
        { ...ownerRecords[0], qualificationStatus: "pending", tracking: { status: "not_planned" } },
        { ...ownerRecords[1], qualificationStatus: "accepted", tracking: { status: "shipped" } },
        { ...ownerRecords[2], qualificationStatus: "duplicate", tracking: { status: "planned" } },
      ],
    });
    canUseSupabaseServerPersistenceMock.mockReturnValue(false);

    const { loadCommunityBugReportFollowUpMetrics } = await import("./bug-reports-store");
    await expect(loadCommunityBugReportFollowUpMetrics()).resolves.toEqual({
      received: 3,
      pendingQualification: 1,
      accepted: 1,
      duplicate: 1,
      rejected: 0,
      shipped: 1,
      period: "all_time",
      scope: "community_bug_reports",
    });
  });

  it("writes, lists, reads, updates and deletes local reports without leaking other owners", async () => {
    const { appendCommunityBugReport, listCommunityBugReports, getCommunityBugReportById, updateCommunityBugReportStatus, deleteCommunityBugReport } = await import("./bug-reports-store");
    readLocalRecordStoreMock.mockResolvedValue({ updatedAt: "2026-08-27T12:00:00.000Z", records: [...ownerRecords] });
    writeLocalRecordStoreMock.mockResolvedValue(undefined);
    deleteAndPersistRecordMock.mockImplementation(async (records, predicate, persist) => {
      const remaining = records.filter((record: typeof ownerRecords[number]) => !predicate(record));
      await persist(remaining);
      return remaining.length !== records.length;
    });

    const created = await appendCommunityBugReport({
      submittedByUserId: "owner-3",
      input: {
        reportType: "bug",
        title: "Nouveau retour",
        description: "Description suffisamment détaillée.",
        pagePath: "/carte",
      },
    });
    expect(created).toMatchObject({
      submittedByUserId: "owner-3",
      submittedByDisplayName: "owner-3",
      submittedByEmail: null,
      source: "discussion_form",
      status: "open",
      creatorState: "new",
    });
    expect(writeLocalRecordStoreMock).toHaveBeenCalled();

    await expect(listCommunityBugReports(1, { createdAt: "2026-08-27T10:00:00.000Z", id: "treated" }))
      .resolves.toEqual([ownerRecords[2]]);
    findRecordInListMock.mockReturnValue(ownerRecords[0]);
    await expect(getCommunityBugReportById("responded")).resolves.toEqual(ownerRecords[0]);

    await expect(updateCommunityBugReportStatus({ reportId: "treated", status: "archived" }))
      .resolves.toMatchObject({ id: "treated", status: "archived", creatorState: "archived" });
    await expect(updateCommunityBugReportStatus({ reportId: "missing", status: "treated" })).resolves.toBeNull();
    expect(writeLocalRecordStoreMock).toHaveBeenCalled();

    await expect(deleteCommunityBugReport("treated")).resolves.toBe(true);
    expect(deleteAndPersistRecordMock).toHaveBeenCalled();
  });

  it("returns the original contextual submission for the same owner and idempotency key", async () => {
    const { appendIdempotentCommunityBugReport } = await import("./bug-reports-store");
    const existing = { ...ownerRecords[0], id: "context-once", submittedByUserId: "owner-1", submissionKey: "11111111-1111-4111-8111-111111111111", contextPageId: "page-actions-new", contextRevision: "act026-feedback-targets-v1" };
    readLocalRecordStoreMock.mockResolvedValue({ updatedAt: existing.createdAt, records: [existing] });
    const result = await appendIdempotentCommunityBugReport({ submittedByUserId: "owner-1", input: { reportType: "idea", title: "Améliorer la préparation", description: "Le parcours peut être plus clair.", pagePath: "/actions/new#idea", contextPageId: "page-actions-new", contextRevision: "act026-feedback-targets-v1", submissionKey: "11111111-1111-4111-8111-111111111111" } });
    expect(result).toEqual({ record: existing, created: false });
    expect(writeLocalRecordStoreMock).not.toHaveBeenCalled();
  });

  it("uses the transactional Supabase branches for lists and status updates", async () => {
    canUseSupabaseServerPersistenceMock.mockReturnValue(true);
    const readSupabaseRecords = vi.mocked((await import("@/lib/persistence/runtime-store")).readSupabaseRecords);
    const readSupabaseRecord = vi.mocked((await import("@/lib/persistence/runtime-store")).readSupabaseRecord);
    readSupabaseRecords.mockResolvedValue([]);
    readSupabaseRecord.mockResolvedValue(null);
    const query = {
      select: vi.fn(() => query),
      update: vi.fn(() => query),
      order: vi.fn(() => query),
      eq: vi.fn(() => query),
      or: vi.fn(() => query),
      limit: vi.fn(async () => ({ data: [], error: null })),
      maybeSingle: vi.fn(async () => ({ data: null, error: null })),
    };
    getSupabaseServerClientMock.mockReturnValue({ from: vi.fn(() => query) });
    const { listCommunityBugReports, getCommunityBugReportById, updateCommunityBugReportStatus } = await import("./bug-reports-store");

    await expect(listCommunityBugReports(0, { createdAt: "2026-08-27T10:00:00.000Z", id: "treated" })).resolves.toEqual([]);
    await expect(getCommunityBugReportById("missing")).resolves.toBeNull();
    await expect(updateCommunityBugReportStatus({ reportId: "missing", status: "open" })).resolves.toBeNull();
    expect(query.or).toHaveBeenCalled();
    expect(query.limit).toHaveBeenCalledWith(1);
  });

  it("rejects a local historical cursor before constructing a Supabase filter", async () => {
    canUseSupabaseServerPersistenceMock.mockReturnValue(true);
    const query = {
      select: vi.fn(() => query),
      order: vi.fn(() => query),
      or: vi.fn(() => query),
      limit: vi.fn(async () => ({ data: [], error: null })),
    };
    getSupabaseServerClientMock.mockReturnValue({ from: vi.fn(() => query) });
    const { listCommunityBugReports } = await import("./bug-reports-store");

    await expect(
      listCommunityBugReports(2, {
        version: 1,
        kind: "historical",
        createdAt: "invalid-c",
        id: "invalid-c",
      }),
    ).rejects.toThrow("only supported by local persistence");
    expect(getSupabaseServerClientMock).not.toHaveBeenCalled();
    expect(query.or).not.toHaveBeenCalled();
  });

  it("accepts a historical cursor on the local creator-inbox branch", async () => {
    canUseSupabaseServerPersistenceMock.mockReturnValue(false);
    readLocalRecordStoreMock.mockResolvedValue({
      updatedAt: "2026-10-27T13:00:00.000Z",
      records: [
        { ...ownerRecords[0], id: "invalid-a", createdAt: "invalid-a", submittedByUserId: "owner-1" },
        { ...ownerRecords[0], id: "invalid-b", createdAt: "invalid-b", submittedByUserId: "owner-1" },
      ],
    });
    const { listCommunityBugReports } = await import("./bug-reports-store");

    await expect(
      listCommunityBugReports(2, {
        version: 1,
        kind: "historical",
        createdAt: "invalid-b",
        id: "invalid-b",
      }),
    ).resolves.toEqual([
      expect.objectContaining({ id: "invalid-a", createdAt: "invalid-a" }),
    ]);
  });
});

describe("community bug report status persistence", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    canUseSupabaseServerPersistenceMock.mockReturnValue(true);
  });

  it("passes the administrative reason to the transactional status RPC", async () => {
    const rpcMock = vi.fn().mockResolvedValue({
      data: { status: "not_found", item: null },
      error: null,
    });
    getSupabaseServerClientMock.mockReturnValue({ rpc: rpcMock });

    const { updateCommunityBugReportStatusTransactional } = await import("./bug-reports-store");
    await expect(
      updateCommunityBugReportStatusTransactional({
        reportId: "feedback-1",
        status: "archived",
        reason: "Traitement terminé",
        actorUserId: "max-owner",
        operationId: "operation-status-1",
        expectedStatus: "open",
        expectedCreatorState: "new",
      }),
    ).resolves.toMatchObject({ status: "not_found", record: null, auditPersisted: true });
    expect(rpcMock).toHaveBeenCalledWith("update_community_bug_report_status", {
      p_feedback_id: "feedback-1",
      p_status: "archived",
      p_reason: "Traitement terminé",
      p_actor_user_id: "max-owner",
      p_operation_id: "operation-status-1",
      p_expected_status: "open",
      p_expected_creator_state: "new",
    });
  });
});
