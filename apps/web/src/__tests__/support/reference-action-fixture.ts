import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { buildActionDataContract } from "@/lib/actions/data-contract";
import type { ActionContractCreatePayload } from "@/lib/actions/contracts/contract-builders";
import { parseGpxText } from "@/lib/actions/geometry/gpx";
import { normalizeActionVolunteerParticipationFromTotal } from "@/lib/actions/volunteer-participation";
import { createActionSchema } from "@/lib/validation/action-schemas";
import type { ActionPhotoAsset } from "@/lib/actions/types";

export const REFERENCE_ACTION_ID = "00000000-0000-4000-8000-000000000016";
export const REFERENCE_ACTION_DATE = "2026-12-19";

export const REFERENCE_ACTION_TEAMS = [
  {
    id: "reference-team-ourcq",
    name: "Équipe Ourcq",
    participants: 14,
    cigaretteButts: 3250,
    glassKg: 18.5,
    recyclablesKg: 14.2,
    householdWasteKg: 21.3,
    householdWasteDetailKg: [17.7, 3.6],
  },
  {
    id: "reference-team-villette",
    name: "Équipe Villette",
    participants: 10,
    cigaretteButts: 1750,
    glassKg: 13.5,
    recyclablesKg: 9.8,
    householdWasteKg: 17.7,
    householdWasteDetailKg: [17.7],
  },
] as const;

export const REFERENCE_ACTION_ORGANIZERS = [
  { id: "reference-organizer-brigade-verte", name: "La Brigade Verte", type: "association", fictional: true },
  { id: "reference-organizer-loreal", name: "L’Oréal", type: "company", fictional: true },
] as const;

export const REFERENCE_ACTION_TOTALS = REFERENCE_ACTION_TEAMS.reduce(
  (totals, team) => ({
    participants: totals.participants + team.participants,
    cigaretteButts: totals.cigaretteButts + team.cigaretteButts,
    wasteKg: totals.wasteKg + team.glassKg + team.recyclablesKg + team.householdWasteKg,
  }),
  { participants: 0, cigaretteButts: 0, wasteKg: 0 },
);

async function loadPhoto(name: string, id: string): Promise<ActionPhotoAsset> {
  const path = fileURLToPath(new URL(`./reference-action-assets/${name}`, import.meta.url));
  const bytes = await readFile(path);
  const width = bytes.readUInt32BE(16);
  const height = bytes.readUInt32BE(20);
  return {
    id,
    name,
    mimeType: "image/png",
    size: bytes.byteLength,
    width,
    height,
    dataUrl: `data:image/png;base64,${bytes.toString("base64")}`,
  };
}

async function loadGpx() {
  const path = fileURLToPath(new URL("./reference-action-assets/operation-paris-propre-2026.gpx", import.meta.url));
  const text = await readFile(path, "utf8");
  return {
    text,
    parsed: parseGpxText(text, {
      fileName: "operation-paris-propre-2026.gpx",
      fileId: "reference-action-gpx-2026",
      preserveSourceFingerprint: true,
    }),
  };
}

