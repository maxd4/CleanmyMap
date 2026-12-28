import type { PromotionRequestRecord } from "@/lib/admin/promotion-requests-store";

import type { PromotionRequestActionState } from "./use-promotion-requests-panel";

const STATUS_LABELS: Record<PromotionRequestRecord["status"], { fr: string; en: string }> = {
  pending_owner_review: { fr: "En attente de révision", en: "Awaiting review" },
  accepted: { fr: "Acceptée", en: "Accepted" },
  rejected: { fr: "Refusée", en: "Rejected" },
};

type PromotionRequestDecisionFormProps = {
  fr: boolean;
  reason: string;
  busyAction: "accept" | "reject" | null;
  reasonHintId: string;
  onReasonChange: (reason: string) => void;
  onReview: (action: "accept" | "reject") => Promise<void>;
};

function PromotionRequestDecisionForm({
  fr,
  reason,
  busyAction,
  reasonHintId,
  onReasonChange,
  onReview,
}: PromotionRequestDecisionFormProps) {
  const reasonLength = reason.trim().length;
  const disabled = busyAction !== null || reasonLength < 5;
  return (
    <div className="mt-3 space-y-3">
      <label className="block space-y-1">
        <span className="cmm-text-caption font-semibold cmm-text-secondary">
          {fr ? "Motif de décision" : "Decision reason"}
        </span>
        <textarea
          value={reason}
          onChange={(event) => onReasonChange(event.target.value)}
          minLength={5}
          maxLength={500}
          rows={2}
          placeholder={fr ? "Expliquez la décision (5 à 500 caractères)..." : "Explain the decision (5 to 500 characters)..."}
          aria-describedby={reasonHintId}
          className="w-full resize-y rounded-lg border border-slate-300 bg-white px-3 py-2 cmm-text-small cmm-text-primary focus:border-emerald-500 focus:outline-none"
        />
        <span id={reasonHintId} className="cmm-text-caption cmm-text-muted">
          {reasonLength}/500
        </span>
      </label>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={disabled}
          onClick={() => onReview("accept")}
          className="rounded-lg bg-emerald-600 px-3 py-2 cmm-text-caption font-semibold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {busyAction === "accept" ? fr ? "Validation..." : "Approving..." : fr ? "Accepter" : "Approve"}
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={() => onReview("reject")}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 cmm-text-caption font-semibold cmm-text-secondary hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {busyAction === "reject" ? fr ? "Traitement..." : "Processing..." : fr ? "Refuser" : "Reject"}
        </button>
      </div>
    </div>
  );
}

type PromotionRequestCardProps = {
  item: PromotionRequestRecord;
  locale: "fr" | "en";
  fr: boolean;
  reason: string;
  actionState: PromotionRequestActionState;
  copied: boolean;
  onCopy: () => Promise<void>;
  onReasonChange: (reason: string) => void;
  onReview: (action: "accept" | "reject", reason: string) => Promise<void>;
};

export function PromotionRequestCard({
  item,
  locale,
  fr,
  reason,
  actionState,
  copied,
  onCopy,
  onReasonChange,
  onReview,
}: PromotionRequestCardProps) {
  const busyAction = actionState?.requestId === item.id ? actionState.action : null;
  return (
    <article className="rounded-xl border border-slate-200 bg-slate-50 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="cmm-text-small font-semibold cmm-text-primary">{item.submittedByDisplayName}</p>
          <p className="cmm-text-caption cmm-text-muted">
            {item.submittedByEmail ?? item.submittedByUserId} · {item.submittedByRole} · {fr ? "Demande" : "Request"}: {" "}
            <span className="font-semibold">{item.requestedRole}</span>
          </p>
        </div>
        <p className="cmm-text-caption font-semibold uppercase tracking-wide text-slate-500">
          {STATUS_LABELS[item.status][locale]}
        </p>
      </div>

      <p className="mt-3 cmm-text-small cmm-text-secondary whitespace-pre-wrap">{item.motivation}</p>
      {item.reviewedAt ? (
        <p className="mt-2 cmm-text-caption cmm-text-muted">
          {fr ? "Traité le" : "Reviewed on"} {item.reviewedAt}
        </p>
      ) : null}

      <div className="mt-4 flex flex-wrap gap-2">
        {item.submittedByEmail ? (
          <a
            href={`mailto:${item.submittedByEmail}?subject=${encodeURIComponent("Re: demande de promotion")}`}
            className="rounded-lg bg-emerald-600 px-3 py-2 cmm-text-caption font-semibold text-white hover:bg-emerald-700"
          >
            {fr ? "Répondre par mail" : "Reply by email"}
          </a>
        ) : null}
        <button
          type="button"
          onClick={onCopy}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 cmm-text-caption font-semibold cmm-text-secondary hover:bg-slate-100"
        >
          {copied ? fr ? "Copié" : "Copied" : fr ? "Copier la demande" : "Copy request"}
        </button>
      </div>

      {item.status === "pending_owner_review" ? (
        <PromotionRequestDecisionForm
          fr={fr}
          reason={reason}
          busyAction={busyAction}
          reasonHintId={`promotion-reason-hint-${item.id}`}
          onReasonChange={onReasonChange}
          onReview={(action) => onReview(action, reason)}
        />
      ) : null}
    </article>
  );
}
