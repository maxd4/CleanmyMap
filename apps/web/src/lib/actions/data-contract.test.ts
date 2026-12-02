import { expect, it } from "vitest";
import {
  buildActionDataContract,
  mapItemDrawing,
  mapItemObservedPollutionScore,
  mapItemShouldRenderPoint,
  mapItemVolunteersCount,
  normalizeCreatePayload,
  toActionMapItem,
  toContractCreatePayload,
} from "./data-contract";
import type { ActionPhotoAsset, ActionVisionEstimate, CreateActionPayload } from "./types";
import { getActionOperationalContext } from "./operational-context";

function expectFallbackPoint(mapItem: ReturnType<typeof toActionMapItem>, coordinates: number[][]) {
  expect(mapItem.contract?.geometry.kind).toBe("point");
  expect(mapItem.contract?.geometry.coordinates).toEqual(coordinates);
  expect(mapItemShouldRenderPoint(mapItem)).toBe(true);
  expect(mapItem.contract?.geometry.geometrySource).toBe("fallback_point");
  expect(mapItem.contract?.geometry.origin).toBe("fallback_point");
}

it("maps polygon geometry to map payload without breaking point fields", () => {
  const contract = buildActionDataContract({
    id: "action-1",
    type: "action",
    status: "approved",
    source: "actions",
    observedAt: "2026-04-08",
    createdAt: "2026-04-08T10:00:00.000Z",
    locationLabel: "Paris 10e",
    latitude: 48.87,
    longitude: 2.36,
    wasteKg: 12.5,
    cigaretteButts: 120,
    volunteersCount: 4,
    durationMinutes: 55,
    actorName: "Max",
    associationName: "Action spontanee",
    organizerType: "association",
    notes: "zone dense",
    notesPlain: "zone dense",
    manualDrawing: {
      kind: "polygon",
      coordinates: [
        [48.87, 2.36],
        [48.871, 2.361],
        [48.872, 2.362],
      ],
    },
    manualDrawingGeoJson:
      '{"type":"Polygon","coordinates":[[[2.36,48.87],[2.361,48.871],[2.362,48.872]]]}',
  });

  const mapItem = toActionMapItem(
    contract,
    undefined,
    {
      global: {
        wastePerVolunteer: 5,
        buttsPerVolunteer: 500,
        wasteSourceCount: 1,
        buttsSourceCount: 1,
      },
    },
  );
  expect(mapItem.latitude).toBe(48.87);
  expect(mapItem.longitude).toBe(2.36);
  expect(mapItem.contract?.metadata.associationName).toBe("Action spontanee");
  expect(mapItem.contract?.metadata.organizerType).toBe("association");
  expect(mapItem.organizer_type).toBe("association");
  expect(mapItem.manual_drawing?.kind).toBe("polygon");
  expect(mapItem.manual_drawing?.coordinates.length).toBe(3);
  expect(mapItem.manual_drawing_geojson).toContain('"Polygon"');
  expect(mapItem.contract?.geometry.kind).toBe("polygon");
  expect(mapItem.contract?.geometry.confidence).toBe(1);
  expect(mapItem.contract?.geometry.geometrySource).toBe("manual");
  expect(mapItem.contract?.geometry.origin).toBe("manual");
  expect(mapItem.waste_pollution_score).toBe(63);
  expect(mapItem.cigarette_butts_pollution_score).toBe(6);
  expect(mapItem.volunteers_count).toBe(4);
  expect(mapItem.duration_minutes).toBe(55);
  expect(mapItemVolunteersCount(mapItem)).toBe(4);
});

it("keeps geometry optional when normalizing create payload", () => {
  const normalized = normalizeCreatePayload({
    type: "action",
    source: "web_form",
    location: { label: "Paris 11e" },
    dates: { observedAt: "2026-04-08" },
    metadata: {
      associationName: "Entreprise",
      organizerType: "company",
      wasteKg: 2.2,
      volunteersCount: 1,
    },
  });

  expect(normalized.locationLabel).toBe("Paris 11e");
  expect(normalized.associationName).toBe("Entreprise");
  expect(normalized.organizerType).toBe("company");
  expect(normalized.manualDrawing).toBeUndefined();
});

it("keeps missing measurements nullable across the unified contract", () => {
  const normalized = normalizeCreatePayload({
    type: "action",
    source: "web_form",
    location: { label: "Paris 12e" },
    dates: { observedAt: "2026-04-08" },
    metadata: { associationName: "Action spontanee" },
  });

  expect(normalized.wasteKg).toBeNull();
  expect(normalized.cigaretteButts).toBeNull();

  const contract = buildActionDataContract({
    id: "action-unknown-measures",
    type: "action",
    status: "pending",
    source: "actions",
    observedAt: "2026-04-08",
    locationLabel: "Paris 12e",
    latitude: null,
    longitude: null,
  });

  const mapItem = toActionMapItem(contract);
  expect(mapItem.waste_kg).toBeNull();
  expect(mapItem.cigarette_butts).toBeNull();
});

