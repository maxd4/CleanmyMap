import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { buildActionDataContract } from "@/lib/actions/data-contract";

const loadActionByIdMock = vi.hoisted(() => vi.fn());
const getSupabaseServerClientMock = vi.hoisted(() => vi.fn());
const toActionContractMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/actions/persistence/queries", () => ({ loadActionById: loadActionByIdMock }));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseServerClient: getSupabaseServerClientMock }));
vi.mock("@/lib/actions/unified-source/contracts", () => ({ toActionContract: toActionContractMock }));

import {
  buildSingleActionReportGenerationInput,
  resolveSingleActionReportContract,
  SingleActionReportTargetUnavailableError,
} from "./single-action-report";

const actionId = "11111111-1111-4111-8111-111111111111";
const contract = buildActionDataContract({
  id: actionId,
  type: "action",
  status: "approved",
  source: "actions",
  createdByClerkId: "owner-1",
  publishedAt: "2026-08-27T10:00:00.000Z",
  observedAt: "2026-08-27",
  createdAt: "2026-08-26T10:00:00.000Z",
  locationLabel: "Parc canonique",
  latitude: 48.85,
  longitude: 2.35,
  wasteKg: 3,
  cigaretteButts: 12,
  volunteersCount: 4,
  durationMinutes: 60,
  actionPhase: "post_action_complete",
  actorName: "NOM_PERSONNEL_SENTINEL",
  associationName: "ORGANISATION_SENTINEL",
  notes: "TEXTE_LIBRE_SENTINEL",
  actionContext: "citizen",
  wasteMeasurementMethod: "balance_au_sol",
  preparationData: { actionTitle: "TITRE_LIBRE_SENTINEL", plannedObjective: "nettoyage" },
});

const row = {
  id: actionId,
  status: "approved",
  action_phase: "post_action_complete",
  published_at: "2026-08-27T10:00:00.000Z",
  moderation_visibility: "visible",
};

const modules = {
  dataAndCartography: true,
  transparencyAndMethods: true,
  rawData: true,
  detailedFiles: true,
};

