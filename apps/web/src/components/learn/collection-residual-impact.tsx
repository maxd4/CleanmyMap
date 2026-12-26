import { ECOSYSTEM_SERVICES_REFERENCES as refs, projectResidualImpact, SYCTOM_ENERGY_REFERENCE } from "@/lib/environmental-impact-estimator/collection-residual-impact";
import { projectCollectionTreatmentLedger } from "@/lib/environmental-impact-estimator/collection-treatment-ledger";
import { CollectionEcosystemMonitoring } from "./collection-ecosystem-monitoring";
import type { Input, Position } from "@/lib/environmental-impact-estimator/ai-cleanwalk-goal-solver-v2";
import type { ResidualWasteDestination } from "@/lib/environmental-impact-estimator/collection-residual-composition";

type ScenarioResult = ReturnType<typeof projectResidualImpact>;
type TreatmentLedger = NonNullable<ReturnType<typeof projectCollectionTreatmentLedger>>;
type FormatNumber = (value: number | null | undefined, unit: string) => string;
const RESIDUAL_LEDGER_ROW_LABELS = {
  additionalResidualMass: { fr: "Masse résiduelle supplémentaire projetée (position choisie)", en: "Projected additional residual mass (selected position)" },
  additionalResidualEmissions: { fr: "Destination du résidu supplémentaire : émissions induites estimées", en: "Additional residual route: estimated induced emissions" },
  otherNonRecycling: { fr: "Autres flux non orientés au recyclage", en: "Other non-recycling streams" },
  untreatedFraction: { fr: "Fraction orientée mais non traitée (refus potentiels)", en: "Routed but untreated fraction (potential rejects)" },
  treatmentLosses: { fr: "Pertes après traitement, hors estimation OMR", en: "Post-treatment losses, excluded from residual-waste estimate" },
  unknownTreatmentSplit: { fr: "Masse avec fraction de traitement inconnue", en: "Mass with unknown treatment split" },
  unknownIncorporation: { fr: "Masse traitée avec réincorporation inconnue", en: "Treated mass with unknown incorporation" },
  identifiedResidualMass: { fr: "Masse de résidus identifiée pour les scénarios", en: "Identified residual mass for scenarios" },
  unspecifiedDestination: { fr: "Masse résiduelle de destination non qualifiée", en: "Residual mass without qualified destination" },
  knownInducedEmissions: { fr: "Émissions induites connues des destinations sélectionnées", en: "Known induced emissions of selected routes" },
  selectedResidualEmissions: { fr: "Émissions induites totales du flux résiduel sélectionné", en: "Total induced emissions of selected residual stream" },
  allIncinerated: { fr: "Si tout est incinéré", en: "If all is incinerated" },
  allLandfilled: { fr: "Si tout est enfoui", en: "If all is landfilled" },
  inducedDifference: { fr: "Différence des seules émissions induites (enfouissement moins incinération)", en: "Induced emissions difference only (landfill minus incineration)" },
  parisScenario: { fr: "Scénario Paris 2024", en: "Paris 2024 scenario" },
  franceKnownContribution: { fr: "Scénario France 2021 : contribution connue (91,3 % de la masse)", en: "France 2021 scenario: known contribution (91.3% of mass)" },
  franceTotal: { fr: "Scénario France 2021 : total", en: "France 2021 scenario: total" },
  recyclingCredit: { fr: "Crédit de recyclage du flux résiduel supplémentaire", en: "Additional residual stream recycling credit" },
  netCleanupBenefit: { fr: "Bénéfice climatique net de la collecte par rapport à l’abandon", en: "Net climate benefit of cleanup versus littering" },
} as const;

type LedgerRow = {
  label: (typeof RESIDUAL_LEDGER_ROW_LABELS)[keyof typeof RESIDUAL_LEDGER_ROW_LABELS];
  amount: number | null | undefined;
  unit: string;
};

