import type { Dispatch, SetStateAction } from "react";
import { CmmCard } from "@/components/ui/cmm-card";
import { ScientificTraceDetails } from "@/components/environmental-impact-estimator/scientific-trace-details";
import { PersonalAiLedgerPanel } from "./personal-ai-ledger-panel";
import { PersonalAiRevisions } from "./personal-ai-revisions";
import { GoalAdoption } from "./environmental-goal-workspace";
import type { DeclarationRow } from "./personal-ai-declaration-form";

type HistoryFilters = { provider: string; status: string; execution: string; source: string; modality: string; model: string; start: string; end: string };

type Props = {
  isSignedIn: boolean; locale: "fr" | "en"; unifiedAction: boolean; hasMore: boolean; historyLoading: boolean; historyError: boolean;
  visibleItems: DeclarationRow[]; historyItems: DeclarationRow[]; historyFilters: HistoryFilters;
  setHistoryFilters: Dispatch<SetStateAction<HistoryFilters>>; busy: boolean;
  onEdit: (item: DeclarationRow) => void;
  onStatusChange: (item: DeclarationRow, status: "ACTIVE" | "EXCLUDED") => Promise<void>;
  onRemove: (item: DeclarationRow) => Promise<void>; onLoadMore: () => Promise<void>;
};

