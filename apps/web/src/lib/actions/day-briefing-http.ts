import type { ActionPreparationReadiness, ActionVolunteerChecklistPublic } from "./action-preparation-checklist";
import type { WasteCategorySlug } from "@/lib/waste";
import type { MeetingPointProjection } from "@/lib/route/route-response-contract";

export type ActionDayBriefing = {
  status: "ok";
  actionId: string;
  access: "organizer" | "confirmed_volunteer";
  action: {
    status: "pending" | "approved" | "rejected" | "cancelled";
    publishedAt: string | null;
    actionPhase: "pre_action" | "post_action_draft" | "post_action_complete";
    title: string;
    actionDate: string;
    locationLabel: string;
    meetingPoint: string;
    meetingTime: string | null;
    eventStartTime: string | null;
    eventEndTime: string | null;
    organizerLabel: string;
    participantMessage: string | null;
    safetyInstructions: string | null;
    wasteCategories?: WasteCategorySlug[];
    recommendedMaterials: string | null;
    materialsProvided: string | null;
    equipmentProvided: string[];
    equipmentNotProvided?: string[];
    refreshmentsProvided: string[];
    volunteerChecklist?: ActionVolunteerChecklistPublic;
    preparationReadiness?: ActionPreparationReadiness;
    accessibility: string | null;
    accessibilityStatus: string;
    accessibilityConditionsSource: string | null;
    accessibilityConditionsVerifiedAt: string | null;
    accessibilityPausePlan: string | null;
    accessibilityEarlyDeparturePlan: string | null;
    accessibilityAlternativeMissions: string[];
    accessibilityAlternativeRoute: {
      versionId: string;
      appliedAt: string;
      isCurrentVersion: boolean;
      routeCount: number;
      routes: Array<{ routeId: string; groupIndex: number; coordinates: [number, number][] }>;
    } | null;
    acceptedBuddyLabel: string | null;
    route: {
      topology: "loop" | "point_to_point" | null;
      departureLabel: string | null;
      arrivalLabel: string | null;
      hasSelectedOperationalRoute: boolean;
      /** Active, protected operational geometry, projected per group for the day briefing. */
      groups: Array<{ routeId: string; groupIndex: number; coordinates: [number, number][]; meetingPoint: MeetingPointProjection | null }>;
      targetDistanceKm: number | null;
      networkDistanceKm: number | null;
    };
    map: {
      latitude: number | null;
      longitude: number | null;
      geometrySource: string | null;
      hasGeometry: boolean;
    };
  };
};

export async function fetchActionDayBriefing(actionId: string): Promise<ActionDayBriefing> {
  const response = await fetch(`/api/actions/${encodeURIComponent(actionId)}/day`, { cache: "no-store" });
  const body = (await response.json().catch(() => null)) as { error?: string } | ActionDayBriefing | null;
  if (!response.ok) throw new Error(body && "error" in body && body.error ? body.error : "Briefing indisponible.");
  if (!body || !("action" in body)) throw new Error("La réponse du briefing est incomplète.");
  return body as ActionDayBriefing;
}
