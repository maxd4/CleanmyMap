import { postAdminModeration } from "@/lib/admin/moderation/moderation-client";
import type { ActionPollutionReferenceRecord } from "@/lib/admin/moderation/action-pollution-reference-records";

export type AuditPage = {
  items: ActionPollutionReferenceRecord[];
  hasMore: boolean;
  nextCursor: string | null;
};
export type AuditHistoryItem = {
  at: string;
  actorUserId: string;
  outcome: string;
  details: Record<string, unknown>;
};

function asAuditRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function isReferenceRecord(value: unknown): value is ActionPollutionReferenceRecord {
  const row = asAuditRecord(value);
  return typeof row?.actionId === "string" && typeof row.actionUpdatedAt === "string" &&
    typeof row.actionDate === "string" && typeof row.volunteersCount === "number" &&
    typeof row.versionNumber === "number";
}

function isAuditHistoryItem(value: unknown): value is AuditHistoryItem {
  const row = asAuditRecord(value);
  return typeof row?.at === "string" && typeof row.actorUserId === "string" &&
    typeof row.outcome === "string" && asAuditRecord(row.details) !== null;
}

function parsePageBody(value: unknown): AuditPage | null {
  const body = asAuditRecord(value);
  if (!body || !Array.isArray(body.items) || !body.items.every(isReferenceRecord)) return null;
  return {
    items: body.items,
    hasMore: body.hasMore === true,
    nextCursor: typeof body.nextCursor === "string" ? body.nextCursor : null,
  };
}

export function displayAuditNumber(value: number | null): string {
  return value === null ? "—" : new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 4 }).format(value);
}

function parseAuditNumber(value: string): number | null {
  if (!value.trim()) return null;
  const parsed = Number(value.trim().replace(",", "."));
  return Number.isFinite(parsed) ? parsed : Number.NaN;
}

export function referenceRecordLabel(record: ActionPollutionReferenceRecord, fr: boolean): string {
  if (record.publicationKind === "legacy_approved_unpublished") {
    return fr ? "Approuvée historique · publication inconnue" : "Historical approved · publication unknown";
  }
  return fr ? "Publiée" : "Published";
}

export async function fetchReferenceRecordPage(cursor: string | null): Promise<AuditPage> {
  const query = new URLSearchParams({ limit: "50" });
  if (cursor) query.set("cursor", cursor);
  const response = await fetch(`/api/admin/moderation/pollution-records?${query}`, { cache: "no-store" });
  const body = asAuditRecord(await response.json());
  const page = parsePageBody(body);
  if (!response.ok || !page) {
    throw new Error(typeof body?.error === "string" ? body.error : "Reference record read failed");
  }
  return page;
}

export async function fetchReferenceRecordHistory(actionId: string): Promise<AuditHistoryItem[]> {
  const response = await fetch(`/api/admin/operations?targetId=${encodeURIComponent(actionId)}&operationType=moderation&limit=10`, { cache: "no-store" });
  const body = asAuditRecord(await response.json());
  return response.ok && Array.isArray(body?.items) ? body.items.filter(isAuditHistoryItem) : [];
}

export async function submitReferenceRecordCorrection(params: {
  selected: ActionPollutionReferenceRecord;
  wasteText: string;
  buttsText: string;
  volunteersText: string;
  reason: string;
  fr: boolean;
}): Promise<void> {
  const wasteKg = parseAuditNumber(params.wasteText);
  const cigaretteButts = parseAuditNumber(params.buttsText);
  const volunteersCount = parseAuditNumber(params.volunteersText);
  if ([wasteKg, cigaretteButts, volunteersCount].some((value) => typeof value === "number" && !Number.isFinite(value))) {
    throw new Error(params.fr ? "Les quantités doivent être des nombres finis." : "Amounts must be finite numbers.");
  }
  if (typeof volunteersCount !== "number" || !Number.isInteger(volunteersCount) || volunteersCount < 1 || volunteersCount > 500) {
    throw new Error(params.fr ? "L'effectif doit être compris entre 1 et 500." : "Participant count must be between 1 and 500.");
  }
  const reason = params.reason.trim();
  if (reason.length < 5) throw new Error(params.fr ? "Un motif d'au moins cinq caractères est obligatoire." : "A reason of at least five characters is required.");
  const edits = {
    ...(wasteKg !== params.selected.wasteKg ? { wasteKg } : {}),
    ...(cigaretteButts !== params.selected.cigaretteButts ? { cigaretteButts } : {}),
    ...(volunteersCount !== params.selected.volunteersCount ? { volunteersCount } : {}),
  };
  if (Object.keys(edits).length === 0) throw new Error(params.fr ? "Aucune valeur ne change." : "No values changed.");
  await postAdminModeration({
    entityType: "action",
    id: params.selected.actionId,
    status: "approved",
    confirmPhrase: "CONFIRMER MODERATION",
    reason,
    expectedUpdatedAt: params.selected.actionUpdatedAt,
    edits,
  });
}
