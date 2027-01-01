import { beforeEach, describe, expect, it, vi } from "vitest";
import { toContractCreatePayload } from "@/lib/actions/data-contract";
import {
  createInitialFormState,
} from "@/components/actions/action-declaration/payload";
import {
  buildPostActionRetentionLoopMock,
  buildQuickPreActionPayload,
  buildSubmitPayload,
  createActionMock,
  invalidateSnapshotsMock,
  mockAdminIdentity,
  postSubmitPayload,
  resolveActionOrganizersMock,
  resolveActionParticipantsMock,
  requireAuthenticatedAccessMock,
  trackActionCreatedMock,
  trackServerEventMock,
  resetSubmitRouteMocks,
  resolveOrganizationActionIdentityMock,
} from "./route.submit.test.harness";
import { SPONTANEOUS_PENDING_ORGANIZER_LABEL } from "@/lib/actions/organizer-type";

const completeParticipationInput = {
  childrenCount: 0,
  adultCount: 4,
  retiredCount: 0,
} as unknown as NonNullable<
  import("@/lib/actions/types").CreateActionPayload["volunteerParticipation"]
>;

describe("POST /api/actions — création standard et pré-action", () => {
  beforeEach(() => {
    resetSubmitRouteMocks();
    resolveOrganizationActionIdentityMock.mockReset();
  });

  it("creates an action from the dashboard form payload", async () => {
    const { POST } = await import("./route");

    const form = createInitialFormState("Test User");
    form.organizerType = "spontaneous";
    form.locationLabel = "Test lieu action";
    form.recordType = "action";
    form.wasteKg = "2.5";
    form.volunteersCount = "4";
    form.durationMinutes = "45";
    form.notes = "Formulaire bénévole de test";
    form.actionDate = "2026-04-22";

    const payload = toContractCreatePayload({
      actorName: "Test User",
      associationName: "Action spontanée",
      organizerType: "spontaneous",
      actionDate: form.actionDate,
      locationLabel: form.locationLabel,
      wasteKg: Number(form.wasteKg),
      cigaretteButts: 0,
      volunteersCount: Number(form.volunteersCount),
      durationMinutes: Number(form.durationMinutes),
      notes: form.notes,
      organizerName: "Organisateur en attente de compte",
      submissionMode: "quick",
    });

    const response = await POST(
      new Request("http://localhost/api/actions", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    );

    const body = (await response.json()) as {
      id?: string;
      error?: string;
      retentionLoop?: { badge: string | null; xpAwarded: number };
    };
    expect(response.status).toBe(201);
    expect(body.id).toBe("action-test-1");
    expect(body.retentionLoop).toMatchObject({ badge: null, xpAwarded: 0 });
    expect(createActionMock).toHaveBeenCalledTimes(1);
    expect(invalidateSnapshotsMock).toHaveBeenCalledWith(["api/actions", "api/actions/map"]);
    expect(createActionMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        status: "pending",
      }),
    );
    expect(resolveActionOrganizersMock).toHaveBeenCalledWith(
      expect.objectContaining({
        organizerAccounts: [],
      }),
    );
    expect(resolveActionParticipantsMock).toHaveBeenCalledWith(
      expect.objectContaining({
        participantAccounts: undefined,
        organizerIds: [],
      }),
    );
    expect(trackActionCreatedMock).toHaveBeenCalledWith(expect.anything(), {
      actionId: "action-test-1",
      userId: "user-test-1",
    });
    expect(buildPostActionRetentionLoopMock).toHaveBeenCalledWith({}, {
      userId: "user-test-1",
      actionId: "action-test-1",
    });
    expect(trackServerEventMock).not.toHaveBeenCalled();
  }, 15000);

  it("rejects a final report creation before the same-day event end", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-23T12:00:00.000Z"));
    try {
      const response = await postSubmitPayload(buildSubmitPayload({
        actionDate: "2026-11-23",
        actionTimezone: "Europe/Paris",
        eventStartTime: "10:00",
        eventEndTime: "18:00",
        submissionMode: "complete",
        actionPhase: "post_action_complete",
      }));

      expect(response.status).toBe(409);
      expect(await response.json()).toMatchObject({ code: "finalization_not_eligible" });
      expect(createActionMock).not.toHaveBeenCalled();
      expect(trackActionCreatedMock).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not persist a complete payload as a pre-action", async () => {
    const response = await postSubmitPayload(buildSubmitPayload({
      actionDate: "2026-10-01",
      actionPhase: "pre_action",
      submissionMode: "complete",
    }));

    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: "final_results_require_post_action_phase" });
    expect(createActionMock).not.toHaveBeenCalled();
  });

  it("accepts a null collection attribution version and persists its normalized null", async () => {
    const payload = buildSubmitPayload();
    const response = await postSubmitPayload({
      ...payload,
      metadata: {
        ...payload.metadata,
        collectionAttributionVersion: null,
      },
    });

    expect(response.status).toBe(201);
    expect(createActionMock).toHaveBeenCalledTimes(1);
    expect(createActionMock.mock.calls[0]?.[1]).toMatchObject({
      payload: { collectionAttributionVersion: null },
    });
  }, 15000);

  it("rejects an invalid collection attribution version before persistence", async () => {
    const payload = buildSubmitPayload();
    const response = await postSubmitPayload({
      ...payload,
      metadata: {
        ...payload.metadata,
        collectionAttributionVersion: "collectors-v2",
      },
    });

    expect(response.status).toBe(422);
    expect(createActionMock).not.toHaveBeenCalled();
    expect(resolveActionOrganizersMock).not.toHaveBeenCalled();
  }, 15000);

  it.each([
    {
      label: "sans compte ni option d'attente",
      overrides: { organizerAccounts: [] as string[], organizerName: undefined },
      status: 201,
    },
    {
      label: "avec organisateur en attente",
      overrides: { organizerAccounts: [] as string[], organizerName: SPONTANEOUS_PENDING_ORGANIZER_LABEL },
      status: 201,
    },
    {
      label: "avec compte identifié",
      overrides: { organizerAccounts: ["user-test-1"] as string[], organizerName: undefined },
      status: 201,
    },
    {
      label: "avec pseudo descriptif sans compte identifié pour la pré-action",
      overrides: { organizerAccounts: [] as string[], organizerName: "Collectif non rattaché" },
      status: 201,
    },
  ])("applique le contrat serveur aux payloads mobiles: $label", async ({ overrides, status }) => {
    const response = await postSubmitPayload(buildSubmitPayload(overrides));

    expect(response.status).toBe(status);
    if (status === 201) {
      expect(createActionMock).toHaveBeenCalledTimes(1);
    } else {
      expect(createActionMock).not.toHaveBeenCalled();
    }
  }, 15000);

  it("keeps spontaneous provenance without implicitly enrolling the creator", async () => {
    const draftResponse = await postSubmitPayload(buildSubmitPayload({
      organizerAccounts: [],
      organizerName: "Pseudo descriptif",
      submissionMode: "quick",
    }));
    expect(draftResponse.status).toBe(201);
    expect(createActionMock).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      organizers: [],
      manualParticipants: [],
      payload: expect.objectContaining({ organizerId: null, organizerAccounts: [], preparationData: expect.objectContaining({ organizerReferenceStatus: "declared_unreferenced" }) }),
    }));
    createActionMock.mockClear();

    const finalResponse = await postSubmitPayload(buildSubmitPayload({
      organizerAccounts: [],
      organizerName: "Pseudo descriptif",
      submissionMode: "complete",
    }));
    expect(finalResponse.status).toBe(201);
    expect(createActionMock).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      organizers: [],
      manualParticipants: [],
      payload: expect.objectContaining({ organizerId: null, organizerAccounts: [] }),
    }));
  }, 15000);

  it("derives spontaneous provenance from resolved accounts instead of client declarations", async () => {
    const noAccountResponse = await postSubmitPayload(buildSubmitPayload({
      organizerAccounts: [],
      organizerName: "Pseudo descriptif",
      preparationData: { organizerReferenceStatus: "referenced" },
      submissionMode: "quick",
    }));
    expect(noAccountResponse.status).toBe(201);
    expect(createActionMock).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({
      payload: expect.objectContaining({
        organizerId: null,
        preparationData: expect.objectContaining({ organizerReferenceStatus: "declared_unreferenced" }),
      }),
    }));

    const accountResponse = await postSubmitPayload(buildSubmitPayload({
      organizerAccounts: ["user-test-1"],
      preparationData: undefined,
      submissionMode: "quick",
    }));
    expect(accountResponse.status).toBe(201);
    expect(createActionMock).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({
      organizers: [expect.objectContaining({ userId: "user-test-1" })],
      payload: expect.objectContaining({
        preparationData: expect.objectContaining({ organizerReferenceStatus: "referenced" }),
      }),
    }));
  }, 15000);

  it("refuses creation without an authenticated identity before parsing or writing", async () => {
    requireAuthenticatedAccessMock.mockResolvedValueOnce({
      ok: false,
      status: 401,
      error: "Unauthorized",
    });

    const response = await postSubmitPayload(buildSubmitPayload());

    expect(response.status).toBe(401);
    expect(createActionMock).not.toHaveBeenCalled();
    expect(resolveActionOrganizersMock).not.toHaveBeenCalled();
  }, 15000);

  it("rejects a malformed retry key before any action effect", async () => {
    const invalidResponse = await (await import("./route")).POST(
      new Request("http://localhost/api/actions", {
        method: "POST",
        headers: { "Idempotency-Key": "short" },
        body: JSON.stringify(buildSubmitPayload()),
      }),
    );

    expect(invalidResponse.status).toBe(422);
    expect(createActionMock).not.toHaveBeenCalled();
    expect(resolveActionOrganizersMock).not.toHaveBeenCalled();
  }, 15000);

  it("forwards the authenticated retry key without using it as action content", async () => {
    const { POST } = await import("./route");
    const response = await POST(
      new Request("http://localhost/api/actions", {
        method: "POST",
        headers: { "Idempotency-Key": "action-create-retry-key-1" },
        body: JSON.stringify(buildSubmitPayload()),
      }),
    );

    expect(response.status, JSON.stringify(await response.clone().json())).toBe(201);
    expect(createActionMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        clientRequestId: "action-create-retry-key-1",
        payload: expect.not.objectContaining({ clientRequestId: "action-create-retry-key-1" }),
      }),
    );
  }, 15000);

  it("keeps an admin complete action in the normal moderation flow", async () => {
    mockAdminIdentity({ activeRole: "admin" });
    const { POST } = await import("./route");

    const payload = toContractCreatePayload({
      actorName: "Test User",
      associationName: "Action spontanée",
      organizerType: "spontaneous",
      actionDate: "2026-04-22",
      locationLabel: "Test lieu action",
      wasteKg: 2.5,
      cigaretteButts: 0,
      volunteersCount: 4,
      durationMinutes: 45,
      notes: "Formulaire bénévole de test",
      organizerAccounts: ["user-test-1"],
      submissionMode: "complete",
      volunteerParticipation: completeParticipationInput,
    });

    const response = await POST(
      new Request("http://localhost/api/actions", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    );

    expect(response.status).toBe(201);
    expect(createActionMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        status: "pending",
      }),
    );
  }, 15000);

  it("keeps a normal future pre-action pending while publishing it through the map boundary", async () => {
    const { POST } = await import("./route");

    const payload = toContractCreatePayload({
      actorName: "Test User",
      associationName: "Action spontanée",
      organizerType: "spontaneous",
      actionDate: "2999-01-01",
      actionPhase: "pre_action",
      locationLabel: "Parc futur",
      wasteKg: 0,
      cigaretteButts: 0,
      volunteersCount: 3,
      durationMinutes: 30,
      notes: "Préparation de l'action future",
      organizerName: "Organisateur en attente de compte",
      submissionMode: "quick",
    });

    const response = await POST(
      new Request("http://localhost/api/actions", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    );

    expect(response.status).toBe(201);
    expect(createActionMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        status: "pending",
        payload: expect.objectContaining({
          actionDate: "2999-01-01",
          actionPhase: "pre_action",
          wasteKg: null,
          cigaretteButts: null,
          wasteBreakdown: undefined,
        }),
      }),
    );
    expect(invalidateSnapshotsMock).toHaveBeenCalledWith(["api/actions", "api/actions/map"]);
  }, 15000);

  it("accepts quick pre-action submissions without waste and keeps them pending", async () => {
    const payload = buildQuickPreActionPayload();
    const response = await postSubmitPayload(payload);

    const body = (await response.json()) as { id?: string; error?: string };
    expect(response.status).toBe(201);
    expect(body.id).toBe("action-test-1");
    expect(createActionMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        status: "pending",
      }),
    );
  }, 15000);

  it("rejects internal access unless creation comes from an organization scope", async () => {
    const response = await postSubmitPayload(buildSubmitPayload({ accessMode: "internal" }));
    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({ details: expect.objectContaining({ accessMode: expect.any(Array) }) });
    expect(createActionMock).not.toHaveBeenCalled();
  }, 15000);

  it("accepts the internal-mode contract with an explicit organization link before authorization", async () => {
    const response = await postSubmitPayload({
      ...buildSubmitPayload({ accessMode: "internal" }),
      organizationLink: { organizationId: "org-alpha", siteId: null },
    });
    expect(response.status).toBe(422);
    const body = await response.json();
    expect(body).toMatchObject({ details: expect.any(Object) });
    expect((body as { details: Record<string, unknown> }).details).not.toHaveProperty("accessMode");
    expect(createActionMock).not.toHaveBeenCalled();
  }, 15000);

  it("derives the linked organizer identity from the verified organization", async () => {
    resolveOrganizationActionIdentityMock.mockResolvedValue({
      organizerId: "verified-organizer-ref",
      organizerName: "Entreprise Alpha",
    });
    const payload = buildQuickPreActionPayload();
    const response = await postSubmitPayload({
      ...payload,
      organizationLink: {
        organizationId: "00000000-0000-4000-8000-000000000401",
        siteId: "00000000-0000-4000-8000-000000000402",
      },
      metadata: {
        ...payload.metadata,
        accessMode: "internal",
        organizerType: "association",
        organizerId: "forged-client-ref",
        organizerName: "Entreprise falsifiée",
        associationName: "Entreprise falsifiée",
      },
    });

    expect(response.status, JSON.stringify(await response.clone().json())).toBe(201);
    expect(resolveOrganizationActionIdentityMock).toHaveBeenCalledWith(
      "user-test-1",
      "00000000-0000-4000-8000-000000000401",
      "00000000-0000-4000-8000-000000000402",
    );
    expect(createActionMock).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      payload: expect.objectContaining({
        organizerType: "company",
        organizerId: "verified-organizer-ref",
        organizerName: "Entreprise Alpha",
        associationName: "Entreprise Alpha",
      }),
    }));
  }, 15000);

  it("keeps an admin pre-action in the normal moderation flow", async () => {
    mockAdminIdentity({ activeRole: "admin" });

    const payload = buildQuickPreActionPayload();
    const response = await postSubmitPayload(payload);

    expect(response.status).toBe(201);
    expect(createActionMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        status: "pending",
      }),
    );
  }, 15000);

  it("keeps an admin-like draft action pending instead of submitting it for validation", async () => {
    mockAdminIdentity();
    const { POST } = await import("./route");

    const payload = toContractCreatePayload({
      actorName: "Test User",
      associationName: "Action spontanée",
      organizerType: "spontaneous",
      actionDate: "2026-04-22",
      actionPhase: "post_action_draft",
      locationLabel: "Test lieu action",
      wasteKg: 2.5,
      cigaretteButts: 0,
      volunteersCount: 4,
      durationMinutes: 45,
      notes: "Brouillon admin de test",
      organizerAccounts: ["user-test-1"],
      submissionMode: "complete",
      recordType: "action",
      volunteerParticipation: completeParticipationInput,
    });

    const response = await POST(
      new Request("http://localhost/api/actions", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    );

    expect(response.status).toBe(201);
    expect(createActionMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        status: "pending",
        payload: expect.objectContaining({
          actionPhase: "post_action_draft",
        }),
      }),
    );
  }, 15000);

  it.each([
    ["malformed JSON", "{", 400],
    ["empty body", "", 400],
    ["null JSON", "null", 422],
    ["array JSON", "[]", 422],
  ] as const)("rejects %s before creating an action", async (_label, body, status) => {
    const { POST } = await import("./route");
    const response = await POST(new Request("http://localhost/api/actions", {
      method: "POST",
      body,
    }));

    expect(response.status).toBe(status);
    expect(createActionMock).not.toHaveBeenCalled();
    expect(resolveActionOrganizersMock).not.toHaveBeenCalled();
  }, 15000);

  it.each([
    ["invalid date", { dates: { observedAt: "not-a-date" } }],
    ["negative waste", { metadata: { wasteKg: -1 } }],
    ["negative volunteer count", { metadata: { volunteersCount: -1 } }],
    ["negative duration", { metadata: { durationMinutes: -1 } }],
    ["empty location", { location: { label: " " } }],
  ] as const)("rejects %s without persistence", async (_label, override) => {
    const base = buildSubmitPayload();
    const payload = { ...base };
    if ("metadata" in override) payload.metadata = { ...base.metadata, ...override.metadata };
    if ("dates" in override) payload.dates = { ...base.dates, ...override.dates };
    if ("location" in override) payload.location = { ...base.location, ...override.location };
    const response = await postSubmitPayload(payload);

    expect(response.status).toBe(422);
    expect(createActionMock).not.toHaveBeenCalled();
    expect(resolveActionOrganizersMock).not.toHaveBeenCalled();
  }, 15000);

  it("rejects client-supplied creator ids before persistence", async () => {
    const response = await postSubmitPayload({
      ...buildSubmitPayload(),
      createdByClerkId: "attacker-1",
      userId: "attacker-1",
    });

    expect(response.status).toBe(422);
    expect(createActionMock).not.toHaveBeenCalled();
  }, 15000);
});
