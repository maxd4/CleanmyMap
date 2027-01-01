import { fetchActionPollutionScoreReferences } from "./pollution-score-references";
import type {
  RegionalPollutionScoreReference,
  PollutionScoreReference,
  PollutionScoreReferences,
} from "./pollution-score";
import {
  getPublicSurfaceSnapshotDate,
  readLatestPublicSurfaceSnapshot,
  requirePersistedPublicSurfaceSnapshot,
  toPersistedPublicSurfaceSnapshot,
  upsertPublicSurfaceSnapshot,
  type PublicSurfaceSnapshotRecord,
} from "@/lib/public-surface-snapshots";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { getUtcWeekStart } from "@/lib/periodic/periodic-job-calendar";
import { POLLUTION_SCORE_REFERENCE_FORMULA_VERSION } from "@/lib/impact/scientific-projection-versions";

export const MAP_POLLUTION_REFERENCES_SNAPSHOT_KEY = "map-pollution-score-references";
export const MAP_POLLUTION_REFERENCES_VERSION = "map-pollution-score-references-2027.01-v7-global-regional-approved-visible-population";

export type PollutionScoreReferenceSnapshotPayload = {
  references: {
    global: PollutionScoreReference;
    regions: Readonly<Record<string, RegionalPollutionScoreReference>>;
  };
  formulaVersion: typeof POLLUTION_SCORE_REFERENCE_FORMULA_VERSION;
  source: "action_pollution_score_references_v3";
  weekStart: string;
};

export type PollutionScoreReferenceResolution = {
  references: PollutionScoreReferences | null;
  source: "weekly_snapshot" | "rpc_fallback";
  snapshotDate: string | null;
  generatedAt: string | null;
  warning: string | null;
};

function isValidReference(value: number | null | undefined): boolean {
  return value !== null && value !== undefined && Number.isFinite(value) && value > 0;
}

function isValidGlobalReference(value: unknown): value is PollutionScoreReference {
  if (!value || typeof value !== "object") {
    return false;
  }
  const candidate = value as Partial<PollutionScoreReference>;
  const wasteSourceCount = Number(candidate.wasteSourceCount);
  const buttsSourceCount = Number(candidate.buttsSourceCount);
  const hasWasteReference = isValidReference(candidate.wastePerVolunteer);
  const hasButtsReference = isValidReference(candidate.buttsPerVolunteer);

  return (
    (candidate.wastePerVolunteer === null || hasWasteReference) &&
    (candidate.buttsPerVolunteer === null || hasButtsReference) &&
    Number.isInteger(wasteSourceCount) &&
    wasteSourceCount >= 0 &&
    Number.isInteger(buttsSourceCount) &&
    buttsSourceCount >= 0 &&
    (hasWasteReference || hasButtsReference)
  );
}

function isValidRegionalReference(value: unknown): value is RegionalPollutionScoreReference {
  if (!value || typeof value !== "object") {
    return false;
  }
  const candidate = value as Partial<RegionalPollutionScoreReference>;
  const eligibleActionCount = Number(candidate.eligibleActionCount);
  const wasteSourceCount = Number(candidate.wasteSourceCount);
  const buttsSourceCount = Number(candidate.buttsSourceCount);
  const hasWasteReference = isValidReference(candidate.wastePerVolunteer);
  const hasButtsReference = isValidReference(candidate.buttsPerVolunteer);

  return (
    candidate.countryCode === "FR" &&
    typeof candidate.regionCode === "string" &&
    candidate.regionCode.trim().length > 0 &&
    (candidate.regionName === null || typeof candidate.regionName === "string") &&
    (candidate.wastePerVolunteer === null || hasWasteReference) &&
    (candidate.buttsPerVolunteer === null || hasButtsReference) &&
    Number.isInteger(eligibleActionCount) &&
    eligibleActionCount >= 0 &&
    Number.isInteger(wasteSourceCount) &&
    wasteSourceCount >= 0 &&
    Number.isInteger(buttsSourceCount) &&
    buttsSourceCount >= 0
  );
}

function isValidPayload(value: unknown): value is PollutionScoreReferenceSnapshotPayload {
  if (!value || typeof value !== "object") {
    return false;
  }
  const payload = value as Partial<PollutionScoreReferenceSnapshotPayload>;
  const regions = payload.references?.regions;
  if (!regions || Array.isArray(regions)) {
    return false;
  }
  return (
    payload.formulaVersion === POLLUTION_SCORE_REFERENCE_FORMULA_VERSION &&
    payload.source === "action_pollution_score_references_v3" &&
    typeof payload.weekStart === "string" &&
    Boolean(payload.references) &&
    isValidGlobalReference(payload.references?.global) &&
    Object.entries(regions).every(
      ([code, reference]) =>
        code.startsWith("FR:") &&
        code === code.trim().toUpperCase() &&
        isValidRegionalReference(reference),
    )
  );
}

