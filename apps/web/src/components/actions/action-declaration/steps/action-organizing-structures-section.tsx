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
import { collectionStructureOptions, collectionStructureShares } from "@/lib/actions/participation/collection-structures";
import { useCollectionDirectoryIdentities } from "@/lib/actions/participation/use-collection-directory-identities";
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

function buildOrganizerTypeUpdates(nextValue: string, form: FormState, legacyCount: number | undefined): Partial<FormState> {
  const nextType = nextValue as FormState["organizerType"];
  const relations = form.organizationalRelations ?? {};
  if (nextType === "spontaneous") {
    const resolvedTotal = resolveActionExpectedParticipants({ legacyTotal: legacyCount, relations }).total;
    const currentTotal = resolvedTotal !== undefined && resolvedTotal > 0 ? resolvedTotal : 1;
    return {
      organizerType: nextType,
      cleanmymapCollaborationDeclared: false,
      organizerTypeDrafts: form.organizerTypeDrafts,
      organizerId: null,
      organizerName: SPONTANEOUS_PENDING_ORGANIZER_LABEL,
      associationName: "Action spontanée",
      organizerReferenceStatus: null,
      organizationalRelations: { ...relations, primaryExpectedParticipants: 0, independentExpectedParticipants: currentTotal, coorganizers: [] },
      volunteersCount: String(currentTotal),
    };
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
  const spontaneousFallback = String(nextType) === "spontaneous";
  return {
    organizerType: nextType,
    organizerTypeDrafts: drafts,
    organizerId: restored?.organizerId ?? null,
    organizerName: restored?.organizerName ?? (spontaneousFallback
      ? form.organizerAccounts.trim() ? SPONTANEOUS_PENDING_ORGANIZER_LABEL : form.actorName
      : ""),
    associationName: restored?.associationName ?? (spontaneousFallback ? "Action spontanée" : ""),
    organizerReferenceStatus: restored?.organizerReferenceStatus ?? null,
  };
}

function buildPrimaryOrganizerUpdates(
  form: FormState,
  selection: { id: string | null; name: string; accountIds?: string[]; referenceStatus?: FormState["organizerReferenceStatus"] },
  isExistingAction: boolean,
): Partial<FormState> {
  const persistedPrimaryId = isExistingAction ? parseOrganizerAccounts(form.organizerAccounts)[0] : undefined;
  const spontaneousAccountIds = form.organizerType === "spontaneous"
    ? mergeOrganizerAccountSelection(form.organizerAccounts, selection.accountIds, { persistedPrimaryId })
    : null;
  const selectedAccountId = parseOrganizerAccounts((selection.accountIds ?? []).join(", "))[0];
  const selectedAccountWasAccepted = !selectedAccountId || spontaneousAccountIds?.includes(selectedAccountId);
  const preservePersistedName = persistedPrimaryId && selectedAccountId !== persistedPrimaryId;
  const organizerName = form.organizerType !== "spontaneous" || !spontaneousAccountIds
    ? selection.name
    : preservePersistedName
      ? form.organizerName.trim() && form.organizerName !== SPONTANEOUS_PENDING_ORGANIZER_LABEL ? form.organizerName.trim() : SPONTANEOUS_PENDING_ORGANIZER_LABEL
      : preserveSpontaneousOrganizerName(form.organizerName, selectedAccountWasAccepted ? selection.name : SPONTANEOUS_PENDING_ORGANIZER_LABEL, spontaneousAccountIds);
  return {
    organizerId: selection.id,
    organizerName,
    organizerReferenceStatus: selection.referenceStatus ?? null,
    ...(spontaneousAccountIds ? { organizerAccounts: spontaneousAccountIds.join(", ") } : {}),
  };
}

function parseCount(value: string): number | undefined {
  if (!/^(0|[1-9]\d*)$/.test(value)) return undefined;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= 0 && parsed <= 10000 ? parsed : undefined;
}

type StructureRelations = NonNullable<FormState["organizationalRelations"]>;
type CoorganizerList = NonNullable<StructureRelations["coorganizers"]>;

function ActionOrganizerStructureEditor({ form, relations, coorganizers, spontaneous, total, organizationScoped, organizationName,
  userMetadata, isExistingAction, missingOrganizerType, missingOrganizer, save, onOrganizerTypeChange, onPrimaryOrganizerChange }: {
  form: FormState;
  relations: StructureRelations;
  coorganizers: CoorganizerList;
  spontaneous: boolean;
  total: number | undefined;
  organizationScoped: boolean;
  organizationName?: string;
  userMetadata: Props["userMetadata"];
  isExistingAction: boolean;
  missingOrganizerType: boolean;
  missingOrganizer: boolean;
  save: (next: StructureRelations) => void;
  onOrganizerTypeChange: (value: string) => void;
  onPrimaryOrganizerChange: (selection: { id: string | null; name: string; accountIds?: string[]; referenceStatus?: FormState["organizerReferenceStatus"] }) => void;
}) {
  return <>
    <div className="max-w-md"><label className="min-w-0 text-xs font-semibold text-slate-700">Cadre global
      {organizationScoped
        ? <span className="mt-1 flex min-h-10 items-center rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-950" aria-label="Type d’organisation vérifiée">Entreprise vérifiée</span>
        : <select id="before-organizer-type" value={form.organizerType} onChange={(event) => onOrganizerTypeChange(event.target.value)} required aria-invalid={missingOrganizerType} aria-describedby={missingOrganizerType ? "before-organizer-type-error" : undefined} className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-2 text-sm font-normal text-slate-950">
            {ORGANIZER_TYPE_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.value === "spontaneous" ? "Action spontanée sans structure organisatrice" : `Action organisée · ${option.label}`}</option>)}
          </select>}
    </label></div>
    {spontaneous
      ? <div className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3 sm:grid-cols-[minmax(0,1fr)_minmax(12rem,0.6fr)] sm:items-end" data-testid="spontaneous-action-participants">
          <p className="text-sm text-slate-700">Aucune structure organisatrice n’est créée. Le créateur gère l’action sans être inscrit comme participant.</p>
          <label className="min-w-0 text-xs font-semibold text-slate-700">Nombre de participants à titre individuel
            <input aria-label="Nombre de participants de l’action spontanée" type="number" min={0} max={10000} step={1} value={total ?? 0} onChange={(event) => { const count = parseCount(event.target.value); if (count !== undefined) save({ ...relations, primaryExpectedParticipants: 0, independentExpectedParticipants: count, coorganizers: [] }); }} className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal text-slate-950" />
          </label>
        </div>
      : <>
        <div className={`grid gap-2 rounded-xl border p-2 sm:grid-cols-[minmax(9rem,0.8fr)_minmax(14rem,1.35fr)_2.5rem] sm:items-start ${getStructureOriginColor(0)}`} data-testid="primary-organizer-card">
          <label className="min-w-0 text-xs font-semibold text-slate-700">Type de structure<select aria-label="Type de structure principale" value={form.organizerType} onChange={(event) => onOrganizerTypeChange(event.target.value)} className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-2 text-sm font-normal text-slate-950">{structureTypes.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>
          {organizationScoped
            ? <label className="min-w-0 text-xs font-semibold text-slate-700">Structure principale<input value={organizationName ?? form.organizerName} readOnly aria-readonly="true" className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-950" /></label>
            : <div className="min-w-0"><OrganizerCombobox id="before-organizer-structure" organizerType={form.organizerType} organizerId={form.organizerId} value={form.organizerName} organizerAccountIds={parseOrganizerAccounts(form.organizerAccounts)} currentUserId={userMetadata.userId} activeRole={userMetadata.activeRole} label="Structure principale" appearance="neutral" onChange={onPrimaryOrganizerChange} isExistingAction={isExistingAction} required invalid={missingOrganizer} describedBy={missingOrganizer ? "before-organizer-structure-error" : undefined} /></div>}
          <span aria-hidden="true" className="hidden sm:block" />
        </div>
        {missingOrganizer && form.organizerType !== "spontaneous" ? <span id="before-organizer-structure-error" className="block text-xs font-medium text-rose-700">Renseignez un organisateur.</span> : null}
        {coorganizers.map((structure, index) => <div key={structure.structureKey} className={`grid gap-2 rounded-xl border p-2 sm:grid-cols-[minmax(9rem,0.8fr)_minmax(14rem,1.35fr)_2.5rem] sm:items-start ${getStructureOriginColor(index + 1)}`} data-testid="coorganizer-card">
          <label className="min-w-0 text-xs font-semibold text-slate-700">Type de structure
            <select value={structure.organizerType} onChange={(event) => save({ ...relations, coorganizers: coorganizers.map((current) => current.structureKey === structure.structureKey ? { ...current, organizerType: event.target.value as Exclude<OrganizerType, "spontaneous">, organizerId: null, name: "" } : current) })} className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-2 text-sm font-normal text-slate-950">{structureTypes.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select>
          </label>
          <div className="min-w-0"><OrganizerCombobox id={`action-coorganizer-${structure.structureKey}`} organizerType={structure.organizerType} organizerId={structure.organizerId} value={structure.name} currentUserId={userMetadata.userId} activeRole={userMetadata.activeRole} isExistingAction={isExistingAction} label={`Structure coorganisatrice ${index + 1}`} appearance="neutral" onChange={(selection) => save({ ...relations, coorganizers: coorganizers.map((current) => current.structureKey === structure.structureKey ? { ...current, organizerId: selection.id, name: selection.name } : current) })} /></div>
          <button type="button" aria-label={`Retirer la structure coorganisatrice ${index + 1}`} className="inline-flex size-10 items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700" onClick={() => save({ ...relations, coorganizers: coorganizers.filter((current) => current.structureKey !== structure.structureKey) })}><X size={16} /></button>
        </div>)}
        {coorganizers.length < 9 ? <CmmButton type="button" tone="secondary" size="lg" ariaLabel="Ajouter une structure coorganisatrice" className="!h-auto min-h-12 !min-w-0 max-w-full flex-nowrap gap-3 !rounded-xl !border-amber-500 whitespace-normal bg-amber-400 px-3 text-amber-950 shadow-sm hover:bg-amber-300" onClick={() => save({ ...relations, coorganizers: [...coorganizers, { structureKey: crypto.randomUUID(), organizerType: "association", organizerId: null, name: "", expectedParticipants: 0 }] })}><Plus size={24} strokeWidth={2.5} /><span>Ajouter une structure coorganisatrice</span></CmmButton> : null}
      </>}
    {missingOrganizerType ? <span id="before-organizer-type-error" className="block text-xs font-medium text-rose-700">Sélectionnez le cadre global de l’action.</span> : null}
  </>;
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
  const spontaneous = form.organizerType === "spontaneous";
  const directory = useCollectionDirectoryIdentities(form.organizerId, relations);
  const forecastStructures: ActionAttendanceStructureSnapshot[] = collectionStructureShares(collectionStructureOptions(form.organizerName, spontaneous, relations, { primaryOrganizerId: form.organizerId, resolvedDirectoryEntryIdsByOrganizerId: directory.identities }), directory.ready ? relations.collectionContributorKeys : [])
    .map(({ key, name, role }) => ({ structureKey: key, name, organizerType: null, organizerId: null, expectedParticipants: 0, isPrimary: role === "organizer", isIndependent: false, isCollectionContributor: true }));

  const save = (next: typeof relations) => {
    const nextRelations = {
      ...next,
      ...(next.primaryExpectedParticipants !== undefined || primaryCount !== undefined ? { primaryExpectedParticipants: next.primaryExpectedParticipants ?? primaryCount } : {}),
      independentExpectedParticipants: next.independentExpectedParticipants ?? relations.independentExpectedParticipants ?? 0,
    };
    const resolved = resolveActionExpectedParticipants({ legacyTotal: legacyCount, relations: nextRelations });
    updateLatestForm({ organizationalRelations: nextRelations, ...(resolved.total !== undefined && resolved.total <= 10000 ? { volunteersCount: String(resolved.total) } : {}) });
  };

  const recordAddedParticipant = () => {
    const current = latestForm.current;
    const currentRelations = current.organizationalRelations ?? {};
    const count = resolveActionExpectedParticipants({ legacyTotal: parseCount(current.volunteersCount), relations: currentRelations }).total;
    if (count === undefined || count >= 10000) return;
    updateLatestForm({
      organizationalRelations: { ...currentRelations, primaryExpectedParticipants: 0, independentExpectedParticipants: count + 1, coorganizers: (currentRelations.coorganizers ?? []).map((item) => ({ ...item, expectedParticipants: 0 })) },
      volunteersCount: String(count + 1),
    });
  };

  function changeOrganizerType(value: string) {
    updateLatestForm(buildOrganizerTypeUpdates(value, form, legacyCount));
  }

  function changePrimaryOrganizer(selection: { id: string | null; name: string; accountIds?: string[]; referenceStatus?: FormState["organizerReferenceStatus"] }) {
    updateLatestForm(buildPrimaryOrganizerUpdates(form, selection, isExistingAction));
  }

  return (
    <section aria-labelledby="action-organizing-structures-title" className="space-y-3" data-testid="organization-participant-structure">
      <h3 id="action-organizing-structures-title" className="text-sm font-bold text-emerald-950">Structure principale et coorganisatrices</h3>
      <ActionOrganizerStructureEditor form={form} relations={relations} coorganizers={coorganizers} spontaneous={spontaneous}
        total={total} organizationScoped={organizationScoped} organizationName={organizationName} userMetadata={userMetadata}
        isExistingAction={isExistingAction} missingOrganizerType={missingOrganizerType} missingOrganizer={missingOrganizer}
        save={save} onOrganizerTypeChange={changeOrganizerType} onPrimaryOrganizerChange={changePrimaryOrganizer} />
      <div className="grid gap-3 border-t border-slate-200 pt-3 sm:grid-cols-[minmax(12rem,0.5fr)_minmax(0,1fr)] sm:items-end">
        {!spontaneous ? <label className="text-xs font-semibold text-slate-700">Effectif prévisionnel global
          <input aria-label="Effectif prévisionnel global" type="number" min={0} max={10000} step={1} value={total ?? 0} onChange={(event) => {
            const count = parseCount(event.target.value);
            if (count !== undefined) save({ ...relations, primaryExpectedParticipants: 0, independentExpectedParticipants: count, coorganizers: coorganizers.map((item) => ({ ...item, expectedParticipants: 0 })) });
          }} className="mt-1 min-h-10 w-full rounded-lg border bg-white px-3 text-sm" />
        </label> : null}
        <p id="before-volunteers-count" tabIndex={-1} aria-invalid={missingVolunteersCount} className={`text-sm font-bold ${missingVolunteersCount ? "text-rose-700" : "text-emerald-950"}`}>Effectif prévisionnel total : <output data-testid="expected-participants-total">{total ?? "—"}</output></p>
        <label className="text-xs font-semibold text-slate-700">Nombre d’équipes souhaité<input aria-label="Nombre d’équipes souhaité" type="number" min={0} max={10000} step={1} value={relations.expectedTeamCount ?? 0} onChange={(event) => { const count = parseCount(event.target.value); if (count !== undefined) save({ ...relations, expectedTeamCount: count }); }} className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal text-slate-950" /></label>
      </div>

      <section aria-labelledby="action-team-composition-title" className="space-y-2 border-t border-slate-200 pt-3" data-testid="forecast-team-composition">
        <h4 id="action-team-composition-title" className="text-sm font-bold text-emerald-950">Composition des équipes</h4>
        <p className="text-xs text-slate-700">Les équipes sont équilibrées sur l’effectif total; les origines sont alternées lorsque possible. Une composition existante ne change qu’après confirmation explicite.</p>
        {(() => { const preview = previewTeamComposition(total ?? 0, relations.expectedTeamCount ?? 0); return <p className="rounded-lg border border-slate-200 bg-slate-50 p-2 text-sm" data-testid="team-composition-preview" aria-live="polite">{preview.valid ? (preview.sizes.length ? `${preview.sizes.join(" · ")} personne${preview.sizes.length === 1 && preview.sizes[0] === 1 ? "" : "s"} par équipe.` : `${preview.unassigned} personne${preview.unassigned === 1 ? "" : "s"} sans équipe prévue.`) : `Choisissez un nombre entre 1 et ${total ?? 0} équipes, ou 0 pour ne pas créer d’équipe.`}</p>; })()}
        {!spontaneous && form.recordType === "action" ? <ActionOrganizationalRelationsSection form={form} directory={directory} actionId={actionId} isExistingAction={isExistingAction} updateField={(key, value) => updateLatestForm({ [key]: value } as Partial<FormState>)} embedded /> : null}
        {form.recordType === "action" ? unifiedPreparation
          ? actionId
            ? <ActionAttendanceRegistryPanel actionId={actionId} mode="preparation" showEquipmentNeeds={false} plannedStructures={forecastStructures} expectedTeamCount={relations.expectedTeamCount ?? 0} participantTotal={total ?? 0} onParticipantAdded={recordAddedParticipant} />
            : <p role="note" data-testid="team-registry-requires-draft" className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950">Enregistrez le brouillon de l’action pour activer le registre privé. Cet enregistrement ne publie pas l’action.</p>
          : <ActionAttendanceTeamCompositionSection actionId={actionId} structures={forecastStructures} expectedTeamCount={relations.expectedTeamCount ?? 0} participantTotal={total ?? 0} onParticipantAdded={recordAddedParticipant} />
          : null}
      </section>

    </section>
  );
}