export function PersonalAiDeclarationHistory({ isSignedIn, locale, unifiedAction, hasMore, historyLoading, historyError, visibleItems, historyItems, historyFilters, setHistoryFilters, busy, onEdit, onStatusChange, onRemove, onLoadMore }: Props) {
  const number = (value: number | null) => value === null ? "NA" : new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 6 }).format(value);
  const t = (fr: string, en: string) => locale === "fr" ? fr : en;
  return (
    <>
    {isSignedIn ? <details open={unifiedAction ? undefined : true}>
      <summary className={unifiedAction ? "cursor-pointer text-sm font-semibold" : "sr-only"}>{t("Mes déclarations privées", "My private declarations")}</summary>
      <CmmCard as="section" tone="slate" variant="glass" size="lg" aria-labelledby="personal-ai-history-title">
        <h2 id="personal-ai-history-title" className="text-xl font-black text-slate-950 dark:text-slate-100">Mes déclarations privées</h2>
        <PersonalAiLedgerPanel complete={!hasMore} loading={historyLoading} error={historyError} rows={visibleItems.map((item) => ({
          id: item.id, status: item.status, period_start_utc: item.declaration.periodStartUtc,
          period_end_utc: item.declaration.periodEndUtc, declaration: item.declaration, snapshot: item.snapshot,
          methodology_version: item.snapshot.methodologyTrace?.version ?? "UNKNOWN", factor_version: item.snapshot.version ?? "UNKNOWN",
          source_identity_hash: item.source_identity_hash, cost_amount: (item as DeclarationRow & { cost_amount?: number | string | null }).cost_amount,
          cost_currency: (item as DeclarationRow & { cost_currency?: string | null }).cost_currency,
          quick_scenario: item.declaration.quickScenario,
        }))} />
        <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          <label className="grid gap-1 text-xs font-semibold">Fournisseur<select value={historyFilters.provider} onChange={(event) => setHistoryFilters((value) => ({ ...value, provider: event.target.value }))} className="rounded border border-slate-300 px-2 py-1"><option value="">Tous</option>{["MANUAL", "OPENAI", "ANTHROPIC", "GOOGLE", "MISTRAL", "OTHER"].map((value) => <option key={value}>{value}</option>)}</select></label>
          <label className="grid gap-1 text-xs font-semibold">Statut<select value={historyFilters.status} onChange={(event) => setHistoryFilters((value) => ({ ...value, status: event.target.value }))} className="rounded border border-slate-300 px-2 py-1"><option value="">Tous</option><option value="ACTIVE">Active</option><option value="EXCLUDED">Exclue</option></select></label>
          <label className="grid gap-1 text-xs font-semibold">Exécution<select value={historyFilters.execution} onChange={(event) => setHistoryFilters((value) => ({ ...value, execution: event.target.value }))} className="rounded border border-slate-300 px-2 py-1"><option value="">Toutes</option><option value="CLOUD">Cloud</option><option value="LOCAL">Locale</option></select></label>
          <label className="grid gap-1 text-xs font-semibold">Origine<select value={historyFilters.source} onChange={(event) => setHistoryFilters((value) => ({ ...value, source: event.target.value }))} className="rounded border border-slate-300 px-2 py-1"><option value="">Toutes</option>{["MANUAL", "PROVIDER_EXPORT", "PROVIDER_DASHBOARD", "LOCAL_LOG"].map((value) => <option key={value}>{value}</option>)}</select></label>
          <label className="grid gap-1 text-xs font-semibold">Modalité<select value={historyFilters.modality} onChange={(event) => setHistoryFilters((value) => ({ ...value, modality: event.target.value }))} className="rounded border border-slate-300 px-2 py-1"><option value="">Toutes</option><option value="IMAGES">Images</option><option value="AUDIO">Audio</option><option value="VIDEO">Vidéo</option></select></label>
          <label className="grid gap-1 text-xs font-semibold">Modèle, éditeur ou hébergeur<input value={historyFilters.model} onChange={(event) => setHistoryFilters((value) => ({ ...value, model: event.target.value }))} className="rounded border border-slate-300 px-2 py-1" /></label>
          <label className="grid gap-1 text-xs font-semibold">À partir de<input type="date" value={historyFilters.start} onChange={(event) => setHistoryFilters((value) => ({ ...value, start: event.target.value }))} className="rounded border border-slate-300 px-2 py-1" /></label>
          <label className="grid gap-1 text-xs font-semibold">Jusqu’au<input type="date" value={historyFilters.end} onChange={(event) => setHistoryFilters((value) => ({ ...value, end: event.target.value }))} className="rounded border border-slate-300 px-2 py-1" /></label>
        </div>
        {historyItems.length === 0 ? (
          <p className="mt-3 text-sm text-slate-700 dark:text-slate-100">{visibleItems.length === 0 ? "Aucune déclaration enregistrée." : "Aucune déclaration ne correspond à ces filtres."}</p>
        ) : (
          <ul className="mt-4 grid gap-3">
            {historyItems.map((item) => (
              <li key={item.id} id={`personal-ai-declaration-${item.id}`} data-testid="personal-ai-declaration-row" data-declaration-id={item.id} className="rounded-xl border border-slate-200 bg-white p-4">
                {unifiedAction && item.status === "ACTIVE" && <GoalAdoption locale={locale} scope={{ kind: "personal" }}
                  source={{ kind: "declaration", id: item.id, version: null }} />}
                <p className="font-bold text-slate-950 dark:text-slate-100">
                  {item.declaration.quickScenario
                    ? `Estimation rapide · ${item.declaration.quickScenario.chatbot === "OTHER" ? item.declaration.quickScenario.chatbotLabel : item.declaration.quickScenario.chatbot}`
                    : item.declaration.provider} · {item.declaration.periodStartUtc?.slice(0, 10) ?? "Période inconnue"}
                  {item.declaration.periodEndUtc ? ` – ${item.declaration.periodEndUtc.slice(0, 10)} UTC` : ""}
                  {" · "}{item.status === "ACTIVE" ? "Active" : "Exclue"}
                </p>
                {(Object.keys(item.declaration.tokenPercentages ?? {}).length > 0 || Boolean(item.declaration.hypotheticalTokenFields?.length)) && <p className="mt-1 text-sm text-slate-600 dark:text-slate-100">{t("Ventilation des tokens hypothétique", "Hypothetical token allocation")}</p>}
                <p className="mt-1 text-sm text-slate-700 dark:text-slate-100">
                  CO₂e : {number(item.snapshot.physicalTotals.operationalKgCo2e)} kg · eau : {number(item.snapshot.physicalTotals.totalWaterLiters)} L · tokens : {number(item.declaration.tokens?.logicalTotal ?? null)}
                </p>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-100">Source : {item.declaration.source} · provenance : {item.declaration.provenance} · normalisation : {item.declaration.normalizationVersion} · méthode : {item.snapshot.methodologyTrace?.version ?? "NA"} · facteurs : {item.snapshot.version ?? "NA"}</p>
                <details className="mt-3 rounded-lg border border-slate-200 p-3"><summary className="cursor-pointer font-semibold">{locale === "fr" ? "Trace scientifique du snapshot enregistré" : "Scientific trace of the saved snapshot"}</summary><ScientificTraceDetails isFrench={locale === "fr"} trace={item.snapshot.scientificTrace} /></details>
                <PersonalAiRevisions declarationId={item.id} imported={Boolean(item.source_identity_hash)} />
                <div className="mt-3 flex flex-wrap gap-3 text-sm">
                  {item.scoped_snapshot ? <span className="text-slate-700 dark:text-slate-100">{t("Bilan lié, snapshot scientifique conservé.", "Linked report with a preserved scientific snapshot.")}</span> : unifiedAction && item.declaration.quickScenario ? <span className="text-slate-700 dark:text-slate-100">Scénario hebdomadaire conservé en lecture seule.</span> : item.source_identity_hash ? (
                    <span className="text-slate-700 dark:text-slate-100">Pour modifier ce relevé, réimportez la source.</span>
                  ) : (
                    <button type="button" className="font-bold text-rose-800 underline" onClick={() => onEdit(item)}>Modifier</button>
                  )}
                  <button type="button" className="font-bold text-rose-800 underline" onClick={() => void onStatusChange(item, item.status === "ACTIVE" ? "EXCLUDED" : "ACTIVE")}>
                    {item.status === "ACTIVE" ? "Exclure" : "Réactiver"}
                  </button>
                  <button type="button" className="font-bold text-rose-800 underline" onClick={() => void onRemove(item)}>Supprimer</button>
                </div>
              </li>
            ))}
          </ul>
        )}
        {hasMore ? (
          <button type="button" onClick={() => void onLoadMore()} disabled={busy} className="mt-4 rounded-lg border border-rose-700 px-4 py-2 font-bold text-rose-800 disabled:opacity-50">
            {busy ? "Chargement…" : "Charger plus"}
          </button>
        ) : null}
      </CmmCard>
    </details> : null}
    </>
  );
}