it("reads only finite observed contract scores without changing zero or missing values", () => {
  const measured = toActionMapItem(
    buildActionDataContract({
      id: "observed-score-zero",
      type: "spot",
      status: "approved",
      source: "trash_spotter_spots",
      observedAt: "2026-04-08",
      locationLabel: "Quai mesuré",
      latitude: 48.87,
      longitude: 2.36,
      observedPollutionScore: 0,
    }),
  );
  const missing = toActionMapItem(
    buildActionDataContract({
      id: "observed-score-missing",
      type: "spot",
      status: "approved",
      source: "trash_spotter_spots",
      observedAt: "2026-04-08",
      locationLabel: "Quai non mesuré",
      latitude: 48.87,
      longitude: 2.36,
    }),
  );
  const nonFinite = {
    ...measured,
    contract: measured.contract
      ? {
          ...measured.contract,
          metadata: {
            ...measured.contract.metadata,
            observedPollutionScore: Number.NaN,
          },
        }
      : undefined,
  };

  expect(mapItemObservedPollutionScore(measured)).toBe(0);
  expect(mapItemObservedPollutionScore(missing)).toBeNull();
  expect(mapItemObservedPollutionScore(nonFinite)).toBeNull();
});

it("keeps department attribution nullable and treats codes as strings", () => {
  const empty = buildActionDataContract({
    id: "action-no-department",
    type: "action",
    status: "approved",
    source: "actions",
    observedAt: "2026-04-08",
    locationLabel: "Lieu sans département",
    latitude: null,
    longitude: null,
  });

  expect(empty.location.departmentCode).toBeNull();
  expect(empty.location.departmentName).toBeNull();

  const values = [
    ["2A", "Corse-du-Sud"],
    ["2B", "Haute-Corse"],
    ["75", "Paris"],
    ["971", "Guadeloupe"],
  ] as const;

  for (const [departmentCode, departmentName] of values) {
    const contract = buildActionDataContract({
      id: `action-${departmentCode}`,
      type: "action",
      status: "approved",
      source: "actions",
      observedAt: "2026-04-08",
      locationLabel: "Lieu explicite",
      latitude: null,
      longitude: null,
      departmentCode,
      departmentName,
    });

    expect(contract.location.departmentCode).toBe(departmentCode);
    expect(contract.location.departmentName).toBe(departmentName);
  }
});

it("prefers normalized contract geometry over missing legacy manual drawing", () => {
  const contract = buildActionDataContract({
    id: "action-geometry-only",
    type: "action",
    status: "approved",
    source: "google_sheet_sync",
    observedAt: "2026-04-08",
    locationLabel: "Paris 19e",
    latitude: 48.88,
    longitude: 2.38,
    manualDrawing: {
      kind: "polyline",
      coordinates: [
        [48.88, 2.38],
        [48.881, 2.381],
      ],
    },
  });

  const mapItem = {
    ...toActionMapItem(contract),
    manual_drawing: null,
  };

  expect(mapItemDrawing(mapItem)?.kind).toBe("polyline");
  expect(mapItemDrawing(mapItem)?.coordinates).toEqual([
    [48.88, 2.38],
    [48.881, 2.381],
  ]);
  expect(mapItemShouldRenderPoint(mapItem)).toBe(false);
  expect(mapItem.contract?.geometry.origin).toBe("manual");
});

it("marks reference geometry as real", () => {
  const contract = buildActionDataContract({
    id: "action-reference",
    type: "action",
    status: "approved",
    source: "actions",
    observedAt: "2026-04-08",
    locationLabel: "Jardin du Luxembourg",
    latitude: null,
    longitude: null,
  });

  expect(contract.geometry.kind).toBe("polygon");
  expect(contract.geometry.origin).toBe("reference");
});

it("keeps point geometry only as a last resort when nothing exploitable exists", () => {
  const contract = buildActionDataContract({
    id: "action-point-only",
    type: "action",
    status: "approved",
    source: "actions",
    observedAt: "2026-04-08",
    locationLabel: "Paris 20e",
    latitude: null,
    longitude: null,
  });

  const mapItem = toActionMapItem(contract);

  expect(mapItemDrawing(mapItem)).toBeNull();
  expect(mapItemShouldRenderPoint(mapItem)).toBe(false);
  expect(mapItem.contract?.geometry.kind).toBe("point");
  expect(mapItem.contract?.geometry.confidence).toBeGreaterThan(0);
  expect(mapItem.contract?.geometry.geometrySource).toBe("fallback_point");
  expect(mapItem.contract?.geometry.origin).toBe("fallback_point");
});

