import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextResponse } from "next/server";
import { z } from "zod";
import {
  FORMALITIES_RULE_VERIFIED_ON,
  qualifyActionFormalities,
  type ActionFormality,
} from "@/lib/actions/formalities/qualification";
import {
  actionFormalitiesFactsSchema,
  applyFormalitiesWorkflowTransition,
  buildFormalitiesWorkflowState,
  deriveActionFormalitiesFacts,
  type ActionFormalitiesWorkflowState,
} from "@/lib/actions/formalities/workflow";
import type { ActionFormalitiesFacts } from "@/lib/actions/formalities/qualification";
import type { ActionRow } from "@/types/database";
import { buildFormalitiesActionDependencies } from "@/lib/actions/formalities/action-context";
import { buildFormalitiesTerritoryFingerprint } from "@/lib/actions/formalities/rules";
import { GET, PATCH } from "./route";

const authMock = vi.hoisted(() =>
  vi.fn<typeof import("@/lib/authz").requireAuthenticatedAccess>(),
);
const identityMock = vi.hoisted(() =>
  vi.fn<typeof import("@/lib/authz").getCurrentUserIdentity>(),
);
const loadActionMock = vi.hoisted(() =>
  vi.fn<typeof import("@/lib/actions/store").loadActionById>(),
);
const loadOrganizersMock = vi.hoisted(() =>
  vi.fn<typeof import("@/lib/actions/participation/organizers").loadCanonicalActionOrganizerIdsForAction>(),
);
const resolveActionTerritoryMock = vi.hoisted(() =>
  vi.fn<typeof import("@/lib/geo/action-territory-resolver").resolveActionTerritory>(),
);
const loadMetropolitanContactsMock = vi.hoisted(() => vi.fn());
type FormalitiesUpdateQuery = {
  eq: (column: string, value: unknown) => FormalitiesUpdateQuery;
  select: (columns: string) => { maybeSingle: () => Promise<{ data: { id: string } | null; error: Error | null }> };
};
type FormalitiesSupabase = {
  from: (table: string) => {
    update: (values: Record<string, unknown>) => FormalitiesUpdateQuery;
  };
};
type FormalitiesUpdate = (values: Record<string, unknown>) => FormalitiesUpdateQuery;
function createFormalitiesUpdateQuery(result: { data: { id: string } | null; error: Error | null }) {
  const query: FormalitiesUpdateQuery = {
    eq: vi.fn(() => query),
    select: vi.fn(() => ({ maybeSingle: vi.fn().mockResolvedValue(result) })),
  };
  return query;
}
const supabaseMock = vi.hoisted(() => vi.fn<() => FormalitiesSupabase>());
const handleApiErrorMock = vi.hoisted(() =>
  vi.fn<typeof import("@/lib/http/api-errors").handleApiError>(),
);
const validationErrorMock = vi.hoisted(() =>
  vi.fn<typeof import("@/lib/http/api-errors").validationErrorResponse>(),
);
const unauthorizedMock = vi.hoisted(() =>
  vi.fn<typeof import("@/lib/http/auth-responses").unauthorizedJsonResponse>(),
);

vi.mock("@/lib/authz", () => ({
  getCurrentUserIdentity: identityMock,
}));
vi.mock("@/lib/auth/action-request-access", () => ({ requireActionRequestAccess: authMock }));
vi.mock("@/lib/actions/store", () => ({ loadActionById: loadActionMock }));
vi.mock("@/lib/actions/participation/organizers", () => ({
  loadCanonicalActionOrganizerIdsForAction: loadOrganizersMock,
}));
vi.mock("@/lib/geo/action-territory-resolver", () => ({
  resolveActionTerritory: resolveActionTerritoryMock,
}));
vi.mock("@/lib/actions/formalities/metropolitan-coverage.server", () => ({
  loadMetropolitanContacts: loadMetropolitanContactsMock,
}));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseServerClient: supabaseMock }));
vi.mock("@/lib/http/api-errors", async () => {
  const actual = await vi.importActual<typeof import("@/lib/http/api-errors")>(
    "@/lib/http/api-errors",
  );
  return {
    ...actual,
    handleApiError: handleApiErrorMock,
    validationErrorResponse: validationErrorMock,
  };
});
vi.mock("@/lib/http/auth-responses", () => ({
  unauthorizedJsonResponse: unauthorizedMock,
}));

const action = (): ActionRow => ({
  id: "action-42",
  updated_at: "2026-09-01T00:00:00.000Z",
  created_at: "2026-09-01T00:00:00.000Z",
  created_by_clerk_id: "user-1",
  actor_name: "Alice",
  action_date: "2026-09-01",
  location_label: "Paris",
  latitude: 48.8566,
  longitude: 2.3522,
  derived_geometry_kind: "point",
  derived_geometry_geojson: null,
  geometry_confidence: null,
  waste_kg: null,
  cigarette_butts: null,
  volunteers_count: null,
  duration_minutes: 0,
  notes: null,
  status: "pending",
  action_phase: "pre_action",
  department_code: "75",
  department_name: "Paris",
  preparation_data: {
    plannedObjective: "nettoyage",
  },
});

