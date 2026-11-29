import { extractParisArrondissementFromLabel } from "@/lib/geo/paris-arrondissements";
import { extractEventRefFromNotes } from "@/lib/actions/event-link";
import { toActionContract } from "@/lib/actions/unified-source/contracts";
import { isPublishedFuturePreAction } from "@/lib/actions/temporal";
import type { ActionRow } from "@/types/database";
import {
  extractZoneContextFromMetadata,
  type ZoneContext,
} from "@/lib/chat/channels";
import { findZoneWithNeighbors } from "@/lib/geo/paris-neighborhood";
import type { ActionRetrospectivePublic } from "@/lib/actions/action-retrospective-contract";
import type { PublicActionRecommendation } from "@/lib/actions/public-action-recommendations";
import type { PublicActionParticipantVisibility } from "@/lib/actions/participation/group-participation-public-projection";

type ShareDestinationChannel = "community" | "territory" | "dm";

export type ShareDestination = {
  id: string;
  channelType: ShareDestinationChannel;
  label: string;
  description: string;
  recipientId?: string;
  zoneName?: string | null;
  arrondissementId?: number | null;
};

export type ShareProfile = {
  id: string;
  display_name: string | null;
  handle: string | null;
  paris_arrondissement: number | null;
  role_label: string | null;
  metadata: Record<string, unknown> | null;
};

export type PublicActionReference = {
  id: string;
  shareKind: PublicActionShareKind;
  title: string;
  actionDate: string;
  eventStartTime: string | null;
  eventEndTime: string | null;
  locationLabel: string;
  organizerLabel: string;
  participantsExpected: number;
  durationMinutes: number;
  objective: string | null;
  route: {
    kind: "point" | "polyline" | "polygon" | "multiline";
    geojson: string;
  } | null;
  groupJoinEnabled: boolean;
  retrospective?: ActionRetrospectivePublic | null;
  retrospectivePreview?: string | null;
  recommendations?: PublicActionRecommendation[];
  participantVisibility?: PublicActionParticipantVisibility;
  event: {
    id: string;
    title: string;
    eventDate: string;
    locationLabel: string;
  } | null;
};

export type PublicActionShareKind = "invitation" | "result";

export type PublicActionEvent = NonNullable<PublicActionReference["event"]>;

const RETROSPECTIVE_PREVIEW_LIMIT = 280;

function buildRetrospectivePreview(
  retrospective: ActionRetrospectivePublic | null,
): string | null {
  if (!retrospective) return null;
  const text = [
    retrospective.thanksMessage,
    retrospective.workedWell,
    retrospective.blockers,
    retrospective.improveNextTime,
  ]
    .filter((value): value is string => Boolean(value?.trim()))
    .join(" ")
    .replace(/\s+/gu, " ")
    .trim();
  if (!text) return null;
  if (text.length <= RETROSPECTIVE_PREVIEW_LIMIT) return text;
  return `${text.slice(0, RETROSPECTIVE_PREVIEW_LIMIT - 1).trimEnd()}…`;
}

export function isShareableFutureAction(
  action: Pick<
    ActionRow,
    | "action_date"
    | "event_start_time"
    | "action_phase"
    | "status"
    | "moderation_visibility"
    | "published_at"
    | "review_state"
    | "access_mode"
  >,
  now = new Date(),
): boolean {
  return getPublicActionShareKind(action, now) === "invitation";
}

/** Public reference eligibility only; this never authorizes action discussion access. */
export function getPublicActionShareKind(
  action: Pick<
    ActionRow,
    | "action_date"
    | "event_start_time"
    | "action_phase"
    | "status"
    | "moderation_visibility"
    | "published_at"
    | "review_state"
    | "access_mode"
  >,
  now = new Date(),
): PublicActionShareKind | null {
  if (action.access_mode === "invite_link" || action.access_mode === "internal") return null;
  if (action.review_state && !["not_required", "approved"].includes(action.review_state)) return null;
  if (!action.published_at || action.moderation_visibility === "hidden") {
    return null;
  }

  if (isPublishedFuturePreAction(action, now)) {
    return "invitation";
  }

  return action.action_phase === "post_action_complete" && action.status === "approved"
    ? "result"
    : null;
}

export function isPublicActionReferenceAvailable(
  action: Pick<
    ActionRow,
    | "action_date"
    | "event_start_time"
    | "action_phase"
    | "status"
    | "moderation_visibility"
    | "published_at"
    | "review_state"
    | "access_mode"
  >,
  now = new Date(),
): boolean {
  return getPublicActionShareKind(action, now) !== null;
}

function finiteCount(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.max(0, Math.trunc(value))
    : 0;
}

function objectiveLabel(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const labels: Record<string, string> = {
    repérage: "Repérage",
    nettoyage: "Nettoyage",
    "collecte_mégots": "Collecte de mégots",
    action_mixte: "Action mixte",
    sensibilisation: "Sensibilisation",
    autre: "Autre",
  };
  return labels[value] ?? value;
}

