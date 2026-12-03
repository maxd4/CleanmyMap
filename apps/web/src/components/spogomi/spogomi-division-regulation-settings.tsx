"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { CmmButton } from "@/components/ui/cmm-button";
import { CmmCard } from "@/components/ui/cmm-card";
import { validateSpogomiRegulation } from "@/lib/spogomi/validation";
import type { DivisionRegulationInput } from "@/lib/spogomi/division-regulation-service";
import type { WorkspaceData } from "./spogomi-preparation-workspace-contract";

type Division = WorkspaceData["divisions"][number];
type Category = DivisionRegulationInput["categories"][number];
type Mapping = DivisionRegulationInput["environmentMappings"][number];
type Props = {
  activeDivision: Division | null;
  categories: WorkspaceData["categoryRules"];
  mappings: WorkspaceData["environmentMappings"];
  expectedRevision: number;
  busy: boolean;
  onSave: (input: DivisionRegulationInput) => Promise<WorkspaceData | null>;
};

const EMPTY_CATEGORY: Category = { code: "", label: "", measurementKind: "mass", unit: "g", coefficient: null, coefficientStatus: "unknown", environmentalCategorySlug: null, displayOrder: 0, isComplete: false };
const TIEBREAKERS = ["sporting_score", "mass_grams", "counted_objects"] as const;
const TIEBREAKER_LABELS: Record<(typeof TIEBREAKERS)[number], string> = { sporting_score: "Score sportif", mass_grams: "Masse totale", counted_objects: "Objets comptés" };

export function orderedTiebreakers(selected: DivisionRegulationInput["tiebreakers"]): DivisionRegulationInput["tiebreakers"] {
  return [...selected, ...TIEBREAKERS.filter((tiebreaker) => !selected.includes(tiebreaker))];
}

