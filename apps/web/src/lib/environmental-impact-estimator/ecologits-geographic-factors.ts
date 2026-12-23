import { electricityMixes, ECOLOGITS_VERSION, ECOLOGITS_GIT_SHA, ECOLOGITS_SYNCED_AT } from "@ecologits/ecologits.js";
import type { ScientificFactorRecord } from "./scientific-registry";

// ISO 3166-1 alpha-2 to ISO 3166-1 alpha-3 conversion from Unicode CLDR
// 48.0.0 codeMappings. Environmental factors remain owned by EcoLogits.
const ECOLOGITS_COUNTRY_ZONES = Object.fromEntries(`
AD=AND AE=ARE AF=AFG AG=ATG AI=AIA AL=ALB AM=ARM AO=AGO AQ=ATA AR=ARG AS=ASM AT=AUT AU=AUS AW=ABW AX=ALA AZ=AZE BA=BIH BB=BRB
BD=BGD BE=BEL BF=BFA BG=BGR BH=BHR BI=BDI BJ=BEN BL=BLM BM=BMU BN=BRN BO=BOL BQ=BES BR=BRA BS=BHS BT=BTN BV=BVT BW=BWA BY=BLR
BZ=BLZ CA=CAN CC=CCK CD=COD CF=CAF CG=COG CH=CHE CI=CIV CK=COK CL=CHL CM=CMR CN=CHN CO=COL CR=CRI CU=CUB CV=CPV CW=CUW CX=CXR
CY=CYP CZ=CZE DE=DEU DJ=DJI DK=DNK DM=DMA DO=DOM DZ=DZA EC=ECU EE=EST EG=EGY EH=ESH ER=ERI ES=ESP ET=ETH FI=FIN FJ=FJI FK=FLK
FM=FSM FO=FRO FR=FRA GA=GAB GB=GBR GD=GRD GE=GEO GF=GUF GG=GGY GH=GHA GI=GIB GL=GRL GM=GMB GN=GIN GP=GLP GQ=GNQ GR=GRC GS=SGS
GT=GTM GU=GUM GW=GNB GY=GUY HK=HKG HM=HMD HN=HND HR=HRV HT=HTI HU=HUN ID=IDN IE=IRL IL=ISR IM=IMN IN=IND IO=IOT IQ=IRQ IR=IRN
IS=ISL IT=ITA JE=JEY JM=JAM JO=JOR JP=JPN KE=KEN KG=KGZ KH=KHM KI=KIR KM=COM KN=KNA KP=PRK KR=KOR KW=KWT KY=CYM KZ=KAZ LA=LAO
LB=LBN LC=LCA LI=LIE LK=LKA LR=LBR LS=LSO LT=LTU LU=LUX LV=LVA LY=LBY MA=MAR MC=MCO MD=MDA ME=MNE MF=MAF MG=MDG MH=MHL MK=MKD
ML=MLI MM=MMR MN=MNG MO=MAC MP=MNP MQ=MTQ MR=MRT MS=MSR MT=MLT MU=MUS MV=MDV MW=MWI MX=MEX MY=MYS MZ=MOZ NA=NAM NC=NCL NE=NER
NF=NFK NG=NGA NI=NIC NL=NLD NO=NOR NP=NPL NR=NRU NU=NIU NZ=NZL OM=OMN PA=PAN PE=PER PF=PYF PG=PNG PH=PHL PK=PAK PL=POL PM=SPM
PN=PCN PR=PRI PS=PSE PT=PRT PW=PLW PY=PRY QA=QAT RE=REU RO=ROU RS=SRB RU=RUS RW=RWA SA=SAU SB=SLB SC=SYC SD=SDN SE=SWE SG=SGP
SH=SHN SI=SVN SJ=SJM SK=SVK SL=SLE SM=SMR SN=SEN SO=SOM SR=SUR SS=SSD ST=STP SV=SLV SX=SXM SY=SYR SZ=SWZ TC=TCA TD=TCD TF=ATF
TG=TGO TH=THA TJ=TJK TK=TKL TL=TLS TM=TKM TN=TUN TO=TON TR=TUR TT=TTO TV=TUV TW=TWN TZ=TZA UA=UKR UG=UGA UM=UMI US=USA UY=URY
UZ=UZB VA=VAT VC=VCT VE=VEN VG=VGB VI=VIR VN=VNM VU=VUT WF=WLF WS=WSM YE=YEM YT=MYT ZA=ZAF ZM=ZMB ZW=ZWE
`.trim().split(/\s+/).map(pair => pair.split("=")));

