import type { EnvironmentalPolicyRecord } from "./environmental-policy-types";
import { FRENCH_ENVIRONMENTAL_POLICY_RECORDS } from "./french-environmental-policy-records";
import { INTERNATIONAL_ENVIRONMENTAL_POLICY_RECORDS } from "./international-environmental-policy-records";

export const ENVIRONMENTAL_POLICY_REGISTRY: EnvironmentalPolicyRecord[] = [
  ...INTERNATIONAL_ENVIRONMENTAL_POLICY_RECORDS,
  ...FRENCH_ENVIRONMENTAL_POLICY_RECORDS,
];
