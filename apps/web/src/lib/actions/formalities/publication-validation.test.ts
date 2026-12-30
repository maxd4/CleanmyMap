import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ActionRow } from "@/types/database";
import { deriveActionFormalitiesFacts } from "./facts";
import { qualifyActionFormalities } from "./qualification";
import { buildFormalitiesActionDependencies } from "./action-context";
import { buildFormalitiesWorkflowState } from "./workflow";
import { deriveActionFormalitiesFactsFromAction } from "./action-context";
import { validateActionFormalitiesForPublication } from "./publication-validation";

const resolveActionTerritoryMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/geo/action-territory-resolver", () => ({
  resolveActionTerritory: resolveActionTerritoryMock,
}));

const parisFacts = deriveActionFormalitiesFacts({
  departmentCode: "75",
  departmentName: "Paris",
  resolvedPoint: true,
  resolvedTerritory: {
    commune: { code: "75056", name: "Paris" },
    department: { code: "75", name: "Paris" },
    region: { code: "11", name: "Île-de-France" },
    specialTerritory: { code: "FR-PARIS", name: "Paris" },
    source: "geo.api.gouv.fr",
  },
});
const verifiedParisTerritory = {
  commune: { code: "75056", name: "Paris" },
  department: { code: "75", name: "Paris" },
  region: { code: "11", name: "Île-de-France" },
  specialTerritory: { code: "FR-PARIS", name: "Paris" },
  source: "geo.api.gouv.fr",
};
const factsWithRequiredFormality = {
  ...parisFacts,
  publicSpace: "public_domain" as const,
  manager: { kind: "paris_city" as const, label: "Ville de Paris" },
  hasInstallations: true as const,
  requiresPhysicalOccupation: true as const,
};
const qualification = qualifyActionFormalities(factsWithRequiredFormality);

function buildAction(workflow: unknown, actionDate = "2026-12-01") {
  return {
    id: "action-1",
    action_phase: "pre_action",
    organizer_type: "association",
    department_code: "75",
    department_name: "Paris",
    latitude: 48.8566,
    longitude: 2.3522,
    derived_geometry_kind: "point",
    derived_geometry_geojson: null,
    location_label: "Paris",
    action_date: actionDate,
    preparation_data: {
      formalitiesContext: factsWithRequiredFormality,
      formalitiesWorkflow: workflow,
    },
  } as unknown as ActionRow;
}

function buildWorkflow(previous?: ReturnType<typeof buildFormalitiesWorkflowState>) {
  return buildFormalitiesWorkflowState({
    facts: factsWithRequiredFormality,
    qualification,
    previous,
    actionDependencies: buildFormalitiesActionDependencies(buildAction(null), factsWithRequiredFormality.territory),
    now: "2026-10-30T10:00:00.000Z",
  });
}

