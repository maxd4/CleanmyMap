import { calculateClimateContributions, CLOUD_ALTERNATIVES, CLIMATE_ACTIONS, CONTRIBUTION_REVIEWED_ON, type ContributionEstimate } from "@/lib/environmental-impact-estimator/ai-climate-contributions";

function offerKindLabel(kind: string, fr: boolean): string {
  if (kind === "REMOVAL") return fr ? "Retrait" : "Removal";
  if (kind === "AVOIDANCE") return fr ? "Contribution / évitement" : "Contribution / avoidance";
  return fr ? "Projet" : "Project";
}

type ClimateResult = NonNullable<ReturnType<typeof calculateClimateContributions>>;

function buildContributionColumns(result: ClimateResult, fr: boolean) {
  return [
    { key: "current", label: fr ? "Opérationnel estimé" : "Estimated operational" },
    { key: "fr", label: "France (simulation)" },
    { key: "us", label: fr ? "USA (simulation)" : "US (simulation)" },
    ...(result.targets.partial === null ? [] : [{ key: "partial" as const, label: fr ? "ACV partielle estimée" : "Estimated partial LCA" }]),
  ] as const;
}

function formatContributionNumber(value: number | null, unit: string, fr: boolean): string {
  if (value === null) return "NA";
  const formatted = new Intl.NumberFormat(fr ? "fr-FR" : "en-US", { maximumSignificantDigits: 4 }).format(value);
  return `${formatted} ${unit}`;
}

function formatContributionMoney(value: number | null, currency: string, fr: boolean): string {
  if (value === null) return "NA";
  return new Intl.NumberFormat(fr ? "fr-FR" : "en-US", { style: "currency", currency, maximumFractionDigits: 4 }).format(value);
}

