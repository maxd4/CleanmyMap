import { buildPdfReportFilename } from "@/lib/pdf-export/simple-pdf";
import {
  REPORT_GENERATION_HISTORY_LIMIT,
  toReportGenerationHistoryRow,
  type ReportGenerationHistoryFilters,
  type ReportGenerationHistoryInput,
  type ReportGenerationHistoryMetadata,
  type ReportGenerationHistoryPage,
  type ReportGenerationHistoryRow,
} from "./report-generation-history-contract";
import { getSupabaseAdminClient } from "@/lib/supabase/server";
import {
  InvalidReportGenerationSnapshotError,
  parseCurrentReportGenerationPayload,
  parseReportGenerationPayload,
} from "./report-generation-payload";
import type { ModuleState } from "./report-pdf-data";
import {
  buildDerivedReportGenerationPayload,
} from "./report-generation-derivation";
import { getReportPublicationStatuses } from "./report-publication-store";
import { isReportModuleState } from "./report-generation-snapshot";
import { getReportGenerationPeriodTimeZone } from "./generation-period";

const REPORT_GENERATION_HISTORY_METADATA_SELECT =
  "id, generated_at, title, period_id, scope_label, detail_level, theme";
const REPORT_GENERATION_SNAPSHOT_SELECT =
  "id, filename, generated_at, snapshot, period_id, scope_kind, scope_value, scope_label, detail_level, modules, theme";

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

export class InvalidReportGenerationIdError extends Error {
  constructor() {
    super("Report generation id must be a valid UUID.");
    this.name = "InvalidReportGenerationIdError";
  }
}

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

