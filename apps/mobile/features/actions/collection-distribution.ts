export type CollectionQualification = "individual" | "quote_part" | null;
export type MobileCollectionDecision = "collective" | "personal" | "organization";
export type MobileCollectionView = {
  sourceRevision: string; expectedRevision: number; decision: MobileCollectionDecision;
  organizationId: string | null; wasteKg: number | null; butts: number | null;
  wasteKind: CollectionQualification; buttsKind: CollectionQualification;
  options: { id: string; name: string | null }[];
};
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function nullableNumber(value: unknown): value is number | null {
  return value === null || (typeof value === "number" && Number.isFinite(value) && value >= 0);
}
function qualification(value: unknown): value is CollectionQualification { return value === null || value === "individual" || value === "quote_part"; }
export function decodeMobileCollectionView(value: unknown): MobileCollectionView {
  if (!isRecord(value) || typeof value.sourceRevision !== "string" || !/^[a-f0-9]{32}$/.test(value.sourceRevision)
    || typeof value.expectedRevision !== "number" || !Number.isInteger(value.expectedRevision) || value.expectedRevision < 0
    || (value.decision !== "collective" && value.decision !== "personal" && value.decision !== "organization")
    || (value.organizationId !== null && typeof value.organizationId !== "string")
    || !nullableNumber(value.wasteKg) || !nullableNumber(value.butts) || !qualification(value.wasteKind) || !qualification(value.buttsKind) || !Array.isArray(value.options))
    throw new Error("Attribution indisponible.");
  const options = value.options.map((option: unknown) => {
    if (!isRecord(option) || typeof option.id !== "string" || (option.name !== null && typeof option.name !== "string"))
      throw new Error("Structure invalide.");
    return { id: option.id, name: option.name };
  });
  return { sourceRevision: value.sourceRevision, expectedRevision: value.expectedRevision, decision: value.decision,
    organizationId: value.organizationId, wasteKg: value.wasteKg, butts: value.butts, wasteKind: value.wasteKind, buttsKind: value.buttsKind, options };
}
export async function loadMobileCollectionView(actionId: string) {
  const { mobileRequest } = await import("../../shared/lib/mobile-api-client");
  return decodeMobileCollectionView(await mobileRequest<unknown>(`/api/actions/${encodeURIComponent(actionId)}/collection-distribution`));
}
export async function saveMobileCollectionDecision(actionId: string, command: {
  requestId: string; sourceRevision: string; expectedRevision: number; decision: MobileCollectionDecision; organizationId: string | null;
}) {
  const { mobileRequest } = await import("../../shared/lib/mobile-api-client");
  await mobileRequest(`/api/actions/${encodeURIComponent(actionId)}/collection-distribution`, {
    method: "PUT", body: JSON.stringify({ ...command, reason: null }),
  });
  return loadMobileCollectionView(actionId);
}