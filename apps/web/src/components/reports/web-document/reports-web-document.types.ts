import type { ActionDataContract } from "@/lib/actions/data-contract";
import type { UnifiedSourceHealth } from "@/lib/actions/unified-source/types";
import type { CommunityEventItem } from "@/lib/community/http";
import type { CommunityEventsAvailability } from "@/lib/reports/data-availability";
import type { ReportExportAvailability, ReportExportRole, ReportsExportQuotaSnapshot } from "@/lib/reports/report-export-quota-contract";
import type { ReportGenerationResumeConfig } from "@/lib/reports/report-generation-resume";
import type { Locale } from "@/lib/ui/preferences";

export type ReportsResumeStatus = "not_found" | "invalid" | "unavailable" | "action_unavailable";

export type ReportsWebDocumentProps = {
  contracts: ActionDataContract[];
  isTruncated?: boolean;
  sourceHealth?: UnifiedSourceHealth;
  communityEvents: CommunityEventItem[];
  communityEventsAvailability?: CommunityEventsAvailability;
  dailyExportAvailability?: ReportExportAvailability;
  reportRole?: ReportExportRole;
  initialReportQuota?: ReportsExportQuotaSnapshot | null;
  actionMediaReadyCountByActionId?: Record<string, number>;
  actionMediaAvailability?: "available" | "unavailable";
  actionParticipation?: { availability: "available" | "unavailable"; actionIds: string[] };
  actionRegistrations?: { availability: "available" | "unavailable"; actionIds: string[] };
  actionCorpusAvailability?: "available" | "unavailable";
  resumeConfig?: ReportGenerationResumeConfig;
  resumeStatus?: ReportsResumeStatus;
  locale?: Locale;
  singleAction?: { actionId: string; scopeLabel: string };
};
