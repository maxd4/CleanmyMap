"use client";

import { Plus, X } from "lucide-react";
import { CmmButton } from "@/components/ui/cmm-button";
import { OrganizerCombobox } from "@/components/actions/organizer-combobox";
import { ORGANIZER_TYPE_OPTIONS, SPONTANEOUS_PENDING_ORGANIZER_LABEL, type OrganizerType } from "@/lib/actions/organizer-type";
import type { ActiveRole } from "@/lib/domain-language";
import type { FormState } from "../model";
import { resolveActionExpectedParticipants } from "@/lib/actions/preparation-contract";
import {
  mergeOrganizerAccountSelection,
  parseOrganizerAccounts,
  preserveSpontaneousOrganizerName,
} from "../payload";

type Props = {
  form: FormState;
  updateFields: (updates: Partial<FormState>) => void;
  userMetadata: { userId: string; activeRole?: ActiveRole; displayName?: string; handle?: string; username?: string };
  isExistingAction?: boolean;
  organizationScoped?: boolean;
  organizationName?: string;
  missingOrganizerType?: boolean;
  missingOrganizer?: boolean;
  missingVolunteersCount?: boolean;
};

const structureTypes = ORGANIZER_TYPE_OPTIONS.filter(({ value }) => value !== "spontaneous");

function parseCount(value: string): number | undefined {
  if (!/^(0|[1-9]\d*)$/.test(value)) return undefined;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= 0 && parsed <= 10000 ? parsed : undefined;
}

