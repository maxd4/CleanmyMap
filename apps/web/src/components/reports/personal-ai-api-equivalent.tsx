"use client";

import { useEffect, useRef, useState } from "react";
import type { ApiEquivalent, ApiMoney, ApiPricingInput } from "@/lib/environmental-impact-estimator/ai-api-equivalent";
import type { ApiPriceMode } from "@/lib/environmental-impact-estimator/ai-api-pricing-catalog";

const labels: Record<string, [string, string]> = {
  CALCULATED: ["Calculé", "Calculated"], ESTIMATED: ["Estimé", "Estimated"], PARTIAL: ["Partiel", "Partial"], UNAVAILABLE: ["Indisponible", "Unavailable"],
  DIRECT_OPERATOR_ASSUMED: ["API directe supposée", "Direct API assumed"], CURRENT_LIST_PRICE: ["Tarif public de référence actuel", "Current public list price"],
  NO_CACHE_ASSUMED: ["Absence de cache supposée", "No cache assumed"], EIGHTY_TWENTY_NO_CACHE: ["Scénario hypothétique 80 % entrée, 20 % sortie, sans cache", "Hypothetical 80% input, 20% output, no cache"],
  HYPOTHETICAL_TOKEN_SPLIT: ["Ventilation hypothétique", "Hypothetical token split"], TIME_BAND_DECLARED: ["Créneau tarifaire déclaré", "Declared pricing time band"],
  SCENARIO_TOKEN_SPLIT_ASSUMED: ["Ventilation du scénario supposée", "Scenario token split assumed"],
  NO_CACHE_WRITE_ASSUMED: ["Absence d’écriture cache supposée pour le prix", "No cache writes assumed for pricing"],
  MODEL_OR_API_UNAVAILABLE: ["Modèle ou API indisponible", "Model or API unavailable"], TARIFF_UNAVAILABLE: ["Tarif compatible indisponible", "Compatible tariff unavailable"],
  HISTORICAL_RATE_UNAVAILABLE: ["Tarif historique non établi", "Historical rate not established"], MODE_UNAVAILABLE: ["Mode tarifaire non documenté", "Pricing mode undocumented"],
  TIME_BAND_REQUIRED: ["Créneau tarifaire requis", "Pricing time band required"], PER_REQUEST_TIER_UNKNOWN: ["Seuil par requête inconnu", "Per-request tier unknown"],
  THINKING_MODE_REQUIRED: ["Mode de raisonnement tarifaire requis", "Pricing reasoning mode required"],
  WEEKLY_VISIBLE_TEXT_ONLY: ["Texte visible uniquement, contexte interne inconnu", "Visible text only, internal context unknown"],
  SHORT_CONTEXT_ASSUMED: ["Requêtes courtes supposées", "Short requests assumed"],
  RATE_CHANGE_REQUIRES_SPLIT: ["Période à scinder au changement tarifaire", "Split period at the price change"],
  AMBIGUOUS_TARIFF: ["Tarifs concurrents à vérifier", "Conflicting tariffs require review"],
  REQUEST_LENGTH_CONTRADICTION: ["Longueur des requêtes incohérente", "Request lengths conflict"], TOKEN_CONTRADICTION: ["Compteurs incohérents", "Token counts conflict"],
  input: ["Entrées", "Input"], output: ["Sorties et raisonnement", "Output and reasoning"], cacheRead: ["Cache lu", "Cache read"],
  cacheWrite: ["Cache écrit", "Cache write"], cacheStorage: ["Stockage du cache", "Cache storage"],
};
export function PersonalAiApiEquivalentCard({ result, locale }: { result: ApiEquivalent | null; locale: "fr" | "en" }) {
  const t = (fr: string, en: string) => locale === "fr" ? fr : en;
  const label = (key: string) => {
    const [base, suffix] = key.split(" · ");
    const translated = labels[base]?.[locale === "fr" ? 0 : 1];
    return translated ? `${translated}${suffix ? ` · ${suffix}` : ""}` : key.replace(/^MISSING_/, t("Donnée manquante · ", "Missing · "));
  };
  const money = (value: string | null) => value === null || !result?.currency ? "NA" : `${new Intl.NumberFormat(locale, { maximumSignificantDigits: 8 }).format(Number(value))} ${result.currency}`;
  return <section aria-label={t("Équivalent API", "API equivalent")} className="rounded-xl border border-slate-300 bg-slate-50 p-4 text-slate-950 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100">
    <h3 className="text-sm font-semibold">{t("Équivalent API", "API equivalent")}</h3>
    <p className="mt-1 text-2xl font-bold tabular-nums">{result ? money(result.amount) : "—"}</p>
    {result && <p className="text-xs text-slate-600 dark:text-slate-300">{label(result.status)}</p>}
    <details className="mt-2 text-sm"><summary className="cursor-pointer font-medium">{t("Détails du prix", "Price details")}</summary>
      <div className="mt-2 space-y-2">
        {result && <><dl className="grid gap-1">{Object.entries(result.components).map(([key, value]) => <div key={key} className="flex justify-between gap-2"><dt>{label(key)}</dt><dd>{money(value)}</dd></div>)}
          {[[t("Sans cache", "Without cache"), result.withoutCache], [t("Économie nette du cache", "Net cache saving"), result.netCacheSaving]].map(([key, value]) => <div key={key} className="flex justify-between gap-2"><dt>{key}</dt><dd>{money(value)}</dd></div>)}
          <div className="flex justify-between gap-2"><dt>{t("Montant payé déclaré", "Declared amount paid")}</dt><dd>{result.paid ? `${result.paid.amount} ${result.paid.currency} · ${result.paid.tax}` : "NA"}</dd></div>
          <div className="flex justify-between gap-2"><dt>{t("Abonnement sur la période", "Subscription for period")}</dt><dd>{result.subscription ? `${result.subscription.amount} ${result.subscription.currency} · ${result.subscription.tax}` : "NA"}</dd></div>
          <div className="flex justify-between gap-2"><dt>{t("Rapport API / abonnement", "API / subscription ratio")}</dt><dd>{result.subscriptionRatio ?? "NA"}</dd></div></dl>
          <ul className="list-disc pl-5 text-xs">{result.assumptions.map((item, index) => <li key={`${item}-${index}`}>{label(item)}</li>)}</ul>
          {result.rates && result.currency && <div className="text-xs"><p className="font-semibold">{t("Tarifs unitaires", "Unit prices")} · {result.priceDate ?? result.verifiedOn}</p>
            <ul className="list-disc pl-5">{[["input", result.rates.input], ["cacheRead", result.rates.read], ["output", result.rates.output],
              ...Object.entries(result.rates.write ?? {}).map(([ttl, rate]) => [`cacheWrite · ${ttl}`, rate]),
              ...(result.rates.storagePerMillionTokenHour === undefined ? [] : [["cacheStorage · h", result.rates.storagePerMillionTokenHour]])
            ].map(([key, rate]) => <li key={String(key)}>{label(String(key))} · {rate == null ? "NA" : `${rate} ${result.currency}`} / {String(key).startsWith("cacheStorage") ? t("million de tokens-heures", "million token-hours") : t("million de tokens", "million tokens")}</li>)}</ul></div>}
          {result.source && <a className="underline" href={result.source} target="_blank" rel="noopener noreferrer" aria-describedby="cmm-new-tab-hint">{t("Source tarifaire", "Pricing source")} · {result.verifiedOn}</a>}
          {result.conditionsSource && <a className="block underline" href={result.conditionsSource} target="_blank" rel="noopener noreferrer" aria-describedby="cmm-new-tab-hint">{t("Conditions tarifaires", "Pricing conditions")}</a>}
          <p className="text-xs">{result.version} · {result.tariffKey ?? "NA"}</p></>}
        <p className="text-xs">{t("Comparaison indicative, sans valeur de facture ni d’économie réalisée.", "Indicative comparison, not a bill or realized saving.")}</p>
      </div>
    </details>
  </section>;
}

