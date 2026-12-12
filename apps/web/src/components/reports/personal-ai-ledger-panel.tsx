"use client";

import { useEffect, useMemo, useState } from "react";
import { aggregatePersonalAiMonths, evaluatePersonalAiBudget, resolvePersonalAiBudgetUsage, type PersonalAiLedgerRow } from "@/lib/environmental-impact-estimator/personal-ai-ledger";

type Budget = { id: string; month_utc: string; metric: "TOKENS" | "COST"; currency: string | null; target: number | null; alert_enabled: boolean; alert_percent: number; revision: number };

function currentMonth(): string { return new Date().toISOString().slice(0, 7); }
function format(value: number | null): string { return value === null ? "NA" : new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2 }).format(value); }

export function PersonalAiLedgerPanel({ rows, complete, loading, error }: { rows: PersonalAiLedgerRow[]; complete: boolean; loading: boolean; error: boolean }) {
  const [budgets, setBudgets] = useState<Budget[]>([]);
  const [monthUtc, setMonthUtc] = useState(currentMonth);
  const [tokenDraft, setTokenDraft] = useState<{ key: string; target: string; alertEnabled: boolean; alertPercent: string } | null>(null);
  const [costDraft, setCostDraft] = useState<{ key: string; target: string; alertEnabled: boolean; alertPercent: string } | null>(null);
  const [currency, setCurrency] = useState("EUR");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const aggregates = useMemo(() => aggregatePersonalAiMonths(rows), [rows]);
  const current = aggregates.find((item) => item.monthUtc === monthUtc);
  const tokenBudgetRevision = budgets.find((item) => item.month_utc.slice(0, 7) === monthUtc && item.metric === "TOKENS");
  const costBudgetRevision = budgets.find((item) => item.month_utc.slice(0, 7) === monthUtc && item.metric === "COST" && item.currency === currency);
  const tokenBudget = tokenBudgetRevision?.target === null ? undefined : tokenBudgetRevision;
  const costBudget = costBudgetRevision?.target === null ? undefined : costBudgetRevision;
  const tokenBudgetKey = `${monthUtc}:${tokenBudgetRevision?.id ?? "absent"}:${tokenBudgetRevision?.revision ?? 0}`;
  const costBudgetKey = `${monthUtc}:${currency}:${costBudgetRevision?.id ?? "absent"}:${costBudgetRevision?.revision ?? 0}`;
  const activeTokenDraft = tokenDraft?.key === tokenBudgetKey ? tokenDraft : null;
  const activeCostDraft = costDraft?.key === costBudgetKey ? costDraft : null;
  const tokensTarget = activeTokenDraft?.target ?? (tokenBudget ? String(tokenBudget.target) : "");
  const tokenAlertEnabled = activeTokenDraft?.alertEnabled ?? tokenBudget?.alert_enabled ?? false;
  const tokenAlertPercent = activeTokenDraft?.alertPercent ?? String(tokenBudget?.alert_percent ?? 80);
  const costTarget = activeCostDraft?.target ?? (costBudget ? String(costBudget.target) : "");
  const costAlertEnabled = activeCostDraft?.alertEnabled ?? costBudget?.alert_enabled ?? false;
  const costAlertPercent = activeCostDraft?.alertPercent ?? String(costBudget?.alert_percent ?? 80);

  useEffect(() => {
    let active = true;
    void fetch("/api/personal-ai/budgets", { cache: "no-store" }).then(async (response) => {
      if (!response.ok) throw new Error("Budgets indisponibles.");
      const payload = await response.json() as { items: Budget[] };
      if (active) setBudgets(Array.isArray(payload.items) ? payload.items.filter((item) => item && typeof item.month_utc === "string" && (item.metric === "TOKENS" || item.metric === "COST")) : []);
    }).catch(() => { if (active) setStatus("Budgets indisponibles."); });
    return () => { active = false; };
  }, []);

  async function saveBudget(metric: "TOKENS" | "COST", remove = false) {
    const raw = metric === "TOKENS" ? tokensTarget : costTarget;
    const target = remove || !raw.trim() ? null : Number(raw);
    const existing = metric === "TOKENS" ? tokenBudget : costBudget;
    if ((target === null && !existing) || (target !== null && (!Number.isFinite(target) || target < 0))) { setStatus("Saisissez un budget numérique positif ou nul, ou retirez un budget existant en vidant le champ."); return; }
    setBusy(true); setStatus("");
    try {
      const response = await fetch("/api/personal-ai/budgets", { method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ monthUtc, metric, currency: metric === "COST" ? currency : null, target,
          alertEnabled: metric === "TOKENS" ? tokenAlertEnabled : costAlertEnabled,
          alertPercent: Number(metric === "TOKENS" ? tokenAlertPercent : costAlertPercent), expectedRevision: (metric === "TOKENS" ? tokenBudgetRevision : costBudgetRevision)?.revision ?? 0 }) });
      const payload = await response.json() as { item?: Budget | null; error?: string };
      if (response.status === 409) {
        const latest = await fetch("/api/personal-ai/budgets", { cache: "no-store" });
        if (latest.ok) {
          const currentBudgets = await latest.json() as { items: Budget[] };
          setBudgets(Array.isArray(currentBudgets.items) ? currentBudgets.items : []);
        }
        throw new Error(payload.error ?? "Ce budget a changé dans un autre onglet. Rechargez-le avant de réessayer.");
      }
      if (!response.ok || (target !== null && !payload.item)) throw new Error(payload.error ?? "Budget indisponible.");
      setBudgets((items) => {
        const remaining = items.filter((item) => !(item.month_utc.slice(0, 7) === monthUtc && item.metric === metric && item.currency === (metric === "COST" ? currency : null)));
        return payload.item ? [...remaining, payload.item] : remaining;
      });
      setStatus(target === null ? "Budget retiré." : "Budget enregistré.");
    } catch (cause) { setStatus(cause instanceof Error ? cause.message : "Budget indisponible."); }
    finally { setBusy(false); }
  }

  const unattributed = (current?.unattributedCrossMonthDeclarations ?? 0) > 0;
  const historyReady = complete && !loading && !error;
  const tokenUsage = resolvePersonalAiBudgetUsage({ aggregate: current, complete, loading, error, metric: "TOKENS" });
  const costUsage = resolvePersonalAiBudgetUsage({ aggregate: current, complete, loading, error, metric: "COST", currency });
  const tokenState = evaluatePersonalAiBudget({ target: tokenBudget?.target ?? null, used: tokenUsage,
    alertEnabled: tokenBudget?.alert_enabled ?? false, alertPercent: tokenBudget?.alert_percent ?? 80 });
  const costState = evaluatePersonalAiBudget({ target: costBudget?.target ?? null, used: costUsage,
    alertEnabled: costBudget?.alert_enabled ?? false, alertPercent: costBudget?.alert_percent ?? 80 });

  return <section aria-labelledby="personal-ai-ledger-title" className="mt-6 rounded-xl border border-slate-200 bg-white p-4">
    <h3 id="personal-ai-ledger-title" className="text-lg font-black text-slate-950">Synthèse mensuelle UTC et budgets privés</h3>
    {!historyReady || unattributed ? <p className="mt-2 text-sm text-amber-900">Synthèse incomplète ou indisponible : les soldes de budget restent inconnus.</p> : null}
    <label className="mt-3 grid max-w-xs gap-1 text-sm font-semibold">Mois UTC
      <input type="month" value={monthUtc} onChange={(event) => { setTokenDraft(null); setCostDraft(null); setMonthUtc(event.target.value); }} className="rounded-lg border border-slate-300 px-3 py-2" />
    </label>
    <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
      <div><dt>Tokens logiques connus</dt><dd className="font-bold">{format(current?.logicalTokens ?? null)} · activité sans tokens séparée : {current?.activityOnlyDeclarations ?? 0}</dd></div>
      <div><dt>Requêtes connues</dt><dd className="font-bold">{format(current?.requests ?? null)}</dd></div>
      <div><dt>Coûts déclarés par devise</dt><dd className="font-bold">{current && Object.keys(current.costs).length ? Object.entries(current.costs).map(([code, value]) => `${format(value)} ${code}`).join(" · ") : "NA"}</dd></div>
      <div><dt>Énergie par frontière</dt><dd className="font-bold">{current && Object.keys(current.energyByBoundary).length ? Object.entries(current.energyByBoundary).map(([boundary, value]) => `${format(value)} kWh (${boundary})`).join(" · ") : "NA"}</dd></div>
      <div><dt>CO₂e connu par méthode/facteurs</dt><dd className="font-bold">{current && Object.keys(current.operationalCo2eByMethodFactor).length ? Object.entries(current.operationalCo2eByMethodFactor).map(([version, value]) => `${format(value)} kg (${version})`).join(" · ") : "NA"}</dd></div>
      <div><dt>Eau connue par méthode/facteurs</dt><dd className="font-bold">{current && Object.keys(current.totalWaterLitersByMethodFactor).length ? Object.entries(current.totalWaterLitersByMethodFactor).map(([version, value]) => `${format(value)} L (${version})`).join(" · ") : "NA"}</dd></div>
      <div><dt>Déclarations exclues</dt><dd className="font-bold">{current?.excludedDeclarations ?? 0}</dd></div>
      <div><dt>Déclarations avec couverture incomplète</dt><dd className="font-bold">{current?.incompleteDeclarations ?? 0}</dd></div>
      <div><dt>Périodes multi-mois non attribuées</dt><dd className="font-bold">{current?.unattributedCrossMonthDeclarations ?? 0}</dd></div>
    </dl>
    <div className="mt-4 grid gap-4 md:grid-cols-2">
      <fieldset className="grid gap-2 rounded-lg border border-slate-200 p-3"><legend className="font-bold">Budget de tokens</legend>
        <p className="text-sm">{tokenState.state === "ABSENT" ? "Aucun budget défini" : tokenState.state === "UNKNOWN_USAGE" ? "Usage incomplet ou inconnu" : `Reste ${format(tokenState.remaining)} tokens${tokenState.thresholdReached ? " · seuil d’alerte atteint" : ""}`}</p>
        <label className="grid gap-1 text-sm">Plafond mensuel<input inputMode="decimal" value={tokensTarget} onChange={(event) => setTokenDraft({ key: tokenBudgetKey, target: event.target.value, alertEnabled: tokenAlertEnabled, alertPercent: tokenAlertPercent })} className="rounded-lg border border-slate-300 px-3 py-2" /></label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={tokenAlertEnabled} onChange={(event) => setTokenDraft({ key: tokenBudgetKey, target: tokensTarget, alertEnabled: event.target.checked, alertPercent: tokenAlertPercent })} />Activer l’alerte</label>
        <label className="grid max-w-36 gap-1 text-sm">Seuil (%)<input type="number" min="1" max="100" value={tokenAlertPercent} onChange={(event) => setTokenDraft({ key: tokenBudgetKey, target: tokensTarget, alertEnabled: tokenAlertEnabled, alertPercent: event.target.value })} className="rounded-lg border border-slate-300 px-3 py-2" /></label>
        <div className="flex gap-3"><button type="button" disabled={busy} onClick={() => void saveBudget("TOKENS")} className="w-fit rounded-lg bg-rose-700 px-3 py-2 font-bold text-white disabled:opacity-50">Enregistrer</button>{tokenBudget ? <button type="button" disabled={busy} onClick={() => void saveBudget("TOKENS", true)} className="font-bold text-slate-700 underline disabled:opacity-50">Retirer</button> : null}</div>
      </fieldset>
      <fieldset className="grid gap-2 rounded-lg border border-slate-200 p-3"><legend className="font-bold">Budget monétaire indépendant</legend>
        <p className="text-sm">{costState.state === "ABSENT" ? "Aucun budget défini" : costState.state === "UNKNOWN_USAGE" ? "Coût connu incomplet ou indisponible" : `Reste ${format(costState.remaining)} ${currency}${costState.thresholdReached ? " · seuil d’alerte atteint" : ""}`}</p>
        <div className="grid grid-cols-[1fr_auto] gap-2"><label className="grid gap-1 text-sm">Plafond<input inputMode="decimal" value={costTarget} onChange={(event) => setCostDraft({ key: costBudgetKey, target: event.target.value, alertEnabled: costAlertEnabled, alertPercent: costAlertPercent })} className="rounded-lg border border-slate-300 px-3 py-2" /></label><label className="grid gap-1 text-sm">Devise<input maxLength={3} value={currency} onChange={(event) => { setCostDraft(null); setCurrency(event.target.value.toUpperCase()); }} className="w-20 rounded-lg border border-slate-300 px-3 py-2" /></label></div>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={costAlertEnabled} onChange={(event) => setCostDraft({ key: costBudgetKey, target: costTarget, alertEnabled: event.target.checked, alertPercent: costAlertPercent })} />Activer l’alerte</label>
        <label className="grid max-w-36 gap-1 text-sm">Seuil (%)<input type="number" min="1" max="100" value={costAlertPercent} onChange={(event) => setCostDraft({ key: costBudgetKey, target: costTarget, alertEnabled: costAlertEnabled, alertPercent: event.target.value })} className="rounded-lg border border-slate-300 px-3 py-2" /></label>
        <div className="flex gap-3"><button type="button" disabled={busy} onClick={() => void saveBudget("COST")} className="w-fit rounded-lg bg-rose-700 px-3 py-2 font-bold text-white disabled:opacity-50">Enregistrer</button>{costBudget ? <button type="button" disabled={busy} onClick={() => void saveBudget("COST", true)} className="font-bold text-slate-700 underline disabled:opacity-50">Retirer</button> : null}</div>
      </fieldset>
    </div>
    <p role="status" className="mt-3 text-sm text-slate-700">{status}</p>
  </section>;
}