export async function buildReferenceActionFixture() {
  const [photos, gpxResource] = await Promise.all([
    Promise.all([
      loadPhoto("cover.png", "reference-cover-2026"),
      loadPhoto("collecte.png", "reference-cleanup-2026"),
      loadPhoto("tri.png", "reference-sorted-waste-2026"),
    ]),
    loadGpx(),
  ]);
  const gpx = gpxResource.parsed;
  const wasteBreakdown = {
    glassKg: 32,
    recyclablesKg: 24,
    householdWasteKg: 39,
    characterizationKg: { glass: 32, plastic: 24 },
  } satisfies NonNullable<ActionContractCreatePayload["metadata"]["wasteBreakdown"]>;
  const preparationData = {
    actionTitle: "[TEST] Opération Paris Propre 2026",
    shortDescription: "Action collective fictive destinée aux essais des rapports.",
    communeZoneLabel: "Bassin de la Villette et canal de l’Ourcq, Paris 19e",
    pointDeRendezVous: "Esplanade du bassin de la Villette, côté quai de la Loire",
    zoneCiblePrevue: "Quais du bassin et cheminements du canal de l’Ourcq",
    actionDate: REFERENCE_ACTION_DATE,
    meetingTime: "09:30",
    departureTime: "09:30",
    durationMinutesDeclared: true,
    organizationalRelations: {
      primaryExpectedParticipants: 14,
      independentExpectedParticipants: 10,
      expectedTeamCount: 2,
      initiator: { kind: "external_structure", organizerType: "association", name: "La Brigade Verte · structure fictive de test" },
      partners: [{ organizerType: "company", name: "L’Oréal · structure fictive de test", role: "participants" }],
      participantOrigins: [{ category: "Équipe Ourcq · fictive" }, { category: "Équipe Villette · fictive" }],
    },
    routeTargetDistanceKm: 2.8,
    routeTargetDistanceSource: "manual",
    plannedObjective: "action_mixte",
    placeType: "canal",
    estimatedDifficulty: "facile",
    accessibility: "Cheminement prévu sur quai aménagé; pauses possibles au point de rendez-vous.",
    accessibilityStatus: "conditions_reported",
    accessibilityConditionsSource: "Déclaration fictive de l’organisateur, sans certification d’accessibilité.",
    accessibilityConditionsVerifiedAt: REFERENCE_ACTION_DATE,
    accessibilityPausePlan: "Pause libre au point de rendez-vous et à mi-parcours.",
    accessibilityEarlyDeparturePlan: "Retour possible au point de rendez-vous avec un référent de l’équipe.",
    accessibilityAlternativeMissions: ["Tri des déchets collectés au point de rendez-vous"],
    safetyInstructions: "Rester sur les cheminements, porter les gants et ne pas manipuler d’objet coupant ou dangereux.",
    recommendedMaterials: "Gants réutilisables, chaussures fermées et vêtements adaptés à la météo.",
    materialsProvided: "24 paires de gants, 12 pinces, 24 sacs réutilisables et 2 balances suspendues.",
    equipmentInventory: { glovesPairs: 24, garbageBags: 24, cigaretteButtBags: 4, grabbers: 12, luggageScaleAvailable: true, firstAidKitAvailable: true },
    participantMessage: "Exercice fictif. Les lieux et organisations servent uniquement aux tests de rapport.",
    logisticsNotes: "Déchets pesés par catégorie, mégots comptés séparément; aucun poids des mégots ajouté aux 95 kg.",
    volunteersExpected: 24,
    routeTopology: "loop",
    gpxImport: { ...gpx.metadata, intent: "observed" as const },
    routeObservedDistanceKm: gpx.metadata.observedDistanceKm,
    observedRouteDescription: "Boucle fictive passant par le bassin puis le canal; tracé synthétique horodaté.",
  } satisfies NonNullable<ActionContractCreatePayload["metadata"]["preparationData"]>;
  const volunteerParticipation = normalizeActionVolunteerParticipationFromTotal({
    volunteersCount: 24,
    volunteerParticipation: { childrenCount: 0, retiredCount: 2 },
  });

  const payload = {
    type: "action",
    source: "reference_test_fixture",
    location: { label: "Bassin de la Villette et canal de l’Ourcq, Paris 19e", latitude: 48.8849, longitude: 2.3698, departmentCode: "75", departmentName: "Paris" },
    departureLocationLabel: "Bassin de la Villette, Paris 19e",
    routeTopology: "loop",
    geometry: { kind: "polyline", coordinates: gpx.drawing.coordinates, geometrySource: "gpx_import" },
    dates: { observedAt: REFERENCE_ACTION_DATE, actionTimezone: "Europe/Paris", eventStartTime: "09:30", eventEndTime: "12:30" },
    metadata: {
      actorName: "Collectif fictif de test",
      associationName: "La Brigade Verte · structure fictive de test",
      organizerType: "association",
      organizerName: "La Brigade Verte · structure fictive de test",
      actionPhase: "post_action_complete",
      actionContext: "citizen",
      accessMode: "internal",
      preparationData,
      plannerSnapshotProof: null,
      placeType: "canal",
      wasteKg: REFERENCE_ACTION_TOTALS.wasteKg,
      wasteBreakdown,
      wasteMeasurementMethod: "balance_suspendue",
      cigaretteButts: REFERENCE_ACTION_TOTALS.cigaretteButts,
      cigaretteButtsCondition: "propre",
      volunteersCount: REFERENCE_ACTION_TOTALS.participants,
      collectorsCount: REFERENCE_ACTION_TOTALS.participants,
      collectorsCountProvenance: "user_confirmed",
      durationMinutes: 180,
      submissionMode: "complete",
      photos,
      volunteerParticipation: { childrenCount: 0, adultCount: 22, retiredCount: 2 },
    },
  };

  const validatedPayload = createActionSchema.parse(payload);
  const contract = buildActionDataContract({
    id: REFERENCE_ACTION_ID,
    type: "action",
    status: "approved",
    source: "reference_test_fixture",
    createdAt: "2026-12-19T08:00:00.000Z",
    publishedAt: null,
    observedAt: REFERENCE_ACTION_DATE,
    locationLabel: payload.location.label,
    latitude: payload.location.latitude ?? null,
    longitude: payload.location.longitude ?? null,
    departmentCode: "75",
    departmentName: "Paris",
    wasteKg: REFERENCE_ACTION_TOTALS.wasteKg,
    cigaretteButts: REFERENCE_ACTION_TOTALS.cigaretteButts,
    volunteersCount: REFERENCE_ACTION_TOTALS.participants,
    collectorsCount: REFERENCE_ACTION_TOTALS.participants,
    durationMinutes: 180,
    eventStartTime: "09:30",
    eventEndTime: "12:30",
    actionTimezone: "Europe/Paris",
    actorName: "Collectif fictif de test",
    associationName: "La Brigade Verte · structure fictive de test",
    organizerType: "association",
    actionPhase: "post_action_complete",
    preparationData,
    placeType: "canal",
    wasteBreakdown,
    wasteMeasurementMethod: "balance_suspendue",
    volunteerParticipation,
    photos,
    manualDrawing: { kind: "polyline", coordinates: gpx.drawing.coordinates },
    geometrySource: "gpx_import",
  });

  return { payload: validatedPayload, contract, photos, gpxText: gpxResource.text, gpx };
}
