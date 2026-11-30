import type { SupabaseClient } from "@supabase/supabase-js";
import { loadCompleteGamificationRows } from "../progression/gamification-evidence-pagination";
import { territorialLegendProofToFact } from "./rewards";
import {
  TERRITORIAL_LEGEND_LEVELS,
  type TerritorialLegendAwardProof,
  type TerritorialLegendHoldPeriod,
  type TerritorialLegendLevel,
} from "./types";

export type TerritorialLegendAwardProofQuery = {
  campaignYear?: number;
  level?: TerritorialLegendLevel;
  territoryCode?: string;
  includeInvalidated?: boolean;
};

export type TerritorialLegendHoldPeriodQuery = {
  campaignYear?: number;
  level?: TerritorialLegendLevel;
  territoryCode?: string;
  includeInvalidated?: boolean;
};

function isTerritorialLevel(value: unknown): value is TerritorialLegendLevel {
  return typeof value === "string" && TERRITORIAL_LEGEND_LEVELS.includes(value as TerritorialLegendLevel);
}

function parseCampaignYear(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const year = Number(value);
  return Number.isInteger(year) && year > 0 ? year : null;
}

type TerritorialScopeFilter =
  | ["campaign_year", number]
  | ["level", TerritorialLegendLevel]
  | ["territory_code", string];

function territorialScopeFilters(query: TerritorialLegendAwardProofQuery | TerritorialLegendHoldPeriodQuery): TerritorialScopeFilter[] {
  const filters: TerritorialScopeFilter[] = [];
  if (query.campaignYear !== undefined) filters.push(["campaign_year", query.campaignYear]);
  if (query.level !== undefined) filters.push(["level", query.level]);
  if (query.territoryCode !== undefined) filters.push(["territory_code", query.territoryCode]);
  return filters;
}

function isValidProofIdentity(row: Record<string, unknown>): boolean {
  return typeof row.proof_id === "string" && typeof row.user_id === "string" &&
    parseCampaignYear(row.campaign_year) !== null && isTerritorialLevel(row.level) &&
    typeof row.territory_code === "string";
}

function isValidProofAward(row: Record<string, unknown>): boolean {
  return (row.award_kind === "conquest" || row.award_kind === "longevity" || row.award_kind === "season_end") &&
    Number.isInteger(Number(row.threshold_days)) && typeof row.source_fingerprint === "string";
}

function isValidProofDates(row: Record<string, unknown>): boolean {
  return typeof row.hold_started_on === "string" && typeof row.held_through_on === "string" &&
    typeof row.awarded_on === "string" && typeof row.valid_from === "string" &&
    (row.valid_until === null || typeof row.valid_until === "string") &&
    (row.validity_status === "active" || row.validity_status === "invalidated");
}

function isValidHoldPeriod(row: Record<string, unknown>): boolean {
  return typeof row.user_id === "string" && parseCampaignYear(row.campaign_year) !== null &&
    isTerritorialLevel(row.level) && typeof row.territory_code === "string" &&
    typeof row.territory_label === "string" && typeof row.started_on === "string" &&
    typeof row.last_verified_on === "string" &&
    (row.ended_on === null || typeof row.ended_on === "string") &&
    (row.validity_status === "active" || row.validity_status === "closed" || row.validity_status === "invalidated") &&
    typeof row.source_fingerprint === "string";
}

function parseProof(value: unknown): TerritorialLegendAwardProof | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Partial<Record<keyof TerritorialLegendAwardProof, unknown>> & {
    proof_id?: unknown;
    territory_code?: unknown;
    campaign_year?: unknown;
    award_kind?: unknown;
    threshold_days?: unknown;
    hold_started_on?: unknown;
    held_through_on?: unknown;
    awarded_on?: unknown;
    valid_from?: unknown;
    valid_until?: unknown;
    validity_status?: unknown;
    source_fingerprint?: unknown;
    user_id?: unknown;
  };
  const campaignYear = parseCampaignYear(row.campaign_year);
  if (!campaignYear || !isValidProofIdentity(row as Record<string, unknown>) ||
    !isValidProofAward(row as Record<string, unknown>) || !isValidProofDates(row as Record<string, unknown>)) return null;
  return {
        proofId: row.proof_id as string,
        userId: row.user_id as string,
        campaignYear,
        level: row.level as TerritorialLegendLevel,
        territoryCode: row.territory_code as string,
        awardKind: row.award_kind as TerritorialLegendAwardProof["awardKind"],
        thresholdDays: Number(row.threshold_days),
        holdStartedOn: row.hold_started_on as string,
        heldThroughOn: row.held_through_on as string,
        awardedOn: row.awarded_on as string,
        validFrom: row.valid_from as string,
        validUntil: row.valid_until as string | null,
        validityStatus: row.validity_status as TerritorialLegendAwardProof["validityStatus"],
        sourceFingerprint: row.source_fingerprint as string,
      };
}

const AWARD_PROOF_COLUMNS = "proof_id, user_id, campaign_year, level, territory_code, award_kind, threshold_days, hold_started_on, held_through_on, awarded_on, valid_from, valid_until, validity_status, source_fingerprint";

