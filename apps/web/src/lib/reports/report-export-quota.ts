import { randomUUID } from "node:crypto";
import { getSupabaseAdminClient } from "@/lib/supabase/server";
import {
  REPORT_EXPORT_TIME_ZONE,
  getReportExportDailyLimit,
  type ReportDailyQuota,
  type ReportExportFormat,
  type ReportExportRole,
  type ReportExportQuotaReservation,
  type ReportsExportQuotaSnapshot,
} from "./report-export-quota-contract";

function formatParisDateParts(date: Date): Record<string, string> {
  return Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: REPORT_EXPORT_TIME_ZONE,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    })
      .formatToParts(date)
      .filter(({ type }) => type !== "literal")
      .map(({ type, value }) => [type, value]),
  );
}

export function getReportExportQuotaDay(now = new Date()): string {
  const parts = formatParisDateParts(now);
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function isUnknownArray(value: unknown): value is unknown[] {
  return Array.isArray(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseSupabaseResponse(value: unknown): { data: unknown; error: unknown | null } {
  if (!isRecord(value) || !("data" in value) || !("error" in value)) {
    throw new Error("Supabase response is invalid.");
  }
  return { data: value.data, error: value.error };
}

function parseReservation(value: unknown, reservationId: string, format: ReportExportFormat): ReportExportQuotaReservation {
  const row = isUnknownArray(value) ? value[0] : value;
  if (!isRecord(row)) {
    throw new Error("Report export quota response is invalid.");
  }

  if (
    typeof row.allowed !== "boolean" ||
    typeof row.quota_day !== "string" ||
    typeof row.remaining !== "number" ||
    !Number.isInteger(row.remaining) ||
    row.remaining < 0
  ) {
    throw new Error("Report export quota response is invalid.");
  }

  return {
    allowed: row.allowed,
    quotaDay: row.quota_day,
    remaining: row.remaining,
    reservationId,
    format,
  };
}

export async function reserveReportExportSlot(
  userId: string,
  format: ReportExportFormat = "pdf",
  dailyLimit = 1,
): Promise<ReportExportQuotaReservation> {
  const reservationId = randomUUID();
  const response = parseSupabaseResponse(await getSupabaseAdminClient().rpc(
    "reserve_report_export_daily_quota",
    {
      p_user_id: userId,
      p_export_format: format,
      p_daily_limit: dailyLimit,
      p_reservation_id: reservationId,
    },
  ));
  if (response.error) {
    throw response.error;
  }
  return parseReservation(response.data, reservationId, format);
}

export async function releaseReportExportSlot(params: {
  userId: string;
  reservation: Pick<ReportExportQuotaReservation, "reservationId" | "format">;
}): Promise<void> {
  const response = parseSupabaseResponse(await getSupabaseAdminClient().rpc(
    "release_report_export_daily_quota",
    {
      p_user_id: params.userId,
      p_export_format: params.reservation.format,
      p_reservation_id: params.reservation.reservationId,
    },
  ));
  if (response.error) {
    throw response.error;
  }
}

export async function getReportExportAvailability(
  userId: string,
  role: ReportExportRole = "benevole",
): Promise<"available" | "used"> {
  const limit = getReportExportDailyLimit("pdf", role)!;
  const response = parseSupabaseResponse(await getSupabaseAdminClient()
    .from("report_generation_daily_quota")
    .select("export_format, export_count")
    .eq("user_id", userId)
    .eq("quota_day", getReportExportQuotaDay())
    .eq("export_format", "pdf")
    .maybeSingle());

  if (response.error) {
    throw response.error;
  }

  const record = isRecord(response.data) ? response.data : null;
  return record && Number(record.export_count) >= limit
    ? "used"
    : "available";
}

function parseQuotaRow(value: unknown): { format: ReportExportFormat; used: number } | null {
  if (!isRecord(value) || (value.export_format !== "pdf" && value.export_format !== "markdown")) return null;
  const used = Number(value.export_count);
  if (!Number.isInteger(used) || used < 0) throw new Error("Report export quota count is invalid.");
  return { format: value.export_format, used };
}

function buildDailyQuota(limit: number, used: number, quotaDay: string): ReportDailyQuota {
  return { limit, used, remaining: Math.max(0, limit - used), quotaDay };
}

export async function getReportExportQuotaSnapshot(
  userId: string,
  role: ReportExportRole,
): Promise<ReportsExportQuotaSnapshot> {
  const quotaDay = getReportExportQuotaDay();
  const response = parseSupabaseResponse(await getSupabaseAdminClient()
    .from("report_generation_daily_quota")
    .select("export_format, export_count")
    .eq("user_id", userId)
    .eq("quota_day", quotaDay));
  if (response.error) throw response.error;

  const usedByFormat = new Map<ReportExportFormat, number>();
  for (const candidate of isUnknownArray(response.data) ? response.data : []) {
    const row = parseQuotaRow(candidate);
    if (row) usedByFormat.set(row.format, row.used);
  }

  const pdfLimit = getReportExportDailyLimit("pdf", role)!;
  const pdf = buildDailyQuota(pdfLimit, usedByFormat.get("pdf") ?? 0, quotaDay);
  const markdownLimit = getReportExportDailyLimit("markdown", role);
  const markdown = markdownLimit === null
    ? null
    : buildDailyQuota(markdownLimit, usedByFormat.get("markdown") ?? 0, quotaDay);
  return { canGeneratePdf: role === "admin" || role === "max", pdf, markdown };
}
