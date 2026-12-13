import type { ActionDayBriefing } from "@/lib/actions/day-briefing-http";
import { buildActionSafetyGuideText } from "./action-safety-guide";

type BriefingAction = ActionDayBriefing["action"];

function buildRouteLine(action: BriefingAction): string {
  return [action.route.departureLabel, action.route.arrivalLabel].filter(Boolean).join(" → ") ||
    (action.route.topology === "loop" ? "Boucle" : action.route.topology === "point_to_point" ? "Point à point" : "Lieu fixe");
}

function buildBriefingScheduleLines(action: BriefingAction): string[] {
  return [
    `Date : ${action.actionDate}`,
    `Créneau : ${[action.meetingTime ?? action.eventStartTime, action.eventEndTime].filter(Boolean).join(" – ") || "À confirmer"}`,
    `Rendez-vous : ${action.meetingPoint}`,
    `Secteur : ${action.locationLabel}`,
    `Parcours : ${buildRouteLine(action)}`,
  ];
}

function buildBriefingPreparationLines(action: BriefingAction): Array<string | null> {
  return [
    action.organizerLabel ? `Organisateur : ${action.organizerLabel}` : null,
    action.recommendedMaterials ? `À apporter : ${action.recommendedMaterials}` : null,
    action.materialsProvided ? `Fourni : ${action.materialsProvided}` : null,
    action.equipmentProvided?.length ? `Équipements déclarés : ${action.equipmentProvided.join(", ")}` : null,
    action.equipmentNotProvided?.length ? `Équipements non fournis : ${action.equipmentNotProvided.join(", ")}` : null,
    action.refreshmentsProvided?.length ? `Convivialité : ${action.refreshmentsProvided.join(", ")}` : null,
  ];
}

function buildBriefingChecklistLines(action: BriefingAction): Array<string | null> {
  return [
    action.preparationReadiness
      ? `Préparation déclarée : ${action.preparationReadiness.confirmedChecks} contrôle(s) confirmé(s) · ${action.preparationReadiness.unconfirmedChecks} à confirmer`
      : null,
    action.preparationReadiness?.missingInformation.length
      ? `Informations à compléter : ${action.preparationReadiness.missingInformation.join(", ")}`
      : null,
    action.volunteerChecklist?.toBring.length ? `Checklist — à apporter : ${action.volunteerChecklist.toBring.map((item) => item.label).join(", ")}` : null,
    action.volunteerChecklist?.weatherState === "success" && action.volunteerChecklist.weatherRecommendations.length
      ? `Checklist — météo : ${action.volunteerChecklist.weatherRecommendations.map((item) => item.label).join(", ")}`
      : null,
    action.volunteerChecklist?.provided.length ? `Checklist — fourni : ${action.volunteerChecklist.provided.map((item) => item.label).join(", ")}` : null,
  ];
}

export function buildActionDayBriefingText(briefing: ActionDayBriefing): string {
 const action = briefing.action;
 const lines = [
  action.title,
  ...buildBriefingScheduleLines(action),
  ...action.route.groups.map((group) => {
    const departure = group.coordinates[0];
    const arrival = group.coordinates.at(-1);
    const routeLine = departure && arrival
      ? `Groupe ${group.groupIndex} — départ ${departure[0].toFixed(5)}, ${departure[1].toFixed(5)} ; arrivée ${arrival[0].toFixed(5)}, ${arrival[1].toFixed(5)} (tracé planifié)`
      : `Groupe ${group.groupIndex} — tracé planifié indisponible`;
    const meetingPoint = group.meetingPoint?.coordinates;
    return meetingPoint
      ? `${routeLine} ; rendez-vous intermédiaire ${meetingPoint[0].toFixed(5)}, ${meetingPoint[1].toFixed(5)}`
      : routeLine;
  }),
  ...buildBriefingPreparationLines(action),
  ...buildBriefingChecklistLines(action),
  buildActionSafetyGuideText(action.wasteCategories),
  action.safetyInstructions ? `Consignes : ${action.safetyInstructions}` : null,
  action.participantMessage ? `Informations pratiques : ${action.participantMessage}` : null,
  action.accessibility ? `Accessibilité : ${action.accessibility}` : null,
 ].filter((line): line is string => Boolean(line));
 return lines.join("\n");
}
