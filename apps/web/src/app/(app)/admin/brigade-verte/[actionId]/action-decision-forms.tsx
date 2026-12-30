import type { FormEvent } from "react";
import { CmmButton } from "@/components/ui/cmm-button";

type SharedFormProps = {
  confirmed: boolean;
  isSubmitting: boolean;
  onConfirmedChange: (value: boolean) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
};

type QualificationFormProps = SharedFormProps & {
  justificationUrl: string;
  reason: string;
  eligible: boolean;
  requalifying: boolean;
  onJustificationUrlChange: (value: string) => void;
  onReasonChange: (value: string) => void;
};

export function ActionQualificationForm({
  justificationUrl,
  reason,
  confirmed,
  eligible,
  requalifying,
  isSubmitting,
  onJustificationUrlChange,
  onReasonChange,
  onConfirmedChange,
  onSubmit,
}: QualificationFormProps) {
  return (
    <form onSubmit={onSubmit} className="space-y-4">
      {!eligible ? (
        <div className="rounded border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
          ⚠️ Attention : cette action ne satisfait pas actuellement tous les critères d&apos;éligibilité automatique (date passée, phase terminée, publique, visible, approuvée). La qualification échouera côté serveur.
        </div>
      ) : null}
      <label className="block text-sm font-medium text-zinc-700 dark:text-zinc-300">
        URL HTTPS justificative (page Brigade Verte, article, publication officielle)
        <input type="url" value={justificationUrl} onChange={(event) => onJustificationUrlChange(event.target.value)} placeholder="https://paris.fr/... ou https://brigadeverte.paris/..." required className="mt-1 w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100" />
      </label>
      <label className="block text-sm font-medium text-zinc-700 dark:text-zinc-300">
        Motif / contexte de qualification (minimum 5 caractères)
        <textarea value={reason} onChange={(event) => onReasonChange(event.target.value)} placeholder="Ex: Co-organisation confirmée par la convention Brigade Verte Paris du 12/10/2026." required rows={2} className="mt-1 w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100" />
      </label>
      <label className="flex items-center gap-2 text-xs text-zinc-700 dark:text-zinc-300">
        <input type="checkbox" checked={confirmed} onChange={(event) => onConfirmedChange(event.target.checked)} className="rounded border-zinc-300 dark:border-zinc-700" />
        Je confirme sous mon rôle IMU max avoir vérifié la co-organisation réelle par Brigade Verte Paris.
      </label>
      <CmmButton type="submit" tone="primary" variant="default" disabled={isSubmitting || !confirmed || !eligible} loading={isSubmitting}>
        {requalifying ? "Requalifier l'action" : "Qualifier comme Quartier Propre Brigade Verte"}
      </CmmButton>
    </form>
  );
}

type RevocationFormProps = SharedFormProps & {
  reason: string;
  onReasonChange: (value: string) => void;
};

export function ActionRevocationForm({
  reason,
  confirmed,
  isSubmitting,
  onReasonChange,
  onConfirmedChange,
  onSubmit,
}: RevocationFormProps) {
  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <div className="rounded border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-200">
        Cette action est actuellement activement qualifiée. La révocation retirera immédiatement cette action des preuves du parcours pour tous les participants.
      </div>
      <label className="block text-sm font-medium text-zinc-700 dark:text-zinc-300">
        Motif de révocation motivée (minimum 5 caractères)
        <textarea value={reason} onChange={(event) => onReasonChange(event.target.value)} placeholder="Ex: Révocation suite à erreur de justificatif ou annulation du partenariat." required rows={2} className="mt-1 w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100" />
      </label>
      <label className="flex items-center gap-2 text-xs text-rose-700 dark:text-rose-300">
        <input type="checkbox" checked={confirmed} onChange={(event) => onConfirmedChange(event.target.checked)} className="rounded border-zinc-300 dark:border-zinc-700" />
        Je confirme vouloir révoquer cette qualification active.
      </label>
      <CmmButton type="submit" tone="secondary" variant="default" disabled={isSubmitting || !confirmed} loading={isSubmitting} className="border-rose-300 text-rose-600 hover:text-rose-700">
        Révoquer la qualification
      </CmmButton>
    </form>
  );
}