function awardProofQuery(
  supabase: SupabaseClient,
  userId: string,
  query: TerritorialLegendAwardProofQuery,
  complete = false,
) {
  let request = supabase
    .from("territorial_legend_award_proofs")
    .select(AWARD_PROOF_COLUMNS, complete ? { count: "exact" } : undefined)
    .eq("user_id", userId);
  for (const [column, value] of territorialScopeFilters(query)) request = request.eq(column, value);
  if (!query.includeInvalidated) request = request.eq("validity_status", "active");
  return request;
}

function sortAwardProofs(proofs: TerritorialLegendAwardProof[]): TerritorialLegendAwardProof[] {
  return proofs.sort((left, right) =>
    right.campaignYear - left.campaignYear ||
    left.awardedOn.localeCompare(right.awardedOn) ||
    left.proofId.localeCompare(right.proofId),
  );
}

export async function loadTerritorialLegendAwardProofs(
  supabase: SupabaseClient,
  userId: string,
  query: TerritorialLegendAwardProofQuery = {},
): Promise<TerritorialLegendAwardProof[]> {
  const result = await awardProofQuery(supabase, userId, query).limit(10000);
  if (result.error) throw new Error(result.error.message);
  return sortAwardProofs((Array.isArray(result.data) ? result.data : [])
    .map(parseProof)
    .filter((proof): proof is TerritorialLegendAwardProof => proof !== null));
}

export async function loadTerritorialLegendAwardHistory(
  supabase: SupabaseClient,
  userId: string,
  query: Omit<TerritorialLegendAwardProofQuery, "includeInvalidated"> & { campaignYear: number },
): Promise<TerritorialLegendAwardProof[]> {
  return loadTerritorialLegendAwardProofs(supabase, userId, { ...query, includeInvalidated: true });
}

function parseHoldPeriod(value: unknown): TerritorialLegendHoldPeriod | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Partial<Record<keyof TerritorialLegendHoldPeriod, unknown>> & {
    user_id?: unknown;
    campaign_year?: unknown;
    territory_code?: unknown;
    territory_label?: unknown;
    started_on?: unknown;
    last_verified_on?: unknown;
    ended_on?: unknown;
    validity_status?: unknown;
    source_fingerprint?: unknown;
  };
  const campaignYear = parseCampaignYear(row.campaign_year);
  return campaignYear && isValidHoldPeriod(row as Record<string, unknown>)
    ? {
        id: typeof row.id === "number" || typeof row.id === "string" ? row.id : undefined,
        userId: row.user_id as string,
        campaignYear,
        level: row.level as TerritorialLegendLevel,
        territoryCode: row.territory_code as string,
        territoryLabel: row.territory_label as string,
        startedOn: row.started_on as string,
        lastVerifiedOn: row.last_verified_on as string,
        endedOn: row.ended_on as string | null,
        validityStatus: row.validity_status as TerritorialLegendHoldPeriod["validityStatus"],
        sourceFingerprint: row.source_fingerprint as string,
      }
    : null;
}

export async function loadTerritorialLegendHoldPeriods(
  supabase: SupabaseClient,
  userId: string,
  query: TerritorialLegendHoldPeriodQuery = {},
): Promise<TerritorialLegendHoldPeriod[]> {
  let request = supabase
    .from("territorial_legend_hold_periods")
    .select("id, user_id, campaign_year, level, territory_code, territory_label, started_on, last_verified_on, ended_on, validity_status, source_fingerprint")
    .eq("user_id", userId);
  for (const [column, value] of territorialScopeFilters(query)) request = request.eq(column, value);
  if (!query.includeInvalidated) request = request.neq("validity_status", "invalidated");
  const result = await request.limit(10000);
  if (result.error) throw new Error(result.error.message);
  return (Array.isArray(result.data) ? result.data : [])
    .map(parseHoldPeriod)
    .filter((period): period is TerritorialLegendHoldPeriod => period !== null)
    .sort((left, right) =>
      right.campaignYear - left.campaignYear ||
      right.startedOn.localeCompare(left.startedOn) ||
      String(right.id ?? "").localeCompare(String(left.id ?? "")),
    );
}

export async function loadTerritorialLegendAwardFacts(
  supabase: SupabaseClient,
  userId: string,
) {
  const rows = await loadCompleteGamificationRows("territorial_legend_award_proofs", (from, to) => {
    const page = awardProofQuery(supabase, userId, {}, true)
      .order("proof_id", { ascending: true })
      .range(from, to);
    return page.then((result) => ({
      ...result,
      data: Array.isArray(result.data)
        ? result.data.map((proof) => ({ ...proof, id: proof.proof_id }))
        : result.data,
    }));
  });
  const proofs = rows.map((row) => {
    const proof = parseProof(row);
    if (!proof || proof.userId !== userId || proof.validityStatus !== "active" || proof.proofId !== row.id) {
      throw new Error("Incomplete gamification evidence (territorial_legend_award_proofs): invalid proof");
    }
    return proof;
  });
  return sortAwardProofs(proofs).map(territorialLegendProofToFact);
}
