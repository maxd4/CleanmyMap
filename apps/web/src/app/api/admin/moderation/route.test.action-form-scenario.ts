import { expect, it, vi } from "vitest";

export type ModerationScenarioMocks = Record<string, ReturnType<typeof vi.fn>>;

type ActionImpactState = {
  status: "pending" | "approved" | "rejected";
  moderation_visibility: "visible" | "hidden";
  created_by_clerk_id: string;
  waste_kg: number | null;
  cigarette_butts: number | null;
  volunteers_count: number;
  duration_minutes: number;
  notes: string | null;
};

function createActionFormSupabaseMock() {
  let currentImpact: ActionImpactState = {
    status: "pending", moderation_visibility: "visible", created_by_clerk_id: "creator-1",
    waste_kg: 1, cigarette_butts: 0, volunteers_count: 1, duration_minutes: 30, notes: null,
  };
  const updateMock = vi.fn((updates: Record<string, unknown>) => ({
    expectedRevision: false,
    eq: vi.fn(function (this: { expectedRevision: boolean }, column: string) {
      if (column === "updated_at") this.expectedRevision = true;
      return this;
    }),
    select: vi.fn(function (this: { expectedRevision: boolean }) {
      return {
      maybeSingle: vi.fn().mockResolvedValue({ data: this.expectedRevision ? null : { id: "action-1" }, error: null }),
    };
    }),
    updates,
  }));
  const fromMock = vi.fn((table: string) => {
    if (table !== "actions") throw new Error(`Unexpected table ${table}`);
    return {
      select: vi.fn((columns: string) => ({
        eq: vi.fn(() => ({
          maybeSingle: vi.fn().mockResolvedValue({
            data: columns.includes("created_by_clerk_id") ? currentImpact : {
              action_date: "2026-04-20", location_label: "Ancien lieu", latitude: null,
              longitude: null, waste_kg: 1, cigarette_butts: 0, volunteers_count: 1,
              duration_minutes: 30, actor_name: "Ancien auteur", notes: "Ancienne note",
            },
            error: null,
          }),
        })),
      })),
      update: vi.fn((updates: Record<string, unknown>) => {
        currentImpact = {
          status: updates.status as ActionImpactState["status"], moderation_visibility: "visible",
          created_by_clerk_id: "creator-1", waste_kg: updates.waste_kg as number | null,
          cigarette_butts: updates.cigarette_butts as number | null,
          volunteers_count: updates.volunteers_count as number,
          duration_minutes: updates.duration_minutes as number, notes: updates.notes as string,
        };
        return updateMock(updates);
      }),
    };
  });
  return { fromMock, updateMock };
}

function buildActionFormRequest(expectedUpdatedAt?: string) {
  return new Request("http://localhost/api/admin/moderation", {
    method: "POST",
    body: JSON.stringify({
      entityType: "action", id: "action-1", status: "pending",
      ...(expectedUpdatedAt ? { expectedUpdatedAt } : {}),
      confirmPhrase: "CONFIRMER MODERATION", reason: "Correction des données terrain validée.",
      edits: {
        actorName: "Marie Admin", associationName: "Action spontanée", actionDate: "2026-04-22",
        locationLabel: "Canal Saint-Martin", wasteKg: 3.2, cigaretteButts: 120,
        volunteersCount: 4, durationMinutes: 75, notes: "Corrigé par admin",
        wasteBreakdown: { recyclablesKg: 0, glassKg: null, householdWasteKg: null, otherWasteKg: null },
        wasteMeasurementMethod: "balance_au_sol", cigaretteButtsKg: 0.4,
      },
    }),
  });
}

async function assertActionFormScenario(
  response: Response,
  updateMock: ReturnType<typeof vi.fn>,
  mocks: ModerationScenarioMocks,
) {
  const body = (await response.json()) as { status?: string };
  expect(response.status).toBe(200);
  expect(body.status).toBe("ok");
  expect(updateMock).toHaveBeenCalledWith(expect.objectContaining({
    status: "pending", actor_name: "Marie Admin", action_date: "2026-04-22",
    location_label: "Canal Saint-Martin", waste_kg: 3.2, cigarette_butts: 120,
    volunteers_count: 4, duration_minutes: 75,
  }));
  expect(updateMock.mock.calls[0]?.[0]["notes"]).toContain("Corrigé par admin");
  expect(updateMock.mock.calls[0]?.[0]["notes"]).toContain("[cmm-meta]");
  expect(mocks.appendAdminOperationAuditMock).toHaveBeenCalledWith(expect.objectContaining({
    outcome: "success", targetId: "action-1", details: expect.objectContaining({
      operation: "correct_impact", reason: "Correction des données terrain validée.",
      previousValue: expect.objectContaining({ status: "pending", moderationVisibility: "visible", wasteKg: 1, cigaretteButts: 0, volunteersCount: 1, durationMinutes: 30, wasteBreakdownPresent: false }),
      newValue: expect.objectContaining({ status: "pending", moderationVisibility: "visible", wasteKg: 3.2, cigaretteButts: 120, volunteersCount: 4, durationMinutes: 75, wasteBreakdownPresent: true }),
      refreshedProgressionUserIds: ["creator-1", "organizer-1"], publicSurfaceSnapshotsInvalidated: true,
    }),
  }));
  expect(mocks.loadActionOrganizerIdsForActionMock).toHaveBeenCalledWith(expect.anything(), "action-1");
  expect(mocks.syncUserActionProgressionMock).toHaveBeenCalledTimes(2);
  expect(mocks.rebuildUserGamificationBadgesMock).toHaveBeenCalledTimes(2);
  expect(mocks.refreshProgressionProfileMock).toHaveBeenCalledTimes(2);
  expect(mocks.invalidatePublicSurfaceSnapshotsByRouteMock).toHaveBeenCalledWith(["api/actions", "api/actions/map"]);
}

export function registerActionFormScenario({
  mocks,
}: {
  mocks: ModerationScenarioMocks;
}) {
  const {
    getSupabaseAdminClientMock, appendAdminOperationAuditMock, loadActionOrganizerIdsForActionMock,
    refreshProgressionProfileMock, syncUserActionProgressionMock, rebuildUserGamificationBadgesMock,
    invalidatePublicSurfaceSnapshotsByRouteMock,
  } = mocks;

  it("updates action form fields and status in one admin operation", async () => {
    const supabase = createActionFormSupabaseMock();
    getSupabaseAdminClientMock.mockReturnValue({ from: supabase.fromMock });
    const { POST } = await import("./route");
    const response = await POST(buildActionFormRequest());
    await assertActionFormScenario(response, supabase.updateMock, {
      appendAdminOperationAuditMock, loadActionOrganizerIdsForActionMock,
      refreshProgressionProfileMock, syncUserActionProgressionMock,
      rebuildUserGamificationBadgesMock, invalidatePublicSurfaceSnapshotsByRouteMock,
    });
  });

  it("rejects a correction when the selected action revision changed", async () => {
    getSupabaseAdminClientMock.mockReturnValue({ from: createActionFormSupabaseMock().fromMock });
    const { POST } = await import("./route");
    const response = await POST(buildActionFormRequest("2027-01-05T12:00:00.000Z"));
    const body = await response.json() as { code?: string };
    expect(response.status).toBe(409);
    expect(body.code).toBe("state_conflict");
  });
}
