import { describe, expect, it } from "vitest";
import { buildActionDuplicatePrefill, sanitizeActionTemplateConfig } from "./action-duplication";
import type { ActionRow } from "@/types/database";
import {
  buildRoutePlannerSnapshot,
  buildVerifiedRouteCalibrationContext,
} from "@/lib/route/route-calibration";
import { createRoutePlannerProof } from "@/lib/route/route-planner-proof";
import { createRoutePlannerSnapshotInput } from "@/lib/route/route-calibration-test-fixtures";
import { createOperationalRouteFromRecommendation } from "@/lib/route/route-operational";
import { buildActionRouteVersioning } from "@/lib/route/route-active-version";

function action(overrides: Partial<ActionRow> = {}): ActionRow {
  return {
    id: "action-source",
    created_at: "2026-01-01T00:00:00.000Z",
    created_by_clerk_id: "creator-1",
    actor_name: "Créateur",
    action_date: "2020-01-01",
    location_label: "Quai de Loire",
    latitude: 48.9,
    longitude: 2.38,
    derived_geometry_kind: "point",
    derived_geometry_geojson: null,
    geometry_confidence: null,
    waste_kg: 12,
    cigarette_butts: 40,
    volunteers_count: 8,
    duration_minutes: 90,
    event_start_time: "09:00",
    event_end_time: "12:00",
    notes: "Note interne à ne jamais recopier",
    status: "approved",
    action_phase: "post_action_complete",
    preparation_data: {
      actionTitle: "Nettoyage régulier",
      shortDescription: "Description réutilisable",
      pointDeRendezVous: "Métro Loire",
      actionDate: "2020-01-01",
      meetingTime: "09:00",
      interventionMode: { mode: "fixed_area", version: "intervention-mode-v1" },
      preparationChecklist: [{ key: "done", label: "Fait", checked: true }],
      formalitiesContext: { territory: "Paris", actionNature: "cleanwalk" } as never,
      volunteerParticipation: { participantsCount: 8 } as never,
      groupJoinEnabled: true,
      recommendedMaterials: "Gants",
      equipmentInventory: { glovesPairs: 4, firstAidKitAvailable: true },
      refreshmentsProvided: { waterDuringAction: true, snackAfterAction: false },
    },
    ...overrides,
  } as ActionRow;
}