function buildLedgerRows(ledger: TreatmentLedger | null, additional: ScenarioResult, result: ScenarioResult): LedgerRow[] {
  return [
    { label: RESIDUAL_LEDGER_ROW_LABELS.additionalResidualMass, amount: additional.massKg, unit: "kg" },
    { label: RESIDUAL_LEDGER_ROW_LABELS.additionalResidualEmissions, amount: additional.selectedInducedKgCo2e, unit: "kgCO₂e" },
    { label: RESIDUAL_LEDGER_ROW_LABELS.otherNonRecycling, amount: ledger?.otherNonRecyclingKg, unit: "kg" },
    { label: RESIDUAL_LEDGER_ROW_LABELS.untreatedFraction, amount: ledger?.notTreatedKg, unit: "kg" },
    { label: RESIDUAL_LEDGER_ROW_LABELS.treatmentLosses, amount: ledger?.postTreatmentLossKg, unit: "kg" },
    { label: RESIDUAL_LEDGER_ROW_LABELS.unknownTreatmentSplit, amount: ledger?.unknownTreatmentSplitKg, unit: "kg" },
    { label: RESIDUAL_LEDGER_ROW_LABELS.unknownIncorporation, amount: ledger?.unknownIncorporationSplitKg, unit: "kg" },
    { label: RESIDUAL_LEDGER_ROW_LABELS.identifiedResidualMass, amount: ledger?.residualKnownMassKg, unit: "kg" },
    { label: RESIDUAL_LEDGER_ROW_LABELS.unspecifiedDestination, amount: ledger?.routeMasses.unspecifiedKg, unit: "kg" },
    { label: RESIDUAL_LEDGER_ROW_LABELS.knownInducedEmissions, amount: ledger?.knownInducedKgCo2e, unit: "kgCO₂e" },
    { label: RESIDUAL_LEDGER_ROW_LABELS.selectedResidualEmissions, amount: ledger?.selectedResidualInducedKgCo2e, unit: "kgCO₂e" },
    { label: RESIDUAL_LEDGER_ROW_LABELS.allIncinerated, amount: result.allIncineratedInducedKgCo2e, unit: "kgCO₂e" },
    { label: RESIDUAL_LEDGER_ROW_LABELS.allLandfilled, amount: result.allLandfilledInducedKgCo2e, unit: "kgCO₂e" },
    { label: RESIDUAL_LEDGER_ROW_LABELS.inducedDifference, amount: result.inducedDifferenceKgCo2e, unit: "kgCO₂e" },
    { label: RESIDUAL_LEDGER_ROW_LABELS.parisScenario, amount: result.paris.inducedKgCo2e, unit: "kgCO₂e" },
    { label: RESIDUAL_LEDGER_ROW_LABELS.franceKnownContribution, amount: result.france.knownInducedKgCo2e, unit: "kgCO₂e" },
    { label: RESIDUAL_LEDGER_ROW_LABELS.franceTotal, amount: result.france.totalInducedKgCo2e, unit: "kgCO₂e" },
    { label: RESIDUAL_LEDGER_ROW_LABELS.recyclingCredit, amount: additional.recyclingCreditKgCo2e, unit: "kgCO₂e" },
    { label: RESIDUAL_LEDGER_ROW_LABELS.netCleanupBenefit, amount: ledger?.netCleanupBenefitKgCo2e, unit: "kgCO₂e" },
  ];
}

function ResidualLedger({ ledger, additional, result, isFrench: fr, fmt }: { ledger: TreatmentLedger | null; additional: ScenarioResult; result: ScenarioResult; isFrench: boolean; fmt: FormatNumber }) {
  const rows = buildLedgerRows(ledger, additional, result);
  const locale = fr ? "fr" : "en";

  return (
    <dl className="grid gap-2 sm:grid-cols-2 text-sm">
      {rows.map(({ label, amount, unit }) => (
        <div key={label[locale]} className="rounded border p-2">
          <dt>{label[locale]}</dt>
          <dd className="font-semibold tabular-nums">{fmt(amount, unit)}</dd>
        </div>
      ))}
    </dl>
  );
}