export function buildPublicActionReference(
  row: ActionRow,
  event: PublicActionEvent | null = null,
  retrospective: ActionRetrospectivePublic | null = null,
  options: {
    recommendations?: PublicActionRecommendation[];
    participantVisibility?: PublicActionParticipantVisibility;
  } = {},
): PublicActionReference {
  const contract = toActionContract(row);
  const preparation = contract.metadata.preparationData;
  const routeGeoJson = contract.geometry.geojson;
  const route = routeGeoJson && contract.geometry.kind
    ? { kind: contract.geometry.kind, geojson: routeGeoJson }
    : null;

  return {
    id: row.id,
    shareKind:
      getPublicActionShareKind(row) ??
      (row.action_phase === "pre_action" ? "invitation" : "result"),
    title: preparation?.actionTitle?.trim() || row.location_label,
    actionDate: row.action_date,
    eventStartTime: row.event_start_time ?? null,
    eventEndTime: row.event_end_time ?? null,
    locationLabel: row.location_label,
    organizerLabel:
      contract.metadata.associationName?.trim() ||
      contract.metadata.actorName?.trim() ||
      "Organisateur",
    participantsExpected: finiteCount(
      preparation?.volunteerParticipation?.participantsCount ??
        contract.metadata.volunteersCount,
    ),
    durationMinutes: finiteCount(contract.metadata.durationMinutes),
    objective: objectiveLabel(preparation?.plannedObjective),
    route,
    groupJoinEnabled:
      contract.metadata.groupJoinEnabled === true || preparation?.groupJoinEnabled === true,
    retrospective,
    retrospectivePreview: buildRetrospectivePreview(retrospective),
    recommendations: options.recommendations ?? [],
    participantVisibility: options.participantVisibility ?? { registeredCount: 0, profiles: [] },
    event,
  };
}

export function resolveShareTerritoryDestination(
  profile: Pick<ShareProfile, "paris_arrondissement" | "metadata"> | null,
  action?: Pick<ActionRow, "location_label"> | null,
): Pick<ShareDestination, "zoneName" | "arrondissementId"> | null {
  const actionTerritory = resolveActionTerritoryDestination(action);
  if (actionTerritory) {
    return actionTerritory;
  }

  const metadataZone: ZoneContext = extractZoneContextFromMetadata(profile?.metadata ?? null);
  const zoneName = metadataZone.zoneName;
  const inferredArrondissement = zoneName
    ? extractParisArrondissementFromLabel(zoneName)
    : null;
  const arrondissementId =
    profile?.paris_arrondissement ?? metadataZone.arrondissementId ?? inferredArrondissement;

  if (zoneName && findZoneWithNeighbors(zoneName)) {
    return { zoneName, arrondissementId };
  }

  if (arrondissementId && arrondissementId >= 1 && arrondissementId <= 20) {
    return { zoneName: `${arrondissementId}e arrondissement`, arrondissementId };
  }

  return null;
}

export function resolveActionTerritoryDestination(
  action: Pick<ActionRow, "location_label"> | null | undefined,
): Pick<ShareDestination, "zoneName" | "arrondissementId"> | null {
  const locationLabel = action?.location_label?.trim();
  if (!locationLabel) {
    return null;
  }

  const arrondissementId = extractParisArrondissementFromLabel(locationLabel);
  if (arrondissementId) {
    return {
      zoneName: `${arrondissementId === 1 ? "1er" : `${arrondissementId}e`} arrondissement`,
      arrondissementId,
    };
  }

  const zone = findZoneWithNeighbors(locationLabel);
  return zone ? { zoneName: zone.name, arrondissementId: null } : null;
}

export function buildShareDestinationList(params: {
  profile: ShareProfile | null;
  action?: Pick<ActionRow, "location_label"> | null;
  dmRows: Array<{
    peer_id: string;
    peer_display_name: string | null;
    peer_handle: string | null;
  }>;
  includeTerritory?: boolean;
}): ShareDestination[] {
  const destinations: ShareDestination[] = [
    {
      id: "community",
      channelType: "community",
      label: "Communauté globale",
      description: "Conversation existante de la communauté",
    },
  ];
  const territory = resolveShareTerritoryDestination(params.profile, params.action);
  if (territory && params.includeTerritory !== false) {
    destinations.push({
      id: "territory",
      channelType: "territory",
      label: territory.zoneName ?? "Mon territoire",
      description: "Conversation territoriale existante",
      ...territory,
    });
  }

  for (const row of params.dmRows) {
    const recipientId = row.peer_id?.trim();
    if (!recipientId) continue;
    destinations.push({
      id: `dm:${recipientId}`,
      channelType: "dm",
      recipientId,
      label: row.peer_display_name?.trim() || row.peer_handle?.trim() || "Membre",
      description: "Conversation privée existante",
    });
  }

  return destinations;
}

export function eventReferenceFromAction(row: Pick<ActionRow, "notes">): string | null {
  return extractEventRefFromNotes(row.notes);
}