const formalitiesRequest = (init?: RequestInit) =>
  new Request("http://localhost/api/actions/action-42/formalities", init);

const formalitiesFacts = (overrides: Record<string, unknown> = {}) => ({
  territory: { countryCode: "FR", jurisdictionEvidence: "metropolitan_point", code: "FR-75", label: "Paris (75)" },
  publicSpace: "public_domain",
  manager: { kind: "paris_city", label: null },
  isCleanwalk: true,
  isPublicRoadwayActivity: false,
  isCortegeOrGathering: false,
  isItinerant: false,
  isClaiming: false,
  hasInstallations: true,
  requiresPhysicalOccupation: true,
  localCustomaryUse: false,
  largeCrowdOrComplexInstallations: false,
  ...overrides,
});

const identity = (userId: string) => ({
  userId,
  displayName: "Test user",
  handle: "test-user",
  firstName: "Test",
  username: "test-user",
  email: null,
  currentLevel: 1,
  actorNameOptions: ["Test user"],
  role: "benevole" as const,
  activeRole: "benevole" as const,
  activeProfile: "benevole" as const,
  badges: [],
});

const responseFormalitySchema = z.object({
  id: z.string(),
  requirementStatus: z.enum(["required", "recommended", "not_required", "unknown"]),
  procedureKind: z.enum(["city_aot", "police_declaration", "police_authorization", "other_manager", "information_only", "none", "unknown"]),
  source: z.object({ verifiedOn: z.literal(FORMALITIES_RULE_VERIFIED_ON) }).nullable(),
});
const formalitiesResponseSchema = z.object({
  facts: actionFormalitiesFactsSchema,
  qualification: z.object({ formalities: z.array(responseFormalitySchema) }),
  actionData: z.object({
    title: z.string().nullable().optional(),
    description: z.string().nullable().optional(),
    location: z.string().nullable().optional(),
    date: z.string().nullable().optional(),
    startTime: z.string().nullable().optional(),
    endTime: z.string().nullable().optional(),
    participantCount: z.number().nullable().optional(),
    organizerName: z.string().nullable().optional(),
    contactAreaMode: z.enum(["single_location", "route_or_area", "unknown"]).optional(),
    contactArrondissementCode: z.string().nullable().optional(),
  }).optional(),
  workflow: z.object({
    progress: z.array(z.object({
      formalityId: z.string(),
      userStatus: z.enum(["not_started", "prepared", "sent", "receipt_received", "authorization_obtained", "refused"]),
      validForQualification: z.boolean(),
      invalidatedAt: z.string().nullable(),
    })),
    trace: z.object({
      verifiedOn: z.string().nullable(),
      actionDependencyFingerprint: z.string(),
    }),
  }),
});
type FormalitiesResponse = {
  facts: ActionFormalitiesFacts;
  qualification: {
    formalities: Array<Pick<ActionFormality, "id" | "requirementStatus" | "procedureKind"> & {
      source: Pick<NonNullable<ActionFormality["source"]>, "verifiedOn"> | null;
    }>;
  };
  actionData?: {
    date?: string | null;
    location?: string | null;
    organizerName?: string | null;
    contactAreaMode?: "single_location" | "route_or_area" | "unknown";
  };
  workflow: {
    progress: Array<Pick<ActionFormalitiesWorkflowState["progress"][number], "formalityId" | "userStatus" | "validForQualification" | "invalidatedAt">>;
    trace: Pick<ActionFormalitiesWorkflowState["trace"], "verifiedOn" | "actionDependencyFingerprint">;
  };
};

async function readFormalitiesResponse(response: Response): Promise<FormalitiesResponse> {
  const parsed = formalitiesResponseSchema.safeParse(await response.json());
  if (!parsed.success) {
    throw new Error("Malformed formalities response");
  }
  return parsed.data;
}

