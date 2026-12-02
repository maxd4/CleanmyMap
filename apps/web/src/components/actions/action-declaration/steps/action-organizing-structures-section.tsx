"use client";

import { Plus, X } from "lucide-react";
import { OrganizerCombobox } from "@/components/actions/organizer-combobox";
import { ORGANIZER_TYPE_OPTIONS, type OrganizerType } from "@/lib/actions/organizer-type";
import type { ActiveRole } from "@/lib/domain-language";
import type { FormState } from "../model";

type Props = {
  form: FormState;
  updateFields: (updates: Partial<FormState>) => void;
  userMetadata: { userId: string; activeRole?: ActiveRole; displayName?: string; handle?: string; username?: string };
  isExistingAction?: boolean;
};

const structureTypes = ORGANIZER_TYPE_OPTIONS.filter(({ value }) => value !== "spontaneous");

function positiveCount(value: unknown): number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : 0;
}

export function ActionOrganizingStructuresSection({ form, updateFields, userMetadata, isExistingAction = false }: Props) {
  const relations = form.organizationalRelations ?? {};
  const coorganizers = relations.coorganizers ?? [];
  const primaryCount = positiveCount(relations.primaryExpectedParticipants ?? Number(form.volunteersCount));
  const independentCount = positiveCount(relations.independentExpectedParticipants);
  const total = primaryCount + independentCount + coorganizers.reduce((sum, item) => sum + positiveCount(item.expectedParticipants), 0);

  const save = (next: typeof relations) => {
    const nextRelations = {
      ...next,
      primaryExpectedParticipants: positiveCount(next.primaryExpectedParticipants ?? primaryCount),
      independentExpectedParticipants: positiveCount(next.independentExpectedParticipants ?? independentCount),
    };
    const nextTotal = positiveCount(nextRelations.primaryExpectedParticipants)
      + positiveCount(nextRelations.independentExpectedParticipants)
      + (nextRelations.coorganizers ?? []).reduce((sum, item) => sum + positiveCount(item.expectedParticipants), 0);
    updateFields({ organizationalRelations: nextRelations, volunteersCount: String(nextTotal) });
  };

  return (
    <section aria-labelledby="action-organizing-structures-title" className="space-y-3 border-t border-emerald-100 pt-4">
      <div className="flex items-center justify-between gap-3">
        <h3 id="action-organizing-structures-title" className="text-sm font-bold text-emerald-950">Participants et coorganisateurs</h3>
        {coorganizers.length < 9 ? <button type="button" aria-label="Ajouter une structure coorganisatrice" className="inline-flex size-9 items-center justify-center rounded-full bg-amber-400 text-amber-950 hover:bg-amber-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600" onClick={() => {
          const structureKey = crypto.randomUUID();
          save({ ...relations, coorganizers: [...coorganizers, { structureKey, organizerType: "association", organizerId: null, name: "", expectedParticipants: 0 }] });
        }}><Plus size={18} /></button> : null}
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-xs font-semibold text-slate-700">Effectif prévu · {form.organizerType === "spontaneous" ? "compte personnel" : "structure principale"}
          <input type="number" min={0} max={10000} step={1} value={primaryCount} onChange={(event) => save({ ...relations, primaryExpectedParticipants: positiveCount(Number(event.target.value)) })} className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal text-slate-950" />
        </label>
        <label className="text-xs font-semibold text-slate-700">Participants indépendants prévus
          <input type="number" min={0} max={10000} step={1} value={independentCount} onChange={(event) => save({ ...relations, independentExpectedParticipants: positiveCount(Number(event.target.value)) })} className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal text-slate-950" />
        </label>
      </div>

      {coorganizers.map((structure, index) => (
        <div key={structure.structureKey} className="grid gap-2 rounded-lg bg-slate-50 p-2 sm:grid-cols-[minmax(9rem,0.7fr)_minmax(14rem,1.5fr)_8rem_auto] sm:items-end">
          <label className="text-xs font-semibold text-slate-700">Type de structure
            <select value={structure.organizerType} onChange={(event) => save({ ...relations, coorganizers: coorganizers.map((current) => current.structureKey === structure.structureKey ? { ...current, organizerType: event.target.value as Exclude<OrganizerType, "spontaneous">, organizerId: null, name: "" } : current) })} className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-2 text-sm font-normal text-slate-950">
              {structureTypes.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          </label>
          <div className="min-w-0"><OrganizerCombobox id={`action-coorganizer-${structure.structureKey}`} organizerType={structure.organizerType} organizerId={structure.organizerId} value={structure.name} currentUserId={userMetadata.userId} activeRole={userMetadata.activeRole} isExistingAction={isExistingAction} label={`Structure coorganisatrice ${index + 1}`} appearance="neutral" onChange={(selection) => save({ ...relations, coorganizers: coorganizers.map((current) => current.structureKey === structure.structureKey ? { ...current, organizerId: selection.id, name: selection.name } : current) })} /></div>
          <label className="text-xs font-semibold text-slate-700">Effectif prévu
            <input type="number" min={0} max={10000} step={1} value={positiveCount(structure.expectedParticipants)} onChange={(event) => save({ ...relations, coorganizers: coorganizers.map((current) => current.structureKey === structure.structureKey ? { ...current, expectedParticipants: positiveCount(Number(event.target.value)) } : current) })} className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal text-slate-950" />
          </label>
          <button type="button" aria-label={`Retirer la structure coorganisatrice ${index + 1}`} className="inline-flex size-10 items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700" onClick={() => save({ ...relations, coorganizers: coorganizers.filter((current) => current.structureKey !== structure.structureKey) })}><X size={16} /></button>
        </div>
      ))}

      <p className="text-sm font-semibold text-emerald-950">Effectif prévisionnel total : {total}</p>
    </section>
  );
}
