"use client";

import { AI_MODEL_REASONING_CONTROLS, findAiModel, findAiModelSelection, listAiModelSelections } from "@/lib/environmental-impact-estimator/model-catalog";
import type { PersonalAiDeclarationDraft } from "@/lib/environmental-impact-estimator/personal-ai-usage-normalization";

export type AiProfessionalProfile = "CODE" | "ECONOMY" | "ART" | "BIBLIOGRAPHY";
export type AiAccessMode = "API" | "SUBSCRIPTION" | "LOCAL_OWNED" | "UNKNOWN";
const ACCESS_MODES: Record<AiAccessMode, { fr: string; en: string }> = {
  API: { fr: "API", en: "API" }, SUBSCRIPTION: { fr: "Abonnement", en: "Subscription" },
  LOCAL_OWNED: { fr: "Appareil possédé", en: "Owned device" }, UNKNOWN: { fr: "Inconnu", en: "Unknown" },
};
export function eligibleAiAccessModes(environment: "CLOUD" | "LOCAL"): AiAccessMode[] {
  return environment === "LOCAL" ? ["LOCAL_OWNED", "UNKNOWN"] : ["API", "SUBSCRIPTION", "UNKNOWN"];
}

export const AI_PROFESSIONAL_PROFILES: readonly { id: AiProfessionalProfile; fr: string; en: string }[] = [
  { id: "CODE", fr: "Code", en: "Code" }, { id: "ECONOMY", fr: "Économie", en: "Economy" },
  { id: "ART", fr: "Art", en: "Art" }, { id: "BIBLIOGRAPHY", fr: "Bibliographie", en: "Bibliography" },
];

export function aiPublisherForProvider(provider: PersonalAiDeclarationDraft["provider"]): string {
  return ({ OPENAI: "OpenAI", ANTHROPIC: "Anthropic", GOOGLE: "Google", MISTRAL: "Mistral AI", MANUAL: "", OTHER: "Other" })[provider];
}

export function aiProviderForPublisher(publisher: string): PersonalAiDeclarationDraft["provider"] {
  return ({ OpenAI: "OPENAI", Anthropic: "ANTHROPIC", Google: "GOOGLE", "Mistral AI": "MISTRAL" } as Record<string, PersonalAiDeclarationDraft["provider"]>)[publisher] ?? (publisher ? "OTHER" : "MANUAL");
}

export function compatibleAiPublisher(modelId: string | null | undefined, fallbackProvider: PersonalAiDeclarationDraft["provider"]): string {
  return findAiModelSelection(modelId)?.publisher ?? aiPublisherForProvider(fallbackProvider);
}

const models = listAiModelSelections();
export function eligibleAiModels(environment: "CLOUD" | "LOCAL", publisher: string) {
  return models.filter((model) => {
    const record = findAiModel(model.id);
    const locallyAvailable = (record !== undefined && (record.weightsAvailability === "open_weights" || record.weightsAvailability === "open_source")) ||
      model.selectionDetails?.availability === "OPEN_WEIGHTS_LOCAL_OR_CLOUD";
    return (!publisher || model.publisher === publisher) && (environment === "CLOUD" || locallyAvailable);
  });
}
export function reasoningLevels(modelId: string) { return AI_MODEL_REASONING_CONTROLS.find((control) => control.modelId === modelId); }

