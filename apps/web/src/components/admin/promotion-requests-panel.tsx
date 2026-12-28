"use client";

import type { PromotionRequestRecord } from "@/lib/admin/promotion-requests-store";
import { useSitePreferences } from "@/components/ui/site-preferences-provider";

import { PromotionRequestCard } from "./promotion-request-card";
import { usePromotionRequestsPanel } from "./use-promotion-requests-panel";

export { buildPromotionReviewPayload } from "./use-promotion-requests-panel";

type PromotionRequestsPanelProps = {
  initialItems: PromotionRequestRecord[];
};

export function PromotionRequestsPanel({ initialItems }: PromotionRequestsPanelProps) {
  const { locale } = useSitePreferences();
  const fr = locale === "fr";
  const panel = usePromotionRequestsPanel(initialItems, fr);

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="cmm-text-caption font-semibold uppercase tracking-[0.14em] cmm-text-muted">
            {fr ? "Inbox propriétaire" : "Owner inbox"}
          </p>
          <h2 className="mt-1 text-base font-semibold cmm-text-primary">
            {fr ? "Demandes de promotion" : "Promotion requests"}
          </h2>
        </div>
        <p className="cmm-text-caption cmm-text-muted">
          {panel.items.length} {fr ? "demande(s)" : "request(s)"}
        </p>
      </div>

      <div className="mt-4">
        <label className="block space-y-1">
          <span className="cmm-text-caption font-semibold cmm-text-secondary">
            {fr ? "Rechercher" : "Search"}
          </span>
          <input
            value={panel.query}
            onChange={(event) => panel.setQuery(event.target.value)}
            placeholder={fr ? "Nom, email, rôle, motivation..." : "Name, email, role, motivation..."}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 cmm-text-small cmm-text-primary focus:border-emerald-500 focus:outline-none"
          />
        </label>
      </div>

      {panel.errorMessage ? (
        <p className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 cmm-text-caption font-medium text-rose-700">
          {panel.errorMessage}
        </p>
      ) : null}

      <div className="mt-4 space-y-3">
        {panel.filteredItems.length > 0 ? (
          panel.filteredItems.map((item) => (
            <PromotionRequestCard
              key={item.id}
              item={item}
              locale={locale}
              fr={fr}
              reason={panel.reasons[item.id] ?? ""}
              actionState={panel.actionState}
              copied={panel.copiedId === item.id}
              onCopy={() => panel.copySummary(item)}
              onReasonChange={(reason) => panel.updateReason(item.id, reason)}
              onReview={(action, reason) => panel.reviewRequest(item.id, action, reason)}
            />
          ))
        ) : (
          <p className="rounded-xl border border-dashed border-slate-300 px-4 py-3 cmm-text-caption cmm-text-muted">
            {fr ? "Aucune demande de promotion ne correspond." : "No promotion request matches."}
          </p>
        )}
      </div>
    </section>
  );
}
