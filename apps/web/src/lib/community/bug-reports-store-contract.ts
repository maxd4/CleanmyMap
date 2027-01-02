import {
  createCreatorInboxContinuationCursor,
  encodeCreatorInboxHistoricalCursor,
  isCreatorInboxHistoricalRecordCursor,
  isCreatorInboxRecordCursor,
  parseCreatorInboxHistoricalCursor,
  type CreatorInboxPaginationCursor,
} from "./creator-inbox-pagination";

export const FEEDBACK_QUALIFICATION_STATUSES = [
  "pending",
  "needs_info",
  "accepted",
  "duplicate",
  "rejected",
] as const;

export const BUG_REPORT_TYPES = ["bug", "idea", "improvement", "collaboration"] as const;
export const BUG_REPORT_SOURCES = ["discussion_form", "feedback_section", "feedback_discussion"] as const;

type BugReportType = (typeof BUG_REPORT_TYPES)[number];
type BugReportSource = (typeof BUG_REPORT_SOURCES)[number];

export type FeedbackQualificationStatus =
  (typeof FEEDBACK_QUALIFICATION_STATUSES)[number];

export type FeedbackQualificationDecision = Exclude<
  FeedbackQualificationStatus,
  "pending"
> | "pending";

export const FEEDBACK_TRACKING_STATUSES = [
  "not_planned",
  "under_study",
  "planned",
  "in_progress",
  "shipped",
] as const;

export type FeedbackTrackingStatus = (typeof FEEDBACK_TRACKING_STATUSES)[number];

export type FeedbackTracking = {
  status: FeedbackTrackingStatus;
  publicSummary: string | null;
  reference: string | null;
  shippedOn: string | null;
  shippedNotificationAt: string | null;
  updatedAt: string | null;
  updatedByUserId: string | null;
};

export type BugReportInput = {
  reportType: BugReportType;
  title: string;
  description: string;
  pagePath: string | null;
  contextPageId?: string | null;
  contextRevision?: string | null;
  submissionKey?: string | null;
  source?: BugReportSource;
  submittedByDisplayName?: string;
  submittedByEmail?: string | null;
  submittedByRole?: string | null;
};

export type BugReportRecord = BugReportInput & {
  id: string;
  createdAt: string;
  submittedByUserId: string;
  submittedByDisplayName: string;
  submittedByEmail: string | null;
  submittedByRole: string | null;
  source: BugReportSource;
  priority: "normal" | "high" | "critical";
  removedAt: string | null;
  removedByUserId: string | null;
  removedReason: string | null;
  status: "open" | "treated" | "archived";
  creatorState: "new" | "pending" | "responded" | "treated" | "archived";
  screenshotUploadState?: "pending" | "ready" | "failed" | null;
  qualificationStatus?: FeedbackQualificationStatus;
  qualificationReason?: string | null;
  qualificationDecidedAt?: string | null;
  qualificationDecidedByUserId?: string | null;
  qualificationDuplicateFeedbackId?: string | null;
  tracking?: FeedbackTracking;
};

export type CommunityBugReportPriority = BugReportRecord["priority"];

export type CommunityBugReportQueueCursor = {
  version: 1;
  priority: CommunityBugReportPriority;
  createdAt: string;
  id: string;
};

const COMMUNITY_BUG_REPORTS_HISTORY_DEFAULT_LIMIT = 20;
const COMMUNITY_BUG_REPORTS_HISTORY_MAX_LIMIT = 50;

export type CommunityBugReportHistoryCursor = CreatorInboxPaginationCursor;

export type CommunityBugReportHistoryPage = {
  items: BugReportRecord[];
  nextCursor: CommunityBugReportHistoryCursor | null;
  hasMore: boolean;
};

export type CommunityBugReportFollowUpMetrics = {
  received: number;
  pendingQualification: number;
  accepted: number;
  duplicate: number;
  rejected: number;
  shipped: number;
  period: "all_time";
  scope: "community_bug_reports";
};

const COMMUNITY_BUG_REPORT_HISTORY_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

export function clampCommunityBugReportsHistoryLimit(
  value: number | null | undefined,
): number {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return COMMUNITY_BUG_REPORTS_HISTORY_DEFAULT_LIMIT;
  }
  return Math.min(
    COMMUNITY_BUG_REPORTS_HISTORY_MAX_LIMIT,
    Math.max(1, Math.trunc(value)),
  );
}
export function parseCommunityBugReportHistoryCursor(
  value: string | null | undefined,
): CommunityBugReportHistoryCursor | null {
  if (!value) return null;
  const historicalCursor = parseCreatorInboxHistoricalCursor(value);
  if (historicalCursor) return historicalCursor;
  const separatorIndex = value.lastIndexOf("|");
  if (separatorIndex <= 0 || separatorIndex === value.length - 1) {
    return null;
  }

  const createdAt = value.slice(0, separatorIndex);
  const id = value.slice(separatorIndex + 1).trim();
  const timestamp = Date.parse(createdAt);
  if (!COMMUNITY_BUG_REPORT_HISTORY_ID_PATTERN.test(id) || !Number.isFinite(timestamp)) {
    return null;
  }

  return { createdAt: new Date(timestamp).toISOString(), id };
}

export function buildCommunityBugReportHistoryCursor(
  cursor: CommunityBugReportHistoryCursor,
): string {
  if (isCreatorInboxHistoricalRecordCursor(cursor)) {
    return encodeCreatorInboxHistoricalCursor(cursor);
  }
  if (!isCreatorInboxRecordCursor(cursor)) {
    throw new Error("Invalid community bug report history cursor.");
  }
  return `${cursor.createdAt}|${cursor.id}`;
}

export function toHistoryPage(
  records: BugReportRecord[],
  limit: number,
): CommunityBugReportHistoryPage {
  const hasMore = records.length > limit;
  const items = records.slice(0, limit);
  const lastItem = items.at(-1);
  return {
    items,
    nextCursor:
      hasMore && lastItem
        ? createCreatorInboxContinuationCursor({
            createdAt: lastItem.createdAt,
            id: lastItem.id,
          })
        : null,
    hasMore,
  };
}
