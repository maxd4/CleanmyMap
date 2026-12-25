import type { Role } from "@/lib/domain-language";

export const REPORT_EXPORT_DAILY_LIMIT = 1;
export const REPORT_PRIVILEGED_EXPORT_DAILY_LIMIT = 10;
export const REPORT_EXPORT_TIME_ZONE = "Europe/Paris";
export const REPORT_API_RATE_LIMIT = Object.freeze({
  limit: 5,
  windowSeconds: 60,
});

export type ReportExportAvailability = "available" | "used" | "unavailable";
export type ReportExportFormat = "pdf" | "markdown" | "csv";
export type ReportExportRole = Role;

export type ReportDailyQuota = {
  limit: number;
  used: number;
  remaining: number;
  quotaDay: string;
};
export type ReportsExportQuotaSnapshot = {
  canGeneratePdf: boolean;
  pdf: ReportDailyQuota;
  markdown: ReportDailyQuota | null;
};

export function isPrivilegedReportExportRole(role: ReportExportRole): boolean {
  return role === "admin" || role === "max";
}

export function getReportExportDailyLimit(format: ReportExportFormat, role: ReportExportRole): number | null {
  if (format === "pdf") {
    return isPrivilegedReportExportRole(role) ? REPORT_PRIVILEGED_EXPORT_DAILY_LIMIT : REPORT_EXPORT_DAILY_LIMIT;
  }
  if (format === "markdown") return isPrivilegedReportExportRole(role) ? REPORT_PRIVILEGED_EXPORT_DAILY_LIMIT : null;
  return REPORT_EXPORT_DAILY_LIMIT;
}

export type ReportExportQuotaReservation = {
  allowed: boolean;
  quotaDay: string;
  remaining: number;
  reservationId: string;
  format: ReportExportFormat;
};

export type LegacyReportExportQuotaReservation = {
  allowed: boolean;
  quotaDay: string;
};