export function PersonalAiModelSelection({
  environment, publisher, modelId, access, reasoning, applicationName, professionalProfile, locale,
  onEnvironment, onPublisher, onModel, onAccess, onReasoning, onApplicationName, onProfessionalProfile, compact = false,
}: {
  environment: "CLOUD" | "LOCAL"; publisher: string; modelId: string; access: AiAccessMode;
  applicationName: string; professionalProfile: AiProfessionalProfile | "";
  reasoning: string; locale: "fr" | "en"; onEnvironment(value: "CLOUD" | "LOCAL"): void; onPublisher(value: string): void;
  onModel(value: string): void; onAccess(value: AiAccessMode): void; onReasoning(value: string): void;
  onApplicationName(value: string): void; onProfessionalProfile(value: AiProfessionalProfile | ""): void;
  compact?: boolean;
}) {
  const fr = locale === "fr";
  const choices = eligibleAiModels(environment, publisher);
  const selectedModel = findAiModelSelection(modelId);
  const selectedRecord = findAiModel(modelId);
  const availability = selectedModel?.selectionDetails?.availability ?? (selectedRecord
    ? selectedRecord.weightsAvailability === "proprietary" ? "CLOUD_ONLY" : "OPEN_WEIGHTS_LOCAL_OR_CLOUD"
    : "UNKNOWN");
  const levels = reasoningLevels(modelId);
  const accessChoices = eligibleAiAccessModes(environment);
  const label = "grid min-w-0 gap-1 text-sm text-slate-800 dark:text-slate-100";
  const select = "w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-950";
  const optionalMetadata = <>
    {selectedModel ? <p className="text-xs text-slate-600 dark:text-slate-100 sm:col-span-2">{fr ? "Créateur" : "Creator"}: {selectedModel.publisher} · {fr ? "usage" : "availability"}: {availability === "CLOUD_ONLY" ? (fr ? "cloud uniquement" : "cloud only") : availability === "OPEN_WEIGHTS_LOCAL_OR_CLOUD" ? (fr ? "poids ouverts · local/cloud" : "open weights · local/cloud") : (fr ? "disponibilité inconnue" : "availability unknown")} · {fr ? "modalités" : "modalities"}: {(selectedModel.selectionDetails?.modalities ?? selectedRecord?.supportedModalities ?? []).join(", ") || "NA"} · {fr ? "licence" : "license"}: {selectedModel.selectionDetails?.license ?? selectedRecord?.license ?? "NA"} · {fr ? "hébergeur indicatif" : "hoster context"}: {selectedModel.selectionDetails?.hoster ?? selectedRecord?.possibleHosters.map((hoster) => hoster.name).join(", ") ?? "NA"}</p> : null}
    {levels ? <label className={label}>{fr ? "Niveau de raisonnement (métadonnée)" : "Reasoning level (metadata)"}<select className={select} value={reasoning} onChange={(e) => onReasoning(e.target.value)}><option value="">{fr ? "Non renseigné" : "Not specified"}</option>{levels.levels.map((level) => <option key={level}>{level}</option>)}</select><a className="text-xs text-slate-600 dark:text-slate-100 underline" href={levels.source} target="_blank" rel="noopener noreferrer" aria-describedby="cmm-new-tab-hint" aria-label={fr ? "Source du niveau; aucun multiplicateur énergétique (ouvre dans un nouvel onglet)." : "Level source; no energy multiplier (opens in a new tab)."}>{fr ? "Source du niveau; aucun multiplicateur énergétique." : "Level source; no energy multiplier."}</a></label> : null}
    <label className={label}>{fr ? "Profil professionnel (facultatif)" : "Professional profile (optional)"}<select className={select} value={professionalProfile} onChange={(e) => onProfessionalProfile(e.target.value as AiProfessionalProfile | "")}><option value="">{fr ? "Non renseigné" : "Not specified"}</option>{AI_PROFESSIONAL_PROFILES.map((profile) => <option key={profile.id} value={profile.id}>{fr ? profile.fr : profile.en}</option>)}</select></label>
    <label className={label}>{fr ? "Application utilisée (facultatif)" : "Application used (optional)"}<input className={select} maxLength={80} value={applicationName} onChange={(e) => onApplicationName(e.target.value)} /></label>
    <p className="self-end text-xs text-slate-600 dark:text-slate-100">{fr ? "Application et opérateur d’inférence restent distincts. Une application locale peut utiliser une API distante." : "Application and inference operator are separate. A local app may use a remote API."}</p>
  </>;
  return <div className={`grid min-w-0 gap-4 sm:grid-cols-2 ${compact ? "sm:col-span-2" : ""}`}>
    {!compact && <label className={label}>{fr ? "Environnement" : "Environment"}<select className={select} value={environment} onChange={(e) => { onEnvironment(e.target.value as "CLOUD" | "LOCAL"); onModel(""); }}><option value="CLOUD">{fr ? "Cloud" : "Cloud"}</option><option value="LOCAL">{fr ? "Local" : "Local"}</option></select></label>}
    <label className={label}>{fr ? "Entreprise créatrice du modèle" : "Model creator"}<select className={select} value={publisher} onChange={(e) => { onPublisher(e.target.value); onModel(""); }}><option value="">{fr ? "Toutes / inconnue" : "All / unknown"}</option>{[...new Set(models.map((model) => model.publisher))].sort().map((name) => <option key={name}>{name}</option>)}</select></label>
    <label className={label}>{fr ? "Modèle exact et version" : "Exact model and version"}<select className={select} value={modelId} onChange={(e) => onModel(e.target.value)}><option value="">{fr ? "Inconnu / autre" : "Unknown / other"}</option>{choices.map((model) => <option key={model.id} value={model.id}>{model.name} · {model.version}</option>)}</select></label>
    {!compact && <label className={label}>{fr ? "Mode d’accès" : "Access mode"}<select className={select} value={access} onChange={(e) => onAccess(e.target.value as AiAccessMode)}>{accessChoices.map((mode) => <option key={mode} value={mode}>{fr ? ACCESS_MODES[mode].fr : ACCESS_MODES[mode].en}</option>)}</select></label>}
    {compact ? <details className="rounded-lg border border-slate-200 p-3 sm:col-span-2"><summary className="cursor-pointer text-sm font-semibold">{fr ? "Paramètres avancés du modèle" : "Advanced model settings"}</summary><div className="mt-3 grid gap-3 sm:grid-cols-2">
      <label className={label}>{fr ? "Environnement" : "Environment"}<select className={select} value={environment} onChange={(e) => { onEnvironment(e.target.value as "CLOUD" | "LOCAL"); onModel(""); }}><option value="CLOUD">Cloud</option><option value="LOCAL">Local</option></select></label>
      <label className={label}>{fr ? "Mode d’accès" : "Access mode"}<select className={select} value={access} onChange={(e) => onAccess(e.target.value as AiAccessMode)}>{accessChoices.map((mode) => <option key={mode} value={mode}>{fr ? ACCESS_MODES[mode].fr : ACCESS_MODES[mode].en}</option>)}</select></label>
      {optionalMetadata}</div></details> : optionalMetadata}
  </div>;
}