function PriceDecimalInput({ value, onChange, className, label }: { value: string | null; onChange: (value: string | null) => void; className: string; label: string }) {
  const [text, setText] = useState(value ?? "");
  const committed = useRef(value);
  useEffect(() => {
    if (value !== committed.current) {
      committed.current = value;
      setText(value ?? "");
    }
  }, [value]);
  return <input className={className} aria-label={label} inputMode="decimal" value={text} onChange={event => {
    const raw = event.target.value.replace(",", ".");
    if (!/^\d{0,20}(?:\.\d{0,8})?$/.test(raw)) return;
    setText(raw);
    if (raw === "" || /^\d+(?:\.\d{1,8})?$/.test(raw)) {
      const next = raw || null;
      committed.current = next;
      onChange(next);
    }
  }} onBlur={() => setText(committed.current ?? "")} />;
}

export function PersonalAiApiPricingFields({ value, onChange, locale }: { value: ApiPricingInput; onChange: (value: ApiPricingInput) => void; locale: "fr" | "en" }) {
  const t = (fr: string, en: string) => locale === "fr" ? fr : en;
  const update = (patch: Partial<ApiPricingInput>) => onChange({ ...value, ...patch });
  const cls = "rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-950 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100";
  function amountField(key: "subscription" | "paid", title: string) {
    const money = value[key];
    const setMoney = (patch: Partial<ApiMoney>) => update({ [key]: { amount: "0", currency: "USD", tax: "UNKNOWN", ...money, ...patch } });
    return <fieldset className="grid gap-2"><legend>{title}</legend><PriceDecimalInput className={cls} label={title} value={money?.amount ?? null} onChange={amount => amount === null ? update({ [key]: null }) : setMoney({ amount })} />
      {money && <div className="flex gap-2"><select aria-label={`${title} · ${t("Devise", "Currency")}`} className={cls} value={money.currency} onChange={e => setMoney({ currency: e.target.value as ApiMoney["currency"] })}><option>USD</option><option>EUR</option><option>CNY</option></select>
        <select aria-label={`${title} · Tax`} className={cls} value={money.tax} onChange={e => setMoney({ tax: e.target.value as ApiMoney["tax"] })}><option value="UNKNOWN">{t("Taxe inconnue", "Tax unknown")}</option><option>HT</option><option>TTC</option></select></div>}
    </fieldset>;
  }
  return <details className="rounded-xl border border-slate-300 p-3 dark:border-slate-700"><summary className="cursor-pointer font-semibold">{t("Paramètres de prix API", "API pricing settings")}</summary>
    <div className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
      <label className="grid gap-1">{t("Opérateur API", "API operator")}<select className={cls} value={value.operator ?? ""} onChange={e => update({ operator: e.target.value || null })}><option value="">{t("Déterminé selon le tarif", "Determined from tariff")}</option>{["openai", "anthropic", "google", "mistral", "deepseek", "alibaba"].map(op => <option key={op} value={op}>{op}</option>)}</select></label>
      <label className="grid gap-1">{t("Mode tarifaire", "Pricing mode")}<select className={cls} value={value.mode} onChange={e => update({ mode: e.target.value as ApiPriceMode })}>{["STANDARD", "BATCH", "FLEX", "FAST", "PRIORITY", "ULTRAFAST"].map(mode => <option key={mode}>{mode}</option>)}</select></label>
      <label className="grid gap-1">{t("Base tarifaire", "Pricing basis")}<select className={cls} value={value.basis} onChange={e => update({ basis: e.target.value as ApiPricingInput["basis"] })}><option value="CURRENT_LIST">{t("Tarif public actuel", "Current public list")}</option><option value="USAGE_PERIOD">{t("Période d’utilisation", "Usage period")}</option></select></label>
      {value.basis === "CURRENT_LIST" && <label className="grid gap-1">{t("Date de référence du tarif", "Price reference date")}<input className={cls} type="date" value={value.priceAsOf ?? ""} onChange={e => update({ priceAsOf: e.target.value || null })} /></label>}
      <label className="grid gap-1">{t("Périmètre tarifaire", "Pricing region")}<select className={cls} value={value.region} onChange={e => update({ region: e.target.value })}>{["GLOBAL", "EU", "US", "CHINA", "INTERNATIONAL"].map(region => <option key={region}>{region}</option>)}</select></label>
      <label className="grid gap-1">{t("Durée de cache écrit", "Cache write lifetime")}<select className={cls} value={value.cacheTtl ?? ""} onChange={e => update({ cacheTtl: e.target.value || null })}><option value="">NA</option>{["5m", "30m", "1h", "12h"].map(ttl => <option key={ttl}>{ttl}</option>)}</select></label>
      <label className="grid gap-1">{t("Tokens de cache écrit pour 1 h", "Tokens written with 1h lifetime")}<input className={cls} type="number" min="0" step="1" value={value.cacheWrite1h ?? ""} onChange={e => { const n = Number(e.target.value); if (e.target.value === "" || Number.isSafeInteger(n) && n >= 0) update({ cacheWrite1h: e.target.value === "" ? null : n }); }} /></label>
      <label className="grid gap-1">{t("Stockage cache (tokens-heures)", "Cache storage (token-hours)")}<PriceDecimalInput className={cls} label={t("Stockage cache (tokens-heures)", "Cache storage (token-hours)")} value={value.cacheTokenHours} onChange={cacheTokenHours => update({ cacheTokenHours })} /></label>
      <label className="grid gap-1">{t("Entrée par requête uniforme déclarée", "Declared uniform input per request")}<input className={cls} type="number" min="0" step="1" value={value.uniformRequestInputTokens ?? ""} onChange={e => { const n = Number(e.target.value); if (e.target.value === "" || Number.isSafeInteger(n) && n >= 0) update({ uniformRequestInputTokens: e.target.value === "" ? null : n }); }} /></label>
      <label className="grid gap-1">{t("Créneau tarifaire", "Pricing time band")}<select className={cls} value={value.timeBand ?? ""} onChange={e => update({ timeBand: (e.target.value || null) as ApiPricingInput["timeBand"] })}><option value="">NA</option><option value="PEAK">{t("Pointe", "Peak")}</option><option value="OFF_PEAK">{t("Hors pointe", "Off-peak")}</option></select></label>
      <label className="grid gap-1">{t("Mode de cache", "Cache mode")}<select className={cls} value={value.cacheKind ?? ""} onChange={e => update({ cacheKind: (e.target.value || null) as ApiPricingInput["cacheKind"] })}><option value="">NA</option><option value="IMPLICIT">{t("Implicite", "Implicit")}</option><option value="EXPLICIT">{t("Explicite", "Explicit")}</option></select></label>
      <label className="grid gap-1">{t("Raisonnement tarifaire", "Pricing reasoning mode")}<select className={cls} value={value.thinkingMode ?? ""} onChange={e => update({ thinkingMode: (e.target.value || null) as ApiPricingInput["thinkingMode"] })}><option value="">NA</option><option value="THINKING">{t("Avec raisonnement", "Thinking")}</option><option value="NON_THINKING">{t("Sans raisonnement", "Non-thinking")}</option></select></label>
      {amountField("subscription", t("Abonnement sur la période", "Subscription for period"))}{amountField("paid", t("Montant réellement payé", "Amount actually paid"))}
    </div>
  </details>;
}
