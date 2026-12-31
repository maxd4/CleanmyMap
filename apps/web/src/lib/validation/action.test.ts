import { describe, expect, it } from "vitest";
import { polylineDistanceKm } from "@/lib/geo/geodesic-distance";
import { createActionSchema, updateActionSchema } from "./action";
import { basePayload } from "./tests/action-base-payload";

describe("createActionSchema core declarations", () => {

  it("rejects server-owned fields at the create boundary and in nested user metadata", () => {
    expect(createActionSchema.safeParse({
      ...basePayload,
      role: "admin",
      creation_origin: "native_cleanmymap",
      status: "approved",
    }).success).toBe(false);
    expect(createActionSchema.safeParse({
      ...basePayload,
      userMetadata: { userId: "user-1", role: "admin" },
    }).success).toBe(false);
  });

  it("rejects server-owned fields at the update boundary", () => {
    for (const payload of [
      { status: "approved" },
      { creation_origin: "native_cleanmymap" },
      { public_action_contributions_consent: true },
      { preparationData: { role: "admin" } },
      { userMetadata: { userId: "user-1", ownerId: "user-2" } },
    ]) {
      expect(updateActionSchema.safeParse(payload).success).toBe(false);
    }
  });

  it("accepts each canonical organizer type and rejects an unknown value", () => {
    for (const organizerType of [
      "spontaneous",
      "company",
      "association",
      "student_association",
      "collective",
      "other",
    ]) {
      expect(
        createActionSchema.safeParse({ ...basePayload, organizerType }).success,
      ).toBe(true);
    }

    expect(
      createActionSchema.safeParse({ ...basePayload, organizerType: "association_name" }).success,
    ).toBe(false);
  });

  it("rejects an organizer name that cannot be normalized", () => {
    const result = createActionSchema.safeParse({
      ...basePayload,
      organizerType: "association",
      organizerName: "•••",
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.flatten().fieldErrors.organizerName).toContain(
        "Le nom de l'organisateur doit contenir des caractères lisibles.",
      );
    }
  });

  it("keeps the cigarette butt condition sent by the volunteer form", () => {
    const parsed = createActionSchema.parse({
      ...basePayload,
      organizerType: "spontaneous",
      wasteBreakdown: {
        megotsKg: 0.4,
        megotsCondition: "humide",
      },
    });

    expect(parsed.wasteBreakdown?.megotsCondition).toBe("humide");
  });

  it("accepts manual participant accounts on the action payload", () => {
    const parsed = createActionSchema.parse({
      ...basePayload,
      organizerType: "spontaneous",
      participantAccounts: ["user-1", "user-2", "user-1"],
    });

    expect(parsed.participantAccounts).toEqual(["user-1", "user-2", "user-1"]);
  });

  it("retains only a well-formed organization link as server-validated create context", () => {
    const link = {
      organizationId: "00000000-0000-4000-8000-000000000001",
      siteId: "00000000-0000-4000-8000-000000000002",
    };
    expect(createActionSchema.parse({ ...basePayload, organizationLink: link }).organizationLink).toEqual(link);
    expect(createActionSchema.safeParse({ ...basePayload, organizationLink: { ...link, siteId: "site-forged" } }).success).toBe(false);
  });

  it("runs contract-payload temporal, route, GPX, forecast and characterization refinements", () => {
    const parsed = createActionSchema.parse({
      type: "action",
      source: "manual",
      location: { label: basePayload.locationLabel, latitude: 48.85, longitude: 2.35 },
      dates: { observedAt: basePayload.actionDate, actionTimezone: "Europe/Paris", eventStartTime: null, eventEndTime: null },
      metadata: {
        ...basePayload,
        organizerType: "spontaneous",
        preparationData: {
          interventionMode: { version: "intervention-mode-v1", mode: "fixed_area" },
        },
        wasteBreakdown: undefined,
        plannerSnapshotProof: null,
      },
    });

    expect(parsed.recordType).toBe("action");
    expect(parsed.actionDate).toBe(basePayload.actionDate);
    expect(parsed.locationLabel).toBe(basePayload.locationLabel);
    expect(parsed.preparationData?.interventionMode).toEqual({ version: "intervention-mode-v1", mode: "fixed_area" });
  });

  it("rejects the removed creator role on new action writes", () => {
    expect(
      createActionSchema.safeParse({
        ...basePayload,
        preparationData: { creatorRole: "organisateur" },
      }).success,
    ).toBe(false);
    expect(
      updateActionSchema.safeParse({
        preparationData: { creatorRole: "organisateur" },
      }).success,
    ).toBe(false);
  });

  it("accepts unknown terrain measurements without manufacturing zeroes", () => {
    const parsed = createActionSchema.parse({
      ...basePayload,
      wasteKg: null,
      cigaretteButts: null,
      organizerType: "spontaneous",
    });

    expect(parsed.wasteKg).toBeNull();
    expect(parsed.cigaretteButts).toBeNull();
  });

  it("normalizes omitted measurements to null for pre-action compatibility", () => {
    const parsed = createActionSchema.parse({
      ...basePayload,
      wasteKg: undefined,
      cigaretteButts: undefined,
      cigaretteButtsCount: undefined,
    });

    expect(parsed.wasteKg).toBeNull();
    expect(parsed.cigaretteButts).toBeNull();
  });

  it("accepts an explicitly measured zero cigarette count", () => {
    const parsed = createActionSchema.parse({
      ...basePayload,
      cigaretteButts: 0,
      cigaretteButtsCount: 0,
    });

    expect(parsed.cigaretteButts).toBe(0);
    expect(parsed.cigaretteButtsCount).toBe(0);
  });

  it("rejects visual or AI cigarette-butt estimates in create and patch payloads", () => {
    const visionEstimate = {
      modelVersion: "waste-vision-v1",
      source: "vision" as const,
      provisional: true,
      bagsCount: { value: 1, confidence: 0.8 },
      fillLevel: { value: 30, confidence: 0.8 },
      density: { value: "sec" as const, confidence: 0.8 },
      wasteKg: { value: 2, confidence: 0.7 },
      cigaretteButts: { value: 12, confidence: 0.7 },
    };
    const wasteOnlyEstimate = {
      modelVersion: visionEstimate.modelVersion,
      source: visionEstimate.source,
      provisional: visionEstimate.provisional,
      bagsCount: visionEstimate.bagsCount,
      fillLevel: visionEstimate.fillLevel,
      density: visionEstimate.density,
      wasteKg: visionEstimate.wasteKg,
    };

    expect(createActionSchema.safeParse({ ...basePayload, visionEstimate }).success).toBe(false);
    expect(createActionSchema.safeParse({
      ...basePayload,
      visionEstimate: { ...wasteOnlyEstimate, bagsCount: { ...visionEstimate.bagsCount, cigaretteButtsCount: 12 } },
    }).success).toBe(false);
    expect(updateActionSchema.safeParse({ visionEstimate }).success).toBe(false);
    expect(createActionSchema.safeParse({
      ...basePayload,
      wasteKg: 0,
      wasteMeasurementMethod: "estimation_visuelle",
    }).success).toBe(true);
    expect(createActionSchema.safeParse({
      ...basePayload,
      notes: '[cmm-meta]{"visionEstimate":{"cigaretteButtsCount":12}}',
    }).success).toBe(false);
  });

  it("normalizes legacy route topology from the arrival and rejects missing point-to-point arrivals", () => {
    const legacyPointToPoint = createActionSchema.parse({
      ...basePayload,
      arrivalLocationLabel: "Place de la République",
    });
    expect(legacyPointToPoint.routeTopology).toBe("point_to_point");
    expect(legacyPointToPoint.preparationData?.routeTopology).toBe("point_to_point");

    const legacyLoop = createActionSchema.parse(basePayload);
    expect(legacyLoop.routeTopology).toBe("loop");

    const invalid = createActionSchema.safeParse({
      ...basePayload,
      routeTopology: "point_to_point",
    });
    expect(invalid.success).toBe(false);
    if (!invalid.success) {
      expect(invalid.error.issues.some((issue) => issue.path.includes("arrivalLocationLabel"))).toBe(true);
    }
  });

  it("keeps clean-place complements without route-arrival validation", () => {
    const parsed = createActionSchema.parse({
      ...basePayload,
      recordType: "clean_place",
      routeTopology: "point_to_point",
      arrivalLocationLabel: "Complément du lieu",
    });

    expect(parsed.routeTopology).toBe("loop");
    expect(parsed.preparationData?.routeTopology).toBe("loop");
    expect(parsed.preparationData?.zoneCiblePrevue).toBe("Complément du lieu");
    expect(parsed.arrivalLocationLabel).toBe("Complément du lieu");
  });

  it("validates GPX provenance, topology and observed distance against the drawing", () => {
    const loopCoordinates: [number, number][] = [
      [48.85, 2.35],
      [48.86, 2.36],
      [48.85, 2.35],
    ];
    const observedDistanceKm = Number(polylineDistanceKm(loopCoordinates).toFixed(3));
    const valid = createActionSchema.safeParse({
      ...basePayload,
      organizerType: "spontaneous",
      routeTopology: "loop",
      manualDrawing: {
        kind: "polyline",
        coordinates: [
          ...loopCoordinates,
        ],
      },
      geometrySource: "gpx_import",
      preparationData: {
        routeTopology: "loop",
        gpxImport: {
          source: "gpx_import",
          observedDistanceKm,
          pointCount: 3,
          inferredTopology: "loop",
          fileName: "terrain.gpx",
        },
      },
    });
    expect(valid.success).toBe(true);

    const wrongTopology = createActionSchema.safeParse({
      ...basePayload,
      organizerType: "spontaneous",
      routeTopology: "point_to_point",
      arrivalLocationLabel: "Arrivée, Paris",
      manualDrawing: {
        kind: "polyline",
        coordinates: [[48.85, 2.35], [48.86, 2.36], [48.85, 2.35]],
      },
      geometrySource: "gpx_import",
      preparationData: {
        gpxImport: {
          source: "gpx_import",
          observedDistanceKm,
          pointCount: 3,
          inferredTopology: "loop",
        },
      },
    });
    expect(wrongTopology.success).toBe(false);

    const forgedDistance = createActionSchema.safeParse({
      ...basePayload,
      organizerType: "spontaneous",
      routeTopology: "loop",
      manualDrawing: {
        kind: "polyline",
        coordinates: [[48.85, 2.35], [48.86, 2.36], [48.85, 2.35]],
      },
      geometrySource: "gpx_import",
      preparationData: {
        gpxImport: {
          source: "gpx_import",
          observedDistanceKm: observedDistanceKm + 0.5,
          pointCount: 3,
          inferredTopology: "loop",
        },
      },
    });
    expect(forgedDistance.success).toBe(false);
  });

  it("does not allow clients to forge the server-promoted GPS tracking source", () => {
    const result = createActionSchema.safeParse({
      ...basePayload,
      geometrySource: "gps_tracking",
      manualDrawing: {
        kind: "polyline",
        coordinates: [[48.85, 2.35], [48.86, 2.36]],
      },
    });

    expect(result.success).toBe(false);
    expect(
      updateActionSchema.safeParse({
        geometrySource: "gps_tracking",
        manualDrawing: {
          kind: "polyline",
          coordinates: [[48.85, 2.35], [48.86, 2.36]],
        },
      }).success,
    ).toBe(true);
  });
});

