"use client";

import { useId, useState } from "react";
import type { OrganizerType } from "@/lib/actions/organizer-type";
import { ORGANIZER_TYPE_OPTIONS } from "@/lib/actions/organizer-type";
import type { ActionOrganizationalPartner, ActionOrganizationalRelations } from "@/lib/actions/preparation-contract";
import type { FormState } from "../model";
import { collectionStructureOptions, collectionStructureShares } from "@/lib/actions/participation/collection-structures";

type Props = {
  form: FormState;
  directory?: { identities: Record<string, string>; ready: boolean; failed: boolean };
  updateField: <K extends keyof FormState>(key: K, value: FormState[K]) => void;
  embedded?: boolean;
  actionId?: string | null;
  isExistingAction?: boolean;
};

const partnerRoles: Array<{ value: ActionOrganizationalPartner["role"]; label: string }> = [
  { value: "material", label: "Matériel, dont prêt de matériel" },
  { value: "logistics", label: "Logistique" },
  { value: "funding", label: "Financement" },
  { value: "participants", label: "Participants" },
  { value: "other", label: "Autre contribution" },
];

const organizationTypes = ORGANIZER_TYPE_OPTIONS.filter((option) => option.value !== "spontaneous");

function getRelationCopy(organizerType: OrganizerType | "") {
  if (organizerType === "association" || organizerType === "student_association") {
    return {
      initiatorLabel: "Qui est à l’initiative ?",
      organizerInitiative: "Initiative de l’association",
      partnersLabel: "Autres structures partenaires",
      originHint: "Ex. membres associatifs, salariés, élèves ou étudiants. Ne répartissez pas l’effectif ici.",
    };
  }
  if (organizerType === "company") {
    return {
      initiatorLabel: "Qui est à l’initiative ?",
      organizerInitiative: "Initiative de l’entreprise",
      partnersLabel: "Associations et autres partenaires",
      originHint: "Ex. salariés, membres associatifs ou participants scolaires. Ne répartissez pas l’effectif ici.",
    };
  }
  if (organizerType === "school") {
    return {
      initiatorLabel: "Initiative de l’établissement ou d’une structure externe",
      organizerInitiative: "Initiative de l’établissement",
      partnersLabel: "Structures partenaires",
      originHint: "Ex. étudiants, salariés ou membres associatifs. Le parcours scolaire n’impose pas de participants mineurs.",
    };
  }
  return {
    initiatorLabel: "Qui est à l’initiative ?",
    organizerInitiative: "Initiative de l’organisateur principal",
    partnersLabel: "Structures partenaires",
    originHint: "Catégories descriptives facultatives ; elles ne modifient pas les effectifs déclarés.",
  };
}