type ReportGenerationDbMetadataRow = {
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

function parseSnapshotRecord(rawData: unknown): ReportGenerationSnapshotRecord {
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

function hasSameModules(left: ModuleState, right: unknown): boolean {
  if (!right || typeof right !== "object") return false;
  const candidate = right as Record<string, unknown>;
  return left.dataAndCartography === candidate.dataAndCartography &&
    left.transparencyAndMethods === candidate.transparencyAndMethods &&
    left.rawData === candidate.rawData &&
    left.detailedFiles === candidate.detailedFiles;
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

function normalizePage(page: number | undefined): number {
  if (!Number.isFinite(page)) return 1;
  return Math.max(Math.trunc(page as number), 1);
}

function normalizeLimit(limit: number): number {
  if (!Number.isFinite(limit)) {
    return REPORT_GENERATION_HISTORY_LIMIT;
  }
  return Math.min(Math.max(Math.trunc(limit), 1), 50);
}

function organizationPersistenceColumns(scope: import("@/lib/organizations/contracts").OrganizationReportScope | undefined) {
  return {
    organization_id: scope?.organizationId ?? null,
    organization_site_id: scope?.siteId ?? null,
    organization_campaign_id: scope?.campaignId ?? null,
    organization_from: scope?.from ?? null,
    organization_to: scope?.to ?? null,
  };
}

function toHistoryMetadata(
  row: ReportGenerationDbMetadataRow,
): ReportGenerationHistoryMetadata {
  return {
    id: row.id,
    title: row.title,
    periodId: row.period_id,
    scopeLabel: row.scope_label,
    detailLevel: row.detail_level,
    generatedAt: row.generated_at,
    theme: row.theme ?? null,
  };
}

function toHistoryRow(
  row: ReportGenerationDbMetadataRow,
): ReportGenerationHistoryRow | null {
  return toReportGenerationHistoryRow(toHistoryMetadata(row));
}

export async function listReportGenerationHistory(
  createdByClerkId: string,
  limit = REPORT_GENERATION_HISTORY_LIMIT,
): Promise<ReportGenerationHistoryRow[]> {
  const page = await listReportGenerationHistoryPage(createdByClerkId, {
    pageSize: limit,
  });
  return page.rows;
}

export async function listReportGenerationHistoryPage(
  createdByClerkId: string,
  filters: ReportGenerationHistoryFilters = {},
): Promise<ReportGenerationHistoryPage> {
  const page = normalizePage(filters.page);
  const pageSize = normalizeLimit(filters.pageSize ?? REPORT_GENERATION_HISTORY_LIMIT);
  const search = filters.search?.trim();
  let query = getSupabaseAdminClient()
    .from("report_generations")
    .select(REPORT_GENERATION_HISTORY_METADATA_SELECT, { count: "exact" })
    .eq("created_by_clerk_id", createdByClerkId)
    .neq("scope_kind", "organization");

  if (search) query = query.ilike("title", `%${search.slice(0, 120)}%`);
  if (filters.periodId) query = query.eq("period_id", filters.periodId);
  if (filters.theme) query = query.eq("theme", filters.theme);

  const ascending = filters.sort === "asc";
  const { data, error, count } = await query
    .order("generated_at", { ascending })
    .order("id", { ascending })
    .range((page - 1) * pageSize, page * pageSize - 1);

  if (error) {
    throw error;
  }

  const rows = ((data ?? []) as ReportGenerationDbMetadataRow[])
    .map(toHistoryRow)
    .filter((row): row is ReportGenerationHistoryRow => Boolean(row));
  try {
    const publicationStatuses = await getReportPublicationStatuses(rows.map((row) => row.id));
    for (const row of rows) {
      const publication = publicationStatuses.get(row.id);
      row.publicationStatus = publication?.status ?? "private";
      row.publicationPublishedAt = publication?.publishedAt ?? null;
    }
  } catch {
    // History remains readable when the optional publication projection is unavailable.
    for (const row of rows) row.publicationStatus = "private";
  }
  const total = count ?? rows.length;
  return {
    rows,
    page,
    pageSize,
    total,
    hasNextPage: page * pageSize < total,
    hasPreviousPage: page > 1,
  };
}

export async function listOrganizationReportGenerationHistoryPage(
  organizationId: string,
  siteId: string | null | undefined,
  filters: ReportGenerationHistoryFilters = {},
): Promise<ReportGenerationHistoryPage> {
  if (!isUuid(organizationId) || (siteId !== null && siteId !== undefined && !isUuid(siteId))) throw new InvalidReportGenerationIdError();
  const page = normalizePage(filters.page);
  const pageSize = normalizeLimit(filters.pageSize ?? REPORT_GENERATION_HISTORY_LIMIT);
  const search = filters.search?.trim();
  let query = getSupabaseAdminClient()
    .from("report_generations")
    .select(REPORT_GENERATION_HISTORY_METADATA_SELECT, { count: "exact" })
    .eq("scope_kind", "organization")
    .eq("organization_id", organizationId);
  if (siteId !== undefined) {
    query = siteId ? query.eq("organization_site_id", siteId) : query.is("organization_site_id", null);
  }
  if (search) query = query.ilike("title", `%${search.slice(0, 120)}%`);
  if (filters.periodId) query = query.eq("period_id", filters.periodId);
  if (filters.theme) query = query.eq("theme", filters.theme);
  const ascending = filters.sort === "asc";
  const { data, error, count } = await query
    .order("generated_at", { ascending })
    .order("id", { ascending })
    .range((page - 1) * pageSize, page * pageSize - 1);
  if (error) throw error;
  const rows = ((data ?? []) as ReportGenerationDbMetadataRow[])
    .map(toHistoryRow)
    .filter((row): row is ReportGenerationHistoryRow => Boolean(row))
    .map((row) => ({ ...row, publicationStatus: "private" as const, publicationPublishedAt: null }));
  const total = count ?? rows.length;
  return { rows, page, pageSize, total, hasNextPage: page * pageSize < total, hasPreviousPage: page > 1 };
}

export async function getReportGenerationSnapshotById(
  id: string,
  createdByClerkId: string,
): Promise<ReportGenerationSnapshotRecord | null> {
  if (!isUuid(id)) {
    throw new InvalidReportGenerationIdError();
  }

  const { data, error } = await getSupabaseAdminClient()
    .from("report_generations")
    .select(REPORT_GENERATION_SNAPSHOT_SELECT)
    .eq("id", id)
    .eq("created_by_clerk_id", createdByClerkId)
    .maybeSingle();

  if (error) {
    throw error;
  }

  return data ? parseSnapshotRecord(data) : null;
}

export async function getOrganizationReportGenerationSnapshotById(id: string): Promise<ReportGenerationSnapshotRecord | null> {
  if (!isUuid(id)) throw new InvalidReportGenerationIdError();
  const { data, error } = await getSupabaseAdminClient()
    .from("report_generations")
    .select(REPORT_GENERATION_SNAPSHOT_SELECT)
    .eq("id", id)
    .eq("scope_kind", "organization")
    .maybeSingle();
  if (error) throw error;
  return data ? parseSnapshotRecord(data) : null;
}

export type ReportGenerationPersistenceResolution =
  | { kind: "not_persisted" }
  | { kind: "persisted"; item: ReportGenerationHistoryRow }
  | { kind: "uncertain" };

export type DerivedReportGenerationPersistenceResolution = ReportGenerationPersistenceResolution;

async function resolveReportGenerationPersistence(params: {
  createdByClerkId: string;
  generationId: string;
  expectedSourceGenerationId: string | null;
}): Promise<ReportGenerationPersistenceResolution> {
  try {
    const generation = await getReportGenerationSnapshotById(
      params.generationId,
      params.createdByClerkId,
    );
    if (!generation) {
      return { kind: "not_persisted" };
    }

    const metadata = generation.snapshot.snapshotMetadata;
    if (
      metadata?.generationId !== generation.id ||
      metadata.sourceGenerationId !== params.expectedSourceGenerationId
    ) {
      return { kind: "uncertain" };
    }

    const item = toReportGenerationHistoryRow({
      id: generation.id,
      title: generation.snapshot.title,
      periodId: generation.snapshot.periode as ReportGenerationHistoryMetadata["periodId"],
      scopeLabel: generation.scopeLabel,
      detailLevel: generation.detailLevel,
      generatedAt: generation.generatedAt,
    });
    return item ? { kind: "persisted", item } : { kind: "uncertain" };
  } catch {
    return { kind: "uncertain" };
  }
}

export function resolveDirectReportGenerationPersistence(params: {
  createdByClerkId: string;
  generationId: string;
}): Promise<ReportGenerationPersistenceResolution> {
  return resolveReportGenerationPersistence({
    ...params,
    expectedSourceGenerationId: null,
  });
}

export function resolveDerivedReportGenerationPersistence(params: {
  createdByClerkId: string;
  generationId: string;
  sourceGenerationId: string;
}): Promise<DerivedReportGenerationPersistenceResolution> {
  return resolveReportGenerationPersistence({
    createdByClerkId: params.createdByClerkId,
    generationId: params.generationId,
    expectedSourceGenerationId: params.sourceGenerationId,
  });
}

export async function persistReportGeneration(params: {
  createdByClerkId: string;
  input: ReportGenerationHistoryInput;
}): Promise<ReportGenerationHistoryRow> {
  let payload;
  try {
    payload = parseCurrentReportGenerationPayload(params.input.payload);
  } catch (error) {
    if (error instanceof InvalidReportGenerationSnapshotError) {
      throw error;
    }
    throw new InvalidReportGenerationSnapshotError();
  }
  const metadata = payload.snapshotMetadata;
  const generatedAt = payload.data.generatedAt;
  const expectedPeriodRange = payload.periode === "custom_range" || payload.periode === "custom_range_v2"
    ? payload.data.periodRange
    : undefined;
  if (metadata.period.id !== payload.periode ||
    metadata.period.timeZone !== getReportGenerationPeriodTimeZone(payload.periode) ||
    metadata.scope.kind !== params.input.scopeKind ||
    metadata.scope.value !== params.input.scopeValue ||
    metadata.scope.label !== params.input.scopeLabel ||
    metadata.detailLevel !== params.input.detailLevel ||
    !hasSameModules(metadata.modules, params.input.modules) ||
    ((payload.periode === "custom_range" || payload.periode === "custom_range_v2") &&
      (!expectedPeriodRange ||
        metadata.period.from !== expectedPeriodRange.from ||
        metadata.period.to !== expectedPeriodRange.to ||
        expectedPeriodRange.timeZone !== metadata.period.timeZone))) {
    throw new InvalidReportGenerationSnapshotError();
  }

  const filename = buildPdfReportFilename({
    rubrique: params.input.payload.rubrique,
    periode: params.input.payload.periode,
  });
  const row = {
    id: metadata.generationId,
    created_by_clerk_id: params.createdByClerkId,
    generated_at: generatedAt,
    title: payload.title,
    filename,
    period_id: payload.periode,
    scope_kind: params.input.scopeKind,
    scope_value: params.input.scopeValue,
    scope_label: params.input.scopeLabel,
    detail_level: params.input.detailLevel,
    theme: params.input.theme ?? null,
    ...organizationPersistenceColumns(payload.snapshotMetadata.organizationScope),
    modules: params.input.modules,
    snapshot: payload,
  };

  const { data, error } = await getSupabaseAdminClient()
    .from("report_generations")
    .insert(row)
    .select(REPORT_GENERATION_HISTORY_METADATA_SELECT)
    .single();

  if (error || !data) {
    throw error ?? new Error("Report generation history row was not returned.");
  }

  const historyRow = toHistoryRow(data as ReportGenerationDbMetadataRow);
  if (!historyRow) {
    throw new Error("Report generation history row has an invalid generated_at.");
  }
  return historyRow;
}

export async function persistDerivedReportGeneration(params: {
  createdByClerkId: string;
  source: ReportGenerationSnapshotRecord;
  generationId: string;
  generatedAt: string;
}): Promise<ReportGenerationHistoryRow> {
  const payload = buildDerivedReportGenerationPayload({
    source: params.source.snapshot,
    generationId: params.generationId,
    sourceGenerationId: params.source.id,
    generatedAt: params.generatedAt,
  });
  const current = parseCurrentReportGenerationPayload(payload);
  const metadata = current.snapshotMetadata;
  const filename = buildPdfReportFilename({
    rubrique: current.rubrique,
    periode: current.periode,
  });
  const row = {
    id: metadata.generationId,
    created_by_clerk_id: params.createdByClerkId,
    generated_at: params.generatedAt,
    title: current.title,
    filename,
    period_id: current.periode,
    scope_kind: metadata.scope.kind,
    scope_value: metadata.scope.value,
    scope_label: metadata.scope.label,
    detail_level: metadata.detailLevel,
    theme: params.source.theme ?? null,
    ...organizationPersistenceColumns(metadata.organizationScope),
    modules: metadata.modules,
    snapshot: current,
  };

  const { data, error } = await getSupabaseAdminClient()
    .from("report_generations")
    .insert(row)
    .select(REPORT_GENERATION_HISTORY_METADATA_SELECT)
    .single();

  if (error || !data) {
    throw error ?? new Error("Derived report generation row was not returned.");
  }

  const historyRow = toHistoryRow(data as ReportGenerationDbMetadataRow);
  if (!historyRow) {
    throw new Error("Derived report generation row has an invalid generated_at.");
  }
  return historyRow;
}