describe("validateActionFormalitiesForPublication", () => {
  beforeEach(() => {
    resolveActionTerritoryMock.mockResolvedValue(verifiedParisTerritory);
  });

  it("invalidates a previous location dependency when the selected action country changes", () => {
    const frenchAction = { ...buildAction(null), preparation_data: { actionCountryCode: "FR" } };
    const belgianAction = { ...buildAction(null), preparation_data: { actionCountryCode: "BE" } };

    expect(buildFormalitiesActionDependencies(frenchAction, factsWithRequiredFormality.territory).locationFingerprint)
      .not.toBe(buildFormalitiesActionDependencies(belgianAction, factsWithRequiredFormality.territory).locationFingerprint);
  });

  it("blocks approval when a required formalité is not sent", async () => {
    const workflow = buildWorkflow();
    const action = buildAction(workflow);
    const rebuiltFacts = await deriveActionFormalitiesFactsFromAction(action);
    expect(rebuiltFacts.territory.jurisdictionEvidence).toBe("metropolitan_point");
    const result = await validateActionFormalitiesForPublication(action);

    expect(result).toEqual({
      ok: false,
      blockedFormalityIds: expect.arrayContaining(["paris-city-public-domain-aot"]),
    });
  });

  it("accepts a current workflow whose required authorization is declared obtained", async () => {
    const prepared = buildWorkflow();
    const sent = {
      ...prepared,
      progress: prepared.progress.map((item) => ({
        ...item,
        userStatus: "authorization_obtained" as const,
        validForQualification: true,
        proof: { kind: "user_declared" as const, reference: null, recordedAt: "2026-10-30T10:01:00.000Z" },
      })),
    };
    const result = await validateActionFormalitiesForPublication(buildAction(sent));

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.formalitiesWorkflow.progress.find((item) => item.formalityId === "paris-city-public-domain-aot")?.userStatus).toBe("authorization_obtained");
  });

  it.each([
    ["without proof", null],
    ["with an invalid proof kind", { kind: "nonsense", reference: null, recordedAt: "2026-10-30T10:01:00.000Z" }],
  ])("blocks approval when a required formality is sent %s", async (_label, proof) => {
    resolveActionTerritoryMock.mockResolvedValueOnce(verifiedParisTerritory);
    const prepared = buildWorkflow();
    const sent = {
      ...prepared,
      progress: prepared.progress.map((item) => item.formalityId === "paris-city-public-domain-aot"
        ? { ...item, userStatus: "sent" as const, validForQualification: true, proof }
        : item),
    };
    const result = await validateActionFormalitiesForPublication(buildAction(sent));

    expect(result).toEqual({
      ok: false,
      blockedFormalityIds: expect.arrayContaining(["paris-city-public-domain-aot"]),
    });
  });

  it("accepts a user declaration with an optional reference", async () => {
    const prepared = buildWorkflow();
    const sent = {
      ...prepared,
      progress: prepared.progress.map((item) => ({
        ...item,
        userStatus: "authorization_obtained" as const,
        validForQualification: true,
        proof: { kind: "user_declared" as const, reference: null, recordedAt: "2026-10-30T10:01:00.000Z" },
      })),
    };

    expect((await validateActionFormalitiesForPublication(buildAction(sent))).ok).toBe(true);
  });

  it("rejects an absent or malformed workflow when a formalité is required", async () => {
    resolveActionTerritoryMock.mockResolvedValueOnce(verifiedParisTerritory);
    expect((await validateActionFormalitiesForPublication(buildAction(null))).ok).toBe(false);

    const malformed = {
      ...buildWorkflow(),
      progress: [42],
    } as never;
    expect((await validateActionFormalitiesForPublication(buildAction(malformed))).ok).toBe(false);
  });

  it("does not block a valid workflow with no required formalité", async () => {
    const noRequiredFacts = {
      ...factsWithRequiredFormality,
      publicSpace: "private_domain" as const,
      manager: { kind: "private" as const, label: null },
    };
    const noRequiredQualification = qualifyActionFormalities(noRequiredFacts);
    const workflow = buildFormalitiesWorkflowState({
      facts: noRequiredFacts,
      qualification: noRequiredQualification,
      actionDependencies: { locationLabel: "Paris", actionDate: "2026-12-01" },
      now: "2026-10-30T10:00:00.000Z",
    });
    const action = buildAction(workflow);
    action.preparation_data = { formalitiesContext: noRequiredFacts, formalitiesWorkflow: workflow };

    expect((await validateActionFormalitiesForPublication(action)).ok).toBe(true);
  });

  it("requalifies and blocks a workflow when action dependencies changed", async () => {
    const prepared = buildWorkflow();
    const sent = {
      ...prepared,
      progress: prepared.progress.map((item) => ({ ...item, userStatus: "sent" as const, validForQualification: true })),
    };
    const result = await validateActionFormalitiesForPublication(buildAction(sent, "2026-12-02"));

    expect(result).toEqual({
      ok: false,
      blockedFormalityIds: expect.arrayContaining(["paris-city-public-domain-aot"]),
    });
  });

  it("does not invent a required formalité for a historical not-required action", async () => {
    const historical = {
      ...buildAction(null),
      organizer_type: "company",
      action_phase: "pre_action",
      review_state: "not_required",
      department_code: null,
      department_name: null,
      preparation_data: {},
    } as unknown as ActionRow;
    const result = await validateActionFormalitiesForPublication(historical);

    expect(result.ok).toBe(true);
  });
});
