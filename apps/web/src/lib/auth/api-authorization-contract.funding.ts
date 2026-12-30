import type { ApiAuthorizationContract } from "./api-authorization-contract.types";

export const fundingAuthorizationContract = {
  "funding/aggregate": {
    GET: {
      expected: "Public callers may read only the pre-aggregated funding totals",
      dimensions: ["public-safe"],
      actual: "Rate-limited public read selects only category, net amount, currency, and update time from the public aggregate projection",
    },
  },
  "funding/checkout-status": {
    GET: {
      expected: "Public callers holding a valid checkout session identifier may read only its funding category and payment state",
      dimensions: ["public-safe"],
      actual: "Rate-limited request validates the opaque session identifier and returns only category and normalized payment state from a narrow projection",
    },
  },
} as const satisfies ApiAuthorizationContract;