export function ActionOrganizationalRelationsSection({ form, updateField, directory: collectionDirectory, embedded = false, actionId, isExistingAction = false }: Props) {
  const relations = form.organizationalRelations;
  const partnerKeyPrefix = useId();
  const [partnerKeys, setPartnerKeys] = useState<string[]>([]);
  const [nextPartnerKey, setNextPartnerKey] = useState(0);
  const [directory, setDirectory] = useState<Array<{ id: string; name: string; kind: string }>>([]);
  const [directoryError, setDirectoryError] = useState<string | null>(null);
  const [pendingKeys, setPendingKeys] = useState<string[] | null>(null);
  const [savingKeys, setSavingKeys] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const currentPartners = relations.partners ?? [];
  const renderedPartnerKeys = currentPartners.map((_, index) => partnerKeys[index] ?? `${partnerKeyPrefix}-external-${index}`);
  const copy = getRelationCopy(form.organizerType);
  const update = (next: ActionOrganizationalRelations) => updateField("organizationalRelations", next);
  const collectionOptions = collectionStructureOptions(form.organizerName, form.organizerType === "spontaneous", relations, { primaryOrganizerId: form.organizerId, resolvedDirectoryEntryIdsByOrganizerId: collectionDirectory?.identities });
  const selectedKeys = pendingKeys ?? relations.collectionContributorKeys ?? [];
  const directoryReady = collectionDirectory?.ready ?? !form.organizerId;
  const shares = collectionStructureShares(collectionOptions, directoryReady ? selectedKeys : []);
  async function loadDirectory() {
    try {
      const response = await fetch("/api/partners/published-directory", { cache: "no-store" });
      if (!response.ok) throw new Error("Annuaire indisponible.");
      const body: unknown = await response.json();
      const items = body && typeof body === "object" && "items" in body && Array.isArray(body.items) ? body.items : [];
      setDirectory(items.flatMap((item: unknown) => {
        if (!item || typeof item !== "object" || !("id" in item) || !("name" in item) || !("kind" in item)) return [];
        return typeof item.id === "string" && typeof item.name === "string" && typeof item.kind === "string"
          ? [{ id: item.id, name: item.name, kind: item.kind }] : [];
      }));
      setDirectoryError(null);
    } catch { setDirectoryError("Impossible de charger l’annuaire."); }
  }
  function toggleContributor(key: string) {
    const next = selectedKeys.includes(key) ? selectedKeys.filter((item) => item !== key) : [...selectedKeys, key];
    if (isExistingAction && actionId) setPendingKeys(next);
    else update({ ...relations, collectionContributorKeys: next });
  }
  async function saveContributors() {
    if (!actionId || pendingKeys === null) return;
    setSavingKeys(true);
    try {
      const response = await fetch(`/api/actions/${encodeURIComponent(actionId)}/collection-contributors`, {
        method: "PUT", headers: { "content-type": "application/json" },
        body: JSON.stringify({ keys: pendingKeys, expectedKeys: relations.collectionContributorKeys ?? null }),
      });
      if (!response.ok) throw new Error("Modification refusée ou bilan modifié. Rechargez l’action.");
      update({ ...relations, collectionContributorKeys: pendingKeys });
      setPendingKeys(null);
      setSaveError(null);
    } catch (error) { setSaveError(error instanceof Error ? error.message : "Enregistrement impossible."); }
    finally { setSavingKeys(false); }
  }
  const declaredStructures = [
    ...(form.organizerName.trim() ? [{ structureKey: "00000000-0000-4000-8000-000000000001", name: form.organizerName.trim(), organizerType: defaultExternalType(form.organizerType) }] : []),
    ...(relations.coorganizers ?? []).filter(({ name }) => name.trim()).map(({ structureKey, name, organizerType }) => ({ structureKey, name: name.trim(), organizerType })),
  ];

  const content = (
    <div className={`space-y-3 ${embedded ? "border-t border-slate-200 pt-3" : "rounded-xl border border-emerald-200/70 bg-emerald-50/40 p-4"}`}>
      <div className="space-y-1">
        <h3 id="organizational-relations-title" className="font-semibold text-emerald-950">Partenaires et origine de l’initiative</h3>
        <p className="text-xs text-emerald-950">Un partenaire peut référencer une structure déjà déclarée. Ce rôle ne crée ni organisateur ni droit d’accès.</p>
      </div>

      <OrganizationalInitiatorEditor form={form} relations={relations} copy={copy} declaredStructures={declaredStructures} update={update} />

      <OrganizationalPartnersEditor form={form} relations={relations} currentPartners={currentPartners} renderedPartnerKeys={renderedPartnerKeys} partnerKeyPrefix={partnerKeyPrefix} nextPartnerKey={nextPartnerKey} setNextPartnerKey={setNextPartnerKey} setPartnerKeys={setPartnerKeys} directory={directory} directoryError={directoryError} loadDirectory={loadDirectory} declaredStructures={declaredStructures} update={update} label={copy.partnersLabel} />

      <fieldset className="space-y-2 rounded-lg border border-emerald-200 bg-white p-3">
        <legend className="font-semibold">Répartition de la collecte</legend>
        <p className="text-xs">Les partenaires de soutien seuls reçoivent 0 %. Les structures sélectionnées se partagent également les résultats admissibles.</p>
        {!directoryReady ? <p role="status">{collectionDirectory?.failed ? "Annuaire indisponible. Rechargez la page pour vérifier la répartition." : "Vérification des structures dans l’annuaire…"}</p> : null}
        {collectionOptions.map((structure) => {
          const share = shares.find(({ key }) => key === structure.key);
          const alias = selectedKeys.includes(structure.key) && !share && shares.some((item) => item.identityKey === structure.identityKey);
          return <label key={structure.key} className="flex min-h-10 items-center gap-2 text-sm">
            <input type="checkbox" checked={selectedKeys.includes(structure.key)} disabled={savingKeys || !directoryReady} onChange={() => toggleContributor(structure.key)} />
            <span className="flex-1">{structure.name} · Participer à la répartition de la collecte</span>
            <output>{share ? `1/${share.denominator} · ${(100 / share.denominator).toLocaleString("fr-FR", { maximumFractionDigits: 2 })} %` : alias ? "Même structure" : directoryReady ? "0 %" : "—"}</output>
          </label>;
        })}
        {isExistingAction && pendingKeys !== null && actionId ? <button type="button" className="min-h-11 rounded-lg border px-3 font-semibold" disabled={savingKeys} onClick={() => { void saveContributors(); }}>Confirmer la modification de la répartition</button> : null}
        {saveError ? <p role="alert">{saveError}</p> : null}
      </fieldset>

      <label className="block text-sm font-medium text-emerald-950">Origines descriptives facultatives des participants
        <span className="mt-1 block font-normal text-emerald-950">{copy.originHint}</span>
        <textarea className="mt-2 block w-full rounded-lg border border-emerald-200 bg-white p-3" rows={2} maxLength={1000} value={(relations.participantOrigins ?? []).map(({ category }) => category).join("\n")} onChange={(event) => update({ ...relations, participantOrigins: event.target.value.split(/\r?\n/).map((category) => ({ category })) })} />
      </label>
    </div>
  );
  return embedded ? content : <section aria-labelledby="organizational-relations-title">{content}</section>;
}

