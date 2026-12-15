"use client";

import type { PersonalAiDeclarationDraft } from "@/lib/environmental-impact-estimator/personal-ai-usage-normalization";

type Refinement = NonNullable<PersonalAiDeclarationDraft["physicalRefinement"]>;
const defaults: Refinement = { version: "cache-aware-v1", batchSize: 16, kvPrecisionBits: 16,
  allowReferenceShape: false, allowUniformContext: false, assumedContextTokens: 32_000 };

export function PersonalAiRefinementFields({ value, onChange, locale }: {
  value: Refinement | null; onChange: (value: Refinement | null) => void; locale: "fr" | "en";
}) {
  const t = (fr: string, en: string) => locale === "fr" ? fr : en;
  const update = (patch: Partial<Refinement>) => { if (value) onChange({ ...value, ...patch }); };
  const field = "min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-950 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100";
  return <details className="mt-4 rounded-xl border border-slate-300 p-3 dark:border-slate-700">
    <summary className="cursor-pointer font-semibold">{t("Affiner l’estimation", "Refine the estimate")}</summary>
    <div className="mt-3 space-y-3 text-sm">
      <label className="flex items-start gap-2"><input type="checkbox" checked={!!value} onChange={event => onChange(event.target.checked ? { ...defaults } : null)} />
        <span>{t("Modéliser les entrées, le cache et l’attention KV", "Model input processing, cache and KV attention")}</span></label>
      {value && <>
        <p>{t("Cette extension physique CleanMyMap remplace le calcul énergétique de référence lorsqu’elle est applicable. Les paramètres non établis restent des hypothèses.", "This CleanMyMap physical extension replaces the reference energy calculation when applicable. Unverified parameters remain assumptions.")}</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="grid gap-1">{t("Taille du lot supposée", "Assumed batch size")}<input className={field} type="number" min={1} max={1024} step={1} value={value.batchSize}
            onChange={event => { const n = Number(event.target.value); if (Number.isSafeInteger(n) && n >= 1 && n <= 1024) update({ batchSize: n }); }} /></label>
          <label className="grid gap-1">{t("Précision KV supposée (bits)", "Assumed KV precision (bits)")}<select className={field} value={value.kvPrecisionBits}
            onChange={event => update({ kvPrecisionBits: Number(event.target.value) as Refinement["kvPrecisionBits"] })}>{[4, 8, 16, 32].map(bits => <option key={bits}>{bits}</option>)}</select></label>
        </div>
        <label className="flex items-start gap-2"><input type="checkbox" checked={value.allowReferenceShape} onChange={event => update({ allowReferenceShape: event.target.checked })} />
          <span>{t("Autoriser une géométrie GQA de référence si le modèle propriétaire ne publie pas son attention", "Allow reference GQA geometry when the proprietary model does not publish attention geometry")}</span></label>
        <label className="flex items-start gap-2"><input type="checkbox" checked={value.allowUniformContext} onChange={event => update({ allowUniformContext: event.target.checked })} />
          <span>{t("Autoriser la répartition hypothétique des requêtes et des entrées non mises en cache", "Allow hypothetical distribution of requests and uncached input")}</span></label>
        {value.allowUniformContext && <label className="grid gap-1">{t("Longueur de séquence supposée si le nombre de requêtes est inconnu", "Assumed sequence length when request count is unknown")}
          <input className={field} type="number" min={1} step={1} value={value.assumedContextTokens}
            onChange={event => { const n = Number(event.target.value); if (Number.isSafeInteger(n) && n >= 1) update({ assumedContextTokens: n }); }} /></label>}
        <details className="rounded-lg border border-current/20 p-2"><summary className="cursor-pointer">{t("Distribution de contexte déclarée (facultative)", "Declared context distribution (optional)")}</summary>
          <div className="mt-2 space-y-2">
            {(value.contextDistribution ?? []).map((bin, index) => <fieldset key={index} className="grid gap-2 sm:grid-cols-3">
              <legend>{t("Groupe", "Group")} {index + 1}</legend>
              {([["inputTokens", t("Entrée par requête", "Input per request")], ["outputTokens", t("Sortie par requête", "Output per request")], ["requests", t("Requêtes", "Requests")]] as const).map(([key, label]) =>
                <label key={key} className="grid gap-1">{label}<input className={field} type="number" min={key === "requests" ? 1 : 0} step={1} value={bin[key] ?? ""}
                  onChange={event => {
                    const raw = event.target.value, n = Number(raw);
                    if (raw === "" && key !== "outputTokens" || raw !== "" && (!Number.isSafeInteger(n) || n < (key === "requests" ? 1 : 0))) return;
                    const next = [...(value.contextDistribution ?? [])];
                    next[index] = { ...bin, [key]: raw === "" ? null : n };
                    update({ contextDistribution: next });
                  }} /></label>)}
              <button type="button" className="text-left underline" onClick={() => {
                const next = (value.contextDistribution ?? []).filter((_, i) => i !== index);
                update({ contextDistribution: next.length ? next : undefined });
              }}>{t("Retirer le groupe", "Remove group")}</button>
            </fieldset>)}
            <button type="button" className="rounded border border-current/30 px-2 py-1" disabled={(value.contextDistribution?.length ?? 0) >= 200}
              onClick={() => update({ contextDistribution: [...(value.contextDistribution ?? []), { inputTokens: 0, outputTokens: null, requests: 1 }] })}>
              {t("Ajouter un groupe", "Add group")}</button>
            <p className="text-xs">{t("Les groupes doivent reconstituer les compteurs déclarés. Une sortie inconnue reste vide.", "Groups must reconcile with declared counters. Leave unknown outputs blank.")}</p>
          </div>
        </details>
      </>}
    </div>
  </details>;
}
