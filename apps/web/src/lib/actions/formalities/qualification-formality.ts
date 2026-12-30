import type { ActionFormality, FormalitiesOfficialSource } from "./qualification-contract";

const UNKNOWN_FORMALITY_STATUS = {
  requirementStatus: "unknown",
  procedureKind: "unknown",
} as const;

export function buildUnknownFormality(
  id: string,
  source: FormalitiesOfficialSource | null,
  scope: string,
  justification: string,
): ActionFormality {
  return {
    id,
    ...UNKNOWN_FORMALITY_STATUS,
    competentAuthority: { kind: "unknown", label: "Autorité compétente à identifier" },
    recipient: null,
    source,
    supportingSources: [],
    scope,
    justification,
    deadline: null,
    officialChannel: null,
    requestedInformation: [],
    requestedDocuments: [],
  };
}