function OrganizationalInitiatorEditor({ form, relations, copy, declaredStructures, update }: {
  form: FormState;
  relations: ActionOrganizationalRelations;
  copy: ReturnType<typeof getRelationCopy>;
  declaredStructures: Array<{ structureKey: string; name: string; organizerType: Exclude<OrganizerType, "spontaneous"> }>;
  update: (next: ActionOrganizationalRelations) => void;
}) {
  const initiator = relations.initiator;
  return <>
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium text-emerald-950">{copy.initiatorLabel}</legend>
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="flex min-h-11 items-center gap-2 rounded-lg border border-emerald-200 bg-white px-3 py-2 text-sm">
          <input type="radio" name="organizational-initiator-kind" checked={initiator?.kind === "organizer"} onChange={() => update({ ...relations, initiator: { kind: "organizer" } })} className="accent-emerald-700" />
          {copy.organizerInitiative}
        </label>
        <label className="flex min-h-11 items-center gap-2 rounded-lg border border-emerald-200 bg-white px-3 py-2 text-sm">
          <input type="radio" name="organizational-initiator-kind" checked={initiator?.kind === "external_structure"} onChange={() => update({ ...relations, initiator: { kind: "external_structure", organizerType: defaultExternalType(form.organizerType), name: "" } })} className="accent-emerald-700" />
          {form.organizerType === "association" || form.organizerType === "student_association" ? "Initiative d’une autre structure" : "Initiative d’une structure externe"}
        </label>
        <label className="flex min-h-11 items-center gap-2 rounded-lg border border-emerald-200 bg-white px-3 py-2 text-sm sm:col-span-2">
          <input type="radio" name="organizational-initiator-kind" checked={!initiator} onChange={() => update({ ...relations, initiator: undefined })} className="accent-emerald-700" />
          Non renseignée
        </label>
      </div>
    </fieldset>
    {initiator?.kind === "external_structure" ? <div className="grid gap-2 sm:grid-cols-2">
      <label className="text-sm font-medium text-emerald-950">Structure à l’initiative
        <select className="mt-1 block min-h-11 w-full rounded-lg border border-emerald-200 bg-white px-3" value={initiator.structureKey ?? "external"} onChange={(event) => {
          const selected = declaredStructures.find(({ structureKey }) => structureKey === event.target.value);
          update({ ...relations, initiator: selected ? { kind: "external_structure", structureKey: selected.structureKey, organizerType: selected.organizerType, name: selected.name } : { kind: "external_structure", organizerType: initiator.organizerType, name: initiator.structureKey ? "" : initiator.name } });
        }}>
          <option value="external">Nouvelle structure extérieure</option>
          {declaredStructures.map((structure) => <option key={structure.structureKey} value={structure.structureKey}>{structure.name}</option>)}
        </select>
      </label>
      {initiator.structureKey ? <p className="flex min-h-11 items-center rounded-lg border border-emerald-100 bg-emerald-50 px-3 text-sm text-emerald-950">{declaredStructures.find(({ structureKey }) => structureKey === initiator.structureKey)?.name ?? initiator.name}</p> : <>
        <label className="text-sm font-medium text-emerald-950">Type de structure
          <select className="mt-1 block min-h-11 w-full rounded-lg border border-emerald-200 bg-white px-3" value={initiator.organizerType} onChange={(event) => update({ ...relations, initiator: { ...initiator, organizerType: event.target.value as typeof initiator.organizerType } })}>
            {organizationTypes.map((type) => <option key={type.value} value={type.value}>{type.label}</option>)}
          </select>
        </label>
        <label className="text-sm font-medium text-emerald-950">Nom déclaré
          <input className="mt-1 block min-h-11 w-full rounded-lg border border-emerald-200 bg-white px-3" maxLength={120} value={initiator.name} onChange={(event) => update({ ...relations, initiator: { ...initiator, name: event.target.value } })} />
        </label>
      </>}
    </div> : null}
  </>;
}