export function moveTiebreaker(selected: DivisionRegulationInput["tiebreakers"], tiebreaker: DivisionRegulationInput["tiebreakers"][number], direction: "up" | "down"): DivisionRegulationInput["tiebreakers"] {
  const position = selected.indexOf(tiebreaker);
  const target = direction === "up" ? position - 1 : position + 1;
  if (position < 0 || target < 0 || target >= selected.length) return selected;
  const next = [...selected];
  [next[position], next[target]] = [next[target], next[position]];
  return next;
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function numberOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

type DraftProps = Pick<Props, "activeDivision" | "categories" | "mappings" | "expectedRevision">;

export function draftFromProps(props: DraftProps): DivisionRegulationInput {
  const division = record(props.activeDivision?.regulation_config);
  const teamSize = record(props.activeDivision?.team_size_config);
  const casual = record(teamSize.casual);
  const rounding = record(division.rounding);
  const capacity = record(division.teamCapacity);
  const eligibility = record(division.eligibility);
  const existingCategories = props.categories.filter((category) => category.division_id === props.activeDivision?.id).map((category) => ({
    id: category.id, code: category.code, label: category.label, measurementKind: category.measurement_kind as Category["measurementKind"], unit: category.unit,
    coefficient: numberOrNull(typeof category.coefficient === "string" ? Number(category.coefficient) : category.coefficient), coefficientStatus: category.coefficient_status,
    environmentalCategorySlug: category.environmental_category_slug, displayOrder: category.display_order, isComplete: category.is_complete,
  }));
  const mappings = props.mappings.filter((mapping) => mapping.division_id === props.activeDivision?.id);
  return {
    expectedRevision: props.expectedRevision,
    regulationVersion: props.activeDivision?.regulation_version ?? "pending",
    regulationStatus: props.activeDivision?.regulation_status ?? "incomplete",
    regulationSourceReference: props.activeDivision?.regulation_source_reference ?? null,
    maximumTeams: props.activeDivision?.division_type === "world_cup" ? numberOrNull(capacity.maximumTeams) ?? 35 : null,
    teamSize: { casual: { minMembers: numberOrNull(casual.minMembers), maxMembers: numberOrNull(casual.maxMembers) } },
    rounding: division.rounding !== null && typeof division.rounding === "object" ? { decimals: typeof rounding.decimals === "number" ? rounding.decimals : 0, mode: rounding.mode === "down" || rounding.mode === "up" ? rounding.mode : "half_up" } : null,
    penalties: Array.isArray(division.penalties) ? division.penalties.filter((item) => record(item).code).map((item) => { const raw = record(item); return { code: String(raw.code), label: String(raw.label ?? ""), points: typeof raw.points === "number" ? raw.points : 0 }; }) : [],
    eligibility: division.eligibility !== null && typeof division.eligibility === "object" ? { minimumPresentParticipants: numberOrNull(eligibility.minimumPresentParticipants), requiresAllCategories: eligibility.requiresAllCategories === true } : null,
    tiebreakers: Array.isArray(division.tiebreakers) ? division.tiebreakers.filter((item): item is (typeof TIEBREAKERS)[number] => TIEBREAKERS.includes(item as (typeof TIEBREAKERS)[number])) : [],
    categories: existingCategories,
    environmentMappings: mappings.map((mapping) => ({
      id: mapping.id, categoryRuleId: mapping.category_rule_id, categoryCode: mapping.category_code, environmentalCategorySlug: mapping.environmental_category_slug,
      sourceField: mapping.source_field, sourceUnit: mapping.source_unit, targetUnit: mapping.target_unit,
      unitFactorToTarget: numberOrNull(typeof mapping.unit_factor_to_target === "string" ? Number(mapping.unit_factor_to_target) : mapping.unit_factor_to_target),
      countsTowardTotal: mapping.counts_toward_total, isMegots: mapping.is_megots, mappingStatus: mapping.mapping_status, exclusionReason: mapping.exclusion_reason,
    })),
  };
}

function mappingForCategory(category: Category, current: Mapping[]): Mapping {
  return current.find((mapping) => mapping.categoryCode === category.code) ?? { categoryCode: category.code, environmentalCategorySlug: category.environmentalCategorySlug, sourceField: null, sourceUnit: category.unit, targetUnit: null, unitFactorToTarget: null, countsTowardTotal: true, isMegots: false, mappingStatus: "unmapped", exclusionReason: "À configurer" };
}

function blockers(input: DivisionRegulationInput): string[] {
  const result: string[] = [];
  const validation = validateSpogomiRegulation({ version: input.regulationVersion, sourceReference: input.regulationSourceReference, status: input.regulationStatus, teamSize: input.teamSize, categories: input.categories.map((category) => ({ code: category.code, label: category.label, measurementKind: category.measurementKind, unit: category.unit, coefficient: category.coefficient, coefficientStatus: category.coefficientStatus, environmentalCategorySlug: category.environmentalCategorySlug, isComplete: category.isComplete })), rounding: input.rounding ?? undefined, penalties: input.penalties, eligibility: input.eligibility ?? undefined, tiebreakers: input.tiebreakers, environmentMappings: input.environmentMappings } as never);
  if (!validation.ok) result.push(validation.reason);
  if (!input.regulationSourceReference?.trim()) result.push("Source du règlement manquante");
  if (!input.rounding) result.push("Arrondi manquant");
  if (!input.eligibility) result.push("Règle d’éligibilité manquante");
  if (!input.tiebreakers.length) result.push("Départage manquant");
  if (!input.categories.length) result.push("Au moins une catégorie est requise");
  if (input.categories.some((category) => !category.isComplete || category.coefficientStatus !== "confirmed" || category.coefficient === null)) result.push("Chaque catégorie doit être complète avec un coefficient explicitement confirmé");
  if (input.environmentMappings.length !== input.categories.length || input.environmentMappings.some((mapping) => mapping.mappingStatus === "unmapped")) result.push("Chaque catégorie doit avoir une correspondance environnementale décidée");
  return [...new Set(result)];
}

export function SpogomiDivisionRegulationSettings(props: Props) {
  const { activeDivision, categories, mappings, expectedRevision } = props;
  const [input, setInput] = useState<DivisionRegulationInput>(() => draftFromProps({ activeDivision, categories, mappings, expectedRevision }));
  const hasLocalChanges = useRef(false);
  const localChangeVersion = useRef(0);
  const serverDraft = useMemo(() => draftFromProps({ activeDivision, categories, mappings, expectedRevision }), [activeDivision, categories, mappings, expectedRevision]);
  useEffect(() => {
    if (!hasLocalChanges.current) setInput(serverDraft);
  }, [serverDraft]);
  const currentBlockers = useMemo(() => blockers(input), [input]);
  if (!props.activeDivision) return <CmmCard tone="slate" variant="muted" className="p-5"><p className="text-sm text-slate-700">Aucun format sélectionné.</p></CmmCard>;
  const update = <K extends keyof DivisionRegulationInput>(key: K, value: DivisionRegulationInput[K]) => {
    hasLocalChanges.current = true;
    localChangeVersion.current += 1;
    setInput((current) => ({ ...current, [key]: value }));
  };
  const updateCategory = (index: number, patch: Partial<Category>) => {
    const previous = input.categories[index];
    update("categories", input.categories.map((category, currentIndex) => currentIndex === index ? { ...category, ...patch } : category));
    if (previous && typeof patch.code === "string" && patch.code !== previous.code) update("environmentMappings", input.environmentMappings.map((mapping) => mapping.categoryCode === previous.code ? { ...mapping, categoryCode: patch.code as string } : mapping));
  };
  const updateMapping = (category: Category, patch: Partial<Mapping>) => {
    const existing = input.environmentMappings.some((mapping) => mapping.categoryCode === category.code);
    update("environmentMappings", existing ? input.environmentMappings.map((mapping) => mapping.categoryCode === category.code ? { ...mapping, ...patch } : mapping) : [...input.environmentMappings, { ...mappingForCategory(category, input.environmentMappings), ...patch }]);
  };
  const addCategory = () => update("categories", [...input.categories, { ...EMPTY_CATEGORY, displayOrder: input.categories.length }]);
  const removeCategory = (index: number) => { const category = input.categories[index]; update("categories", input.categories.filter((_, currentIndex) => currentIndex !== index)); update("environmentMappings", input.environmentMappings.filter((mapping) => mapping.categoryCode !== category?.code)); };
  const save = async () => {
    const saveVersion = localChangeVersion.current;
    const savedData = await props.onSave({ ...input, environmentMappings: input.categories.map((category) => mappingForCategory(category, input.environmentMappings)) });
    if (!savedData) return;
    const savedDivision = savedData.divisions.find((division) => division.id === props.activeDivision?.id) ?? props.activeDivision;
    const savedRevision = savedData.event.composition_revision ?? input.expectedRevision;
    if (localChangeVersion.current !== saveVersion) {
      setInput((current) => ({ ...current, expectedRevision: savedRevision }));
      return;
    }
    hasLocalChanges.current = false;
    setInput(draftFromProps({ ...props, activeDivision: savedDivision, categories: savedData.categoryRules, mappings: savedData.environmentMappings ?? [], expectedRevision: savedRevision }));
  };
  const displayedTiebreakers = orderedTiebreakers(input.tiebreakers);
  return <div className="space-y-4" aria-label="Configuration du règlement du format">
    <CmmCard tone="slate" variant="glass" className="space-y-4 p-5">
      <div><h2 className="font-black text-slate-900">Règlement {props.activeDivision.division_type === "casual" ? "Casual" : "World Cup"}</h2><p className="text-sm text-slate-600">Cette configuration privée est une saisie organisateur. Une source ou un coefficient saisi ici n’est jamais présenté comme officiel sans certification.</p></div>
      <div className="grid gap-3 md:grid-cols-2"><label className="text-sm font-bold">Version du règlement<input className="mt-1 w-full rounded-lg border border-black/10 bg-white p-2" value={input.regulationVersion} onChange={(event) => update("regulationVersion", event.target.value)} /></label><label className="text-sm font-bold">Source / référence<input className="mt-1 w-full rounded-lg border border-black/10 bg-white p-2" value={input.regulationSourceReference ?? ""} onChange={(event) => update("regulationSourceReference", event.target.value || null)} placeholder="URL, document ou référence partenaire" /></label><label className="text-sm font-bold">État<select className="mt-1 w-full rounded-lg border border-black/10 bg-white p-2" value={input.regulationStatus} onChange={(event) => update("regulationStatus", event.target.value as DivisionRegulationInput["regulationStatus"])}><option value="incomplete">Incomplet — préparation en cours</option><option value="complete">Complet — demander la validation</option></select></label></div>
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950"><p className="font-black">Blocages de certification</p>{currentBlockers.length ? <ul className="mt-1 list-disc pl-5">{currentBlockers.map((blocker) => <li key={blocker}>{blocker}</li>)}</ul> : <p className="mt-1">Aucun blocage détecté dans cette saisie. La certification reste une décision autorisée séparée.</p>}</div>
    </CmmCard>
    {props.activeDivision.division_type === "world_cup" ? <CmmCard tone="slate" variant="glass" className="space-y-3 p-5"><h3 className="font-black text-slate-900">Capacité de la division World Cup</h3><label className="block max-w-sm text-sm font-bold">Maximum d’équipes<input aria-label="Maximum d’équipes World Cup" type="number" min="1" max="10000" className="mt-1 w-full rounded-lg border border-black/10 bg-white p-2" value={input.maximumTeams ?? 35} onChange={(event) => update("maximumTeams", event.target.value ? Number(event.target.value) : null)} /></label><p className="text-xs text-slate-600">Capacité configurée pour cette division; elle ne limite pas la division Casual.</p></CmmCard> : null}    <CmmCard tone="slate" variant="glass" className="space-y-4 p-5"><h3 className="font-black text-slate-900">Équipes Casual</h3><div className="grid gap-3 sm:grid-cols-2"><label className="text-sm font-bold">Minimum de membres<input type="number" min="1" className="mt-1 w-full rounded-lg border border-black/10 bg-white p-2" value={input.teamSize.casual.minMembers ?? ""} onChange={(event) => update("teamSize", { casual: { ...input.teamSize.casual, minMembers: event.target.value ? Number(event.target.value) : null } })} /></label><label className="text-sm font-bold">Maximum de membres<input type="number" min="1" className="mt-1 w-full rounded-lg border border-black/10 bg-white p-2" value={input.teamSize.casual.maxMembers ?? ""} onChange={(event) => update("teamSize", { casual: { ...input.teamSize.casual, maxMembers: event.target.value ? Number(event.target.value) : null } })} /></label></div>{props.activeDivision.division_type === "world_cup" ? <p className="text-xs text-slate-600">Le format World Cup conserve la règle serveur de trois membres ; ces champs ne remplacent pas cette contrainte.</p> : null}</CmmCard>
    <CmmCard tone="slate" variant="glass" className="space-y-4 p-5"><h3 className="font-black text-slate-900">Calcul, éligibilité et départages</h3><div className="grid gap-3 md:grid-cols-3"><label className="text-sm font-bold">Décimales<input type="number" min="0" max="6" className="mt-1 w-full rounded-lg border border-black/10 bg-white p-2" value={input.rounding?.decimals ?? ""} onChange={(event) => update("rounding", { decimals: Number(event.target.value || 0), mode: input.rounding?.mode ?? "half_up" })} /></label><label className="text-sm font-bold">Mode d’arrondi<select className="mt-1 w-full rounded-lg border border-black/10 bg-white p-2" value={input.rounding?.mode ?? "half_up"} onChange={(event) => update("rounding", { decimals: input.rounding?.decimals ?? 0, mode: event.target.value as "half_up" | "down" | "up" })}><option value="half_up">Demi-haut</option><option value="down">Inférieur</option><option value="up">Supérieur</option></select></label><label className="text-sm font-bold">Participants présents minimum<input type="number" min="0" className="mt-1 w-full rounded-lg border border-black/10 bg-white p-2" value={input.eligibility?.minimumPresentParticipants ?? ""} onChange={(event) => update("eligibility", { minimumPresentParticipants: event.target.value ? Number(event.target.value) : null, requiresAllCategories: input.eligibility?.requiresAllCategories ?? false })} /></label></div><label className="flex items-center gap-2 text-sm font-bold"><input type="checkbox" checked={input.eligibility?.requiresAllCategories ?? false} onChange={(event) => update("eligibility", { minimumPresentParticipants: input.eligibility?.minimumPresentParticipants ?? null, requiresAllCategories: event.target.checked })} /> Toutes les catégories doivent être renseignées</label><div className="space-y-2"><p className="text-sm font-black">Ordre des départages</p>{displayedTiebreakers.map((tiebreaker) => { const position = input.tiebreakers.indexOf(tiebreaker); return <div key={tiebreaker} className="flex flex-wrap items-center gap-2 text-sm"><label className="flex min-w-48 items-center gap-2"><input type="checkbox" checked={position >= 0} onChange={(event) => update("tiebreakers", event.target.checked ? [...input.tiebreakers, tiebreaker] : input.tiebreakers.filter((item) => item !== tiebreaker))} />{position >= 0 ? `${position + 1}. ` : ""}{TIEBREAKER_LABELS[tiebreaker]}</label>{position >= 0 ? <><CmmButton type="button" size="sm" tone="secondary" disabled={position <= 0} onClick={() => update("tiebreakers", moveTiebreaker(input.tiebreakers, tiebreaker, "up"))}>Monter</CmmButton><CmmButton type="button" size="sm" tone="secondary" disabled={position >= input.tiebreakers.length - 1} onClick={() => update("tiebreakers", moveTiebreaker(input.tiebreakers, tiebreaker, "down"))}>Descendre</CmmButton></> : null}</div>; })}</div></CmmCard>
    <CmmCard tone="slate" variant="glass" className="space-y-4 p-5"><div className="flex items-center justify-between gap-3"><div><h3 className="font-black text-slate-900">Catégories, unités et coefficients</h3><p className="text-sm text-slate-600">Un coefficient inconnu reste inconnu : ne choisissez « confirmé » qu’avec une preuve de source.</p></div><CmmButton type="button" size="sm" tone="secondary" onClick={addCategory}>Ajouter une catégorie</CmmButton></div>{input.categories.map((category, index) => <div key={`${category.id ?? "new"}-${index}`} className="space-y-3 rounded-xl border border-black/10 bg-white/70 p-3"><div className="grid gap-2 md:grid-cols-4"><label className="text-xs font-bold">Code<input className="mt-1 w-full rounded-lg border border-black/10 bg-white p-2" value={category.code} onChange={(event) => updateCategory(index, { code: event.target.value })} /></label><label className="text-xs font-bold md:col-span-2">Libellé<input className="mt-1 w-full rounded-lg border border-black/10 bg-white p-2" value={category.label} onChange={(event) => updateCategory(index, { label: event.target.value })} /></label><label className="text-xs font-bold">Unité<input className="mt-1 w-full rounded-lg border border-black/10 bg-white p-2" value={category.unit} onChange={(event) => updateCategory(index, { unit: event.target.value })} /></label><label className="text-xs font-bold">Mesure<select className="mt-1 w-full rounded-lg border border-black/10 bg-white p-2" value={category.measurementKind} onChange={(event) => updateCategory(index, { measurementKind: event.target.value as Category["measurementKind"] })}><option value="mass">Masse</option><option value="count">Objets</option><option value="volume">Volume</option></select></label><label className="text-xs font-bold">Coefficient<input type="number" step="any" className="mt-1 w-full rounded-lg border border-black/10 bg-white p-2" value={category.coefficient ?? ""} onChange={(event) => updateCategory(index, { coefficient: event.target.value ? Number(event.target.value) : null })} /></label><label className="text-xs font-bold">Statut coefficient<select className="mt-1 w-full rounded-lg border border-black/10 bg-white p-2" value={category.coefficientStatus} onChange={(event) => updateCategory(index, { coefficientStatus: event.target.value as Category["coefficientStatus"] })}><option value="unknown">Inconnu</option><option value="confirmed">Confirmé par source</option><option value="not_applicable">Non applicable</option></select></label><label className="text-xs font-bold md:col-span-2">Catégorie environnementale<input className="mt-1 w-full rounded-lg border border-black/10 bg-white p-2" value={category.environmentalCategorySlug ?? ""} onChange={(event) => { updateCategory(index, { environmentalCategorySlug: event.target.value || null }); updateMapping(category, { environmentalCategorySlug: event.target.value || null }); }} /></label></div><div className="flex flex-wrap items-center justify-between gap-2"><label className="flex items-center gap-2 text-sm font-bold"><input type="checkbox" checked={category.isComplete} onChange={(event) => updateCategory(index, { isComplete: event.target.checked })} /> Catégorie complète</label><CmmButton type="button" size="sm" tone="critical" onClick={() => removeCategory(index)}>Retirer</CmmButton></div><div className="grid gap-2 rounded-lg bg-slate-50 p-3 md:grid-cols-4"><label className="text-xs font-bold">Correspondance<select className="mt-1 w-full rounded-lg border border-black/10 bg-white p-2" value={mappingForCategory(category, input.environmentMappings).mappingStatus} onChange={(event) => updateMapping(category, { mappingStatus: event.target.value as Mapping["mappingStatus"] })}><option value="unmapped">À décider</option><option value="mapped">Mappée</option><option value="excluded">Exclue</option></select></label><label className="text-xs font-bold">Champ source<select className="mt-1 w-full rounded-lg border border-black/10 bg-white p-2" value={mappingForCategory(category, input.environmentMappings).sourceField ?? ""} onChange={(event) => updateMapping(category, { sourceField: (event.target.value || null) as Mapping["sourceField"] })}><option value="">Choisir</option><option value="mass_grams">Masse (g)</option><option value="object_count">Nombre d’objets</option><option value="quantity">Quantité</option></select></label><label className="text-xs font-bold">Unité cible<select className="mt-1 w-full rounded-lg border border-black/10 bg-white p-2" value={mappingForCategory(category, input.environmentMappings).targetUnit ?? ""} onChange={(event) => updateMapping(category, { targetUnit: (event.target.value || null) as Mapping["targetUnit"] })}><option value="">Choisir</option><option value="grams">Grammes</option><option value="count">Nombre</option><option value="quantity">Quantité</option></select></label><label className="text-xs font-bold">Facteur<input type="number" step="any" min="0" className="mt-1 w-full rounded-lg border border-black/10 bg-white p-2" value={mappingForCategory(category, input.environmentMappings).unitFactorToTarget ?? ""} onChange={(event) => updateMapping(category, { unitFactorToTarget: event.target.value ? Number(event.target.value) : null })} /></label><label className="text-xs font-bold">Unité source<input className="mt-1 w-full rounded-lg border border-black/10 bg-white p-2" value={mappingForCategory(category, input.environmentMappings).sourceUnit} onChange={(event) => updateMapping(category, { sourceUnit: event.target.value })} /></label><label className="flex items-center gap-2 text-xs font-bold"><input type="checkbox" checked={mappingForCategory(category, input.environmentMappings).countsTowardTotal} onChange={(event) => updateMapping(category, { countsTowardTotal: event.target.checked })} /> Compte au total</label><label className="flex items-center gap-2 text-xs font-bold"><input type="checkbox" checked={mappingForCategory(category, input.environmentMappings).isMegots} onChange={(event) => updateMapping(category, { isMegots: event.target.checked })} /> Mégots</label><label className="text-xs font-bold md:col-span-2">Justification si exclue / à décider<input className="mt-1 w-full rounded-lg border border-black/10 bg-white p-2" value={mappingForCategory(category, input.environmentMappings).exclusionReason ?? ""} onChange={(event) => updateMapping(category, { exclusionReason: event.target.value || null })} /></label></div></div>)}</CmmCard>
    <CmmCard tone="slate" variant="glass" className="space-y-3 p-5"><h3 className="font-black text-slate-900">Enregistrer</h3><p className="text-sm text-slate-600">La révision {input.expectedRevision} sera contrôlée côté serveur. Une modification concurrente sera refusée et devra être relue.</p><CmmButton type="button" tone="primary" disabled={props.busy || (input.regulationStatus === "complete" && currentBlockers.length > 0)} onClick={() => { void save(); }}>{input.regulationStatus === "complete" ? "Enregistrer et valider la cohérence" : "Enregistrer comme incomplet"}</CmmButton></CmmCard>
  </div>;
}