export function AiClimateContributionsPanel({ estimate, isFrench = true }: { estimate: ContributionEstimate; isFrench?: boolean }) {
  const result = calculateClimateContributions(estimate);
  if (!result) return null;
  const fr = isFrench;
  const locale = fr ? "fr" : "en";
  const number = (value: number | null, unit: string) => formatContributionNumber(value, unit, fr);
  const money = (value: number | null, currency: string) => formatContributionMoney(value, currency, fr);
  const columns = buildContributionColumns(result, fr);
  const max = Math.max(result.targets.us ?? 0, result.targets.fr ?? 0);
  return <section className="mt-5 space-y-4 rounded-xl border border-slate-200 bg-white p-4" aria-label={fr ? "Réduire son empreinte et contribuer au climat" : "Reduce your footprint and contribute to climate action"}>
    <h3 className="text-lg font-bold text-slate-950">{fr ? "Réduire son empreinte et contribuer au climat" : "Reduce your footprint and contribute to climate action"}</h3>
    <p className="text-sm text-slate-700">{fr ? "Même consommation électrique site, même charge hypothétique. Seul le facteur réseau change. Le résultat actuel reste inconnu si la région ou le facteur n’est pas établi." : "Same site electricity and hypothetical workload; only the grid factor changes. Current emissions remain unknown if the region or factor is not established."} {number(result.energy, "kWh")}</p>
    <div className="space-y-2" role="group" aria-label={fr ? "Comparaison électrique France et États-Unis" : "French and US electricity comparison"}>
      {(["us", "fr"] as const).map(key => <div key={key} className="grid grid-cols-[5rem_1fr_auto] items-center gap-2 text-sm"><span>{key === "fr" ? "France" : "USA"}</span><div className="h-3 rounded bg-slate-100" aria-hidden="true"><div className={key === "fr" ? "h-full rounded bg-emerald-700" : "h-full rounded bg-slate-600"} style={{ width: `${max > 0 ? 100 * (result.targets[key] ?? 0) / max : 0}%` }} /></div><strong>{number(result.targets[key], "kg CO₂e")}</strong></div>)}
    </div>
    <p className="text-sm text-slate-700">{result.reduction === null ? null : <strong>{number(result.reduction, "%")} {fr ? "de moins dans cette comparaison. " : "less in this comparison. "}</strong>}{fr ? "France : 20 gCO₂e/kWh de consommation en 2025, grâce notamment au nucléaire, à l’hydraulique et aux renouvelables. RTE indique plus de 95 % de production bas-carbone. USA : proxy historique 350 gCO₂e/kWh. Ces facteurs ne mesurent ni les serveurs ni l’ACV complète. La Suisse et la Norvège disposent aussi d’une production électrique largement bas-carbone; le facteur exact de consommation reste à établir." : "France: 20 gCO₂e/kWh consumption in 2025, supported by nuclear, hydro and other renewables. RTE reports over 95% low-carbon generation. US: historical 350 gCO₂e/kWh proxy. Neither factor measures servers or the full lifecycle. Switzerland and Norway also have largely low-carbon generation; exact consumption factors remain to be established."} <a className="underline" href={result.factors.france.sourceUrls[0]} target="_blank" rel="noopener noreferrer" aria-label="RTE (ouvre dans un nouvel onglet)" aria-describedby="cmm-new-tab-hint">RTE</a> · <a className="underline" href="https://www.eea.europa.eu/en/analysis/indicators/greenhouse-gas-emission-intensity-of-1" target="_blank" rel="noopener noreferrer" aria-label="EEA (ouvre dans un nouvel onglet)" aria-describedby="cmm-new-tab-hint">EEA</a> · <a className="underline" href="https://www.bfe.admin.ch/en/large-scale-hydropower" target="_blank" rel="noopener noreferrer" aria-label="OFEN (ouvre dans un nouvel onglet)" aria-describedby="cmm-new-tab-hint">OFEN</a></p>
    <h4 className="font-bold">{fr ? "Services cloud à explorer" : "Cloud services to explore"}</h4>
    <ul className="grid gap-2 text-sm sm:grid-cols-2">{CLOUD_ALTERNATIVES.map(item => <li key={item.name} className="rounded border p-2"><a className="font-semibold underline" href={item.url} target="_blank" rel="noopener noreferrer" aria-label={`${item.name} (${fr ? "ouvre dans un nouvel onglet" : "opens in a new tab"})`} aria-describedby="cmm-new-tab-hint">{item.name}</a> · {item.location[locale]} · <a className="underline" href={item.source} target="_blank" rel="noopener noreferrer" aria-label={fr ? "Source du fournisseur (ouvre dans un nouvel onglet)" : "Provider source (opens in a new tab)"} aria-describedby="cmm-new-tab-hint">{fr ? "preuve déclarative" : "provider evidence"}</a></li>)}</ul>
    <p className="text-xs text-slate-600">{fr ? "Vérifier le lieu d’inférence pour le modèle, l’offre et la date. La nationalité, le stockage des données et la performance à tâche égale ne prouvent pas l’empreinte réelle. Aucun classement carbone des fournisseurs." : "Check inference location for the model, offer and date. Nationality, data storage and equal-task performance do not establish actual footprints. No provider carbon ranking."}</p>
    <h4 className="font-bold">{fr ? "Coûts indicatifs et actions alternatives" : "Indicative costs and alternative actions"}</h4>
    <div className="overflow-x-auto"><table className="w-full text-left text-sm"><caption className="sr-only">{fr ? "Contributions climatiques par scénario" : "Climate contributions by scenario"}</caption><thead><tr><th scope="col">{"Option"}</th>{columns.map(col => <th className="p-2" key={col.key} scope="col">{col.label}</th>)}</tr></thead><tbody>
      <tr className="border-t"><th scope="row">{fr ? "CO₂e de référence" : "Reference CO₂e"}</th>{columns.map(col => <td className="p-2" key={col.key}>{number(result.targets[col.key], "kg")}</td>)}</tr>
      {result.costs.map(offer => <tr key={offer.id} className="border-t"><th scope="row" className="py-2 font-medium"><a className="underline" href={offer.url} target="_blank" rel="noopener noreferrer" aria-label={`${offer.name} (${fr ? "ouvre dans un nouvel onglet" : "opens in a new tab"})`} aria-describedby="cmm-new-tab-hint">{offer.name}</a><span className="block text-xs font-normal">{offer.perTonne === null ? (fr ? "Sur devis" : "Quote required") : `${offer.perTonne} ${offer.currency}/t`} · {offerKindLabel(offer.kind, fr)} · <a className="underline" href={offer.source} target="_blank" rel="noopener noreferrer" aria-label={fr ? "Source (ouvre dans un nouvel onglet)" : "Source (opens in a new tab)"} aria-describedby="cmm-new-tab-hint">{"source"}</a><br />{offer.note[locale]}</span></th>{columns.map(col => <td key={col.key} className="p-2">{offer.perTonne === null ? (fr ? "Sur devis" : "Quote") : money(offer.amounts[col.key], offer.currency)}</td>)}</tr>)}
      <tr className="border-t"><th scope="row">{fr ? "Distance automobile indicative évitable (proxy ADEME historique)" : "Illustrative avoidable car distance (historical ADEME proxy)"}</th>{columns.map(col => <td key={col.key} className="p-2">{number(result.carKm[col.key], "km")}</td>)}</tr>
    </tbody></table></div>
    <p className="text-xs text-slate-600">{fr ? "Prix consultés le" : "Prices checked on"} {CONTRIBUTION_REVIEWED_ON}. {fr ? "Calcul au prorata, pas un devis ni une preuve de retrait; vérifier minimum, taxes, méthode, délai et retrait unique du crédit. Les euros et dollars restent distincts. L’ACV partielle actuelle est affichée séparément; la référence France ne recalcule pas l’incorporé. Émissions évitées et retraits ne sont pas interchangeables." : "Pro-rata estimates, not quotes or proof of removal; check minimum, taxes, method, delivery and unique credit retirement. EUR and USD are not converted. Current partial LCA is separate; France does not recalculate embodied carbon. Avoidance and removal are not interchangeable."}</p>
    <ul className="grid gap-2 text-sm">{CLIMATE_ACTIONS.map(action => <li key={action.name}><a className="font-semibold underline" href={action.url} target="_blank" rel="noopener noreferrer" aria-label={`${action.name} (${fr ? "ouvre dans un nouvel onglet" : "opens in a new tab"})`} aria-describedby="cmm-new-tab-hint">{action.name}</a> : {action[locale]} {fr ? "Bénéfice individuel non quantifié (NA)." : "Individual benefit unquantified (NA)."}</li>)}</ul>
    <p className="text-sm text-slate-700">{fr ? "Optimiser le contexte, le cache et le modèle à qualité égale avant toute contribution. Ces actions ne neutralisent pas automatiquement les émissions, l’eau, les ressources ni les impacts sociaux de l’IA." : "Optimize context, caching and model choice at equal quality before contributing. These actions do not automatically neutralize AI emissions, water, resources or social impacts."}</p>
  </section>;
}