describe("createActionSchema counts and participation", () => {
  it("uses the canonical five-million bound for every ordinary count alias", () => {
    for (const field of ["cigaretteButts", "cigaretteButtsCount"] as const) {
      expect(
        createActionSchema.safeParse({
          ...basePayload,
          [field]: 5_000_000,
          cigaretteButtsCondition: "propre",
        }).success,
      ).toBe(true);
      expect(
        createActionSchema.safeParse({ ...basePayload, [field]: 5_000_000 }).success,
      ).toBe(true);
      expect(
        createActionSchema.safeParse({ ...basePayload, [field]: 5_000_001 }).success,
      ).toBe(false);
    }

    expect(
      createActionSchema.safeParse({
        ...basePayload,
        cigaretteButtsMeasurements: {
          cigaretteButtsCount: 5_000_000,
          cigaretteButtsCondition: "propre",
        },
      }).success,
    ).toBe(true);
    expect(
      createActionSchema.safeParse({
        ...basePayload,
        cigaretteButtsMeasurements: { cigaretteButtsCount: 5_000_000 },
      }).success,
    ).toBe(true);
    expect(
      createActionSchema.safeParse({
        ...basePayload,
        cigaretteButtsMeasurements: {
          cigaretteButtsCount: 5_000_000,
          cigaretteButtsInputSource: "count",
        },
      }).success,
    ).toBe(true);
    expect(
      createActionSchema.safeParse({
        ...basePayload,
        cigaretteButtsMeasurements: {
          cigaretteButtsMassKg: 1.5,
          cigaretteButtsInputSource: "mass_kg",
        },
      }).success,
    ).toBe(false);
    expect(
      createActionSchema.safeParse({
        ...basePayload,
        cigaretteButtsMeasurements: { cigaretteButtsCount: 5_000_001 },
      }).success,
    ).toBe(false);
    expect(
      createActionSchema.safeParse({
        ...basePayload,
        cigaretteButts: null,
        cigaretteButtsMassKg: 1.5,
      }).success,
    ).toBe(false);
  });

  it("accepts only volunteer source categories and recalculates derived values", () => {
    const parsed = createActionSchema.parse({
      ...basePayload,
      volunteerParticipation: {
        childrenCount: 2,
        adultCount: 4,
        retiredCount: 2,
      },
    });

    expect(parsed.volunteerParticipation).toMatchObject({
      childrenCount: 2,
      adultCount: 4,
      retiredCount: 2,
      participantsCount: 8,
      effectiveVolunteerUnits: 6,
    });
    expect(
      createActionSchema.safeParse({
        ...basePayload,
        volunteerParticipation: {
          childrenCount: 2,
          adultCount: 4,
          retiredCount: 2,
          participantsCount: 999,
        },
      }).success,
    ).toBe(false);
    expect(
      createActionSchema.safeParse({
        ...basePayload,
        preparationData: {
          volunteerParticipation: {
            childrenCount: 2,
            adultCount: 4,
            retiredCount: 2,
            effectiveVolunteerUnits: 999,
          },
        },
      }).success,
    ).toBe(false);
  });

  it("keeps incomplete volunteer categories unknown and enforces the total bound", () => {
    const partial = createActionSchema.parse({
      ...basePayload,
      volunteerParticipation: { adultCount: 5 },
    });
    expect(partial.volunteerParticipation).toMatchObject({
      childrenCount: null,
      adultCount: 5,
      retiredCount: null,
      participantsCount: null,
      effectiveVolunteerUnits: null,
    });

    expect(
      createActionSchema.safeParse({
        ...basePayload,
        volunteerParticipation: {
          childrenCount: 200,
          adultCount: 200,
          retiredCount: 100,
        },
      }).success,
    ).toBe(true);
    expect(
      createActionSchema.safeParse({
        ...basePayload,
        volunteerParticipation: {
          childrenCount: 200,
          adultCount: 200,
          retiredCount: 101,
        },
      }).success,
    ).toBe(false);
  });

  it("validates the optional collector count against the physically present total", () => {
    expect(createActionSchema.safeParse({ ...basePayload, collectorsCount: null }).success).toBe(true);
    expect(createActionSchema.safeParse({ ...basePayload, collectorsCount: 2 }).success).toBe(true);
    expect(createActionSchema.safeParse({ ...basePayload, collectorsCount: 3 }).success).toBe(false);
    expect(updateActionSchema.safeParse({ collectorsCount: 0 }).success).toBe(true);
    expect(updateActionSchema.safeParse({ collectorsCount: -1 }).success).toBe(false);
    expect(updateActionSchema.safeParse({ collectorsCount: 501 }).success).toBe(false);
  });

  it("requires a bounded positive total for a final declaration", () => {
    expect(createActionSchema.safeParse({ ...basePayload, volunteersCount: 0 }).success).toBe(false);
    expect(createActionSchema.safeParse({ ...basePayload, volunteersCount: 501 }).success).toBe(false);
    expect(createActionSchema.safeParse({ ...basePayload, volunteersCount: 1 }).success).toBe(true);
    expect(createActionSchema.safeParse({ ...basePayload, volunteersCount: 500 }).success).toBe(true);
  });

  it("requires a participant-derived collector default to equal the total", () => {
    expect(createActionSchema.safeParse({
      ...basePayload,
      collectorsCount: basePayload.volunteersCount,
      collectorsCountProvenance: "participant_total_default",
    }).success).toBe(true);
    expect(createActionSchema.safeParse({
      ...basePayload,
      collectorsCount: 1,
      collectorsCountProvenance: "participant_total_default",
    }).success).toBe(false);
    expect(createActionSchema.safeParse({
      ...basePayload,
      collectorsCount: 1,
      collectorsCountProvenance: "user_confirmed",
    }).success).toBe(true);
    expect(createActionSchema.safeParse({
      ...basePayload,
      collectorsCount: basePayload.volunteersCount,
      collectorsCountProvenance: "historical_default_accepted",
    }).success).toBe(true);
    expect(createActionSchema.safeParse({
      ...basePayload,
      collectorsCount: 1,
      collectorsCountProvenance: "historical_default_accepted",
    }).success).toBe(false);
    expect(updateActionSchema.safeParse({
      volunteersCount: 2,
      collectorsCount: 1,
      collectorsCountProvenance: "participant_total_default",
    }).success).toBe(false);
    expect(createActionSchema.safeParse({
      ...basePayload,
      collectorsCount: null,
      collectorsCountProvenance: "user_unknown",
    }).success).toBe(true);
    expect(createActionSchema.safeParse({
      ...basePayload,
      collectorsCount: 0,
      collectorsCountProvenance: "user_unknown",
    }).success).toBe(false);
    expect(updateActionSchema.safeParse({
      volunteersCount: 12,
      collectorsCount: 8,
      collectorsCountProvenance: "historical_default_accepted",
    }).success).toBe(true);
  });

  it("requires a coherent volunteer forecast split for quick pre-actions", () => {
    const incoherent = createActionSchema.safeParse({
      ...basePayload,
      actionPhase: "pre_action",
      submissionMode: "quick",
      preparationData: {
        volunteersExpected: 12,
        volunteerParticipation: {
          childrenCount: 2,
          adultCount: 4,
          retiredCount: 2,
        },
      },
    });
    expect(incoherent.success).toBe(false);

    const explicitWithoutSplit = createActionSchema.safeParse({
      ...basePayload,
      actionPhase: "pre_action",
      submissionMode: "quick",
      preparationData: {
        volunteersExpected: 12,
        volunteerParticipation: {
          childrenCount: null,
          adultCount: null,
          retiredCount: null,
        },
      },
    });
    expect(explicitWithoutSplit.success).toBe(true);

    const emptyForecast = createActionSchema.safeParse({
      ...basePayload,
      actionPhase: "pre_action",
      submissionMode: "quick",
      preparationData: {
        volunteerParticipation: {
          childrenCount: null,
          adultCount: null,
          retiredCount: null,
        },
      },
    });
    expect(emptyForecast.success).toBe(true);
  });

  it("rejects off-grid ordinary masses without rounding, including update input", () => {
    for (const value of [0, 0.1, 9.9, 10.1]) {
      expect(createActionSchema.safeParse({ ...basePayload, wasteKg: value }).success).toBe(true);
      expect(updateActionSchema.safeParse({ wasteKg: value }).success).toBe(true);
    }
    for (const value of [10.05, 10.037]) {
      expect(createActionSchema.safeParse({ ...basePayload, wasteKg: value }).success).toBe(false);
      expect(updateActionSchema.safeParse({ wasteKg: value }).success).toBe(false);
      expect(
        createActionSchema.safeParse({
          ...basePayload,
          wasteBreakdown: {
            recyclablesKg: value,
            glassKg: 0,
            householdWasteKg: 0,
            otherWasteKg: 0,
          },
        }).success,
      ).toBe(false);
    }

    expect(
      createActionSchema.safeParse({ ...basePayload, cigaretteButtsMassKg: 1.23 }).success,
    ).toBe(true);

    expect(createActionSchema.safeParse({ ...basePayload, wasteKg: 100_000 }).success).toBe(true);
    expect(updateActionSchema.safeParse({ wasteKg: 100_000 }).success).toBe(true);
    expect(createActionSchema.safeParse({ ...basePayload, wasteKg: 100_000.1 }).success).toBe(false);
    expect(updateActionSchema.safeParse({ wasteKg: 100_000.1 }).success).toBe(false);
  });

  it("accepts canonical raw measurements and strips client provenance fields", () => {
    const parsed = createActionSchema.parse({
      ...basePayload,
      wasteKg: null,
      cigaretteButts: null,
      cigaretteButtsMeasurements: {
        cigaretteButtsCount: 3_000,
        cigaretteButtsMassKg: null,
        cigaretteButtsVolumeLiters: null,
        cigaretteButtsCondition: "propre",
        cigaretteButtsCountProvenance: "weight_converted",
        cigaretteButtsMassProvenance: "estimated",
        cigaretteButtsConversionFormulaVersion: "client-forged",
      },
    });

    expect(parsed.cigaretteButtsMeasurements).toEqual({
      cigaretteButtsCount: 3_000,
      cigaretteButtsMassKg: null,
      cigaretteButtsVolumeLiters: null,
      cigaretteButtsCondition: "propre",
    });
  });

  it("accepts a partial event window and rejects an incoherent same-day window", () => {
    expect(
      createActionSchema.safeParse({
        ...basePayload,
        eventStartTime: "09:00",
      }).success,
    ).toBe(true);
    expect(
      createActionSchema.safeParse({
        ...basePayload,
        eventStartTime: "11:00",
        eventEndTime: "10:00",
      }).success,
    ).toBe(false);
    expect(
      createActionSchema.safeParse({
        ...basePayload,
        eventStartTime: "09:00",
        eventEndTime: "10:30",
        durationMinutes: 120,
      }).success,
    ).toBe(false);
  });

  it("allows an authorized update to clear or correct the event window", () => {
    expect(updateActionSchema.safeParse({ eventStartTime: null }).success).toBe(true);
    expect(
      updateActionSchema.safeParse({
        eventStartTime: "09:30",
        eventEndTime: "11:00",
      }).success,
    ).toBe(true);
    expect(
      updateActionSchema.safeParse({
        eventStartTime: "11:00",
        eventEndTime: "09:30",
      }).success,
    ).toBe(false);
  });
});