export function buildPollutionScoreReferenceSnapshot(params: {
  now: Date;
  references: PollutionScoreReferences;
}): PublicSurfaceSnapshotRecord<PollutionScoreReferenceSnapshotPayload> {
  if (!isValidGlobalReference(params.references.global)) {
    throw new Error("Une référence globale V3 valide est nécessaire pour le snapshot.");
  }
  if (params.references.formulaVersion !== POLLUTION_SCORE_REFERENCE_FORMULA_VERSION) {
    throw new Error("Une version courante des références V3 est nécessaire pour le snapshot.");
  }
  const regions = params.references.regionalReferences ?? {};
  if (
    !Object.entries(regions).every(
      ([code, reference]) =>
        code.startsWith("FR:") &&
        code === code.trim().toUpperCase() &&
        isValidRegionalReference(reference),
    )
  ) {
    throw new Error("Les références régionales V3 sont invalides.");
  }

  const weekStart = getUtcWeekStart(params.now);
  const snapshotDate = getPublicSurfaceSnapshotDate(weekStart);
  return {
    id: `${MAP_POLLUTION_REFERENCES_SNAPSHOT_KEY}:${snapshotDate}`,
    snapshotKey: MAP_POLLUTION_REFERENCES_SNAPSHOT_KEY,
    snapshotDate,
    generatedAt: params.now.toISOString(),
    version: MAP_POLLUTION_REFERENCES_VERSION,
    title: "Référence hebdomadaire du score pollution",
    payload: {
      references: { global: params.references.global, regions },
      formulaVersion: POLLUTION_SCORE_REFERENCE_FORMULA_VERSION,
      source: "action_pollution_score_references_v3",
      weekStart,
    },
    meta: {
      job: "MAP_POLLUTION_REFERENCES",
      cadence: "weekly",
      formula: "action_pollution_score_references_v3()",
      population: "status=approved AND moderation_visibility=visible",
    },
  };
}

export async function runPollutionScoreReferencesJob(params: {
  now?: Date;
  force?: boolean;
  loadReferences?: () => Promise<PollutionScoreReferences | null>;
  readSnapshot?: () => Promise<PublicSurfaceSnapshotRecord<PollutionScoreReferenceSnapshotPayload> | null>;
  writeSnapshot?: (
    snapshot: Omit<PublicSurfaceSnapshotRecord<PollutionScoreReferenceSnapshotPayload>, "id">,
  ) => Promise<unknown>;
} = {}): Promise<{
  status: "captured" | "reused";
  snapshot: PublicSurfaceSnapshotRecord<PollutionScoreReferenceSnapshotPayload>;
}> {
  const now = params.now ?? new Date();
  const weekStart = getUtcWeekStart(now);
  const readSnapshot =
    params.readSnapshot ?? (() => readLatestPublicSurfaceSnapshot<PollutionScoreReferenceSnapshotPayload>(MAP_POLLUTION_REFERENCES_SNAPSHOT_KEY));
  const existing = await readSnapshot();

  if (
    !params.force &&
    existing?.version === MAP_POLLUTION_REFERENCES_VERSION &&
    existing.snapshotDate === weekStart &&
    isValidPayload(existing.payload)
  ) {
    return { status: "reused", snapshot: existing };
  }

  const loadReferences = params.loadReferences ?? (() =>
    fetchActionPollutionScoreReferences(getSupabaseServerClient(true), { bypassCache: true }));
  const references = await loadReferences();
  if (!references) {
    throw new Error("Aucune référence globale V3 valide à capturer.");
  }
  const snapshot = buildPollutionScoreReferenceSnapshot({ now, references });
  const writeSnapshot =
    params.writeSnapshot ?? ((value) => upsertPublicSurfaceSnapshot(value));
  const persistedSnapshot = toPersistedPublicSurfaceSnapshot(snapshot);
  const writeResult = await writeSnapshot(persistedSnapshot);
  if (writeResult === "ignored_older") {
    const latestSnapshot = await requirePersistedPublicSurfaceSnapshot(
      MAP_POLLUTION_REFERENCES_SNAPSHOT_KEY,
      snapshot.snapshotDate,
      readSnapshot,
    );
    return { status: "reused", snapshot: latestSnapshot };
  }
  return { status: "captured", snapshot };
}

export async function loadPollutionScoreReferencesForMap(params: {
  readSnapshot?: () => Promise<PublicSurfaceSnapshotRecord<PollutionScoreReferenceSnapshotPayload> | null>;
  loadFallback?: () => Promise<PollutionScoreReferences | null>;
} = {}): Promise<PollutionScoreReferenceResolution> {
  const readSnapshot =
    params.readSnapshot ?? (() => readLatestPublicSurfaceSnapshot<PollutionScoreReferenceSnapshotPayload>(MAP_POLLUTION_REFERENCES_SNAPSHOT_KEY));
  const snapshot = await readSnapshot();

  if (
    snapshot?.version === MAP_POLLUTION_REFERENCES_VERSION &&
    isValidPayload(snapshot.payload)
  ) {
    return {
      references: {
        global: snapshot.payload.references.global,
        regionalReferences: snapshot.payload.references.regions,
        formulaVersion: POLLUTION_SCORE_REFERENCE_FORMULA_VERSION,
      },
      source: "weekly_snapshot",
      snapshotDate: snapshot.snapshotDate,
      generatedAt: snapshot.generatedAt,
      warning: null,
    };
  }

  const loadFallback = params.loadFallback ?? (() =>
    fetchActionPollutionScoreReferences(getSupabaseServerClient(true), { bypassCache: true }));
  const references = await loadFallback();
  return {
    references:
      references?.formulaVersion === POLLUTION_SCORE_REFERENCE_FORMULA_VERSION &&
      references.global &&
      isValidGlobalReference(references.global)
      ? references
      : null,
    source: "rpc_fallback",
    snapshotDate: null,
    generatedAt: null,
    warning: references
      ? "Référence hebdomadaire indisponible : fallback RPC V2 utilisé."
      : "Aucune référence V3 valide : score pollution indisponible.",
  };
}