describe("single-action report server boundary", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getSupabaseServerClientMock.mockReturnValue({});
    loadActionByIdMock.mockResolvedValue(row);
    toActionContractMock.mockReturnValue(contract);
  });

  it("resolves only an approved, completed, visible, published action", async () => {
    await expect(resolveSingleActionReportContract(actionId)).resolves.toBe(contract);
    expect(getSupabaseServerClientMock).toHaveBeenCalledWith(true);
    expect(loadActionByIdMock).toHaveBeenCalledWith({}, actionId);
  });

  it("fails closed when the row-to-contract projection changes eligibility", async () => {
    toActionContractMock.mockReturnValueOnce({ ...contract, status: "pending" });

    await expect(resolveSingleActionReportContract(actionId)).rejects.toBeInstanceOf(
      SingleActionReportTargetUnavailableError,
    );
  });

  it.each([
    ["missing", null],
    ["draft", { ...row, status: "pending" }],
    ["pre-action", { ...row, action_phase: "pre_action" }],
    ["refused", { ...row, status: "rejected" }],
    ["hidden", { ...row, moderation_visibility: "hidden" }],
    ["unpublished", { ...row, published_at: null }],
    ["private", { ...row, access_mode: "invite_link" }],
    ["internal", { ...row, access_mode: "internal" }],
  ])("rejects %s targets", async (_label, value) => {
    loadActionByIdMock.mockResolvedValueOnce(value);
    await expect(resolveSingleActionReportContract(actionId)).rejects.toBeInstanceOf(
      SingleActionReportTargetUnavailableError,
    );
    expect(toActionContractMock).not.toHaveBeenCalled();
  });

  it("builds one server-owned action snapshot with immutable provenance", () => {
    const input = buildSingleActionReportGenerationInput({
      request: { type: "single_action", actionId },
      contract,
      detailLevel: "default",
      modules,
      now: new Date("2026-08-27T12:30:00.000Z"),
    });

    expect(input.scopeKind).toBe("single_action");
    expect(input.scopeValue).toBe(actionId);
    expect(input.payload.snapshotSchemaVersion).toBe(2);
    expect(input.payload.snapshotMetadata).toMatchObject({
      templateVersion: "reports-template-v1",
      rendererVersion: "official-report-html-v1",
      generatedAt: "2026-08-27T12:30:00.000Z",
      scope: { kind: "single_action", value: actionId },
      provenance: { type: "single_action", actionId },
      modules,
    });
    expect(input.payload.provenance).toEqual({
      type: "single_action",
      actionId,
      source: "public.actions",
      resolvedAt: "2026-08-27T12:30:00.000Z",
    });
    expect(input.payload.data.generatedAt).toBe("2026-08-27T12:30:00.000Z");
    expect(input.payload.data.rows).toEqual([]);
    expect(input.payload.data.columns).toEqual([]);
    expect(JSON.stringify(input.payload)).not.toContain("another-action");
    expect(JSON.stringify(input.payload)).not.toContain("Valeur injectée");
    expect(input.aiProjection).toMatchObject({
      context: {
        actionContexts: [{ value: "citizen", count: 1 }],
        plannedObjectives: [{ value: "nettoyage", count: 1 }],
      },
      execution: {
        actionCount: 1,
        completedActionCount: 1,
        observedDateRange: { from: "2026-08-27", to: "2026-08-27" },
      },
      measurements: expect.arrayContaining([
        expect.objectContaining({ id: "waste.mass", value: 3, unit: "kg", status: "OBSERVED" }),
      ]),
      participation: expect.arrayContaining([
        expect.objectContaining({
          id: "participation.volunteers.count",
          value: 4,
          unit: "personne",
          status: "DECLARED",
          provenance: ["declared_action_volunteers"],
        }),
      ]),
    });
    const aiJson = JSON.stringify(input.aiProjection);
    for (const forbidden of ["NOM_PERSONNEL_SENTINEL", "ORGANISATION_SENTINEL", "TEXTE_LIBRE_SENTINEL", "TITRE_LIBRE_SENTINEL", actionId, "Parc canonique"]) {
      expect(aiJson).not.toContain(forbidden);
    }
  });

  it("keeps missing measures unknown in the server snapshot", () => {
    const input = buildSingleActionReportGenerationInput({
      request: { type: "single_action", actionId },
      contract: { ...contract, metadata: { ...contract.metadata, wasteKg: null, cigaretteButts: null, volunteersCount: null } },
      detailLevel: "default",
      modules,
      now: new Date("2026-08-27T12:30:00.000Z"),
    });

    const json = JSON.stringify(input.payload);
    expect(json).toContain("n/a");
    expect(input.payload.data.stats).toEqual(expect.arrayContaining([
      { label: "Masse impact (calculée)", value: "n/a" },
      { label: "Mégots", value: "n/a" },
      { label: "Bénévoles", value: "n/a" },
    ]));
    expect(input.payload.data.rows).toEqual([]);
  });

  it("uses the canonical waste profile aggregation for the single-action PDF model", () => {
    const input = buildSingleActionReportGenerationInput({
      request: { type: "single_action", actionId },
      contract: {
        ...contract,
        metadata: {
          ...contract.metadata,
          wasteBreakdown: { plastiqueKg: 2, verreKg: 3 },
        },
      },
      detailLevel: "default",
      modules,
      now: new Date("2026-08-27T12:30:00.000Z"),
    });

    const chapter = input.payload.data.chapters?.find((item) => item.id === "contexte-local");
    expect(chapter?.lines).toEqual([
      "Typologie dominante: Verre.",
      "Couverture des déchets typés: 100.0%.",
    ]);
    expect(chapter?.rows).toEqual([
      { Déchet: "Verre", Kg: "3.0", Actions: 1 },
      { Déchet: "Plastique", Kg: "2.0", Actions: 1 },
    ]);
  });

});