it("does not synthesize a route or area from endpoint labels in the generic resolver", () => {
  const contract = buildActionDataContract({
    id: "action-derived-route",
    type: "action",
    status: "approved",
    source: "actions",
    observedAt: "2026-04-08",
    locationLabel: "Rue A → Rue B",
    departureLocationLabel: "Rue A, 75020 Paris",
    arrivalLocationLabel: "Rue B, 75020 Paris",
    routeStyle: "souple",
    latitude: 48.871,
    longitude: 2.381,
  });

  const mapItem = toActionMapItem(contract);

  expectFallbackPoint(mapItem, [[48.871, 2.381]]);
});

it("keeps a simple coordinate as a point when no reference geometry exists", () => {
  const contract = buildActionDataContract({
    id: "action-precise-place",
    type: "action",
    status: "approved",
    source: "actions",
    observedAt: "2026-04-08",
    locationLabel: "8 Rue Pierre Foncin, 75020 Paris",
    latitude: 48.866769,
    longitude: 2.409144,
  });

  const mapItem = toActionMapItem(contract);

  expectFallbackPoint(mapItem, [[48.866769, 2.409144]]);
});

it("exposes operational context fields for dashboards and exports", () => {
  const contract = buildActionDataContract({
    id: "action-context",
    type: "action",
    status: "approved",
    source: "actions",
    observedAt: "2026-04-08",
    locationLabel: "Rue d'exemple",
    latitude: 48.86,
    longitude: 2.34,
    placeType: "N° Boulevard/Avenue/Place",
    routeStyle: "souple",
    routeAdjustmentMessage: "Contourner l'avenue principale",
    volunteersCount: 6,
    durationMinutes: 75,
  });

  const context = getActionOperationalContext(contract);

  expect(context.placeType).toBe("N° Boulevard/Avenue/Place");
  expect(context.routeStyle).toBe("souple");
  expect(context.routeAdjustmentMessage).toBe("Contourner l'avenue principale");
  expect(context.volunteersCount).toBe(6);
  expect(context.durationMinutes).toBe(75);
  expect(context.engagementMinutes).toBe(450);
  expect(context.engagementHours).toBe(7.5);
  expect(context.routeStyleLabel).toBe("Trajet souple");
});

it("keeps coordinates as a point when no reference geometry exists", () => {
  const contract = buildActionDataContract({
    id: "action-coords-only",
    type: "action",
    status: "approved",
    source: "actions",
    observedAt: "2026-04-08",
    locationLabel: "",
    latitude: 48.87,
    longitude: 2.4,
  });

  const mapItem = toActionMapItem(contract);

  expect(mapItem.contract?.geometry.kind).toBe("point");
  expect(mapItem.contract?.geometry.coordinates).toEqual([[48.87, 2.4]]);
  expect(mapItem.contract?.geometry.geometrySource).toBe("fallback_point");
  expect(mapItemShouldRenderPoint(mapItem)).toBe(true);
});

it("builds contract create payload from legacy create payload", () => {
  const contractPayload = toContractCreatePayload({
    actorName: "Max",
    associationName: "Entreprise",
    actionDate: "2026-04-08",
    locationLabel: "Canal Saint-Martin",
    wasteKg: 5,
    cigaretteButts: 45,
    volunteersCount: 2,
    durationMinutes: 40,
    manualDrawing: {
      kind: "polyline",
      coordinates: [
        [48.87, 2.36],
        [48.871, 2.362],
      ],
    },
  });

  expect(contractPayload.type).toBe("action");
  expect(contractPayload.metadata.associationName).toBe("Entreprise");
  expect(contractPayload.location.label).toBe("Canal Saint-Martin");
  expect(contractPayload.geometry?.kind).toBe("polyline");
  expect(contractPayload.geometry?.coordinates.length).toBe(2);
});

