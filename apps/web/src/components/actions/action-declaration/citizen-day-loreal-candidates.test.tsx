import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { ActionDrawing, CreateActionPayload } from "@/lib/actions/types";
import { buildActionDataContract, mapItemDrawing, mapItemShouldRenderPoint, toActionMapItem } from "@/lib/actions/data-contract";
import { createActionSchema } from "@/lib/validation/action";
import { ActionPopupContent } from "@/components/actions/map/popup/action-popup-content";
import { matchesZoneQuery } from "@/components/actions/map/filters/actions-map-filters.utils";
import { buildCreateActionPayload, createInitialFormState } from "./payload";

type CitizenDayCandidate = {
  readyForImport: boolean;
  action: {
    action_date: string;
    title: string;
    organizer: string;
    association: string;
    actor: string;
    support_and_recycling_partner: string;
    start_time?: string;
    timezone?: string;
    location_label: string;
    latitude: number | null;
    longitude: number | null;
    participants: {
      team_count: number;
      participants_per_team: number;
      total: number;
    };
    cigarette_butts: { value: number };
    other_waste: number | null;
    geometry?: {
      type: "Polygon";
      geometry_source: "reference";
      coordinates: [number, number][][];
    };
    route?: {
      topology: "point_to_point";
      departure_label: string;
      arrival_label: string;
      geometry: null;
    };
  };
};

const DATA_IMPORT_URL = new URL(
  "../../../../../../documentation/operations/data-import/",
  import.meta.url,
);

function readCandidate(filename: string): CitizenDayCandidate {
  return JSON.parse(readFileSync(new URL(filename, DATA_IMPORT_URL), "utf8")) as CitizenDayCandidate;
}

function drawingFromCandidate(candidate: CitizenDayCandidate): ActionDrawing | null {
  const polygon = candidate.action.geometry;
  if (!polygon) return null;
  return {
    kind: "polygon",
    coordinates: polygon.coordinates[0].map(([longitude, latitude]) => [latitude, longitude]),
  };
}

function preparePayload(candidate: CitizenDayCandidate): CreateActionPayload {
  const action = candidate.action;
  const form = createInitialFormState(action.actor, "action");
  form.actionTitle = action.title;
  form.actionDate = action.action_date;
  form.actionTimezone = action.timezone ?? "Europe/Paris";
  form.organizerType = "company";
  form.organizerName = action.organizer;
  form.organizerReferenceStatus = "declared_unreferenced";
  form.actionContext = "company";
  form.associationName = action.association;
  form.volunteersCount = String(action.participants.total);
  form.organizationalRelations = {
    expectedTeamCount: action.participants.team_count,
    partners: [{
      organizerType: "company",
      name: action.support_and_recycling_partner,
      role: "other",
    }],
  };
  form.locationLabel = action.location_label;
  form.latitude = action.latitude === null ? "" : String(action.latitude);
  form.longitude = action.longitude === null ? "" : String(action.longitude);
  form.routeTopology = action.route?.topology ?? "loop";
  form.departureLocationLabel = action.route?.departure_label ?? action.location_label;
  form.arrivalLocationLabel = action.route?.arrival_label ?? "";
  form.eventStartTime = action.start_time ?? "";
  form.cigaretteButtsCount = String(action.cigarette_butts.value);
  form.cigaretteButtsInputSource = "count";
  form.cigaretteButtsCondition = "";
  form.wasteKg = action.other_waste === null ? "" : String(action.other_waste);
  form.collectionDeclaration = null;
  form.notes = `${action.participants.team_count} équipes de ${action.participants.participants_per_team} personnes.`;

  return buildCreateActionPayload({
    form,
    declarationMode: "complete",
    effectiveManualDrawingEnabled: false,
    drawingIsValid: false,
    manualDrawing: null,
    routePreviewDrawing: drawingFromCandidate(candidate),
    routePreviewSource: action.geometry?.geometry_source,
    isEntrepriseMode: true,
  });
}

function projectPayload(id: string, payload: CreateActionPayload) {
  return toActionMapItem(buildActionDataContract({
    ...payload,
    cigaretteButtsMeasurements: undefined,
    id,
    type: "action",
    status: "approved",
    source: "actions",
    observedAt: payload.actionDate,
    latitude: payload.latitude ?? null,
    longitude: payload.longitude ?? null,
  }));
}

describe("Citizen Day L'Oréal 2026 candidates", () => {
  const candidates = [
    readCandidate("citizen-day-loreal-2026-belleville-candidate.json"),
    readCandidate("citizen-day-loreal-2026-orillon-candidate.json"),
  ];

  it("round-trips both confirmed declarations through the actual form and create schema", () => {
    for (const candidate of candidates) {
      const payload = preparePayload(candidate);
      const parsed = createActionSchema.safeParse(payload);

      expect(parsed.success).toBe(true);
      if (!parsed.success) continue;
      expect(parsed.data.actionDate).toBe("2026-06-30");
      expect(parsed.data.cigaretteButts).toBe(50_000);
      expect(parsed.data.cigaretteButtsMassKg).toBeNull();
      expect(parsed.data.wasteKg).toBeNull();
      expect(parsed.data.volunteersCount).toBe(30);
      expect(parsed.data.preparationData?.actionTitle).toBe(candidate.action.title);
      expect(parsed.data.preparationData?.organizationalRelations?.expectedTeamCount)
        .toBe(candidate.action.participants.team_count);
      expect(parsed.data.preparationData?.organizationalRelations?.partners?.[0]?.name)
        .toBe(candidate.action.support_and_recycling_partner);
      expect(parsed.data.eventStartTime ?? null).toBe(candidate.action.start_time ?? null);
      expect(parsed.data.actionTimezone).toBe("Europe/Paris");
    }
  });

  it("keeps Belleville reference geometry and makes Orillon searchable without inventing a map point", () => {
    const [belleville, orillon] = candidates.map((candidate, index) =>
      projectPayload(`candidate-${index}`, createActionSchema.parse(preparePayload(candidate))),
    );
    const bellevilleDrawing = mapItemDrawing(belleville);

    expect(bellevilleDrawing?.kind).toBe("polygon");
    expect(belleville.contract?.geometry.origin).toBe("reference");
    expect(matchesZoneQuery(belleville, "Belleville")).toBe(true);
    expect(matchesZoneQuery(orillon, "Orillon")).toBe(true);
    expect(orillon.latitude).toBeNull();
    expect(orillon.longitude).toBeNull();
    expect(mapItemShouldRenderPoint(orillon)).toBe(false);
  });

  it("renders the Belleville candidate title and declared count in the action popup", () => {
    const candidate = candidates[0];
    const item = projectPayload("candidate-belleville", createActionSchema.parse(preparePayload(candidate)));
    const markup = renderToStaticMarkup(
      <ActionPopupContent
        item={item}
        color="hsl(35, 90%, 50%)"
        coords={{ latitude: item.latitude, longitude: item.longitude }}
      />,
    );

    expect(markup).toContain(candidate.action.title.replaceAll("'", "&#x27;"));
    expect(markup).toMatch(/50[\s\u202f\u00a0]000/);
    expect(markup).not.toContain("0 kg");
  });
});
