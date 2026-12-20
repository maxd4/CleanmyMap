import { buildActionCollectionBalance } from "@/lib/actions/action-collection-balance";
import { computeImpactTerrain2026StreetCleaningSavings } from "@/lib/impact/impact-terrain-2026";
import { ActionCollectionBalanceView } from "../../action-collection-balance";
import { collectionDraftToDeclaration, getDraftCollectionTotal } from "../collection-draft";
import type { FormState } from "../model";

export function ActionCollectionLiveBalance({ form, butts }: { form: FormState; butts: number | null }) {
  const draft = form.collectionDeclaration;
  if (!draft) return null;
  const wasteKg = getDraftCollectionTotal(draft, form);
  const duration = form.durationMinutes.trim() ? Number(form.durationMinutes) : null;
  const collectors = form.collectorsCount.trim() ? Number(form.collectorsCount) : null;
  const balance = buildActionCollectionBalance({
    wasteBreakdown: { collectionDeclaration: collectionDraftToDeclaration(draft, form) },
    wasteKg, cigaretteButts: butts, collectorsCount: collectors,
    collectorsCountProvenance: form.collectorsCountProvenance, durationMinutes: duration,
  });
  if (!balance) return null;
  const savings = wasteKg !== null && duration !== null && Number.isFinite(duration) && duration >= 0
    ? computeImpactTerrain2026StreetCleaningSavings({ wasteKg, durationMinutes: duration }) : null;
  return <ActionCollectionBalanceView balance={balance} savings={savings} />;
}
