"use client";
import { useState } from "react";
import { projectLitterMonitoring } from "@/lib/environmental-impact-estimator/collection-ecosystem-monitoring";

export function CollectionEcosystemMonitoring({ isFrench: fr }: { isFrench: boolean }) {
  const [values, setValues] = useState({ before: "", after: "", area: "", length: "" });
  const [sameProtocol, setSameProtocol] = useState(false);
  const parse = (s: string) => s.trim() === "" ? null : Number(s.replace(",", "."));
  const input = { sameProtocol, beforeCount: parse(values.before), afterCount: parse(values.after), areaM2: parse(values.area), lengthM: parse(values.length) };
  const result = projectLitterMonitoring(input);
  const labels = fr ? { before: "Objets avant", after: "Objets après", area: "Surface observée (m²)", length: "Longueur observée (m)" } : { before: "Items before", after: "Items after", area: "Observed area (m²)", length: "Observed length (m)" };
  const fmt = (n: number | null | undefined) => n == null ? "NA" : new Intl.NumberFormat(fr ? "fr-FR" : "en-US", { maximumSignificantDigits: 5 }).format(n);
  return <details className="rounded border p-3"><summary className="cursor-pointer font-semibold">{fr ? "Mesurer localement la pression des déchets" : "Measure local litter pressure"}</summary>
    <p className="mt-2 text-xs">{fr ? "Observation facultative, non sauvegardée. Compter avant/après sur la même zone selon le même protocole; ne pas assimiler une masse projetée à un service restauré. Les nombres peuvent aussi augmenter." : "Optional unsaved observation. Count before/after on the same area with the same protocol; projected mass does not measure restored services. Counts can also increase."}</p>
    <label className="mt-2 flex gap-2 text-sm"><input type="checkbox" checked={sameProtocol} onChange={event => setSameProtocol(event.target.checked)} />{fr ? "Même périmètre et même protocole avant/après" : "Same area and protocol before/after"}</label>
    <div className="mt-2 grid gap-2 sm:grid-cols-2">{(Object.keys(labels) as Array<keyof typeof labels>).map(key => {
      const n = parse(values[key]); const valid = n === null || (Number.isFinite(n) && (key === "before" || key === "after" ? Number.isSafeInteger(n) && n >= 0 : n > 0));
      return <label key={key} className="grid gap-1 text-sm">{labels[key]}<input inputMode="decimal" className="rounded border px-2 py-1" value={values[key]} aria-invalid={!valid} onChange={event => setValues(prev => ({ ...prev, [key]: event.target.value }))} /></label>;
    })}</div>
    <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2"><div><dt>{fr ? "Variation (objets en moins)" : "Difference (fewer items)"}</dt><dd>{fmt(result?.difference)}</dd></div><div><dt>{fr ? "Réduction relative (%)" : "Relative reduction (%)"}</dt><dd>{fmt(result?.relativeReductionPercent)}</dd></div><div><dt>{fr ? "Densité avant / après (objets/m²)" : "Before / after density (items/m²)"}</dt><dd>{fmt(result?.beforePerM2)} / {fmt(result?.afterPerM2)}</dd></div><div><dt>{fr ? "Avant / après (objets/100 m)" : "Before / after (items/100 m)"}</dt><dd>{fmt(result?.beforePer100M)} / {fmt(result?.afterPer100M)}</dd></div></dl>
    <p className="mt-2 text-xs">{fr ? "Bénéfice carbone, récupération de biodiversité et valeur des services écosystémiques : NA sans étude dédiée." : "Carbon benefit, biodiversity recovery and ecosystem service value: NA without dedicated assessment."}</p>
  </details>;
}