function EnergyRecovery({ result, isFrench: fr, fmt }: { result: ScenarioResult; isFrench: boolean; fmt: FormatNumber }) {
  return <details className="rounded border p-3"><summary className="cursor-pointer font-semibold">{fr ? "Valorisation énergétique : scénario tout incinéré avec récupération" : "Energy recovery: hypothetical all-incinerated stream with recovery"}</summary>
    <p className="mt-2 text-xs">{fr ? "Moyenne des trois installations du Syctom en 2024, extrapolation et non mesure marginale :" : "Average of the three Syctom plants in 2024, extrapolation rather than marginal measurement:"} <a className="underline" href={SYCTOM_ENERGY_REFERENCE.source} target="_blank" rel="noopener noreferrer" aria-describedby="cmm-new-tab-hint">Syctom 2024</a>.</p>
    <dl className="mt-2 grid gap-2 sm:grid-cols-2 text-sm"><div><dt>{fr ? "Vapeur vendue estimée" : "Estimated steam sold"}</dt><dd>{fmt(result.allIncineratedEnergy.heatKwh, "kWh")}</dd></div><div><dt>{fr ? "Électricité vendue estimée" : "Estimated electricity sold"}</dt><dd>{fmt(result.allIncineratedEnergy.electricityKwh, "kWh")}</dd></div><div><dt>{fr ? "Seuil chaleur seule (hors électricité)" : "Heat-only break-even (excluding electricity)"}</dt><dd>{fmt(result.allIncineratedEnergy.heatBreakEvenKgCo2ePerKwh * 1000, "gCO₂e/kWh")}</dd></div><div><dt>{fr ? "Substitution brute illustrative (anciens facteurs ADEME)" : "Illustrative gross substitution (historical ADEME factors)"}</dt><dd>{fmt(result.allIncineratedEnergy.historicalGrossSubstitutionKgCo2e, "kgCO₂e")}</dd></div></dl>
    <p className="mt-2 text-xs">{fr ? "Sensibilité historique uniquement : chaleur 279 gCO₂e/kWh, électricité 84 gCO₂e/kWh. Ces facteurs anciens ne décrivent pas la production marginale remplacée aujourd’hui; le résultat ne s’ajoute pas au BNR et n’est pas soustrait automatiquement des émissions induites. Le bilan contre abandon est NA." : "Historical sensitivity only: heat 279 gCO₂e/kWh, electricity 84 gCO₂e/kWh. These old factors do not describe current displaced marginal production; the result is not added to BNR or automatically subtracted from induced emissions. Net benefit versus littering is NA."} <a href="https://prod-basecarbonesolo.ademe-dri.fr/documentation/UPLOAD_DOC_FR/repartition_par_filiere_2.htm" className="underline" target="_blank" rel="noopener noreferrer" aria-describedby="cmm-new-tab-hint">ADEME</a>.</p>
  </details>;
}

function EcosystemServices({ result, isFrench: fr, fmt }: { result: ScenarioResult; isFrench: boolean; fmt: FormatNumber }) {
  return <>
    <h4 className="font-bold">{fr ? "Services écosystémiques : une contribution distincte du carbone" : "Ecosystem services: a contribution distinct from carbon"}</h4>
    <p className="text-sm">{fr ? "Retirer les déchets réduit une pression physique sur le milieu, notamment les risques d’ingestion, d’enchevêtrement et de fragmentation. Cela ne mesure pas directement les fonctions restaurées, la qualité de l’eau ni la diversité génétique. Le suivi peut relever objets/100 m, objets/m² et kg par matière avant/après, sur le même périmètre et avec le même protocole." : "Removing waste reduces physical pressure, including ingestion, entanglement and fragmentation risks. This does not directly measure restored functions, water quality or genetic diversity. Monitoring can record items/100 m, items/m² and kg by material before/after, using the same scope and protocol."} <a className="underline" href={refs.ospar} target="_blank" rel="noopener noreferrer" aria-describedby="cmm-new-tab-hint">OSPAR</a>.</p>
    <dl className="grid gap-2 text-sm sm:grid-cols-3"><div className="rounded border p-2"><dt className="font-semibold">{fr ? "Régulation" : "Regulating services"}</dt><dd className="text-xs">{fr ? "Pression polluante : objets et masse retirés. Qualité de l’eau et du sol : mesures locales nécessaires." : "Pollution pressure: items and mass removed. Water and soil quality require local measurements."}</dd></div><div className="rounded border p-2"><dt className="font-semibold">{fr ? "Approvisionnement" : "Provisioning services"}</dt><dd className="text-xs">{fr ? "Protection indirecte de ressources; qualité des organismes et de l’eau à mesurer." : "Indirect resource protection; organism and water quality require measurement."}</dd></div><div className="rounded border p-2"><dt className="font-semibold">{fr ? "Culturels" : "Cultural services"}</dt><dd className="text-xs">{fr ? "Paysage et loisirs : surface nettoyée, fréquentation ou enquête, sans valeur automatique." : "Landscape and recreation: cleaned area, visitor counts or survey, no automatic valuation."}</dd></div></dl>
    <p className="text-xs">{fr ? "Les études sur les coûts des plastiques marins ne donnent pas un prix applicable aux déchets résiduels urbains :" : "Marine plastic cost studies do not establish a price applicable to urban residual waste:"} <a className="underline" href={refs.marinePlastic} target="_blank" rel="noopener noreferrer" aria-describedby="cmm-new-tab-hint">Beaumont et al. (2019)</a>.</p>
    <p className="text-xs">{fr ? "Repère économique séparé : au niveau de la valeur de l’action pour le climat de 2025 (256 €2023/tCO₂e), les émissions induites du scénario Paris représentent" : "Separate economic benchmark: using the 2025 climate action value (256 EUR2023/tCO₂e), Paris-scenario induced emissions correspond to"} <strong>{fmt(result.parisClimatePolicyValueEur2023, "€2023")}</strong>. {fr ? "Ce n’est ni le prix d’une compensation, ni le coût des dommages, ni la valeur des services restaurés. Cette dernière reste NA sans étude locale; aucune conversion euros vers tonnes de CO₂." : "This is neither an offset price, damage cost nor restored services value. The latter remains NA without a local study; no conversion from euros to tonnes of CO₂."} <a className="underline" href={refs.climateValue} target="_blank" rel="noopener noreferrer" aria-describedby="cmm-new-tab-hint">France Stratégie</a>.</p>
    <CollectionEcosystemMonitoring isFrench={fr} />
  </>;
}

