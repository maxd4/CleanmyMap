"use client";

import { Plus, X } from "lucide-react";
import { useLayoutEffect, useRef } from "react";
import { CmmButton } from "@/components/ui/cmm-button";
import { OrganizerCombobox } from "@/components/actions/organizer-combobox";
import { ORGANIZER_TYPE_OPTIONS, SPONTANEOUS_PENDING_ORGANIZER_LABEL, type OrganizerType } from "@/lib/actions/organizer-type";
import type { ActiveRole } from "@/lib/domain-language";
import type { FormState } from "../model";
import { resolveActionExpectedParticipants } from "@/lib/actions/preparation-contract";
import { ActionOrganizationalRelationsSection } from "./action-organizational-relations-section";
import { getStructureOriginColor, previewTeamComposition } from "@/lib/actions/participation/team-composition";
import { ActionAttendanceRegistryPanel } from "@/components/actions/action-attendance-registry-panel";
import { ActionAttendanceTeamCompositionSection } from "@/components/actions/action-attendance-team-composition-section";
import type { ActionAttendanceStructureSnapshot } from "@/lib/actions/participation/attendance-registry-http";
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
  actionId?: string | null;
  missingOrganizerType?: boolean;
  missingOrganizer?: boolean;
  missingVolunteersCount?: boolean;
  unifiedPreparation?: boolean;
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
  actionId,
  missingOrganizerType = false,
  missingOrganizer = false,
  missingVolunteersCount = false,
  unifiedPreparation = false,
}: Props) {
  const latestForm = useRef(form);
  useLayoutEffect(() => {
    latestForm.current = form;
  }, [form]);
  const updateLatestForm = (updates: Partial<FormState>) => {
    latestForm.current = { ...latestForm.current, ...updates };
    updateFields(updates);
  };
  const relations = form.organizationalRelations ?? {};
  const coorganizers = relations.coorganizers ?? [];
  const legacyCount = /^(0|[1-9]\d*)$/.test(form.volunteersCount) ? Number(form.volunteersCount) : undefined;
  const { primary: primaryCount, total } = resolveActionExpectedParticipants({ legacyTotal: legacyCount, relations });
  const independentCount = relations.independentExpectedParticipants ?? 0;
  const spontaneous = form.organizerType === "spontaneous";
  const forecastStructures: ActionAttendanceStructureSnapshot[] = spontaneous
    ? [{ structureKey: "00000000-0000-4000-8000-000000000002", name: "À titre individuel", organizerType: null, organizerId: null, expectedParticipants: total ?? 0, isPrimary: false, isIndependent: true }]
    : [
      { structureKey: "00000000-0000-4000-8000-000000000001", name: form.organizerName.trim() || "Structure principale", organizerType: form.organizerType || null, organizerId: form.organizerId, expectedParticipants: primaryCount ?? 0, isPrimary: true, isIndependent: false },
      ...coorganizers.map((structure) => ({ structureKey: structure.structureKey, name: structure.name.trim() || "Structure coorganisatrice", organizerType: structure.organizerType, organizerId: structure.organizerId, expectedParticipants: structure.expectedParticipants, isPrimary: false, isIndependent: false })),
      { structureKey: "00000000-0000-4000-8000-000000000002", name: "À titre individuel", organizerType: null, organizerId: null, expectedParticipants: independentCount, isPrimary: false, isIndependent: true },
    ];

  const save = (next: typeof relations) => {
    const nextRelations = {
      ...next,
      ...(next.primaryExpectedParticipants !== undefined || primaryCount !== undefined ? { primaryExpectedParticipants: next.primaryExpectedParticipants ?? primaryCount } : {}),
      independentExpectedParticipants: next.independentExpectedParticipants ?? independentCount,
    };
    const resolved = resolveActionExpectedParticipants({ legacyTotal: legacyCount, relations: nextRelations });
    updateLatestForm({ organizationalRelations: nextRelations, ...(resolved.total !== undefined && resolved.total <= 10000 ? { volunteersCount: String(resolved.total) } : {}) });
  };

  const adjustParticipantCount = (structureKey: string, delta: number) => {
    const current = latestForm.current;
    const nextRelations = { ...(current.organizationalRelations ?? {}), coorganizers: [...(current.organizationalRelations?.coorganizers ?? [])] };
    const currentTotal = Number.isFinite(Number(current.volunteersCount)) ? Number(current.volunteersCount) : 0;
    const otherOriginCounts = nextRelations.coorganizers.reduce((sum, item) => sum + item.expectedParticipants, 0) + (nextRelations.independentExpectedParticipants ?? 0);
    if (nextRelations.primaryExpectedParticipants === undefined && String(current.organizerType) !== "spontaneous") {
      nextRelations.primaryExpectedParticipants = Math.max(0, currentTotal - otherOriginCounts);
    }
    const keyPrimary = "00000000-0000-4000-8000-000000000001";
    const keyIndependent = "00000000-0000-4000-8000-000000000002";
    if (structureKey === keyPrimary) {
      const other = (nextRelations.coorganizers ?? []).reduce((sum, item) => sum + item.expectedParticipants, 0) + (nextRelations.independentExpectedParticipants ?? 0);
      nextRelations.primaryExpectedParticipants = Math.max(0, (nextRelations.primaryExpectedParticipants ?? Math.max(0, currentTotal - other)) + delta);
    } else if (structureKey === keyIndependent) {
      nextRelations.independentExpectedParticipants = Math.max(0, (nextRelations.independentExpectedParticipants ?? 0) + delta);
    } else {
      nextRelations.coorganizers = (nextRelations.coorganizers ?? []).map((item) => item.structureKey === structureKey ? { ...item, expectedParticipants: Math.max(0, item.expectedParticipants + delta) } : item);
    }
    const resolved = resolveActionExpectedParticipants({ legacyTotal: Number(current.volunteersCount) || undefined, relations: nextRelations });
    updateLatestForm({ organizationalRelations: { ...nextRelations }, ...(resolved.total !== undefined ? { volunteersCount: String(resolved.total) } : {}) });
  };
  const handleStructureMoved = (sourceStructureKey: string | null, targetStructureKey: string | null) => {
    if (sourceStructureKey === targetStructureKey) return;
    const current = latestForm.current;
    const nextRelations = { ...(current.organizationalRelations ?? {}), coorganizers: [...(current.organizationalRelations?.coorganizers ?? [])] };
    const primaryKey = "00000000-0000-4000-8000-000000000001";
    const independentKey = "00000000-0000-4000-8000-000000000002";
    const currentTotal = Number.isFinite(Number(current.volunteersCount)) ? Number(current.volunteersCount) : 0;
    const otherCounts = nextRelations.coorganizers.reduce((sum, item) => sum + item.expectedParticipants, 0) + (nextRelations.independentExpectedParticipants ?? 0);
    const change = (key: string | null, delta: number) => {
      if (!key) return;
      if (key === primaryKey) nextRelations.primaryExpectedParticipants = Math.max(0, (nextRelations.primaryExpectedParticipants ?? Math.max(0, currentTotal - otherCounts)) + delta);
      else if (key === independentKey) nextRelations.independentExpectedParticipants = Math.max(0, (nextRelations.independentExpectedParticipants ?? 0) + delta);
      else nextRelations.coorganizers = nextRelations.coorganizers.map((item) => item.structureKey === key ? { ...item, expectedParticipants: Math.max(0, item.expectedParticipants + delta) } : item);
    };
    change(sourceStructureKey ?? primaryKey, -1);
    change(targetStructureKey, 1);
    const resolved = resolveActionExpectedParticipants({ legacyTotal: Number(current.volunteersCount) || undefined, relations: nextRelations });
    updateLatestForm({ organizationalRelations: nextRelations, ...(resolved.total !== undefined ? { volunteersCount: String(resolved.total) } : {}) });
  };

  function changeOrganizerType(value: string) {
    const nextType = value as FormState["organizerType"];
    if (nextType === "spontaneous") {
      // Creation requires a positive total even while optional preparation fields remain incomplete.
      const resolvedTotal = resolveActionExpectedParticipants({ legacyTotal: legacyCount, relations }).total;
      const currentTotal = resolvedTotal !== undefined && resolvedTotal > 0 ? resolvedTotal : 1;
      updateLatestForm({
        organizerType: nextType,
        organizerTypeDrafts: form.organizerTypeDrafts,
        organizerId: null,
        organizerName: SPONTANEOUS_PENDING_ORGANIZER_LABEL,
        associationName: "Action spontanée",
        organizerReferenceStatus: null,
        organizationalRelations: {
          ...relations,
          primaryExpectedParticipants: 0,
          independentExpectedParticipants: currentTotal,
          coorganizers: [],
        },
        volunteersCount: String(currentTotal),
      });
      return;
    }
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
    updateLatestForm({
      organizerType: nextType,
      organizerTypeDrafts: drafts,
      organizerId: restored?.organizerId ?? null,
      organizerName: restored?.organizerName ?? (String(nextType) === "spontaneous"
        ? form.organizerAccounts.trim() ? SPONTANEOUS_PENDING_ORGANIZER_LABEL : form.actorName
        : ""),
      associationName: restored?.associationName ?? (String(nextType) === "spontaneous" ? "Action spontanée" : ""),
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
    updateLatestForm({
      organizerId: selection.id,
      organizerName,
      organizerReferenceStatus: selection.referenceStatus ?? null,
      ...(spontaneousAccountIds ? { organizerAccounts: spontaneousAccountIds.join(", ") } : {}),
    });
  }

  const organizerTypeField = <label className="min-w-0 text-xs font-semibold text-slate-700">Cadre global
    {organizationScoped
      ? <span className="mt-1 flex min-h-10 items-center rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-950" aria-label="Type d’organisation vérifiée">Entreprise vérifiée</span>
      : <select id="before-organizer-type" value={form.organizerType} onChange={(event) => changeOrganizerType(event.target.value)} required aria-invalid={missingOrganizerType} aria-describedby={missingOrganizerType ? "before-organizer-type-error" : undefined} className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-2 text-sm font-normal text-slate-950">
          {ORGANIZER_TYPE_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.value === "spontaneous" ? "Action spontanée sans structure organisatrice" : `Action organisée · ${option.label}`}</option>)}
        </select>}
  </label>;

  const primaryStructureFields = (
    <>
      {organizationScoped
          ? <label className="min-w-0 text-xs font-semibold text-slate-700">Structure principale<input value={organizationName ?? form.organizerName} readOnly aria-readonly="true" className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-950" /></label>
          : <div className="min-w-0"><OrganizerCombobox id="before-organizer-structure" organizerType={form.organizerType} organizerId={form.organizerId} value={form.organizerName} organizerAccountIds={parseOrganizerAccounts(form.organizerAccounts)} currentUserId={userMetadata.userId} activeRole={userMetadata.activeRole} label="Structure principale" appearance="neutral" onChange={changePrimaryOrganizer} isExistingAction={isExistingAction} required invalid={missingOrganizer} describedBy={missingOrganizer ? "before-organizer-structure-error" : undefined} /></div>}
      <label className="min-w-0 text-xs font-semibold text-slate-700">Effectif prévu · structure principale
        <input type="number" min={0} max={10000} step={1} value={primaryCount ?? ""} aria-invalid={missingVolunteersCount} onChange={(event) => { const count = parseCount(event.target.value); if (count !== undefined) save({ ...relations, primaryExpectedParticipants: count }); }} className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal text-slate-950" />
      </label>
    </>
  );

  return (
    <section aria-labelledby="action-organizing-structures-title" className="space-y-3" data-testid="organization-participant-structure">
      <h3 id="action-organizing-structures-title" className="text-sm font-bold text-emerald-950">Structure principale et coorganisatrices</h3>
      <div className="max-w-md">{organizerTypeField}</div>
      {spontaneous
        ? <div className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3 sm:grid-cols-[minmax(0,1fr)_minmax(12rem,0.6fr)] sm:items-end" data-testid="spontaneous-action-participants">
            <p className="text-sm text-slate-700">Aucune structure organisatrice n’est créée. Le créateur gère l’action sans être inscrit comme participant.</p>
            <label className="min-w-0 text-xs font-semibold text-slate-700">Nombre de participants à titre individuel
              <input aria-label="Nombre de participants de l’action spontanée" type="number" min={0} max={10000} step={1} value={total ?? 0} onChange={(event) => { const count = parseCount(event.target.value); if (count !== undefined) save({ ...relations, primaryExpectedParticipants: 0, independentExpectedParticipants: count, coorganizers: [] }); }} className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal text-slate-950" />
            </label>
          </div>
        : <>
          <div className={`grid gap-2 rounded-xl border p-2 sm:grid-cols-[minmax(9rem,0.8fr)_minmax(14rem,1.35fr)_7rem_2.5rem] sm:items-start ${getStructureOriginColor(0)}`} data-testid="primary-organizer-card">
            <label className="min-w-0 text-xs font-semibold text-slate-700">Type de structure<select aria-label="Type de structure principale" value={form.organizerType} onChange={(event) => changeOrganizerType(event.target.value)} className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-2 text-sm font-normal text-slate-950">{structureTypes.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>
            {primaryStructureFields}
            <span aria-hidden="true" className="hidden sm:block" />
          </div>
          {missingOrganizer && form.organizerType !== "spontaneous" ? <span id="before-organizer-structure-error" className="block text-xs font-medium text-rose-700">Renseignez un organisateur.</span> : null}

          {coorganizers.map((structure, index) => (
            <div key={structure.structureKey} className={`grid gap-2 rounded-xl border p-2 sm:grid-cols-[minmax(9rem,0.8fr)_minmax(14rem,1.35fr)_7rem_2.5rem] sm:items-start ${getStructureOriginColor(index + 1)}`} data-testid="coorganizer-card">
              <label className="min-w-0 text-xs font-semibold text-slate-700">Type de structure
                <select value={structure.organizerType} onChange={(event) => save({ ...relations, coorganizers: coorganizers.map((current) => current.structureKey === structure.structureKey ? { ...current, organizerType: event.target.value as Exclude<OrganizerType, "spontaneous">, organizerId: null, name: "" } : current) })} className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-2 text-sm font-normal text-slate-950">{structureTypes.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select>
              </label>
              <div className="min-w-0"><OrganizerCombobox id={`action-coorganizer-${structure.structureKey}`} organizerType={structure.organizerType} organizerId={structure.organizerId} value={structure.name} currentUserId={userMetadata.userId} activeRole={userMetadata.activeRole} isExistingAction={isExistingAction} label={`Structure coorganisatrice ${index + 1}`} appearance="neutral" onChange={(selection) => save({ ...relations, coorganizers: coorganizers.map((current) => current.structureKey === structure.structureKey ? { ...current, organizerId: selection.id, name: selection.name } : current) })} /></div>
              <label className="min-w-0 text-xs font-semibold text-slate-700">Effectif prévu<input type="number" min={0} max={10000} step={1} value={structure.expectedParticipants} onChange={(event) => { const count = parseCount(event.target.value); if (count !== undefined) save({ ...relations, coorganizers: coorganizers.map((current) => current.structureKey === structure.structureKey ? { ...current, expectedParticipants: count } : current) }); }} className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal text-slate-950" /></label>
              <button type="button" aria-label={`Retirer la structure coorganisatrice ${index + 1}`} className="inline-flex size-10 items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700" onClick={() => save({ ...relations, coorganizers: coorganizers.filter((current) => current.structureKey !== structure.structureKey) })}><X size={16} /></button>
            </div>
          ))}
          {coorganizers.length < 9 ? <CmmButton type="button" tone="secondary" size="lg" ariaLabel="Ajouter une structure coorganisatrice" className="!h-auto min-h-12 !min-w-0 max-w-full flex-nowrap gap-3 !rounded-xl !border-amber-500 whitespace-normal bg-amber-400 px-3 text-amber-950 shadow-sm hover:bg-amber-300" onClick={() => {
            const structureKey = crypto.randomUUID();
            save({ ...relations, coorganizers: [...coorganizers, { structureKey, organizerType: "association", organizerId: null, name: "", expectedParticipants: 0 }] });
          }}><Plus size={24} strokeWidth={2.5} /><span>Ajouter une structure coorganisatrice</span></CmmButton> : null}
        </>}
      {missingOrganizerType ? <span id="before-organizer-type-error" className="block text-xs font-medium text-rose-700">Sélectionnez le cadre global de l’action.</span> : null}

      {!spontaneous ? <div className="grid gap-3 border-t border-slate-200 bg-slate-100 pt-3 sm:grid-cols-[minmax(12rem,0.5fr)_minmax(0,1fr)] sm:items-end">
        <label className="text-xs font-semibold text-slate-700">Participants indépendants prévus
          <input type="number" min={0} max={10000} step={1} value={independentCount} onChange={(event) => { const count = parseCount(event.target.value); if (count !== undefined) save({ ...relations, independentExpectedParticipants: count }); }} className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal text-slate-950" />
        </label>
      </div> : null}
      <div className="grid gap-3 border-t border-slate-200 pt-3 sm:grid-cols-[minmax(12rem,0.5fr)_minmax(0,1fr)] sm:items-end">
        <p id="before-volunteers-count" tabIndex={-1} aria-invalid={missingVolunteersCount} className={`text-sm font-bold ${missingVolunteersCount ? "text-rose-700" : "text-emerald-950"}`}>Effectif prévisionnel total : <output data-testid="expected-participants-total">{total ?? "—"}</output></p>
        <label className="text-xs font-semibold text-slate-700">Nombre d’équipes souhaité<input aria-label="Nombre d’équipes souhaité" type="number" min={0} max={10000} step={1} value={relations.expectedTeamCount ?? 0} onChange={(event) => { const count = parseCount(event.target.value); if (count !== undefined) save({ ...relations, expectedTeamCount: count }); }} className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal text-slate-950" /></label>
      </div>

      <section aria-labelledby="action-team-composition-title" className="space-y-2 border-t border-slate-200 pt-3" data-testid="forecast-team-composition">
        <h4 id="action-team-composition-title" className="text-sm font-bold text-emerald-950">Composition des équipes</h4>
        <p className="text-xs text-slate-700">Les équipes sont équilibrées sur l’effectif total; les origines sont alternées lorsque possible. Une composition existante ne change qu’après confirmation explicite.</p>
        {(() => { const preview = previewTeamComposition(total ?? 0, relations.expectedTeamCount ?? 0); return <p className="rounded-lg border border-slate-200 bg-slate-50 p-2 text-sm" data-testid="team-composition-preview" aria-live="polite">{preview.valid ? (preview.sizes.length ? `${preview.sizes.join(" · ")} personne${preview.sizes.length === 1 && preview.sizes[0] === 1 ? "" : "s"} par équipe.` : `${preview.unassigned} personne${preview.unassigned === 1 ? "" : "s"} sans équipe prévue.`) : `Choisissez un nombre entre 1 et ${total ?? 0} équipes, ou 0 pour ne pas créer d’équipe.`}</p>; })()}
        {!spontaneous && form.recordType === "action" ? <ActionOrganizationalRelationsSection form={form} updateField={(key, value) => updateLatestForm({ [key]: value } as Partial<FormState>)} embedded /> : null}
        {form.recordType === "action" ? unifiedPreparation
          ? actionId
            ? <ActionAttendanceRegistryPanel actionId={actionId} mode="preparation" showEquipmentNeeds={false} plannedStructures={forecastStructures} expectedTeamCount={relations.expectedTeamCount ?? 0} participantTotal={total ?? 0} onParticipantAdded={(structureKey) => adjustParticipantCount(structureKey, 1)} onStructureMoved={handleStructureMoved} />
            : <p role="note" data-testid="team-registry-requires-draft" className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950">Enregistrez le brouillon de l’action pour activer le registre privé. Cet enregistrement ne publie pas l’action.</p>
          : <ActionAttendanceTeamCompositionSection actionId={actionId} structures={forecastStructures} expectedTeamCount={relations.expectedTeamCount ?? 0} participantTotal={total ?? 0} onParticipantAdded={(structureKey) => adjustParticipantCount(structureKey, 1)} onStructureMoved={handleStructureMoved} />
          : null}
      </section>

    </section>
  );
}