function OrganizationalPartnersEditor({ form, relations, currentPartners, renderedPartnerKeys, partnerKeyPrefix, nextPartnerKey, setNextPartnerKey, setPartnerKeys, directory, directoryError, loadDirectory, declaredStructures, update, label }: {
  form: FormState;
  relations: ActionOrganizationalRelations;
  currentPartners: ActionOrganizationalPartner[];
  renderedPartnerKeys: string[];
  partnerKeyPrefix: string;
  nextPartnerKey: number;
  setNextPartnerKey: (value: number) => void;
  setPartnerKeys: (value: string[]) => void;
  directory: Array<{ id: string; name: string; kind: string }>;
  directoryError: string | null;
  loadDirectory: () => Promise<void>;
  declaredStructures: Array<{ structureKey: string; name: string; organizerType: Exclude<OrganizerType, "spontaneous"> }>;
  update: (next: ActionOrganizationalRelations) => void;
  label: string;
}) {
  const appendKey = () => {
    setPartnerKeys([...renderedPartnerKeys, `${partnerKeyPrefix}-partner-${nextPartnerKey}`]);
    setNextPartnerKey(nextPartnerKey + 1);
  };
  const addPartner = (partner: ActionOrganizationalPartner) => update({ ...relations, partners: [...currentPartners, partner] });
  const atCapacity = currentPartners.length >= 10;
  return <div className="space-y-2">
    <h4 className="text-sm font-medium text-emerald-950">{label}</h4>
    {currentPartners.map((partner, index) => <div className="grid gap-2 sm:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)_minmax(0,1fr)_auto]" key={renderedPartnerKeys[index]}>
      <label className="text-xs font-medium text-emerald-950">Structure partenaire
        <select className="mt-1 min-h-11 w-full rounded-lg border border-emerald-200 bg-white px-3 text-sm" disabled={Boolean(partner.directoryEntryId)} value={partner.directoryEntryId ? "directory" : partner.structureKey ?? "external"} onChange={(event) => {
          const selected = declaredStructures.find(({ structureKey }) => structureKey === event.target.value);
          update({ ...relations, partners: replacePartner(currentPartners, index, selected ? { ...partner, structureKey: selected.structureKey, organizerType: selected.organizerType, name: selected.name } : { ...partner, structureKey: undefined, name: "" }) });
        }}>
          <option value="external">Nouvelle structure partenaire</option>
          {partner.directoryEntryId ? <option value="directory">Fiche de l’annuaire</option> : null}
          {declaredStructures.map((structure) => <option key={structure.structureKey} value={structure.structureKey}>{structure.name}</option>)}
        </select>
      </label>
      {partner.structureKey ? <p className="flex min-h-11 items-center rounded-lg border border-emerald-100 bg-emerald-50 px-3 text-sm text-emerald-950">{declaredStructures.find(({ structureKey }) => structureKey === partner.structureKey)?.name ?? partner.name}</p> : <label className="text-xs font-medium text-emerald-950">Nom du partenaire
        <input id={`org-partner-name-${index}`} className="mt-1 min-h-11 w-full rounded-lg border border-emerald-200 bg-white px-3 text-sm" maxLength={120} placeholder="Nom de la structure" value={partner.name} onChange={(event) => update({ ...relations, partners: replacePartner(currentPartners, index, { ...partner, name: event.target.value }) })} />
      </label>}
      <label className="text-xs font-medium text-emerald-950">Type de structure
        <select className="mt-1 min-h-11 w-full rounded-lg border border-emerald-200 bg-white px-3 text-sm" value={partner.organizerType} disabled={Boolean(partner.structureKey)} onChange={(event) => update({ ...relations, partners: replacePartner(currentPartners, index, { ...partner, organizerType: event.target.value as ActionOrganizationalPartner["organizerType"] }) })}>
          {organizationTypes.map((type) => <option key={type.value} value={type.value}>{type.label}</option>)}
        </select>
      </label>
      <label className="text-xs font-medium text-emerald-950">Contribution
        <select aria-label={`Contribution du partenaire ${index + 1}`} className="mt-1 min-h-11 w-full rounded-lg border border-emerald-200 bg-white px-3 text-sm" value={partner.role} onChange={(event) => update({ ...relations, partners: replacePartner(currentPartners, index, { ...partner, role: event.target.value as ActionOrganizationalPartner["role"] }) })}>
          {partnerRoles.map((role) => <option key={role.value} value={role.value}>{role.label}</option>)}
        </select>
      </label>
      <button type="button" className="min-h-11 rounded-lg border border-emerald-300 bg-white px-3 text-sm font-medium" onClick={() => { setPartnerKeys(renderedPartnerKeys.filter((_, partnerIndex) => partnerIndex !== index)); update({ ...relations, partners: currentPartners.filter((_, partnerIndex) => partnerIndex !== index) }); }}>Retirer</button>
    </div>)}
    {!atCapacity ? <button type="button" className="min-h-11 rounded-lg border border-emerald-300 bg-white px-3 py-2 text-sm font-semibold text-emerald-900" onClick={() => { appendKey(); addPartner({ organizerType: defaultPartnerType(form.organizerType), name: "", role: "other" }); }}>Ajouter un partenaire</button> : null}
    {!atCapacity ? <div className="space-y-2">
      <button type="button" className="min-h-11 rounded-lg border px-3 text-sm" onClick={() => { void loadDirectory(); }}>Choisir un partenaire dans l’annuaire</button>
      {directoryError ? <p role="alert">{directoryError}</p> : null}
      <DirectoryPartnerSelect directory={directory} currentPartners={currentPartners} appendKey={appendKey} addPartner={addPartner} />
    </div> : null}
  </div>;
}