export function CollectionResidualImpact({ input, position, destination, isFrench: fr }: { input: Pick<Input, "materials"> | null; position: Position | null | undefined; destination: ResidualWasteDestination; isFrench: boolean }) {
  const ledger = projectCollectionTreatmentLedger(input, position);
  const additional = projectResidualImpact(ledger?.additionalKg ?? null, destination);
  const result = ledger?.scenarios ?? projectResidualImpact(null, "NO_RECYCLING_CREDIT");
  const nf = new Intl.NumberFormat(fr ? "fr-FR" : "en-US", { maximumFractionDigits: 3 });
  const fmt: FormatNumber = (n, unit) => n === null || n === undefined ? "NA" : `${nf.format(n)} ${unit}`;
  return <section className="mt-4 space-y-3 rounded-lg border border-slate-200 bg-white p-3" aria-label={fr ? "Traitement des ordures résiduelles et services écosystémiques" : "Residual waste treatment and ecosystem services"}>
    <h4 className="font-bold text-slate-900">{fr ? "Traitement des ordures résiduelles" : "Residual waste treatment"}</h4>
    <p className="text-xs text-slate-700">{fr ? "Ce calcul annexe distingue le flux résiduel supplémentaire, les autres flux non recyclés et les fractions orientées mais non traitées. Les pertes après traitement restent à part car leur frontière ACV est inconnue. Les mégots sont exclus. Les scénarios Paris/France portent sur la masse résiduelle identifiée et utilisent un proxy OMR, pas un facteur spécifique à chaque matière. La position choisie peut ne pas satisfaire les contraintes." : "This separate calculation distinguishes additional residue, other non-recycling streams and routed but untreated fractions. Post-treatment losses are separate because their LCA boundary is unknown. Butts are excluded. Paris/France scenarios cover identified residual mass and use a mixed-household-waste proxy, not a material-specific factor. The selected position may not satisfy constraints."}</p>
    <p className="text-xs">{fr ? "Références nationales OMR, collecte et traitement (ADEME, reprises Banque de France 2024) :" : "National residual-waste collection and treatment references (ADEME, reproduced by Banque de France 2024):"} {fmt(result.incFactor, "kgCO₂e/kg")} ({fr ? "incinération" : "incineration"}), {fmt(result.landfillFactor, "kgCO₂e/kg")} ({fr ? "enfouissement" : "landfill"}). <a className="underline" href="https://www.banque-france.fr/system/files/2025-06/BDF-ACPR_Rapport-durabilite-2024_Complement-RSE.pdf#page=9" target="_blank" rel="noopener noreferrer" aria-describedby="cmm-new-tab-hint">{"Source"}</a></p>
    <ResidualLedger ledger={ledger} additional={additional} result={result} isFrench={fr} fmt={fmt} />
    <p className="text-xs text-slate-600">{fr ? "L’incinération émet notamment du CO₂ fossile; l’enfouissement génère notamment du méthane. Les émissions induites ne sont ni un bénéfice net, ni un crédit de compensation. Les 8,7 % d’autres destinations nationales ne sont pas assimilées à zéro. Les facteurs moyens ne distinguent pas une usine ou un déchet de rue précis." : "Incineration emits fossil CO₂ among other gases; landfill generates methane among other gases. Induced emissions are not net benefits or offsets. The 8.7% other national routes are not set to zero. Average factors do not identify a specific plant or street waste."}</p>
    <EnergyRecovery result={result} isFrench={fr} fmt={fmt} />
    {ledger && !ledger.completeResidualMass ? <p className="text-xs font-medium text-slate-700">{fr ? "Masse résiduelle partielle : les fractions de traitement inconnues ne sont pas incluses dans les scénarios." : "Partial residual mass: unknown treatment fractions are excluded from scenarios."}</p> : null}
    <EcosystemServices result={result} isFrench={fr} fmt={fmt} />
  </section>;
}
