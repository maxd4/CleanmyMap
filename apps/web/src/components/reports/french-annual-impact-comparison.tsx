import {
  compareFrenchAnnualEnvironmentalAmounts,
  type FrenchAnnualEnvironmentalAmounts,
} from "@/lib/impact/impact-terrain-2026";
import type { FrenchAnnualReferenceId } from "@/lib/impact/impact-terrain-2026-constants";

const referenceIds: readonly FrenchAnnualReferenceId[] = [
  "residentialElectricity",
  "consumptionCarbon",
  "water",
];

type Series = Readonly<{
  label: Readonly<{ fr: string; en: string }>;
  amounts: FrenchAnnualEnvironmentalAmounts & {
    waterDirectLiters?: number | null;
    waterIndirectLiters?: number | null;
  };
}>;

function amount(value: number, locale: string): string {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(value);
}

function duration(months: number | null, locale: string, unavailable: string): string {
  if (months == null) return unavailable;
  const formatted = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  if (months >= 12) {
    const years = months / 12;
    const unit = locale === "fr-FR" ? (Math.abs(years - 1) < 0.05 ? "an" : "ans") : (Math.abs(years - 1) < 0.05 ? "year" : "years");
    return `${formatted.format(years)} ${unit}`;
  }
  return `${formatted.format(months)} ${locale === "fr-FR" ? "mois" : "months"}`;
}

function safeHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return (url.protocol === "http:" || url.protocol === "https:") && Boolean(url.hostname);
  } catch {
    return false;
  }
}

export function FrenchAnnualImpactComparison({ series, isFrench = true }: {
  series: readonly Series[];
  isFrench?: boolean;
}) {
  if (series.length === 0) return null;
  const comparisons = series.map((item) => ({
    label: item.label,
    values: compareFrenchAnnualEnvironmentalAmounts({
      ...item.amounts,
      waterLiters: item.amounts.waterLiters ?? item.amounts.waterDirectLiters ?? item.amounts.waterIndirectLiters,
    }),
    waterScope: item.amounts.waterLiters != null
      ? "total"
      : item.amounts.waterDirectLiters != null
        ? "direct"
        : item.amounts.waterIndirectLiters != null
          ? "indirect"
          : "unavailable",
  }));
  const baseline = comparisons[0];
  if (!baseline) return null;
  const locale = isFrench ? "fr-FR" : "en-US";
  const text = isFrench
    ? {
        title: "Repères annuels par habitant en France",
        explanation: "La durée compare la quantité calculée à une référence annuelle; l’activité n’est pas annualisée. Repère pédagogique sans équivalence des frontières de calcul. Une ACV partielle reste partielle.",
        reference: "Référence",
        value: "Valeur annuelle",
        unavailable: "NA",
        partialDirect: "Partielle — eau directe seulement",
        partialIndirect: "Partielle — eau indirecte seulement",
        partialCarbon: "Comparaison de l’indicateur carbone calculé (ACV partielle), pas d’une ACV exhaustive.",
        yearUnknown: "année inconnue",
        source: "Provenance, méthode et limites",
        openSource: "Source",
      }
    : {
        title: "French annual per-person references",
        explanation: "Duration compares the calculated amount with an annual reference; activity is not annualized. This is a pedagogical scale cue, not an equivalent calculation boundary. A partial LCA remains partial.",
        reference: "Reference",
        value: "Annual value",
        unavailable: "NA",
        partialDirect: "Partial — direct water only",
        partialIndirect: "Partial — indirect water only",
        partialCarbon: "Comparison uses the calculated carbon indicator (partial LCA), not a full LCA.",
        yearUnknown: "year unknown",
        source: "Provenance, method, and limits",
        openSource: "Source",
      };

  return <section aria-label={text.title} className="mt-4 rounded-xl border border-slate-200 bg-white p-3">
    <h4 className="font-semibold text-slate-900">{text.title}</h4>
    <p className="mt-1 text-xs text-slate-600">{text.explanation}</p>
    <div className="mt-3 overflow-x-auto">
      <table className="w-full min-w-[36rem] text-left text-xs">
        <thead className="bg-slate-50 text-slate-700"><tr>
          <th className="p-2">{text.reference}</th>
          <th className="p-2">{text.value}</th>
          {comparisons.map((item, index) => <th className="p-2" key={`${item.label.fr}-${index}`}>{item.label[isFrench ? "fr" : "en"]}</th>)}
        </tr></thead>
        <tbody>{referenceIds.map((id) => {
          const comparison = baseline.values[id];
          const { reference } = comparison;
          return <tr className="border-t border-slate-100 align-top" key={id}>
            <th scope="row" className="p-2 font-medium text-slate-800">
              {reference.name[isFrench ? "fr" : "en"]}
              <details className="mt-1 font-normal text-slate-600">
                <summary className="cursor-pointer underline">{text.source}</summary>
                <p className="mt-1">{reference.geography[isFrench ? "fr" : "en"]}</p>
                <p className="mt-1">{reference.method[isFrench ? "fr" : "en"]}</p>
                <p className="mt-1">{reference.provenance[isFrench ? "fr" : "en"]} · {reference.version}</p>
                <p className="mt-1">{reference.limitations[isFrench ? "fr" : "en"]}</p>
                {reference.sourceUrls.map((url) => safeHttpUrl(url)
                  ? <a className="mt-1 block break-all text-rose-800 underline" href={url} key={url} rel="noopener noreferrer" target="_blank" aria-describedby="cmm-new-tab-hint">{text.openSource}: {url}</a>
                  : null)}
              </details>
            </th>
            <td className="p-2 tabular-nums text-slate-800">{amount(reference.value, locale)} {reference.unit[isFrench ? "fr" : "en"]} · {reference.year ?? text.yearUnknown}</td>
          {comparisons.map((item, index) => <td className="p-2 tabular-nums font-semibold text-slate-950" key={`${id}-${item.label.fr}-${index}`}>
            {duration(item.values[id].months, locale, text.unavailable)}
            {id === "water" && item.waterScope !== "total" && item.waterScope !== "unavailable" && <span className="mt-1 block whitespace-normal text-xs font-normal text-amber-800">{item.waterScope === "direct" ? text.partialDirect : text.partialIndirect}</span>}
            {id === "consumptionCarbon" && item.values[id].months !== null && <span className="mt-1 block whitespace-normal text-xs font-normal text-slate-600">{text.partialCarbon}</span>}
          </td>)}
          </tr>;
        })}</tbody>
      </table>
    </div>
  </section>;
}
