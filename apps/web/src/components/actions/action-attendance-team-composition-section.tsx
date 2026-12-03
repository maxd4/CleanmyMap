"use client";

import type { ActionAttendanceStructureSnapshot } from "@/lib/actions/participation/attendance-registry-http";
import { ActionAttendanceTeamsEditor } from "./action-attendance-teams-editor";
import { useActionAttendanceRegistry } from "./use-action-attendance-registry";

export function ActionAttendanceTeamCompositionSection({
  actionId,
  structures,
  expectedTeamCount,
  participantTotal,
  onParticipantAdded,
  onStructureMoved,
}: {
  actionId?: string | null;
  structures: ActionAttendanceStructureSnapshot[];
  expectedTeamCount: number;
  participantTotal: number;
  onParticipantAdded?: (structureKey: string) => void;
  onStructureMoved?: (sourceStructureKey: string | null, targetStructureKey: string | null) => void;
}) {
  if (!actionId) return <p role="note" data-testid="team-registry-requires-draft" className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950">
    Enregistrez le brouillon de l’action pour activer le registre privé. Cet enregistrement ne publie pas l’action.
  </p>;
  return <PersistedTeamComposition actionId={actionId} structures={structures} expectedTeamCount={expectedTeamCount} participantTotal={participantTotal} onParticipantAdded={onParticipantAdded} onStructureMoved={onStructureMoved} />;
}

function PersistedTeamComposition({
  actionId,
  structures,
  expectedTeamCount,
  participantTotal,
  onParticipantAdded,
  onStructureMoved,
}: {
  actionId: string;
  structures: ActionAttendanceStructureSnapshot[];
  expectedTeamCount: number;
  participantTotal: number;
  onParticipantAdded?: (structureKey: string) => void;
  onStructureMoved?: (sourceStructureKey: string | null, targetStructureKey: string | null) => void;
}) {
  const { snapshot, loadState, errorMessage, busyKey, mutate, refresh } = useActionAttendanceRegistry(actionId);
  if (loadState === "forbidden") return null;
  if (loadState === "error") return <div className="space-y-2" role="alert"><p className="text-sm text-rose-800">{errorMessage ?? "Le registre privé est indisponible."}</p><button type="button" className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold" onClick={() => { void refresh(); }}>Réessayer</button></div>;
  if (loadState === "loading" || !snapshot) return <p role="status" className="text-sm text-slate-700">Chargement du registre privé des équipes…</p>;
  return <ActionAttendanceTeamsEditor
    entries={snapshot.entries.filter((entry) => entry.deleted_at === null)}
    teams={snapshot.teams}
    structures={structures}
    expectedTeamCount={expectedTeamCount}
    participantTotal={participantTotal}
    errorMessage={errorMessage}
    busyKey={busyKey}
    onMutate={async (mutation) => {
      const result = await mutate(mutation);
      if (mutation.operation === "member_add" && mutation.structureKey) onParticipantAdded?.(mutation.structureKey);
      if (mutation.operation === "assign_structure") onStructureMoved?.(mutation.sourceStructureKey ?? null, mutation.structureKey ?? null);
      return result;
    }}
  />;
}