describe("pre-action temporal contract", () => {
  const basePayload = {
    actorName: "Bénévole test",
    associationName: "Action spontanée",
    actionDate: "2026-04-22",
    locationLabel: "Canal Saint-Martin",
    wasteKg: 1.5,
    cigaretteButts: 0,
    volunteersCount: 2,
    durationMinutes: 45,
  };

  it("validates rendez-vous and departure against the global window", () => {
    const invalid = createActionSchema.safeParse({
      actorName: "Bénévole test",
      associationName: "Action spontanée",
      actionDate: "2026-04-22",
      locationLabel: "Canal Saint-Martin",
      wasteKg: 1.5,
      cigaretteButts: 0,
      volunteersCount: 2,
      durationMinutes: 45,
      actionPhase: "pre_action",
      submissionMode: "quick",
      eventStartTime: "09:00",
      eventEndTime: "10:00",
      preparationData: {
        meetingTime: "08:45",
        departureTime: "08:30",
        durationMinutesDeclared: true,
      },
    });

    expect(invalid.success).toBe(false);
    if (!invalid.success) {
      expect(invalid.error.issues.map((issue) => issue.path.join("."))).toEqual(expect.arrayContaining([
        "preparationData.meetingTime",
        "preparationData.departureTime",
      ]));
    }
  });

  it("rejects a future date only for the completed declaration contract", () => {
    expect(
      createActionSchema.safeParse({
        ...basePayload,
        actionDate: "2999-01-01",
        actionPhase: "post_action_complete",
        submissionMode: "complete",
      }).success,
    ).toBe(false);
    expect(
      createActionSchema.safeParse({
        ...basePayload,
        actionDate: "2999-01-01",
        actionPhase: "pre_action",
        submissionMode: "quick",
      }).success,
    ).toBe(true);
  });

  it("rejects a future date on an explicit completed PATCH", () => {
    expect(
      updateActionSchema.safeParse({
        actionDate: "2999-01-01",
        actionPhase: "post_action_complete",
      }).success,
    ).toBe(false);
    expect(
      updateActionSchema.safeParse({
        actionDate: "2999-01-01",
        actionPhase: "pre_action",
      }).success,
    ).toBe(true);
  });
});
