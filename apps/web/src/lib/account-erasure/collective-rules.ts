type CollectiveFeedbackTable = "community_bug_reports" | "contact_requests";

type CollectiveFeedbackRecord = {
  table: CollectiveFeedbackTable;
  submittedByUserId?: string | null;
  submittedByEmail?: string | null;
  submittedByDisplayName?: string | null;
  title?: string | null;
  description?: string | null;
  subject?: string | null;
  message?: string | null;
  pagePath?: string | null;
  notificationError?: string | null;
  qualificationReason?: string | null;
  trackingPublicSummary?: string | null;
  trackingReference?: string | null;
  hasMedia: boolean;
  status: string;
  decision?: string | null;
};

type CollectiveFeedbackErasureClassification = {
  directPii: {
    classification: "STRIP_DIRECT_PII";
    fields: readonly string[];
  };
  content: {
    classification: "REQUIRES_MANUAL_REVIEW" | "NO_MANUAL_REVIEW";
    fields: readonly string[];
    mediaAttached: boolean;
  };
  workflow: {
    status: string;
    decision: string | null;
  };
};

const DIRECT_PII_FIELDS: Readonly<Record<CollectiveFeedbackTable, readonly {
  field: "submittedByUserId" | "submittedByEmail" | "submittedByDisplayName";
  column: string;
}[]>> = {
  community_bug_reports: [
    { field: "submittedByUserId", column: "submitted_by_user_id" },
    { field: "submittedByDisplayName", column: "submitted_by_display_name" },
    { field: "submittedByEmail", column: "submitted_by_email" },
  ],
  contact_requests: [
    { field: "submittedByUserId", column: "submitted_by_user_id" },
    { field: "submittedByEmail", column: "submitted_by_email" },
  ],
};

const FREE_TEXT_FIELDS: readonly {
  field:
    | "title"
    | "description"
    | "subject"
    | "message"
    | "pagePath"
    | "notificationError"
    | "qualificationReason"
    | "trackingPublicSummary"
    | "trackingReference";
  column: string;
}[] = [
  { field: "title", column: "title" },
  { field: "description", column: "description" },
  { field: "subject", column: "subject" },
  { field: "message", column: "message" },
  { field: "pagePath", column: "page_path" },
  { field: "notificationError", column: "notification_error" },
  { field: "qualificationReason", column: "qualification_reason" },
  { field: "trackingPublicSummary", column: "tracking_public_summary" },
  { field: "trackingReference", column: "tracking_reference" },
];

export function classifyFeedbackErasureRecord(
  record: CollectiveFeedbackRecord,
): CollectiveFeedbackErasureClassification {
  const directPiiFields = DIRECT_PII_FIELDS[record.table]
    .filter(({ field }) => {
      const value = record[field];
      return typeof value === "string" && value.trim().length > 0;
    })
    .map(({ column }) => column);
  const reviewedFields = FREE_TEXT_FIELDS
    .filter(({ field }) => {
      const value = record[field];
      return typeof value === "string" && value.trim().length > 0;
    })
    .map(({ column }) => column);

  return {
    directPii: {
      classification: "STRIP_DIRECT_PII",
      fields: directPiiFields,
    },
    content: {
      classification:
        reviewedFields.length > 0 || record.hasMedia
          ? "REQUIRES_MANUAL_REVIEW"
          : "NO_MANUAL_REVIEW",
      fields: record.hasMedia ? [...reviewedFields, "media"] : reviewedFields,
      mediaAttached: record.hasMedia,
    },
    workflow: {
      status: record.status,
      decision: record.decision ?? null,
    },
  };
}

type CollectiveResourceKind = "future_action" | "organization" | "spogomi_event";

type LastOwnerTransition =
  | {
      decision: "NO_CHANGE";
      resource: CollectiveResourceKind;
      assignTo: null;
    }
  | {
      decision: "REMOVE_MEMBERSHIP_ONLY";
      resource: CollectiveResourceKind;
      assignTo: null;
    }
  | {
      decision: "SUSPEND_PENDING_HANDOVER";
      resource: CollectiveResourceKind;
      assignTo: null;
    };

export function resolveLastOwnerTransition(input: {
  resource: CollectiveResourceKind;
  targetIsActiveResponsible: boolean;
  otherActiveResponsibleCount: number;
}): LastOwnerTransition {
  if (
    !Number.isSafeInteger(input.otherActiveResponsibleCount) ||
    input.otherActiveResponsibleCount < 0
  ) {
    throw new RangeError("Active responsible count must be a non-negative safe integer.");
  }
  if (!input.targetIsActiveResponsible) {
    return { decision: "NO_CHANGE", resource: input.resource, assignTo: null };
  }
  if (input.otherActiveResponsibleCount > 0) {
    return { decision: "REMOVE_MEMBERSHIP_ONLY", resource: input.resource, assignTo: null };
  }
  return { decision: "SUSPEND_PENDING_HANDOVER", resource: input.resource, assignTo: null };
}

const TRANSITIONAL_HANDLE_SUFFIX = /\s+\[ex [^\]]+\](?:\s+\[ex [^\]]+\])*\s*$/iu;
const HANDLE_PATTERN = /^[a-z0-9_]{3,30}$/u;

function formatDeletionDate(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:$|T)/u.exec(trimmed);
  if (!match) return null;
  const [, yearText, monthText, dayText] = match;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const calendarDate = new Date(Date.UTC(year, month - 1, day));
  if (
    calendarDate.getUTCFullYear() !== year ||
    calendarDate.getUTCMonth() !== month - 1 ||
    calendarDate.getUTCDate() !== day
  ) {
    return null;
  }
  if (trimmed.includes("T") && !Number.isFinite(Date.parse(trimmed))) return null;
  return `${dayText}/${monthText}/${yearText}`;
}

function cleanPreservedHandle(handle: string | null | undefined): string | null {
  const cleaned = (handle ?? "")
    .trim()
    .replace(/^@/u, "")
    .replace(TRANSITIONAL_HANDLE_SUFFIX, "")
    .trim()
    .toLowerCase();
  return HANDLE_PATTERN.test(cleaned) ? cleaned : null;
}

export function formatDeletedAuthorLabel(input: {
  deletedAt?: string | null;
  preserveHandle: boolean;
  handle?: string | null;
}): string {
  const date = formatDeletionDate(input.deletedAt);
  const dateLabel = date ? ` le ${date}` : "";
  const handle = input.preserveHandle ? cleanPreservedHandle(input.handle) : null;
  return handle
    ? `${handle} [Utilisateur supprimé${dateLabel}]`
    : `Utilisateur supprimé${dateLabel}`;
}
