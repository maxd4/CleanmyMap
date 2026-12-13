/** Extracted from EcoLogits spec 0.3.0 at ecologits-v3.1.0. Do not refresh from main. */
export const OFFICIAL_SCALAR_VECTORS = [
  {
    "name": "cohere/c4ai-aya-expanse-32b",
    "inputs": {
      "modelActiveParameterCount": 32.3,
      "modelTotalParameterCount": 32.3,
      "outputTokenCount": 200,
      "requestLatency": 5,
      "ifElectricityMixAdpe": 9.855e-8,
      "ifElectricityMixPe": 9.6884,
      "ifElectricityMixGwp": 0.3844,
      "ifElectricityMixWue": 3.1321,
      "datacenterPue": 1.09,
      "datacenterWue": 0.999
    },
    "expected": {
      "energy": 0.00001639303138765219,
      "gwp": 0.000007115283348746835,
      "usageGwp": 0.000006301481265413502,
      "embodiedGwp": 8.138020833333334e-7,
      "wcf": 0.0000663690524682237,
      "adpe": 4.719835921991472e-11,
      "pe": 0.00016912049570835678,
      "embodiedAdpe": 4.55828259766616e-11,
      "embodiedPe": 0.000010298250412227296
    }
  },
  {
    "name": "cohere/c4ai-aya-vision-32b",
    "inputs": {
      "modelActiveParameterCount": 33.1,
      "modelTotalParameterCount": 33.1,
      "outputTokenCount": 200,
      "requestLatency": 5,
      "ifElectricityMixAdpe": 9.855e-8,
      "ifElectricityMixPe": 9.6884,
      "ifElectricityMixGwp": 0.3844,
      "ifElectricityMixWue": 3.1321,
      "datacenterPue": 1.09,
      "datacenterWue": 0.999
    },
    "expected": {
      "energy": 0.00001649233716955779,
      "gwp": 0.000007153456491311348,
      "usageGwp": 0.000006339654407978015,
      "embodiedGwp": 8.138020833333334e-7,
      "wcf": 0.00006677110322344005,
      "adpe": 4.720814580472152e-11,
      "pe": 0.000170082609845771,
      "embodiedAdpe": 4.55828259766616e-11,
      "embodiedPe": 0.000010298250412227296
    }
  },
  {
    "name": "cohere/command-a-03-2025",
    "inputs": {
      "modelActiveParameterCount": 111,
      "modelTotalParameterCount": 111,
      "outputTokenCount": 200,
      "requestLatency": 5,
      "ifElectricityMixAdpe": 9.855e-8,
      "ifElectricityMixPe": 9.6884,
      "ifElectricityMixGwp": 0.3844,
      "ifElectricityMixWue": 3.1321,
      "datacenterPue": 1.09,
      "datacenterWue": 0.999,
      "tps": 82,
      "ttft": 0.27
    },
    "expected": {
      "energy": 0.00009814592100485378,
      "gwp": 0.000039490979788330834,
      "usageGwp": 0.000037727292034265795,
      "embodiedGwp": 0.0000017636877540650405,
      "wcf": 0.00039735492641219136,
      "adpe": 1.0846027039264402e-10,
      "pe": 0.0009731955102982758,
      "embodiedAdpe": 9.878798987761567e-11,
      "embodiedPe": 0.000022318569234850454
    }
  },
  {
    "name": "cohere/command-a-plus-05-2026",
    "inputs": {
      "modelActiveParameterCount": 25,
      "modelTotalParameterCount": 218,
      "outputTokenCount": 200,
      "requestLatency": 5,
      "ifElectricityMixAdpe": 9.855e-8,
      "ifElectricityMixPe": 9.6884,
      "ifElectricityMixGwp": 0.3844,
      "ifElectricityMixWue": 3.1321,
      "datacenterPue": 1.09,
      "datacenterWue": 0.999,
      "tps": 157,
      "ttft": 0.35
    },
    "expected": {
      "energy": 0.00010472844481297895,
      "gwp": 0.000042372048236002954,
      "usageGwp": 0.00004025761418610911,
      "embodiedGwp": 0.000002114434049893843,
      "wcf": 0.00042400502288695695,
      "adpe": 1.2875504156370632e-10,
      "pe": 0.0010414081494913886,
      "embodiedAdpe": 1.1843405332738726e-10,
      "embodiedPe": 0.00002675708476532331
    }
  },
  {
    "name": "cohere/command-a-reasoning-08-2025",
    "inputs": {
      "modelActiveParameterCount": 111,
      "modelTotalParameterCount": 111,
      "outputTokenCount": 200,
      "requestLatency": 5,
      "ifElectricityMixAdpe": 9.855e-8,
      "ifElectricityMixPe": 9.6884,
      "ifElectricityMixGwp": 0.3844,
      "ifElectricityMixWue": 3.1321,
      "datacenterPue": 1.09,
      "datacenterWue": 0.999
    },
    "expected": {
      "energy": 0.00010464895073046354,
      "gwp": 0.00004348226499412352,
      "usageGwp": 0.00004022705666079019,
      "embodiedGwp": 0.0000032552083333333335,
      "wcf": 0.0004236831820505298,
      "adpe": 1.9264445800113357e-10,
      "pe": 0.0010550738959059322,
      "embodiedAdpe": 1.823313039066464e-10,
      "embodiedPe": 0.00004119300164890918
    }
  },
  {
    "name": "cohere/command-a-translate-08-2025",
    "inputs": {
      "modelActiveParameterCount": 111,
      "modelTotalParameterCount": 111,
      "outputTokenCount": 200,
      "requestLatency": 5,
      "ifElectricityMixAdpe": 9.855e-8,
      "ifElectricityMixPe": 9.6884,
      "ifElectricityMixGwp": 0.3844,
      "ifElectricityMixWue": 3.1321,
      "datacenterPue": 1.09,
      "datacenterWue": 0.999
    },
    "expected": {
      "energy": 0.00010464895073046354,
      "gwp": 0.00004348226499412352,
      "usageGwp": 0.00004022705666079019,
      "embodiedGwp": 0.0000032552083333333335,
      "wcf": 0.0004236831820505298,
      "adpe": 1.9264445800113357e-10,
      "pe": 0.0010550738959059322,
      "embodiedAdpe": 1.823313039066464e-10,
      "embodiedPe": 0.00004119300164890918
    }
  },
  {
    "name": "cohere/command-a-vision-07-2025",
    "inputs": {
      "modelActiveParameterCount": 112,
      "modelTotalParameterCount": 112,
      "outputTokenCount": 200,
      "requestLatency": 5,
      "ifElectricityMixAdpe": 9.855e-8,
      "ifElectricityMixPe": 9.6884,
      "ifElectricityMixGwp": 0.3844,
      "ifElectricityMixWue": 3.1321,
      "datacenterPue": 1.09,
      "datacenterWue": 0.999
    },
    "expected": {
      "energy": 0.00010514547963999157,
      "gwp": 0.000043673130706946094,
      "usageGwp": 0.00004041792237361276,
      "embodiedGwp": 0.0000032552083333333335,
      "wcf": 0.00042569343582661166,
      "adpe": 1.9269339092516756e-10,
      "pe": 0.0010598844665930035,
      "embodiedAdpe": 1.823313039066464e-10,
      "embodiedPe": 0.00004119300164890918
    }
  },
  {
    "name": "cohere/command-r-08-2024",
    "inputs": {
      "modelActiveParameterCount": 32.3,
      "modelTotalParameterCount": 32.3,
      "outputTokenCount": 200,
      "requestLatency": 5,
      "ifElectricityMixAdpe": 9.855e-8,
      "ifElectricityMixPe": 9.6884,
      "ifElectricityMixGwp": 0.3844,
      "ifElectricityMixWue": 3.1321,
      "datacenterPue": 1.09,
      "datacenterWue": 0.999,
      "tps": 34,
      "ttft": 0.28
    },
    "expected": {
      "energy": 0.00001639303138765219,
      "gwp": 0.000007115283348746835,
      "usageGwp": 0.000006301481265413502,
      "embodiedGwp": 8.138020833333334e-7,
      "wcf": 0.0000663690524682237,
      "adpe": 4.719835921991472e-11,
      "pe": 0.00016912049570835678,
      "embodiedAdpe": 4.55828259766616e-11,
      "embodiedPe": 0.000010298250412227296
    }
  }
] as const;