describe("action duplication contract", () => {
  it("keeps reusable preparation while clearing historical and participation state", () => {
    const prefill = buildActionDuplicatePrefill(action());
    expect(prefill.title).toBe("Nettoyage régulier");
    expect(prefill.meetingPoint).toBe("Métro Loire");
    expect(prefill.organizerType).toBeNull();
    expect(prefill.operationalRoute).toBeNull();
    expect(prefill.routeCalibrationContext).toBeNull();
    expect(prefill.equipmentInventory).toEqual({ glovesPairs: 4, firstAidKitAvailable: true });
    expect(prefill.refreshmentsProvided).toEqual({ waterDuringAction: true, snackAfterAction: false });
    expect(prefill).not.toHaveProperty("actionId");
    expect(prefill).not.toHaveProperty("actionDate");
    expect(prefill).not.toHaveProperty("notes");
    expect(prefill).not.toHaveProperty("volunteerParticipation");
  });

  it("does not carry a route from a fixed-area action", () => {
    const prefill = buildActionDuplicatePrefill(action({
      preparation_data: {
        interventionMode: { mode: "fixed_area", version: "intervention-mode-v1" },
        operationalRoute: { version: "operational-route-v1", source: "planner" } as never,
      },
    }));
    expect(prefill.routeTopology).toBeUndefined();
    expect(prefill.operationalRoute).toBeNull();
  });

  it("reuses only a signed planner route that exactly matches its snapshot", () => {
    const snapshot = buildRoutePlannerSnapshot(createRoutePlannerSnapshotInput(1.2));
    const proof = createRoutePlannerProof({
      snapshot,
      now: new Date("2026-09-01T09:00:00.000Z"),
    });
    const context = buildVerifiedRouteCalibrationContext({
      generatedAt: snapshot.generatedAt,
      routeEngineVersion: snapshot.engineVersion,
      volunteersExpected: snapshot.parameters.volunteers,
      groupCount: snapshot.parameters.groupCount,
      candidates: [],
      plannerSnapshot: snapshot,
      plannerSnapshotIntegrity: {
        status: "server_verified",
        proofVersion: proof.proofVersion,
        snapshotHash: proof.snapshotHash,
        verifiedAt: snapshot.generatedAt,
        proof,
      },
    });
    const operationalRoute = createOperationalRouteFromRecommendation({
      generatedAt: snapshot.generatedAt,
      groupCount: snapshot.parameters.groupCount,
      routeGeometry: snapshot.geometry,
      stops: [],
      groupRoutes: [],
    });
    const source = action({
      preparation_data: { operationalRoute, routeCalibrationContext: context },
    });
    const duplicate = buildActionDuplicatePrefill(source);
    expect(duplicate.operationalRoute).toEqual(operationalRoute);
    expect(duplicate.routeCalibrationContext).toBeNull();
    expect(duplicate).not.toHaveProperty("plannerProof");

    const mismatched = structuredClone(operationalRoute);
    mismatched.routes[0]!.geometry = {
      ...mismatched.routes[0]!.geometry,
      distanceKm: mismatched.routes[0]!.geometry.distanceKm + 0.1,
    };
    expect(buildActionDuplicatePrefill(action({
      preparation_data: { operationalRoute: mismatched, routeCalibrationContext: context },
    })).operationalRoute).toBeNull();
  });

  it("reuses a server-applied active version without carrying the old proof", () => {
    const snapshot = buildRoutePlannerSnapshot(createRoutePlannerSnapshotInput(1.2));
    const proof = createRoutePlannerProof({
      snapshot,
      now: new Date("2026-09-01T09:00:00.000Z"),
    });
    const initialRoute = createOperationalRouteFromRecommendation({
      generatedAt: snapshot.generatedAt,
      groupCount: snapshot.parameters.groupCount,
      routeGeometry: snapshot.geometry,
      stops: [],
      groupRoutes: [],
    });
    const activeRoute = structuredClone(initialRoute);
    activeRoute.routes[0]!.geometry = {
      ...activeRoute.routes[0]!.geometry,
      distanceKm: activeRoute.routes[0]!.geometry.distanceKm + 0.1,
    };
    const versioning = buildActionRouteVersioning({
      snapshot,
      operationalRoute: activeRoute,
      appliedAt: "2026-09-02T09:00:00.000Z",
      appliedByUserId: "owner-1",
      snapshotHash: proof.snapshotHash,
    });
    const prefill = buildActionDuplicatePrefill(action({
      preparation_data: {
        operationalRoute: activeRoute,
        routeCalibrationContext: {
          version: "action-route-calibration-v3",
          generatedAt: "2026-01-01T00:00:00.000Z",
          routeEngineVersion: "old-engine",
          cleanupWorkloadVersion: "cleanup-workload-v1",
          volunteersExpected: 1,
          groupCount: 1,
          candidates: [],
          plannerSnapshot: snapshot,
        } as never,
        routeVersioning: versioning,
        routeGeometryProvenance: "server_verified",
      },
    }));

    expect(prefill.operationalRoute).toEqual(activeRoute);
    expect(prefill.routeCalibrationContext).toBeNull();
  });

  it("sanitizes reusable templates and always clears source identity and route proof", () => {
    const source = buildActionDuplicatePrefill(action({
      organizer_id: "private-organizer-ref",
      organizer_name: "Private organizer label",
      preparation_data: {
        actionTitle: "Nettoyage régulier",
        actionDate: "2020-01-01",
        routeCalibrationContext: { plannerProof: "source-proof" } as never,
        volunteerParticipation: { participantsCount: 8 } as never,
        recommendedMaterials: "Gants",
      },
    }));

    const template = sanitizeActionTemplateConfig(source);

    expect(template).toMatchObject({ title: "Nettoyage régulier", recommendedMaterials: "Gants" });
    expect(template.routeCalibrationContext).toBeNull();
    expect(template).not.toHaveProperty("organizerId");
    expect(template).not.toHaveProperty("organizerName");
    expect(template).not.toHaveProperty("actionDate");
    expect(template).not.toHaveProperty("volunteerParticipation");
    expect(template).not.toHaveProperty("notes");
  });

  it("rejects unknown fields and malformed route configuration at the template boundary", () => {
    expect(() => sanitizeActionTemplateConfig({ title: "T", participants: [{ id: "private" }] })).toThrow();
    expect(() => sanitizeActionTemplateConfig({ title: "T", operationalRoute: { secret: "token" } })).toThrow();
  });
});
