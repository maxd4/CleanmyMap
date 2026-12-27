import {
  InvalidReportGenerationSnapshotError,
  parseReportGenerationPayload,
} from "./report-generation-payload";
import type { ModuleState } from "./report-pdf-data";
import { isReportModuleState } from "./report-generation-snapshot";
import type {
  ReportGenerationHistoryInput,
  ReportGenerationHistoryMetadata,
} from "./report-generation-history-contract";

export function hasSameModules(left: ModuleState, right: unknown): boolean {
  if (!right || typeof right !== "object") return false;
  const candidate = right as Record<string, unknown>;
  return left.dataAndCartography === candidate.dataAndCartography &&
    left.transparencyAndMethods === candidate.transparencyAndMethods &&
    left.rawData === candidate.rawData &&
    left.detailedFiles === candidate.detailedFiles;
}

export type ReportGenerationSnapshotRecord = {
  id: string;
  filename: string;
  generatedAt: string;
  scopeKind: ReportGenerationHistoryInput["scopeKind"];
  scopeValue: string;
  scopeLabel: string;
  detailLevel: ReportGenerationHistoryInput["detailLevel"];
  modules?: ModuleState | null;
  snapshot: ReportGenerationHistoryInput["payload"];
  organizationScope?: import("@/lib/organizations/contracts").OrganizationReportScope;
  theme?: ReportGenerationHistoryInput["theme"];
};

export type ReportGenerationDbMetadataRow = {
  id: string;
  generated_at: string;
  title: string;
  period_id: ReportGenerationHistoryMetadata["periodId"];
  scope_label: string;
  detail_level: ReportGenerationHistoryInput["detailLevel"];
  theme: ReportGenerationHistoryInput["theme"];
};

type ReportGenerationDbSnapshotRow = {
  id: string;
  filename: string;
  generated_at: string;
  snapshot: unknown;
  period_id: string;
  scope_kind: ReportGenerationSnapshotRecord["scopeKind"];
  scope_value: string;
  scope_label: string;
  detail_level: ReportGenerationSnapshotRecord["detailLevel"];
  modules: unknown;
  theme: ReportGenerationSnapshotRecord["theme"];
};

function isReportGenerationDbSnapshotRow(value: unknown): value is ReportGenerationDbSnapshotRow {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const row = value as Record<string, unknown>;
  return typeof row.id === "string" &&
    typeof row.filename === "string" &&
    typeof row.generated_at === "string" &&
    typeof row.period_id === "string" &&
    typeof row.scope_kind === "string" &&
    typeof row.scope_value === "string" &&
    typeof row.scope_label === "string" &&
    typeof row.detail_level === "string" &&
    (row.theme === null || row.theme === undefined || row.theme === "impact" || row.theme === "scientific");
}

export function parseSnapshotRecord(rawData: unknown): ReportGenerationSnapshotRecord {
  if (!isReportGenerationDbSnapshotRow(rawData)) throw new InvalidReportGenerationSnapshotError();
  const row = rawData;
  let snapshot;
  try {
    snapshot = parseReportGenerationPayload(row.snapshot);
  } catch (error) {
    if (error instanceof InvalidReportGenerationSnapshotError) throw error;
    throw new InvalidReportGenerationSnapshotError();
  }
  assertSnapshotMatchesHistoryRow(snapshot, row);
  return {
    id: row.id,
    filename: row.filename,
    generatedAt: row.generated_at,
    scopeKind: row.scope_kind,
    scopeValue: row.scope_value,
    scopeLabel: row.scope_label,
    detailLevel: row.detail_level,
    modules: isReportModuleState(row.modules) ? row.modules : null,
    theme: row.theme ?? null,
    snapshot,
    ...(snapshot.snapshotMetadata?.organizationScope ? { organizationScope: snapshot.snapshotMetadata.organizationScope } : {}),
  };
}

const REPORT_GENERATION_INSTANT_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))?(Z|([+-])(\d{2}):(\d{2}))$/;

type ReportGenerationInstant = {
  epochMilliseconds: number;
  subMillisecondNanoseconds: number;
};

function parseReportGenerationInstant(value: unknown): ReportGenerationInstant | null {
  if (typeof value !== "string") return null;
  const match = REPORT_GENERATION_INSTANT_PATTERN.exec(value);
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  const offsetSign = match[9];
  const offsetHour = Number(match[10] ?? 0);
  const offsetMinute = Number(match[11] ?? 0);
  if (hour > 23 || minute > 59 || second > 59 || offsetHour > 23 || offsetMinute > 59) {
    return null;
  }

  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  date.setUTCHours(hour, minute, second, 0);
  if (date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day ||
    date.getUTCHours() !== hour ||
    date.getUTCMinutes() !== minute ||
    date.getUTCSeconds() !== second) {
    return null;
  }

  const offsetMilliseconds = (offsetHour * 60 + offsetMinute) * 60 * 1000;
  const signedOffsetMilliseconds = offsetSign === "-" ? -offsetMilliseconds : offsetMilliseconds;
  const fraction = match[7] ?? "";
  const fractionNanoseconds = Number(fraction.padEnd(9, "0"));
  return {
    epochMilliseconds: date.getTime() - signedOffsetMilliseconds + Math.trunc(fractionNanoseconds / 1_000_000),
    subMillisecondNanoseconds: fractionNanoseconds % 1_000_000,
  };
}

function haveSameReportGenerationInstant(left: unknown, right: unknown): boolean {
  const leftInstant = parseReportGenerationInstant(left);
  const rightInstant = parseReportGenerationInstant(right);
  return leftInstant !== null && rightInstant !== null &&
    leftInstant.epochMilliseconds === rightInstant.epochMilliseconds &&
    leftInstant.subMillisecondNanoseconds === rightInstant.subMillisecondNanoseconds;
}

function assertSnapshotMatchesHistoryRow(
  snapshot: ReturnType<typeof parseReportGenerationPayload>,
  row: {
    id: string;
    generated_at: string;
    period_id: string;
    scope_kind: string;
    scope_value: string;
    scope_label: string;
    detail_level: string;
    modules: unknown;
  },
): void {
  if (!haveSameReportGenerationInstant(snapshot.data.generatedAt, row.generated_at)) {
    throw new InvalidReportGenerationSnapshotError();
  }

  if (snapshot.snapshotSchemaVersion === 2) {
    const metadata = snapshot.snapshotMetadata;
    if (!metadata ||
      !haveSameReportGenerationInstant(metadata.generatedAt, row.generated_at) ||
      metadata.period.id !== row.period_id ||
      metadata.scope.kind !== row.scope_kind ||
      metadata.scope.value !== row.scope_value ||
      metadata.scope.label !== row.scope_label ||
      metadata.detailLevel !== row.detail_level ||
      !hasSameModules(metadata.modules, row.modules)) {
      throw new InvalidReportGenerationSnapshotError();
    }
    if (metadata.generationId && metadata.generationId !== row.id) {
      throw new InvalidReportGenerationSnapshotError();
    }
  }
}
