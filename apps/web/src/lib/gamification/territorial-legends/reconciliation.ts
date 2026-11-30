import type { SupabaseClient } from "@supabase/supabase-js";
import {
  buildTerritorialLegendWinnerSnapshots,
  loadTerritorialLegendFacts,
} from "./engine";
import { refreshMissingTerritorialLegendAttributions } from "./attribution-refresh";
import type { TerritorialLegendWinnerSnapshot } from "./types";

function parisCivilDate(value: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Paris",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(value);
}

export type TerritorialLegendReconciliationResult = {
  effectiveOn: string;
  winners: TerritorialLegendWinnerSnapshot[];
  affectedUserIds: string[];
  insertedProofs: number;
  extendedPeriods: number;
  closedPeriods: number;
  refreshedAttributions: number;
  unverifiableAttributions: number;
};

type TerritorialFacts = Awaited<ReturnType<typeof loadTerritorialLegendFacts>>;

function assertClerkEligibilityAvailable(facts: TerritorialFacts): void {
  if (facts.clerkEligibilityUnavailableUserIds?.length) {
    throw new Error("La réconciliation territoriale est interrompue : l’éligibilité Clerk est indisponible.");
  }
}

function ineligibleEnabledConsents(facts: TerritorialFacts) {
  return facts.consents.filter((consent) => consent.enabled && consent.ageEligible === false);
}

async function revokeVerifiedEligibilityLosses(
  supabase: SupabaseClient,
  consents: ReturnType<typeof ineligibleEnabledConsents>,
  now: Date,
): Promise<void> {
  for (const consent of consents) {
    const sync = await supabase.rpc("set_territorial_legend_consent", {
      p_user_id: consent.userId,
      p_enabled: false,
      p_age_band: consent.verifiedAgeBand ?? "unknown",
      p_now: now.toISOString(),
    });
    if (sync.error) throw new Error(sync.error.message);
  }
}

async function reloadAfterEligibilityRevocations(
  supabase: SupabaseClient,
  revokedUserIds: ReadonlySet<string>,
  now: Date,
): Promise<{ facts: TerritorialFacts; revision: string }> {
  const revisionBefore = await readFactRevision(supabase);
  const facts = await loadTerritorialLegendFacts(supabase, { now });
  assertClerkEligibilityAvailable(facts);
  const revisionAfter = await readFactRevision(supabase);
  if (revisionBefore !== revisionAfter) {
    throw new Error("La réconciliation territoriale a été invalidée par une modification concurrente pendant la relecture des faits.");
  }
  if (ineligibleEnabledConsents(facts).some((consent) => !revokedUserIds.has(consent.userId))) {
    throw new Error("La réconciliation territoriale est interrompue : une nouvelle perte d’éligibilité a été détectée.");
  }
  if (facts.consents.some((consent) => consent.enabled && revokedUserIds.has(consent.userId))) {
    throw new Error("La réconciliation territoriale est interrompue : une révocation vérifiée n’est pas reflétée par les faits relus.");
  }
  return { facts, revision: revisionBefore };
}

async function loadCompleteEligibleTerritorialFacts(
  supabase: SupabaseClient,
  now: Date,
): Promise<{ facts: TerritorialFacts; revision: string }> {
  let revision = await readFactRevision(supabase);
  let facts = await loadTerritorialLegendFacts(supabase, { now });
  assertClerkEligibilityAvailable(facts);
  let revoked = ineligibleEnabledConsents(facts);
  if (revoked.length === 0) return { facts, revision };

  facts = await loadTerritorialLegendFacts(supabase, { now });
  assertClerkEligibilityAvailable(facts);
  revoked = ineligibleEnabledConsents(facts);
  if (revoked.length === 0) return { facts, revision };
  await revokeVerifiedEligibilityLosses(supabase, revoked, now);
  const reloaded = await reloadAfterEligibilityRevocations(
    supabase,
    new Set(revoked.map((consent) => consent.userId)),
    now,
  );
  facts = reloaded.facts;
  revision = reloaded.revision;
  return { facts, revision };
}

function nonNegativeInteger(value: unknown): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : 0;
}

function serializeWinnerSnapshots(winners: TerritorialLegendWinnerSnapshot[]) {
  return winners.map((winner) => ({
    user_id: winner.userId,
    campaign_year: winner.campaignYear,
    level: winner.level,
    territory_code: winner.territoryCode,
    territory_label: winner.territoryLabel,
    effective_on: winner.effectiveOn,
    score: winner.score,
    rank: winner.rank,
    tie_size: winner.tieSize,
    source_fingerprint: winner.sourceFingerprint,
  }));
}

export async function reconcileTerritorialLegendSnapshot(
  supabase: SupabaseClient,
  now = new Date(),
  options: { refreshMissingAttributions?: boolean } = {},
): Promise<TerritorialLegendReconciliationResult> {
  const effectiveOn = parisCivilDate(now);
  const attributionRefresh = options.refreshMissingAttributions === true
    ? await refreshMissingTerritorialLegendAttributions(supabase, now)
    : { refreshed: 0, unverifiable: 0 };
  const { facts, revision: revisionBefore } = await loadCompleteEligibleTerritorialFacts(supabase, now);
  const winners = buildTerritorialLegendWinnerSnapshots({ ...facts, now });
  const revisionAfter = await readFactRevision(supabase);
  if (revisionBefore !== revisionAfter) {
    throw new Error("La réconciliation territoriale a été invalidée par une modification des faits sources.");
  }
  const result = await supabase.rpc("reconcile_territorial_legend_snapshot", {
    p_effective_on: effectiveOn,
    p_winners: serializeWinnerSnapshots(winners),
    p_fact_revision: revisionAfter,
  });
  if (result.error) throw new Error(result.error.message);
  const payload = result.data as {
    status?: unknown;
    affectedUserIds?: unknown;
    insertedProofs?: unknown;
    extendedPeriods?: unknown;
    closedPeriods?: unknown;
  } | null;
  if (payload?.status !== "applied") throw new Error("La réconciliation territoriale a renvoyé une réponse invalide.");
  const affectedUserIds = Array.isArray(payload.affectedUserIds)
    ? payload.affectedUserIds.filter((value): value is string => typeof value === "string" && value.length > 0)
    : [];
  return {
    effectiveOn,
    winners,
    affectedUserIds,
    insertedProofs: nonNegativeInteger(payload.insertedProofs),
    extendedPeriods: nonNegativeInteger(payload.extendedPeriods),
    closedPeriods: nonNegativeInteger(payload.closedPeriods),
    refreshedAttributions: attributionRefresh.refreshed,
    unverifiableAttributions: attributionRefresh.unverifiable,
  };
}

async function readFactRevision(supabase: SupabaseClient): Promise<string> {
  const result = await supabase.rpc("get_territorial_legend_fact_revision");
  if (result.error || typeof result.data !== "string") {
    throw new Error(result.error?.message ?? "La révision des faits territoriaux est invalide.");
  }
  return result.data;
}
