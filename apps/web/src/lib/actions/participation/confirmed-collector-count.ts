export function confirmedCollectorCount(count: number | null | undefined, provenance: string | null | undefined): number | null {
  return provenance === "user_confirmed" && count != null && Number.isSafeInteger(count) && count > 0 ? count : null;
}
