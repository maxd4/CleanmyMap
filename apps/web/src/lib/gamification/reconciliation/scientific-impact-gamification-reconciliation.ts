import type { SupabaseClient } from "@supabase/supabase-js";
import { GAMIFICATION_RULES_V1 } from "../progression/gamification-rules";
import {
  loadGamificationReconciliationSnapshot,
} from "./gamification-reconciliation-plan";
import {
  reconcileUserGamification,
  type GamificationReconciliationResult,
} from "./gamification-reconciliation";
import {
  buildGamificationReconciliationReceipt,
  loadPendingScientificImpactReceipt,
  persistGamificationReconciliationReceipt,
  type GamificationReconciliationReceipt,
} from "./gamification-reconciliation-receipt";
import {
  MOHS_IMPACT_CALCULATION_VERSION,
  buildLegacyMohsScientificReconciliationId,
  buildMohsScientificReconciliationId,
  previewMohsImpactProgression,
  reconcileMohsImpactProgression,
  type MohsImpactReconciliationPreview,
  type MohsReconciliationResult,
} from "./mohs-impact-reconciliation";

export type ScientificImpactGamificationPreview = {
  plan: Awaited<ReturnType<typeof loadGamificationReconciliationSnapshot>>["plan"];
  impact: MohsImpactReconciliationPreview;
};

export type ScientificImpactGamificationResult = GamificationReconciliationResult & {
  impact: MohsReconciliationResult;
};

function attachImpactPlan(
  plan: ScientificImpactGamificationPreview["plan"],
  impact: Pick<MohsImpactReconciliationPreview, "methodVersion" | "eventsToAdd" | "eventsToUpdate" | "eventsToRemove" | "eligibleSourceRows" | "sourceFingerprint">,
) {
  return {
    ...plan,
    scientificImpact: {
      methodVersion: impact.methodVersion,
      eventsToAdd: impact.eventsToAdd,
      eventsToUpdate: impact.eventsToUpdate,
      eventsToRemove: impact.eventsToRemove,
      eligibleSourceRows: impact.eligibleSourceRows,
      sourceFingerprint: impact.sourceFingerprint,
    },
  };
}

async function findPendingImpactIntent(
  supabase: SupabaseClient,
  userId: string,
  impact: MohsReconciliationResult,
  changed: boolean,
) {
  if (changed) return null;
  const reconciliationId = buildMohsScientificReconciliationId(
    userId,
    impact.methodVersion,
    impact.sourceFingerprint,
  );
  const legacyId = buildLegacyMohsScientificReconciliationId(
    userId,
    impact.methodVersion,
    impact.sourceFingerprint,
  );
  return loadPendingScientificImpactReceipt(
    supabase,
    userId,
    reconciliationId,
    legacyId === reconciliationId ? [] : [legacyId],
  );
}

async function persistImpactReceiptIfNeeded(
  supabase: SupabaseClient,
  gamification: GamificationReconciliationResult,
  reconciliationId: string,
  scientificImpact: NonNullable<ReturnType<typeof buildGamificationReconciliationReceipt>["scientificImpact"]> | null,
) {
  if (!scientificImpact) return gamification.receipt;
  const receipt = {
    ...buildGamificationReconciliationReceipt(gamification.plan, {
      reasonCategory: "scientific_impact_update",
      reconciliationId,
      rules: GAMIFICATION_RULES_V1,
    }),
    scientificImpact,
    hasUserVisibleChanges: true,
  };
  await persistGamificationReconciliationReceipt(supabase, receipt);
  return receipt;
}

/**
 * Read-only diff for the scientific impact projection and the ordinary
 * CURRENT gamification ledger. No source row or progression projection is
 * written by this function.
 */
export async function previewScientificImpactGamification(
  supabase: SupabaseClient,
  userId: string,
): Promise<ScientificImpactGamificationPreview> {
  const [snapshot, impact] = await Promise.all([
    loadGamificationReconciliationSnapshot(supabase, userId, GAMIFICATION_RULES_V1),
    previewMohsImpactProgression(supabase, userId),
  ]);
  return {
    plan: attachImpactPlan(snapshot.plan, impact),
    impact,
  };
}