function DirectoryPartnerSelect({ directory, currentPartners, appendKey, addPartner }: {
  directory: Array<{ id: string; name: string; kind: string }>;
  currentPartners: ActionOrganizationalPartner[];
  appendKey: () => void;
  addPartner: (partner: ActionOrganizationalPartner) => void;
}) {
  if (!directory.length) return null;
  return <label className="block text-sm">Structure référencée
    <select className="mt-1 min-h-11 w-full rounded-lg border bg-white px-3" value="" onChange={(event) => {
      const entry = directory.find(({ id }) => id === event.target.value);
      if (!entry || currentPartners.some((partner) => partner.directoryEntryId === entry.id)) return;
      const organizerType = entry.kind === "association" ? "association" : entry.kind === "entreprise" || entry.kind === "commerce" ? "company" : entry.kind === "etablissement_enseignement" ? "school" : "collective";
      appendKey();
      addPartner({ structureKey: crypto.randomUUID(), directoryEntryId: entry.id, organizerType, name: entry.name, role: "other" });
    }}>
      <option value="">Sélectionner une fiche publique</option>
      {directory.filter((entry) => entry.kind !== "evenement" && !currentPartners.some((partner) => partner.directoryEntryId === entry.id)).map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
    </select>
  </label>;
}

export function shouldShowActionOrganizationalRelations(form: FormState): boolean {
  if (form.organizerType && form.organizerType !== "spontaneous") return true;
  const relations = form.organizationalRelations;
  return Boolean(
    relations.initiator ||
    relations.partners?.length ||
    relations.participantOrigins?.length,
  );
}

function defaultExternalType(organizerType: OrganizerType | ""): Exclude<OrganizerType, "spontaneous"> {
  return organizerType === "company" ? "association" : "company";
}

function defaultPartnerType(organizerType: OrganizerType | ""): Exclude<OrganizerType, "spontaneous"> {
  return organizerType === "company" ? "association" : "company";
}

function replacePartner(partners: ActionOrganizationalPartner[], index: number, partner: ActionOrganizationalPartner) {
  return partners.map((current, partnerIndex) => partnerIndex === index ? partner : current);
}