export function ActionOrganizingStructuresSection({
  form,
  updateFields,
  userMetadata,
  isExistingAction = false,
  organizationScoped = false,
  organizationName,
  missingOrganizerType = false,
  missingOrganizer = false,
  missingVolunteersCount = false,
}: Props) {
  const relations = form.organizationalRelations ?? {};
  const coorganizers = relations.coorganizers ?? [];
  const legacyCount = /^(0|[1-9]\d*)$/.test(form.volunteersCount) ? Number(form.volunteersCount) : undefined;
  const { primary: primaryCount, total } = resolveActionExpectedParticipants({ legacyTotal: legacyCount, relations });
  const independentCount = relations.independentExpectedParticipants ?? 0;
  const creatorDisplayName = userMetadata.displayName?.trim() || userMetadata.handle?.trim() || userMetadata.username?.trim() || userMetadata.userId;
  const creatorHandle = userMetadata.handle?.trim() || userMetadata.username?.trim();

  const save = (next: typeof relations) => {
    const nextRelations = {
      ...next,
      ...(next.primaryExpectedParticipants !== undefined ? { primaryExpectedParticipants: next.primaryExpectedParticipants } : {}),
      independentExpectedParticipants: next.independentExpectedParticipants ?? independentCount,
    };
    const resolved = resolveActionExpectedParticipants({ legacyTotal: legacyCount, relations: nextRelations });
    updateFields({ organizationalRelations: nextRelations, ...(resolved.total !== undefined && resolved.total <= 10000 ? { volunteersCount: String(resolved.total) } : {}) });
  };

  function changeOrganizerType(value: string) {
    const nextType = value as FormState["organizerType"];
    const drafts = {
      ...form.organizerTypeDrafts,
      ...(form.organizerType ? {
        [form.organizerType]: {
          organizerId: form.organizerId,
          organizerName: form.organizerName,
          associationName: form.associationName,
          ...(form.organizerReferenceStatus ? { organizerReferenceStatus: form.organizerReferenceStatus } : {}),
        },
      } : {}),
    };
    const restored = nextType ? drafts[nextType] : undefined;
    updateFields({
      organizerType: nextType,
      organizerTypeDrafts: drafts,
      organizerId: restored?.organizerId ?? null,
      organizerName: restored?.organizerName ?? (nextType === "spontaneous"
        ? form.organizerAccounts.trim() ? SPONTANEOUS_PENDING_ORGANIZER_LABEL : form.actorName
        : ""),
      associationName: restored?.associationName ?? (nextType === "spontaneous" ? "Action spontanée" : ""),
      organizerReferenceStatus: restored?.organizerReferenceStatus ?? null,
    });
  }

  function changePrimaryOrganizer(selection: { id: string | null; name: string; accountIds?: string[]; referenceStatus?: FormState["organizerReferenceStatus"] }) {
    const spontaneousAccountIds = form.organizerType === "spontaneous"
      ? mergeOrganizerAccountSelection(form.organizerAccounts, selection.accountIds, {
          persistedPrimaryId: isExistingAction ? parseOrganizerAccounts(form.organizerAccounts)[0] : undefined,
        })
      : null;
    const selectedAccountId = parseOrganizerAccounts((selection.accountIds ?? []).join(", "))[0];
    const selectedAccountWasAccepted = !selectedAccountId || spontaneousAccountIds?.includes(selectedAccountId);
    const persistedPrimaryId = isExistingAction ? parseOrganizerAccounts(form.organizerAccounts)[0] : undefined;
    let organizerName = selection.name;
    if (form.organizerType === "spontaneous" && spontaneousAccountIds) {
      organizerName = persistedPrimaryId && selectedAccountId !== persistedPrimaryId
        ? form.organizerName.trim() && form.organizerName !== SPONTANEOUS_PENDING_ORGANIZER_LABEL ? form.organizerName.trim() : SPONTANEOUS_PENDING_ORGANIZER_LABEL
        : preserveSpontaneousOrganizerName(form.organizerName, selectedAccountWasAccepted ? selection.name : SPONTANEOUS_PENDING_ORGANIZER_LABEL, spontaneousAccountIds);
    }
    updateFields({
      organizerId: selection.id,
      organizerName,
      organizerReferenceStatus: selection.referenceStatus ?? null,
      ...(spontaneousAccountIds ? { organizerAccounts: spontaneousAccountIds.join(", ") } : {}),
    });
  }

  const primaryStructureFields = (
    <>
      <label className="min-w-0 text-xs font-semibold text-slate-700">Type de structure
        {organizationScoped
          ? <span className="mt-1 flex min-h-10 items-center rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-950" aria-label="Type d’organisation vérifiée">Entreprise vérifiée</span>
          : <select id="before-organizer-type" value={form.organizerType} onChange={(event) => changeOrganizerType(event.target.value)} required aria-invalid={missingOrganizerType} aria-describedby={missingOrganizerType ? "before-organizer-type-error" : undefined} className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-2 text-sm font-normal text-slate-950">
              {ORGANIZER_TYPE_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>}
      </label>
      {form.organizerType === "spontaneous"
        ? <div className="min-w-0"><span className="text-xs font-semibold text-slate-700">Compte personnel</span><div className="mt-1 flex min-h-10 items-center rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-950" data-testid="personal-primary-organizer">{creatorDisplayName}{creatorHandle ? <span className="ml-2 text-xs font-normal text-slate-600">@{creatorHandle}</span> : null}</div></div>
        : organizationScoped
          ? <label className="min-w-0 text-xs font-semibold text-slate-700">Structure principale<input value={organizationName ?? form.organizerName} readOnly aria-readonly="true" className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-950" /></label>
          : <div className="min-w-0"><OrganizerCombobox id="before-organizer-structure" organizerType={form.organizerType} organizerId={form.organizerId} value={form.organizerName} organizerAccountIds={parseOrganizerAccounts(form.organizerAccounts)} currentUserId={userMetadata.userId} activeRole={userMetadata.activeRole} label="Structure principale" appearance="neutral" onChange={changePrimaryOrganizer} isExistingAction={isExistingAction} required invalid={missingOrganizer} describedBy={missingOrganizer ? "before-organizer-structure-error" : undefined} /></div>}
      <label className="min-w-0 text-xs font-semibold text-slate-700">Effectif prévu · {form.organizerType === "spontaneous" ? "compte personnel" : "structure principale"}
        <input type="number" min={0} max={10000} step={1} value={primaryCount ?? ""} aria-invalid={missingVolunteersCount} onChange={(event) => { const count = parseCount(event.target.value); if (count !== undefined) save({ ...relations, primaryExpectedParticipants: count }); }} className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal text-slate-950" />
      </label>
    </>
  );

  return (
    <section aria-labelledby="action-organizing-structures-title" className="space-y-3" data-testid="organization-participant-structure">
      <h3 id="action-organizing-structures-title" className="text-sm font-bold text-emerald-950">Structure principale et coorganisatrices</h3>
      <div className="grid gap-2 rounded-xl border border-slate-200 bg-slate-50 p-2 sm:grid-cols-[minmax(9rem,0.8fr)_minmax(14rem,1.35fr)_8rem_2.5rem] sm:items-start" data-testid="primary-organizer-card">
        {primaryStructureFields}
        <span aria-hidden="true" className="hidden sm:block" />
      </div>
      {missingOrganizerType ? <span id="before-organizer-type-error" className="block text-xs font-medium text-rose-700">Sélectionnez un type de structure.</span> : null}
      {missingOrganizer && form.organizerType !== "spontaneous" ? <span id="before-organizer-structure-error" className="block text-xs font-medium text-rose-700">Renseignez un organisateur.</span> : null}

      {coorganizers.map((structure, index) => (
        <div key={structure.structureKey} className="grid gap-2 rounded-xl border border-slate-200 bg-slate-50 p-2 sm:grid-cols-[minmax(9rem,0.8fr)_minmax(14rem,1.35fr)_8rem_2.5rem] sm:items-start" data-testid="coorganizer-card">
          <label className="min-w-0 text-xs font-semibold text-slate-700">Type de structure
            <select value={structure.organizerType} onChange={(event) => save({ ...relations, coorganizers: coorganizers.map((current) => current.structureKey === structure.structureKey ? { ...current, organizerType: event.target.value as Exclude<OrganizerType, "spontaneous">, organizerId: null, name: "" } : current) })} className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-2 text-sm font-normal text-slate-950">
              {structureTypes.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          </label>
          <div className="min-w-0"><OrganizerCombobox id={`action-coorganizer-${structure.structureKey}`} organizerType={structure.organizerType} organizerId={structure.organizerId} value={structure.name} currentUserId={userMetadata.userId} activeRole={userMetadata.activeRole} isExistingAction={isExistingAction} label={`Structure coorganisatrice ${index + 1}`} appearance="neutral" onChange={(selection) => save({ ...relations, coorganizers: coorganizers.map((current) => current.structureKey === structure.structureKey ? { ...current, organizerId: selection.id, name: selection.name } : current) })} /></div>
          <label className="min-w-0 text-xs font-semibold text-slate-700">Effectif prévu
            <input type="number" min={0} max={10000} step={1} value={structure.expectedParticipants} onChange={(event) => { const count = parseCount(event.target.value); if (count !== undefined) save({ ...relations, coorganizers: coorganizers.map((current) => current.structureKey === structure.structureKey ? { ...current, expectedParticipants: count } : current) }); }} className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal text-slate-950" />
          </label>
          <button type="button" aria-label={`Retirer la structure coorganisatrice ${index + 1}`} className="inline-flex size-10 items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700" onClick={() => save({ ...relations, coorganizers: coorganizers.filter((current) => current.structureKey !== structure.structureKey) })}><X size={16} /></button>
        </div>
      ))}
      {coorganizers.length < 9 ? <CmmButton type="button" tone="secondary" size="lg" ariaLabel="Ajouter une structure coorganisatrice" className="!h-auto min-h-12 !min-w-0 max-w-full flex-nowrap gap-3 !rounded-xl !border-amber-500 !bg-amber-400 whitespace-normal px-3 !text-amber-950 shadow-sm hover:!bg-amber-300" onClick={() => {
        const structureKey = crypto.randomUUID();
        save({ ...relations, coorganizers: [...coorganizers, { structureKey, organizerType: "association", organizerId: null, name: "", expectedParticipants: 0 }] });
      }}><Plus size={24} strokeWidth={2.5} /><span>Ajouter une structure coorganisatrice</span></CmmButton> : null}

      <div className="grid gap-3 border-t border-slate-200 pt-3 sm:grid-cols-[minmax(12rem,0.5fr)_minmax(0,1fr)] sm:items-end">
        <label className="text-xs font-semibold text-slate-700">Participants indépendants prévus
          <input type="number" min={0} max={10000} step={1} value={independentCount} onChange={(event) => { const count = parseCount(event.target.value); if (count !== undefined) save({ ...relations, independentExpectedParticipants: count }); }} className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal text-slate-950" />
        </label>
        <p id="before-volunteers-count" tabIndex={-1} aria-invalid={missingVolunteersCount} className={`text-sm font-bold ${missingVolunteersCount ? "text-rose-700" : "text-emerald-950"}`}>
          Effectif prévisionnel total : <output data-testid="expected-participants-total">{total ?? "—"}</output>
        </p>
      </div>

    </section>
  );
}