export function resolveEcologitsCountryMix(region: string | null | undefined) {
  if (!region || !/^[A-Z]{2}$/.test(region)) return null;
  const zone = ECOLOGITS_COUNTRY_ZONES[region];
  if (!zone) return null;
  const mix = electricityMixes.findElectricityMix(zone);
  return mix?.zone === zone ? mix : null;
}

export function ecologitsGeographicFactor(region: string, value: number, kind: "gwp" | "wue"): ScientificFactorRecord {
  const mix = resolveEcologitsCountryMix(region);
  const zone = mix?.zone ?? region;
  return {
    id: `ecologits-electricity-${zone.toLowerCase()}-${kind}`,
    version: `core-${ECOLOGITS_VERSION}`,
    label: `EcoLogits electricity mix ${zone} (${kind})`,
    source: `EcoLogits ${ECOLOGITS_VERSION} / @ecologits/ecologits.js`,
    sourceUrls: [`https://github.com/mlco2/ecologits/blob/${ECOLOGITS_GIT_SHA}/ecologits/data/electricity_mixes.json`],
    date: ECOLOGITS_SYNCED_AT,
    region, scope: kind === "gwp" ? "electricity_usage_gwp" : "indirect_water",
    unit: kind === "gwp" ? "kgCO2e/kWh" : "L/kWh", value,
    hypotheses: ["Moyenne nationale EcoLogits pour l’électricité consommée, sans preuve du mix réel du site.",
      "Le facteur GWP du mix décrit le périmètre usage EcoLogits ; sa frontière peut différer des émissions directes de production."],
    proofStatus: "PROXY", isProxy: true,
  };
}

type ScientificFactorLookup = (factorId: string) => ScientificFactorRecord;

export function resolveRegionalElectricityFactor(
  region: string | null | undefined,
  factorId: string | undefined,
  getScientificFactor: ScientificFactorLookup,
): ScientificFactorRecord | null {
  if (!region || region === "UNKNOWN") return null;
  if (region === "US") {
    const factor = getScientificFactor(factorId ?? "electricity-us-egrid-2024");
    return factor.region === "US" && factor.scope === "operational_scope_2" ? factor : null;
  }
  if (region === "FR") {
    const factor = getScientificFactor(factorId ?? "electricity-fr-rte-2024");
    return factor.region === "FR" && factor.scope === "operational_scope_2" ? factor : null;
  }
  const mix = resolveEcologitsCountryMix(region);
  if (!mix || !Number.isFinite(mix.gwp) || mix.gwp < 0) return null;
  const factor = ecologitsGeographicFactor(region, mix.gwp, "gwp");
  return factorId && factorId !== factor.id ? null : factor;
}

export function resolveRegionalIndirectWaterFactor(
  region: string | null | undefined,
  getScientificFactor: ScientificFactorLookup,
): ScientificFactorRecord | null {
  if (region === "US") return getScientificFactor("water-indirect-datacenter-us-2024");
  if (!region) return null;
  const mix = resolveEcologitsCountryMix(region);
  if (!mix || mix.warnings.some(warning => warning.code === "electricity-mix-wue-world")
    || !Number.isFinite(mix.wue) || mix.wue < 0) return null;
  return ecologitsGeographicFactor(region, mix.wue, "wue");
}