/**
 * Converges source-derived impact awards before refreshing the CURRENT
 * profile. Each step is replay-safe: a failure after the Mohs projection can
 * be resumed with the same user and will not duplicate logical events.
 */
export async function reconcileScientificImpactGamification(
  supabase: SupabaseClient,
  userId: string,
  beforeApply?: (plan: ScientificImpactGamificationPreview["plan"], receipt?: GamificationReconciliationReceipt) => Promise<boolean | void>,
  recoveryReceipt?: GamificationReconciliationReceipt,
  resumeSourceFingerprint?: string,
): Promise<ScientificImpactGamificationResult> {
  const impact = await reconcileMohsImpactProgression(supabase, userId, {
    persistScientificReceiptIntent: true,
    resumeSourceFingerprint,
  });
  const impactChanged = impact.inserted > 0 || impact.updated > 0 || impact.removed > 0;
  const reconciliationId = buildMohsScientificReconciliationId(
    userId,
    impact.methodVersion,
    impact.sourceFingerprint,
  );
  const pendingIntent = await findPendingImpactIntent(supabase, userId, impact, impactChanged);
  const receiptReconciliationId = pendingIntent?.reconciliationId ?? reconciliationId;
  const scientificImpact = impactChanged
    ? {
        methodVersion: impact.methodVersion,
        sourceFingerprint: impact.sourceFingerprint,
        eventsAdded: impact.inserted,
        eventsUpdated: impact.updated,
        eventsRemoved: impact.removed,
      }
    : pendingIntent?.scientificImpact ?? null;
  let skipped = false;
  const gamification = await reconcileUserGamification(supabase, userId, {
    rules: GAMIFICATION_RULES_V1,
    reasonCategory: "scientific_impact_update",
    reconcileTerritorialLegends: resumeSourceFingerprint === undefined ? undefined : false,
    persistReceipt: scientificImpact === null,
    beforeApply: beforeApply ? async (plan) => {
      const attached = attachImpactPlan(plan, {
      methodVersion: scientificImpact?.methodVersion ?? impact.methodVersion,
      sourceFingerprint: scientificImpact?.sourceFingerprint ?? impact.sourceFingerprint,
      eventsToAdd: scientificImpact?.eventsAdded ?? 0,
      eventsToUpdate: scientificImpact?.eventsUpdated ?? 0,
      eventsToRemove: scientificImpact?.eventsRemoved ?? 0,
      eligibleSourceRows: impact.eligibleSourceRows,
      });
      const receipt = scientificImpact ? {
        ...buildGamificationReconciliationReceipt(attached, {
          reasonCategory: "scientific_impact_update", reconciliationId: receiptReconciliationId, rules: GAMIFICATION_RULES_V1,
        }),
        scientificImpact, hasUserVisibleChanges: true,
      } : undefined;
      const decision = await beforeApply(attached, receipt);
      skipped = decision === false;
      return decision;
    } : undefined,
  });
  if (skipped && recoveryReceipt) {
    if (recoveryReceipt.userId !== userId || !recoveryReceipt.scientificImpact) {
      throw new Error("Reçu scientifique de reprise incompatible.");
    }
    await persistGamificationReconciliationReceipt(supabase, recoveryReceipt);
  }
  const receipt = skipped && recoveryReceipt ? recoveryReceipt : await persistImpactReceiptIfNeeded(
    supabase, gamification, receiptReconciliationId, scientificImpact,
  );
  return {
    ...gamification,
    impact,
    receipt,
    plan: attachImpactPlan(gamification.plan, {
      methodVersion: impact.methodVersion || MOHS_IMPACT_CALCULATION_VERSION,
      eventsToAdd: scientificImpact?.eventsAdded ?? 0,
      eventsToUpdate: scientificImpact?.eventsUpdated ?? 0,
      eventsToRemove: scientificImpact?.eventsRemoved ?? 0,
      eligibleSourceRows: impact.eligibleSourceRows,
      sourceFingerprint: impact.sourceFingerprint,
    }),
  };
}