describe("/api/actions/:actionId/formalities", () => {
  let update: ReturnType<typeof vi.fn<FormalitiesUpdate>>;
  let from: FormalitiesSupabase["from"];

  beforeEach(() => {
    vi.clearAllMocks();
    authMock.mockResolvedValue({ ok: true, userId: "user-1" });
    identityMock.mockResolvedValue(identity("user-1"));
    loadActionMock.mockResolvedValue(action());
    loadOrganizersMock.mockResolvedValue(["user-1"]);
    resolveActionTerritoryMock.mockResolvedValue({
      commune: { code: "75056", name: "Paris" },
      department: { code: "75", name: "Paris" },
      region: { code: "11", name: "Île-de-France" },
      epci: { code: "200054781", name: "Métropole du Grand Paris" },
      arrondissement: { code: "75101", name: "Paris 1er" },
      specialTerritory: { code: "FR-PARIS", name: "Paris" },
      source: "geo.api.gouv.fr",
    });
    loadMetropolitanContactsMock.mockResolvedValue({
      coverage: { status: "resolved_point", communeCodes: ["75056"] },
      contacts: [], unresolvedCommuneCodes: [], status: "complete",
      lookupBudget: { requestsUsed: 0, requestsAllowed: 48 },
    });
    update = vi.fn<FormalitiesUpdate>().mockReturnValue(createFormalitiesUpdateQuery({ data: { id: "action-42" }, error: null }));
    from = vi.fn().mockReturnValue({ update });
    supabaseMock.mockReturnValue({ from });
    validationErrorMock.mockImplementation((details) => NextResponse.json({
      error: "Validation error",
      kind: "validation",
      referenceCode: "VAL-TEST",
      details,
      status: "validation_error",
    }, { status: 422 }));
    unauthorizedMock.mockImplementation(() => NextResponse.json({
      error: "unauthorized",
      kind: "permission",
      code: "unauthorized",
      hint: "Connectez-vous pour accéder à cette ressource.",
      referenceCode: "AUTH-TEST",
    }, { status: 401 }));
    handleApiErrorMock.mockImplementation(() => NextResponse.json({
      error: "server",
      kind: "server",
      referenceCode: "TEST-500",
      status: "error",
    }, { status: 500 }));
  });

  it("does not load a private action for an anonymous visitor", async () => {
    authMock.mockResolvedValueOnce({ ok: false, status: 401, error: "unauthorized" });

    const response = await GET(formalitiesRequest(), {
      params: Promise.resolve({ actionId: "action-42" }),
    });

    expect(response.status).toBe(401);
    expect(loadActionMock).not.toHaveBeenCalled();
    expect(supabaseMock).not.toHaveBeenCalled();
  });

  it("rejects an empty action id before loading any action", async () => {
    const response = await GET(formalitiesRequest(), {
      params: Promise.resolve({ actionId: "   " }),
    });

    expect(response.status).toBe(422);
    expect(validationErrorMock).toHaveBeenCalledWith({
      actionId: ["Identifiant d'action manquant."],
    });
    expect(loadActionMock).not.toHaveBeenCalled();
  });

  it("returns not found without resolving permissions for a missing action", async () => {
    loadActionMock.mockResolvedValueOnce(null);

    const response = await GET(formalitiesRequest(), {
      params: Promise.resolve({ actionId: "action-42" }),
    });

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "Action introuvable." });
    expect(loadOrganizersMock).not.toHaveBeenCalled();
  });

  it("fails closed when the identity used for permissions differs from the authenticated subject", async () => {
    identityMock.mockResolvedValueOnce(identity("different-cookie-user"));
    const response = await GET(formalitiesRequest(), { params: Promise.resolve({ actionId: "action-42" }) });

    expect(response.status).toBe(403);
    expect(identityMock).toHaveBeenCalledWith({ userId: "user-1" });
  });

  it("returns need-matched official resources with the on-demand contact search", async () => {
    const request = new Request("http://localhost/api/actions/action-42/formalities?contacts=1&need=pickup&need=unsupported");
    const response = await GET(request, { params: Promise.resolve({ actionId: "action-42" }) });

    expect(response.headers.get("Cache-Control")).toContain("no-store");
    expect(loadMetropolitanContactsMock).toHaveBeenCalledWith(action(), ["pickup"]);
    const body = await response.json() as { resources: Array<{ id: string; needs: string[] }> };
    expect(body.resources.map(resource => resource.id)).toEqual(expect.arrayContaining(["sinoe", "ademe-circular"]));
    expect(body.resources.every(resource => resource.needs.includes("pickup"))).toBe(true);
    expect(body.resources.some(resource => resource.id === "insurance")).toBe(false);
  });

  it("does not search or return French directories for a foreign action", async () => {
    loadActionMock.mockResolvedValueOnce({
      ...action(),
      preparation_data: { ...action().preparation_data, actionCountryCode: "BE" },
    });
    const response = await GET(new Request("http://localhost/api/actions/action-42/formalities?contacts=1&need=pickup"), {
      params: Promise.resolve({ actionId: "action-42" }),
    });

    expect(response.status).toBe(200);
    expect(loadMetropolitanContactsMock).not.toHaveBeenCalled();
    expect(await response.json()).toMatchObject({
      countryCode: "BE",
      status: "not_applicable",
      contacts: [],
      resources: [],
      coverage: { status: "unknown", communeCodes: [] },
    });
  });

  it("refuses a GET when the authenticated user cannot manage the action", async () => {
    authMock.mockResolvedValueOnce({ ok: true, userId: "other-user" });
    identityMock.mockResolvedValueOnce(identity("other-user"));
    loadOrganizersMock.mockResolvedValueOnce([]);
    const response = await GET(formalitiesRequest(), {
      params: Promise.resolve({ actionId: "action-42" }),
    });

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({
      error: "Vous n'êtes pas autorisé à consulter les formalités de cette action.",
    });
    expect(resolveActionTerritoryMock).not.toHaveBeenCalled();
  });

  it("keeps the GET contract limited to pre-actions", async () => {
    loadActionMock.mockResolvedValueOnce({ ...action(), action_phase: "post_action_complete" });

    const response = await GET(formalitiesRequest(), {
      params: Promise.resolve({ actionId: "action-42" }),
    });

    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      error: "Les formalités locales concernent uniquement une pré-action.",
    });
    expect(resolveActionTerritoryMock).not.toHaveBeenCalled();
  });

  it("returns an explainable unknown qualification when the manager is not known", async () => {
    const response = await GET(formalitiesRequest(), {
      params: Promise.resolve({ actionId: "action-42" }),
    });
    const body = await readFormalitiesResponse(response);

    expect(response.status).toBe(200);
    expect(body.qualification.formalities).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          requirementStatus: "unknown",
          procedureKind: "unknown",
        }),
      ]),
    );
    expect(body.workflow.progress[0].userStatus).toBe("not_started");
    expect(body.workflow.trace.verifiedOn).toBeNull();
    expect(body.actionData).toMatchObject({
      date: "2026-09-01",
      location: "Paris",
      organizerName: "Alice",
      contactAreaMode: "single_location",
    });
  });

  it("qualifies and persists the user-owned context without accepting a forged sent state", async () => {
    const response = await PATCH(
      formalitiesRequest({
        method: "PATCH",
        body: JSON.stringify({
          facts: formalitiesFacts(),
        }),
      }),
      { params: Promise.resolve({ actionId: "action-42" }) },
    );
    const body = await readFormalitiesResponse(response);

    expect(response.status).toBe(200);
    const aotFormality = body.qualification.formalities.find((item) => item.id === "paris-city-public-domain-aot");
    expect(aotFormality?.requirementStatus).toBe("required");
    expect(aotFormality?.source).toMatchObject({ verifiedOn: FORMALITIES_RULE_VERIFIED_ON });
    expect(body.qualification.formalities.some((item) => item.requirementStatus === "recommended")).toBe(true);
    expect(body.workflow.progress.find((item) => item.formalityId === "paris-city-public-domain-aot")?.userStatus).toBe("not_started");
    const persisted = update.mock.calls.at(-1)?.[0];
    if (!persisted) throw new Error("Expected formalities persistence payload");
    expect(persisted).toMatchObject({
      preparation_data: {
        formalitiesContext: { publicSpace: "public_domain" },
      },
    });
    expect(
      (persisted.preparation_data as { formalitiesWorkflow: { progress: unknown[] } }).formalitiesWorkflow.progress,
    ).toEqual(expect.arrayContaining([
      expect.objectContaining({ formalityId: "paris-city-public-domain-aot", userStatus: "not_started" }),
    ]));
    const updateQuery = update.mock.results.at(-1)?.value as FormalitiesUpdateQuery;
    expect(updateQuery.eq).toHaveBeenCalledWith("updated_at", "2026-09-01T00:00:00.000Z");
  });

  it("rejects malformed JSON before loading the action", async () => {
    const response = await PATCH(
      formalitiesRequest({ method: "PATCH", body: "{" }),
      { params: Promise.resolve({ actionId: "action-42" }) },
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Invalid JSON payload" });
    expect(loadActionMock).not.toHaveBeenCalled();
  });

  it("returns a conflict when another action edit wins the revision race", async () => {
    update = vi.fn<FormalitiesUpdate>().mockReturnValue(createFormalitiesUpdateQuery({ data: null, error: null }));
    from = vi.fn().mockReturnValue({ update });
    supabaseMock.mockReturnValue({ from });
    const response = await PATCH(
      formalitiesRequest({ method: "PATCH", body: JSON.stringify({ facts: formalitiesFacts() }) }),
      { params: Promise.resolve({ actionId: "action-42" }) },
    );
    expect(response.status).toBe(409);
  });

  it("rejects an empty patch before loading the action", async () => {
    const response = await PATCH(
      formalitiesRequest({ method: "PATCH", body: JSON.stringify({}) }),
      { params: Promise.resolve({ actionId: "action-42" }) },
    );

    expect(response.status).toBe(422);
    expect(loadActionMock).not.toHaveBeenCalled();
  });

  it("rejects a transition for a formality absent from the current qualification", async () => {
    const response = await PATCH(
      formalitiesRequest({
        method: "PATCH",
        body: JSON.stringify({
          transition: { formalityId: "not-currently-applicable", kind: "mark_prepared" },
        }),
      }),
      { params: Promise.resolve({ actionId: "action-42" }) },
    );

    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({
      details: { transition: ["La formalité sélectionnée n'est plus applicable à ces faits."] },
    });
    expect(update).not.toHaveBeenCalled();
  });

  it("returns a server error when persisting the qualification fails", async () => {
    update = vi.fn<FormalitiesUpdate>().mockReturnValue(createFormalitiesUpdateQuery({ data: null, error: new Error("database failure") }));
    from = vi.fn().mockReturnValue({ update });
    supabaseMock.mockReturnValue({ from });
    const response = await PATCH(
      formalitiesRequest({
        method: "PATCH",
        body: JSON.stringify({ facts: formalitiesFacts() }),
      }),
      { params: Promise.resolve({ actionId: "action-42" }) },
    );

    expect(response.status).toBe(500);
    expect(await response.json()).toMatchObject({ error: "server" });
    expect(handleApiErrorMock).toHaveBeenCalledWith(
      expect.objectContaining({ message: "database failure" }),
      "PATCH /api/actions/:actionId/formalities",
    );
  });

  it("keeps PATCH limited to pre-actions", async () => {
    loadActionMock.mockResolvedValueOnce({ ...action(), action_phase: "post_action_complete" });

    const response = await PATCH(
      formalitiesRequest({
        method: "PATCH",
        body: JSON.stringify({ facts: formalitiesFacts() }),
      }),
      { params: Promise.resolve({ actionId: "action-42" }) },
    );

    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      error: "Les formalités locales concernent uniquement une pré-action.",
    });
    expect(update).not.toHaveBeenCalled();
  });

  it("ignores a forged Paris territory while preserving other declarative facts", async () => {
    resolveActionTerritoryMock.mockResolvedValueOnce(null);
    loadActionMock.mockResolvedValueOnce({
      ...action(),
      department_code: "92",
      department_name: "Hauts-de-Seine",
    });
    const response = await PATCH(
      formalitiesRequest({
        method: "PATCH",
        body: JSON.stringify({
          facts: formalitiesFacts({
            territory: {
              countryCode: "FR",
              code: "FR-75",
              label: "Paris (75)",
              specialTerritory: { code: "FR-PARIS", label: "Paris" },
            },
          }),
        }),
      }),
      { params: Promise.resolve({ actionId: "action-42" }) },
    );
    const body = await readFormalitiesResponse(response);

    expect(response.status).toBe(200);
    expect(body.facts.territory).toMatchObject({ countryCode: null, code: "unknown", label: "Territoire à préciser" });
    expect(body.facts.publicSpace).toBe("public_domain");
    expect(body.qualification.formalities).not.toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "paris-city-public-domain-aot" }),
        expect.objectContaining({ id: "paris-police-public-roadway-declaration" }),
      ]),
    );
    const persisted = update.mock.calls.at(-1)?.[0];
    if (!persisted) throw new Error("Expected formalities persistence payload");
    expect(persisted).toMatchObject({
      preparation_data: {
        formalitiesContext: {
          territory: { countryCode: null, code: "unknown" },
          publicSpace: "public_domain",
        },
      },
    });
  });

  it("keeps the territory resolved from the current action", async () => {
    resolveActionTerritoryMock.mockResolvedValueOnce({
      commune: { code: "92050", name: "Nanterre" },
      department: { code: "92", name: "Hauts-de-Seine" },
      region: { code: "11", name: "Île-de-France" },
      specialTerritory: null,
      source: "geo.api.gouv.fr",
    });
    const response = await PATCH(
      formalitiesRequest({
        method: "PATCH",
        body: JSON.stringify({
          facts: formalitiesFacts({
            publicSpace: "private_domain",
            manager: { kind: "private", label: "Propriétaire" },
            hasInstallations: false,
            requiresPhysicalOccupation: false,
          }),
        }),
      }),
      { params: Promise.resolve({ actionId: "action-42" }) },
    );
    const body = await readFormalitiesResponse(response);

    expect(response.status).toBe(200);
    expect(body.facts.territory).toMatchObject({
      countryCode: "FR",
      locationStatus: "administrative_area_resolved",
      code: "FR-92",
      label: "Nanterre",
      commune: { codeInsee: "92050", label: "Nanterre" },
      department: { code: "92", label: "Hauts-de-Seine" },
      region: { code: "11", label: "Île-de-France" },
      jurisdictionEvidence: "metropolitan_point",
      specialTerritory: null,
      arrondissement: null,
    });
    expect(body.facts.territory.administrativeAreas).toEqual(expect.arrayContaining([
      expect.objectContaining({ source: "geo.api.gouv.fr", type: "department", code: "92", parentCode: "11" }),
      expect.objectContaining({ source: "geo.api.gouv.fr", type: "commune", code: "92050", parentCode: "92" }),
    ]));
  });

  it("preserves obligations from the last verified point when geography is temporarily unavailable", async () => {
    const resolvedFacts = deriveActionFormalitiesFacts({
      departmentCode: "75",
      departmentName: "Paris",
      resolvedPoint: true,
      resolvedTerritory: {
        commune: { code: "75056", name: "Paris" },
        department: { code: "75", name: "Paris" },
        region: { code: "11", name: "Île-de-France" },
        epci: { code: "200054781", name: "Métropole du Grand Paris" },
        arrondissement: { code: "75101", name: "Paris 1er" },
        specialTerritory: { code: "FR-PARIS", name: "Paris" },
        source: "geo.api.gouv.fr",
      },
      plannedObjective: "nettoyage",
    });
    const previousFacts = actionFormalitiesFactsSchema.parse({
      ...formalitiesFacts(),
      territory: resolvedFacts.territory,
    });
    const previousWorkflow = buildFormalitiesWorkflowState({
      facts: previousFacts,
      qualification: qualifyActionFormalities(previousFacts),
      actionDependencies: buildFormalitiesActionDependencies(action(), previousFacts.territory),
    });
    expect(previousFacts.territory.jurisdictionEvidence).toBe("metropolitan_point");
    expect(previousWorkflow.trace.determiningFacts.territory.jurisdictionEvidence).toBe("metropolitan_point");
    loadActionMock.mockResolvedValueOnce({
      ...action(),
      preparation_data: {
        plannedObjective: "nettoyage",
        formalitiesContext: previousFacts,
        formalitiesWorkflow: previousWorkflow,
      },
    });
    resolveActionTerritoryMock.mockResolvedValueOnce(null);

    const response = await GET(formalitiesRequest(), { params: Promise.resolve({ actionId: "action-42" }) });
    const body = await readFormalitiesResponse(response);

    expect(response.status).toBe(200);
    expect(body.facts.territory).toMatchObject({ jurisdictionEvidence: "metropolitan_point", commune: { codeInsee: "75056" } });
    expect(body.qualification.formalities).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: "paris-city-public-domain-aot", requirementStatus: "required" }),
    ]));
  });

  it("does not reuse a legacy territory without a location fingerprint after a location change and GEO outage", async () => {
    const previousTerritory = deriveActionFormalitiesFacts({
      departmentCode: "75",
      departmentName: "Paris",
      resolvedPoint: true,
      resolvedTerritory: {
        commune: { code: "75056", name: "Paris" },
        department: { code: "75", name: "Paris" },
        region: { code: "11", name: "Île-de-France" },
        epci: { code: "200054781", name: "Métropole du Grand Paris" },
        arrondissement: { code: "75101", name: "Paris 1er" },
        specialTerritory: { code: "FR-PARIS", name: "Paris" },
        source: "geo.api.gouv.fr",
      },
      plannedObjective: "nettoyage",
    }).territory;
    const priorAction = action();
    const priorFacts = actionFormalitiesFactsSchema.parse({ ...formalitiesFacts(), territory: previousTerritory });
    const priorWorkflow = buildFormalitiesWorkflowState({
      facts: priorFacts,
      qualification: qualifyActionFormalities(priorFacts),
      actionDependencies: buildFormalitiesActionDependencies(priorAction, previousTerritory),
    });
    delete priorWorkflow.trace.actionLocationFingerprint;
    priorWorkflow.trace.actionDependencyFingerprint = "canonical-v2:legacy-location";
    loadActionMock.mockResolvedValueOnce({
      ...priorAction,
      location_label: "Lyon",
      latitude: 45.764,
      longitude: 4.8357,
      department_code: "69",
      department_name: "Rhône",
      preparation_data: { ...priorAction.preparation_data, formalitiesWorkflow: priorWorkflow },
    });
    resolveActionTerritoryMock.mockResolvedValueOnce(null);

    const response = await GET(formalitiesRequest(), { params: Promise.resolve({ actionId: "action-42" }) });
    const body = await readFormalitiesResponse(response);

    expect(response.status).toBe(200);
    expect(body.facts.territory).toMatchObject({ countryCode: null, code: "unknown" });
    expect(body.facts.territory).not.toHaveProperty("jurisdictionEvidence");
    expect(body.qualification.formalities).not.toEqual(expect.arrayContaining([
      expect.objectContaining({ id: "paris-city-public-domain-aot", requirementStatus: "required" }),
    ]));
    expect(body.workflow.progress.find((item) => item.formalityId === "paris-city-public-domain-aot"))
      .toMatchObject({ userStatus: "not_started", validForQualification: false });
  });

  it("does not treat legacy territory as current without a fingerprint and retains only invalid historical progress", async () => {
    const territory = deriveActionFormalitiesFacts({
      departmentCode: "75",
      departmentName: "Paris",
      resolvedPoint: true,
      resolvedTerritory: {
        commune: { code: "75056", name: "Paris" },
        department: { code: "75", name: "Paris" },
        region: { code: "11", name: "Île-de-France" },
        epci: { code: "200054781", name: "Métropole du Grand Paris" },
        arrondissement: { code: "75101", name: "Paris 1er" },
        specialTerritory: { code: "FR-PARIS", name: "Paris" },
        source: "geo.api.gouv.fr",
      },
    }).territory;
    const facts = actionFormalitiesFactsSchema.parse({ ...formalitiesFacts(), territory });
    const qualification = qualifyActionFormalities(facts);
    const legacy = buildFormalitiesWorkflowState({ facts, qualification, actionDependencies: buildFormalitiesActionDependencies(action(), territory) });
    delete legacy.trace.actionLocationFingerprint;
    legacy.trace.actionDependencyFingerprint = "canonical-v2:legacy-location";
    legacy.progress = legacy.progress.map((item) => item.formalityId === "paris-city-public-domain-aot"
      ? { ...item, userStatus: "authorization_obtained", validForQualification: true,
          proof: { kind: "user_declared", reference: null, recordedAt: "2026-11-27T10:00:00.000Z" } }
      : item);
    loadActionMock.mockResolvedValueOnce({
      ...action(),
      preparation_data: { plannedObjective: "nettoyage", formalitiesContext: facts, formalitiesWorkflow: legacy },
    });
    resolveActionTerritoryMock.mockResolvedValueOnce(null);

    const response = await GET(formalitiesRequest(), { params: Promise.resolve({ actionId: "action-42" }) });
    const body = await readFormalitiesResponse(response);

    expect(response.status).toBe(200);
    expect(body.facts.territory).not.toHaveProperty("jurisdictionEvidence");
    expect(body.qualification.formalities).not.toEqual(expect.arrayContaining([
      expect.objectContaining({ id: "paris-city-public-domain-aot", requirementStatus: "required" }),
    ]));
    expect(body.workflow.progress.find((item) => item.formalityId === "paris-city-public-domain-aot"))
      .toMatchObject({ userStatus: "authorization_obtained", validForQualification: false });
  });

  it("rejects a status transition forbidden for the procedure even when sent is current", async () => {
    const facts = formalitiesFacts({
      isPublicRoadwayActivity: true,
      isCortegeOrGathering: true,
      hasInstallations: false,
      requiresPhysicalOccupation: false,
    }) as ActionFormalitiesFacts;
    const qualification = qualifyActionFormalities(facts);
    const policeDeclaration = qualification.formalities.find((item) => item.procedureKind === "police_declaration");
    if (!policeDeclaration) throw new Error("Expected the police declaration fixture");
    const initial = buildFormalitiesWorkflowState({ facts, qualification });
    const sent = applyFormalitiesWorkflowTransition({
      workflow: applyFormalitiesWorkflowTransition({
        workflow: initial,
        transition: { formalityId: policeDeclaration.id, kind: "mark_prepared" },
      }),
      transition: { formalityId: policeDeclaration.id, kind: "declare_sent" },
    });
    loadActionMock.mockResolvedValueOnce({
      ...action(),
      preparation_data: { ...action().preparation_data, formalitiesContext: facts, formalitiesWorkflow: sent },
    });

    const response = await PATCH(formalitiesRequest({
      method: "PATCH",
      body: JSON.stringify({ transition: { formalityId: policeDeclaration.id, kind: "record_authorization" } }),
    }), { params: Promise.resolve({ actionId: "action-42" }) });

    expect(response.status).toBe(422);
    expect(update).not.toHaveBeenCalled();
  });

  it("does not reuse stored territory when current action geography is unresolvable", async () => {
    loadActionMock.mockResolvedValueOnce({
      ...action(),
      department_code: null,
      department_name: null,
      preparation_data: {
        plannedObjective: "nettoyage",
        formalitiesContext: {
          territory: {
            countryCode: "FR",
            code: "FR-92",
            label: "Hauts-de-Seine",
            department: { code: "92", label: "Hauts-de-Seine" },
            commune: null,
            region: null,
            specialTerritory: null,
          },
          publicSpace: "unknown",
          manager: { kind: "unknown", label: null },
          isCleanwalk: true,
          isPublicRoadwayActivity: "unknown",
          isCortegeOrGathering: "unknown",
          isItinerant: "unknown",
          isClaiming: "unknown",
          hasInstallations: "unknown",
          requiresPhysicalOccupation: "unknown",
          localCustomaryUse: "unknown",
          largeCrowdOrComplexInstallations: "unknown",
        },
      },
    });
    resolveActionTerritoryMock.mockResolvedValueOnce(null);
    const response = await PATCH(
      formalitiesRequest({
        method: "PATCH",
        body: JSON.stringify({
          facts: formalitiesFacts({
            territory: { countryCode: "FR", code: "FR-75", label: "Paris (75)" },
            manager: { kind: "unknown", label: null },
            publicSpace: "public_domain",
            isPublicRoadwayActivity: false,
            isItinerant: false,
            isClaiming: false,
            hasInstallations: false,
            requiresPhysicalOccupation: false,
          }),
        }),
      }),
      { params: Promise.resolve({ actionId: "action-42" }) },
    );
    const body = await readFormalitiesResponse(response);

    expect(response.status).toBe(200);
    expect(body.facts.territory).toEqual(expect.objectContaining({
      code: "unknown",
      countryCode: null,
      label: "Territoire à préciser",
    }));
    expect(body.facts.territory).not.toHaveProperty("jurisdictionEvidence");
  });

  it("invalidates the workflow after a real action territory change", async () => {
    resolveActionTerritoryMock.mockResolvedValueOnce(null);
    const previousFacts = deriveActionFormalitiesFacts({
      departmentCode: "92",
      departmentName: "Hauts-de-Seine",
      plannedObjective: "nettoyage",
    });
    const previousQualification = qualifyActionFormalities(previousFacts);
    const previousWorkflow = buildFormalitiesWorkflowState({
      facts: previousFacts,
      qualification: previousQualification,
      actionDependencies: {
        territoryFingerprint: buildFormalitiesTerritoryFingerprint(previousFacts.territory),
      },
      now: "2026-09-26T00:00:00.000Z",
    });
    previousWorkflow.progress = previousWorkflow.progress.map((item) => ({
      ...item,
      userStatus: "sent",
      validForQualification: true,
    }));
    loadActionMock.mockResolvedValueOnce({
      ...action(),
      department_code: "93",
      department_name: "Seine-Saint-Denis",
      preparation_data: {
        plannedObjective: "nettoyage",
        formalitiesWorkflow: previousWorkflow,
      },
    });
    const response = await PATCH(
      formalitiesRequest({
        method: "PATCH",
        body: JSON.stringify({
          facts: formalitiesFacts({
            territory: { countryCode: "FR", code: "FR-75", label: "Paris (75)" },
            publicSpace: "unknown",
            manager: { kind: "unknown", label: null },
            isPublicRoadwayActivity: "unknown",
            isItinerant: "unknown",
            isClaiming: "unknown",
            hasInstallations: "unknown",
            requiresPhysicalOccupation: "unknown",
            localCustomaryUse: "unknown",
            largeCrowdOrComplexInstallations: "unknown",
          }),
        }),
      }),
      { params: Promise.resolve({ actionId: "action-42" }) },
    );
    const body = await readFormalitiesResponse(response);

    expect(response.status).toBe(200);
    expect(body.facts.territory).toMatchObject({ countryCode: null, code: "unknown" });
    expect(body.workflow.trace.actionDependencyFingerprint).not.toBe(
      previousWorkflow.trace.actionDependencyFingerprint,
    );
    const invalidatedProgress = body.workflow.progress.find(
      (item) => item.formalityId === previousWorkflow.progress[0].formalityId,
    );
    expect(invalidatedProgress).toMatchObject({
      userStatus: "sent",
      validForQualification: false,
    });
    expect(invalidatedProgress?.invalidatedAt).toBeTypeOf("string");
  });

  it("persists and rereads a removed formality without reactivating its history", async () => {
    const previousFacts = formalitiesFacts() as ActionFormalitiesFacts;
    const previousQualification = qualifyActionFormalities(previousFacts);
    const previousWorkflow = buildFormalitiesWorkflowState({
      facts: previousFacts,
      qualification: previousQualification,
      actionDependencies: {
        locationLabel: "Paris",
        actionDate: "2026-09-01",
        territoryFingerprint: buildFormalitiesTerritoryFingerprint(previousFacts.territory),
      },
      now: "2026-09-26T00:00:00.000Z",
    });
    previousWorkflow.progress = previousWorkflow.progress.map((item) => item.formalityId === "paris-city-public-domain-aot"
      ? {
          ...item,
          userStatus: "sent" as const,
          statusChangedAt: "2026-09-26T00:01:00.000Z",
          proof: { kind: "user_declared" as const, reference: null, recordedAt: "2026-09-26T00:01:00.000Z" },
          validForQualification: true,
        }
      : item);
    const currentAction = {
      ...action(),
      preparation_data: {
        formalitiesContext: previousFacts,
        formalitiesWorkflow: previousWorkflow,
      },
    };
    loadActionMock.mockResolvedValueOnce(currentAction);

    const response = await PATCH(
      formalitiesRequest({
        method: "PATCH",
        body: JSON.stringify({
          facts: formalitiesFacts({
            publicSpace: "private_domain",
            manager: { kind: "private", label: null },
            hasInstallations: false,
            requiresPhysicalOccupation: false,
          }),
        }),
      }),
      { params: Promise.resolve({ actionId: "action-42" }) },
    );
    const body = await readFormalitiesResponse(response);
    const persisted = (update.mock.calls[0]?.[0] as Record<string, unknown>).preparation_data;
    const historical = body.workflow.progress.find(
      (item) => item.formalityId === "paris-city-public-domain-aot",
    );

    expect(response.status).toBe(200);
    expect(historical).toMatchObject({
      userStatus: "sent",
      validForQualification: false,
      invalidatedAt: expect.any(String),
    });
    expect(update).toHaveBeenCalledTimes(1);

    loadActionMock.mockResolvedValueOnce({
      ...currentAction,
      preparation_data: persisted as ActionRow["preparation_data"],
    });
    const rereadResponse = await GET(formalitiesRequest(), {
      params: Promise.resolve({ actionId: "action-42" }),
    });
    const reread = await readFormalitiesResponse(rereadResponse);
    const rereadHistorical = reread.workflow.progress.find(
      (item) => item.formalityId === "paris-city-public-domain-aot",
    );

    expect(rereadResponse.status).toBe(200);
    expect(rereadHistorical).toMatchObject({
      userStatus: "sent",
      validForQualification: false,
      invalidatedAt: expect.any(String),
    });
  });

  it("requires action management permission before changing formalities", async () => {
    identityMock.mockResolvedValueOnce(identity("other-user"));
    authMock.mockResolvedValueOnce({ ok: true, userId: "other-user" });
    loadOrganizersMock.mockResolvedValueOnce([]);
    const response = await PATCH(
      formalitiesRequest({
        method: "PATCH",
        body: JSON.stringify({ transition: { formalityId: "x", kind: "declare_sent" } }),
      }),
      { params: Promise.resolve({ actionId: "action-42" }) },
    );

    expect(response.status).toBe(403);
    expect(update).not.toHaveBeenCalled();
  });
});
