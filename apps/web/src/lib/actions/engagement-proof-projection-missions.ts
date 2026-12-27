import {
  buildFieldRoleAttestedMission,
  buildSpogomiAttestedMission,
  type RawActionRow,
  type RawRoleAttestationRow,
  type RawSpogomiAttestationRow,
  type RawSpogomiEventRow,
  type RawSpogomiParticipantRow,
} from "./engagement-proof-projection.helpers";
import type { EngagementProofAttestedMission } from "./engagement-proof-projection.types";

export function collectMissionsByActionId({
  roleAttestations,
  spogomiParticipants,
  spogomiEvents,
  spogomiAttestations,
  eligibleActionsById,
  userId,
}: {
  roleAttestations: readonly RawRoleAttestationRow[];
  spogomiParticipants: readonly RawSpogomiParticipantRow[];
  spogomiEvents: readonly RawSpogomiEventRow[];
  spogomiAttestations: readonly RawSpogomiAttestationRow[];
  eligibleActionsById: Map<string, RawActionRow>;
  userId: string;
}): Map<string, EngagementProofAttestedMission[]> {
  const missionsByActionId = new Map<string, EngagementProofAttestedMission[]>();
  const seenMissionKeys = new Set<string>();
  addFieldRoleMissions(roleAttestations, eligibleActionsById, userId, missionsByActionId, seenMissionKeys);
  const participantsByEventId = indexVerifiedSpogomiParticipants(spogomiParticipants, userId);
  const eventsById = new Map(spogomiEvents.map((event) => [event.id, event]));
  addSpogomiMissions(spogomiAttestations, participantsByEventId, eventsById, eligibleActionsById, userId, missionsByActionId, seenMissionKeys);
  return sortMissionsByActionId(missionsByActionId);
}

function addFieldRoleMissions(
  attestations: readonly RawRoleAttestationRow[],
  eligibleActionsById: Map<string, RawActionRow>,
  userId: string,
  missionsByActionId: Map<string, EngagementProofAttestedMission[]>,
  seenMissionKeys: Set<string>,
): void {
  for (const row of attestations) {
    const action = eligibleActionsById.get(row.action_id);
    if (!action) continue;
    const mission = buildFieldRoleAttestedMission(row, action, userId);
    if (!mission) continue;
    const dedupeKey = `${mission.actionId}:${mission.source}:${mission.roleCode}`;
    if (seenMissionKeys.has(dedupeKey)) continue;
    seenMissionKeys.add(dedupeKey);
    appendMission(missionsByActionId, action.id, mission);
  }
}

function indexVerifiedSpogomiParticipants(
  participants: readonly RawSpogomiParticipantRow[],
  userId: string,
): Map<string, RawSpogomiParticipantRow> {
  const participantsByEventId = new Map<string, RawSpogomiParticipantRow>();
  for (const participant of participants) {
    if (
      participant.clerk_id === userId &&
      participant.account_link_status === "verified" &&
      participant.attendance_status === "present" &&
      participant.registration_status !== "withdrawn"
    ) {
      participantsByEventId.set(participant.event_id, participant);
    }
  }
  return participantsByEventId;
}

function addSpogomiMissions(
  attestations: readonly RawSpogomiAttestationRow[],
  participantsByEventId: Map<string, RawSpogomiParticipantRow>,
  eventsById: Map<string, RawSpogomiEventRow>,
  eligibleActionsById: Map<string, RawActionRow>,
  userId: string,
  missionsByActionId: Map<string, EngagementProofAttestedMission[]>,
  seenMissionKeys: Set<string>,
): void {
  for (const attestation of attestations) {
    const event = eventsById.get(attestation.event_id);
    const participant = participantsByEventId.get(attestation.event_id);
    if (!event || !participant || participant.id !== attestation.participant_id) continue;
    const actionId = typeof event.action_id === "string" ? event.action_id : "";
    const action = eligibleActionsById.get(actionId);
    if (!action) continue;
    const mission = buildSpogomiAttestedMission({ attestation, participant, event, action, userId });
    if (!mission) continue;
    const dedupeKey = `${mission.actionId}:${mission.source}:${mission.roleCode}:${mission.missionId}`;
    if (seenMissionKeys.has(dedupeKey)) continue;
    seenMissionKeys.add(dedupeKey);
    appendMission(missionsByActionId, action.id, mission);
  }
}

function appendMission(
  missionsByActionId: Map<string, EngagementProofAttestedMission[]>,
  actionId: string,
  mission: EngagementProofAttestedMission,
): void {
  missionsByActionId.set(actionId, [...(missionsByActionId.get(actionId) ?? []), mission]);
}

function sortMissionsByActionId(
  missionsByActionId: Map<string, EngagementProofAttestedMission[]>,
): Map<string, EngagementProofAttestedMission[]> {
  for (const [actionId, missions] of missionsByActionId.entries()) {
    missionsByActionId.set(
      actionId,
      [...missions].sort((left, right) =>
        `${left.actionDate}:${left.roleCode}:${left.missionId}`.localeCompare(
          `${right.actionDate}:${right.roleCode}:${right.missionId}`,
        ),
      ),
    );
  }
  return missionsByActionId;
}
