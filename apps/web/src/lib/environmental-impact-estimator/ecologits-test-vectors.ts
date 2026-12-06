/** Shared immutable comparison vectors sourced from the existing CMM tests. */
export const OFFICIAL_SCALAR_VECTORS = [
  {
    name: "dense-32.3B-1gpu",
    gpuCount: 1,
    inputs: { modelActiveParameterCount: 32.3, modelTotalParameterCount: 32.3, outputTokenCount: 200, requestLatency: 5, ifElectricityMixAdpe: 9.855e-8, ifElectricityMixPe: 9.6884, ifElectricityMixGwp: 0.3844, ifElectricityMixWue: 3.1321, datacenterPue: 1.09, datacenterWue: 0.999 },
    expected: { energy: 0.00001639303138765219, gwp: 0.000007115283348746835, usageGwp: 0.000006301481265413502, embodiedGwp: 8.138020833333334e-7, wcf: 0.0000663690524682237, adpe: 4.719835921991472e-11, pe: 0.00016912049570835678, embodiedAdpe: 4.55828259766616e-11, embodiedPe: 0.000010298250412227296 },
  },
  {
    name: "dense-111B-4gpu-tps-ttft",
    gpuCount: 4,
    inputs: { modelActiveParameterCount: 111, modelTotalParameterCount: 111, outputTokenCount: 200, requestLatency: 5, ifElectricityMixAdpe: 9.855e-8, ifElectricityMixPe: 9.6884, ifElectricityMixGwp: 0.3844, ifElectricityMixWue: 3.1321, datacenterPue: 1.09, datacenterWue: 0.999, tps: 63, ttft: 0.95 },
    expected: { energy: 0.00010216410036670692, gwp: 0.000041957168706094415, usageGwp: 0.00003927188018096214, embodiedGwp: 0.000002685288525132275, wcf: 0.0004136229826726363, adpe: 1.6047712707571693e-10, pe: 0.0010237876270673084, embodiedAdpe: 1.5040885498457796e-10, embodiedPe: 0.000033980957074504924 },
  },
  {
    name: "moe-25B-218B-8gpu",
    gpuCount: 8,
    inputs: { modelActiveParameterCount: 25, modelTotalParameterCount: 218, outputTokenCount: 200, requestLatency: 5, ifElectricityMixAdpe: 9.855e-8, ifElectricityMixPe: 9.6884, ifElectricityMixGwp: 0.3844, ifElectricityMixWue: 3.1321, datacenterPue: 1.09, datacenterWue: 0.999, tps: 139.5, ttft: 0.23 },
    expected: { energy: 0.0001049544290967799, gwp: 0.00004251074785244855, usageGwp: 0.0000403444825448022, embodiedGwp: 0.000002166265307646356, wcf: 0.000424919945968229, adpe: 1.3168049387544184e-10, pe: 0.0010442534737650046, embodiedAdpe: 1.2133723488795418e-10, embodiedPe: 0.000027412982903762258 },
  },
  {
    name: "moe-40B-744B-32gpu",
    gpuCount: 32,
    inputs: { modelActiveParameterCount: 40, modelTotalParameterCount: 744, outputTokenCount: 200, requestLatency: 5, ifElectricityMixAdpe: 7.771e-8, ifElectricityMixPe: 4.73, ifElectricityMixGwp: 0.03526, ifElectricityMixWue: 6.0315, datacenterPue: 1.16, datacenterWue: 0.09, tps: 57.5, ttft: 0.64 },
    expected: { energy: 0.0005695071712000123, gwp: 0.00004153009821883128, usageGwp: 0.000020080822856512435, embodiedGwp: 0.00002144927536231884, wcf: 0.0034791684043066684, adpe: 1.2456770009548256e-9, pe: 0.002965198562641079, embodiedAdpe: 1.2014205986808727e-9, embodiedPe: 0.00027142964286502104 },
  },
  {
    name: "dense-7.3B-no-latency",
    gpuCount: 1,
    inputs: { modelActiveParameterCount: 7.3, modelTotalParameterCount: 7.3, outputTokenCount: 200, requestLatency: null, ifElectricityMixAdpe: 7.37708e-8, ifElectricityMixPe: 9.988, ifElectricityMixGwp: 0.590478, ifElectricityMixWue: 5.04, datacenterPue: 1.2, datacenterWue: 0.569 },
    expected: { energy: 0.00001766064347655742, gwp: 0.000011873222020884668, usageGwp: 0.00001042822143875067, embodiedGwp: 0.0000014450005821339982, wcf: 0.00009738373157031703, adpe: 8.224046753374865e-11, pe: 0.00019468025261442178, embodiedAdpe: 8.093762773596823e-11, embodiedPe: 0.000018285745570566303 },
  },
] as const;
