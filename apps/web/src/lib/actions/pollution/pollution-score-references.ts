import type { SupabaseClient } from "@supabase/supabase-js";
import {
  type PollutionScoreReference,
  type PollutionScoreReferences,
  type RegionalPollutionScoreReference,
} from "./pollution-score";
import { POLLUTION_SCORE_REFERENCE_FORMULA_VERSION } from "@/lib/impact/scientific-projection-versions";

type PollutionScoreReferenceRow = {
  scope?: string | null;
  region_country_code?: string | null;
  region_code?: string | null;
  region_name?: string | null;
  waste_per_volunteer?: number | null;
  butts_per_volunteer?: number | null;
  waste_source_count?: number | null;
  butts_source_count?: number | null;
  eligible_action_count?: number | null;
  formula_version?: string | null;
  updated_at?: string | null;
};

const SERVER_CACHE_TTL_MS = 5 * 60 * 1000;

let serverCache:
  | { expiresAt: number; references: PollutionScoreReferences | null }
  | null = null;
let serverFetchInFlight: Promise<PollutionScoreReferences | null> | null = null;

function normalizeRows(data: unknown): PollutionScoreReferenceRow[] {
  if (Array.isArray(data)) {
    return data as PollutionScoreReferenceRow[];
  }
  return data && typeof data === "object"
    ? [data as PollutionScoreReferenceRow]
    : [];
}

function toNonNegativeInteger(value: number | null | undefined): number | null {
  const candidate = Number(value);
  return Number.isInteger(candidate) && candidate >= 0 ? candidate : null;
}

function toGlobalReference(row: PollutionScoreReferenceRow): PollutionScoreReference | null {
  const wasteSourceCount = toNonNegativeInteger(row.waste_source_count);
  const buttsSourceCount = toNonNegativeInteger(row.butts_source_count);
  const wasteReference = Number(row.waste_per_volunteer);
  const buttsReference = Number(row.butts_per_volunteer);
  const validWasteReference =
    Number.isFinite(wasteReference) &&
    wasteReference > 0;
  const validButtsReference =
    Number.isFinite(buttsReference) &&
    buttsReference > 0;

  if (
    wasteSourceCount === null ||
    buttsSourceCount === null ||
    (!validWasteReference && !validButtsReference)
  ) {
    return null;
  }

  return {
    wastePerVolunteer: validWasteReference ? wasteReference : null,
    buttsPerVolunteer: validButtsReference ? buttsReference : null,
    wasteSourceCount,
    buttsSourceCount,
  };
}

function toRegionalReference(
  row: PollutionScoreReferenceRow,
): { key: string; reference: RegionalPollutionScoreReference } | null {
  const countryCode = typeof row.region_country_code === "string"
    ? row.region_country_code.trim().toUpperCase()
    : "";
  const regionCode = typeof row.region_code === "string"
    ? row.region_code.trim().toUpperCase()
    : "";
  const eligibleActionCount = toNonNegativeInteger(row.eligible_action_count);
  const wasteSourceCount = toNonNegativeInteger(row.waste_source_count);
  const buttsSourceCount = toNonNegativeInteger(row.butts_source_count);
  const wasteReference = Number(row.waste_per_volunteer);
  const buttsReference = Number(row.butts_per_volunteer);

  if (
    countryCode !== "FR" ||
    !regionCode ||
    eligibleActionCount === null ||
    wasteSourceCount === null ||
    buttsSourceCount === null
  ) {
    return null;
  }

  return {
    key: `${countryCode}:${regionCode}`,
    reference: {
      countryCode,
      regionCode,
      regionName:
        typeof row.region_name === "string" && row.region_name.trim().length > 0
          ? row.region_name.trim()
          : null,
      wastePerVolunteer:
        Number.isFinite(wasteReference) && wasteReference > 0 ? wasteReference : null,
      buttsPerVolunteer:
        Number.isFinite(buttsReference) && buttsReference > 0 ? buttsReference : null,
      wasteSourceCount,
      buttsSourceCount,
      eligibleActionCount,
    },
  };
}

export async function fetchActionPollutionScoreReferences(
  supabase: SupabaseClient,
  options: { bypassCache?: boolean } = {},
): Promise<PollutionScoreReferences | null> {
  if (typeof window !== "undefined") {
    return fetchUncachedActionPollutionScoreReferences(supabase);
  }

  if (options.bypassCache) return fetchUncachedActionPollutionScoreReferences(supabase);
  const now = Date.now();
  if (
    serverCache &&
    serverCache.expiresAt > now &&
    serverCache.references?.formulaVersion === POLLUTION_SCORE_REFERENCE_FORMULA_VERSION
  ) {
    return serverCache.references;
  }
  if (serverFetchInFlight) {
    return serverFetchInFlight;
  }

  serverFetchInFlight = fetchUncachedActionPollutionScoreReferences(supabase)
    .then((references) => {
      serverCache = {
        references,
        expiresAt: Date.now() + SERVER_CACHE_TTL_MS,
      };
      return references;
    })
    .finally(() => {
      serverFetchInFlight = null;
    });

  return serverFetchInFlight;
}

export function invalidateActionPollutionScoreReferencesCache(): void {
  serverCache = null;
}

async function fetchUncachedActionPollutionScoreReferences(
  supabase: SupabaseClient,
): Promise<PollutionScoreReferences | null> {
  const result = await supabase.rpc("action_pollution_score_references_v3");

  if (result.error) {
    throw result.error;
  }

  const rows = normalizeRows(result.data);
  const row = rows.find(
    (candidate) =>
      candidate.scope === "global" &&
      candidate.region_code === null &&
      candidate.region_country_code === null &&
      candidate.region_name === null,
  );
  const global = row ? toGlobalReference(row) : null;
  if (!global || row?.formula_version !== POLLUTION_SCORE_REFERENCE_FORMULA_VERSION) {
    return null;
  }

  const regionalReferences = rows.reduce<Record<string, RegionalPollutionScoreReference>>(
    (references, candidate) => {
      if (candidate.scope !== "region") {
        return references;
      }
      const region = toRegionalReference(candidate);
      if (region) {
        references[region.key] = region.reference;
      }
      return references;
    },
    {},
  );

  return {
    global,
    regionalReferences,
    formulaVersion: POLLUTION_SCORE_REFERENCE_FORMULA_VERSION,
  };
}