it("round trips a complete point-to-point create payload without losing domain fields", () => {
  const photo = Object.assign(
    { id: "photo-rich", name: "terrain.jpg", mimeType: "image/jpeg" },
    { size: 42_000, width: 1200, height: 900, dataUrl: "data:image/jpeg;base64,AAA" },
  ) satisfies ActionPhotoAsset;
  const visionEstimate = Object.assign(
    { modelVersion: "vision-hybrid-v1", source: "hybrid", provisional: false },
    { bagsCount: { value: 3, confidence: 0.84, interval: [2, 4] } },
    { fillLevel: { value: 72, confidence: 0.79, interval: [58, 86] } },
    { density: { value: "humide_dense", confidence: 0.73, interval: null } },
    { wasteKg: { value: 4.2, confidence: 0.84, interval: [3.4, 5] } },
  ) satisfies ActionVisionEstimate;
  const payload = {
    actorName: "Alice",
    associationName: "Collectif des quais",
    organizerType: "association",
    organizerId: "org-42",
    organizerName: "Collectif des quais",
    groupJoinEnabled: true,
    actionPhase: "pre_action",
    preparationData: {
      actionTitle: "Nettoyage du canal",
      zoneCiblePrevue: "Pont vers le quai",
      interventionMode: { version: "intervention-mode-v1", mode: "itinerary" },
      routeTopology: "point_to_point",
    },
    actionDate: "2026-09-20",
    locationLabel: "Canal Saint-Martin",
    departmentCode: "75",
    departmentName: "Paris",
    departureLocationLabel: "Écluse du Temple",
    arrivalLocationLabel: "Quai de Valmy",
    routeTopology: "point_to_point",
    routeStyle: "souple",
    routeAdjustmentMessage: "Contourner la zone travaux",
    latitude: 48.871,
    longitude: 2.365,
    wasteKg: 4.2,
    cigaretteButtsMeasurements: {
      cigaretteButtsCount: 3000,
      cigaretteButtsMassKg: 1.2,
      cigaretteButtsVolumeLiters: 2.5,
      cigaretteButtsCondition: "propre",
    },
    volunteerParticipation: {
      childrenCount: 2,
      adultCount: 4,
      retiredCount: 2,
      participantsCount: 8,
      effectiveVolunteerUnits: 6,
      effectiveVolunteerUnitsFormulaVersion: "effective-volunteer-units-v1",
    },
    cigaretteButtsMassKg: 1.2,
    cigaretteButtsVolumeLiters: 2.5,
    cigaretteButtsCondition: "propre",
    cigaretteButtsKg: 1.2,
    cigaretteButts: 3000,
    volunteersCount: 8,
    durationMinutes: 75,
    eventStartTime: "09:00",
    eventEndTime: "10:15",
    notes: "Préparation validée.",
    placeType: "Quai",
    manualDrawing: {
      kind: "polyline",
      coordinates: [[48.871, 2.365], [48.872, 2.366]],
    },
    geometrySource: "routed",
    submissionMode: "complete",
    wasteBreakdown: {
      recyclablesKg: 1.2,
      glassKg: 0.8,
      householdWasteKg: 1.5,
      otherWasteKg: 0.7,
    },
    wasteMeasurementMethod: "balance_au_sol",
    photos: [photo],
    visionEstimate,
  } satisfies CreateActionPayload;

  const contractPayload = toContractCreatePayload(payload);
  const normalized = normalizeCreatePayload(contractPayload);

  expect(contractPayload).toMatchObject({
    type: "action",
    source: "web_form",
    routeTopology: "point_to_point",
    geometry: payload.manualDrawing,
    dates: {
      observedAt: payload.actionDate,
      eventStartTime: payload.eventStartTime,
      eventEndTime: payload.eventEndTime,
    },
    metadata: {
      organizerId: payload.organizerId,
      interventionMode: payload.preparationData.interventionMode,
      preparationData: payload.preparationData,
      cigaretteButtsMeasurements: payload.cigaretteButtsMeasurements,
      volunteerParticipation: payload.volunteerParticipation,
      wasteBreakdown: payload.wasteBreakdown,
      wasteMeasurementMethod: payload.wasteMeasurementMethod,
      photos: payload.photos,
      visionEstimate: payload.visionEstimate,
    },
  });
  expect(normalized).toMatchObject(payload);
});

it("carries explicit department fields through the contract create adapter", () => {
  const contractPayload = toContractCreatePayload({
    actionDate: "2026-04-08",
    locationLabel: "Bastia",
    departmentCode: "2B",
    departmentName: "Haute-Corse",
    wasteKg: null,
    cigaretteButts: null,
    volunteersCount: 1,
    durationMinutes: 0,
  });

  expect(contractPayload.location.departmentCode).toBe("2B");
  expect(contractPayload.location.departmentName).toBe("Haute-Corse");

  const normalized = normalizeCreatePayload(contractPayload);
  expect(normalized.departmentCode).toBe("2B");
  expect(normalized.departmentName).toBe("Haute-Corse");
});
