import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { buildActionDataContract, toActionMapItem } from "@/lib/actions/data-contract";
import { buildSelectedActionCardModel } from "@/components/actions/map/selection/actions-map-selected-card.utils";
import { createActionSchema } from "@/lib/validation/action";
import { buildCreateActionPayload, createInitialFormState } from "./payload";

const candidate = JSON.parse(readFileSync(fileURLToPath(new URL(
  "../../../../../../documentation/operations/data-import/ellipse-champ-de-mars-2026-candidate.json",
  import.meta.url,
)), "utf8")) as {
  candidateStatus: string;
  remoteWritePerformed: boolean;
  referentAccounts: Array<{ handle: string }>;
  participantStructure: {
    total: number;
    teams: number;
    studentsPerTeam: number;
    teacherReferents: number;
  };
  measurements: {
    totalKg: number;
    recyclableTotalKg: number;
    glassKg: number;
    recyclableExcludingGlassKg: number;
    householdKg: number;
    cigaretteButts: number;
  };
  geography: {
    arrival: {
      label: string;
      latitude: number;
      longitude: number;
    };
  };
  plannedRoutes: Array<{ status: string; description: string }>;
  formInput: Record<string, unknown>;
};

describe("Ellipse Champ-de-Mars import candidate", () => {
  it("passes through the action form payload builder and create schema", () => {
    const form = Object.assign(createInitialFormState("Ellipse"), candidate.formInput);
    const payload = buildCreateActionPayload({
      form,
      declarationMode: "complete",
      effectiveManualDrawingEnabled: false,
      drawingIsValid: false,
      manualDrawing: null,
      isEntrepriseMode: false,
      linkedEventId: undefined,
    });
    const completedPayload = { ...payload, actionPhase: "post_action_complete" };
    const parsed = createActionSchema.safeParse(completedPayload);

    expect(parsed.success).toBe(true);
    expect(payload.wasteKg).toBe(65);
    expect(payload.wasteBreakdown).toMatchObject({ recyclablesKg: 40, glassKg: 5, householdWasteKg: 20 });
    expect(payload.cigaretteButts).toBe(10_000);
    expect(payload.volunteersCount).toBe(60);
    expect(payload.preparationData?.plannedRouteDescription).toContain("Groupe 5 (vert)");
    expect(payload.preparationData?.plannedRouteDescription).not.toContain("observed_gps");
    expect(payload.preparationData?.observedRouteDescription).toBeUndefined();
  });

  it("keeps five planned routes and exact handle references without active role assignments", () => {
    expect(candidate.candidateStatus).toBe("readyForImport");
    expect(candidate.remoteWritePerformed).toBe(false);
    expect(candidate.referentAccounts.map(({ handle }) => handle)).toEqual(["eliott", "maxence_drm"]);
    expect(candidate.participantStructure).toMatchObject({
      total: 60,
      teams: 5,
      studentsPerTeam: 11,
      teacherReferents: 5,
    });
    expect(candidate.plannedRoutes).toHaveLength(5);
    expect(candidate.plannedRoutes.every(({ status }) => status === "planned")).toBe(true);
    expect(candidate.measurements).toMatchObject({
      totalKg: 65,
      recyclableTotalKg: 45,
      glassKg: 5,
      recyclableExcludingGlassKg: 40,
      householdKg: 20,
      cigaretteButts: 10_000,
    });
    expect(candidate.measurements.recyclableExcludingGlassKg + candidate.measurements.glassKg + candidate.measurements.householdKg)
      .toBe(candidate.measurements.totalKg);
  });

  it("projects the destination as an action point and keeps its planned routes out of map geometry", () => {
    const form = Object.assign(createInitialFormState("Ellipse"), candidate.formInput);
    const payload = buildCreateActionPayload({
      form,
      declarationMode: "complete",
      effectiveManualDrawingEnabled: false,
      drawingIsValid: false,
      manualDrawing: null,
      isEntrepriseMode: false,
      linkedEventId: undefined,
    });
    const mapItem = toActionMapItem(buildActionDataContract({
      id: "ellipse-candidate-test",
      type: "action",
      status: "pending",
      source: "actions",
      observedAt: String(candidate.formInput.actionDate),
      locationLabel: candidate.geography.arrival.label,
      latitude: candidate.geography.arrival.latitude,
      longitude: candidate.geography.arrival.longitude,
      wasteKg: payload.wasteKg,
      cigaretteButts: payload.cigaretteButts,
      volunteersCount: payload.volunteersCount,
      durationMinutes: payload.durationMinutes,
      notes: String(candidate.formInput.notes),
    }));
    const popup = buildSelectedActionCardModel(mapItem);

    expect(mapItem.latitude).toBe(candidate.geography.arrival.latitude);
    expect(mapItem.longitude).toBe(candidate.geography.arrival.longitude);
    expect(mapItem.manual_drawing).toBeNull();
    expect(popup.title).toBe(candidate.geography.arrival.label);
    expect(popup.wasteLabel).toBe("65 kg");
    expect(popup.buttsLabel).toBe("10000");
    expect(popup.volunteersLabel).toBe("60");
  });
});
