"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ActionQualificationForm, ActionRevocationForm } from "./action-decision-forms";
import { InlineFieldError } from "@/components/ui/inline-field-error";

type DecisionFormProps = {
  actionId: string;
  isCurrentlyActive: boolean;
  qualificationId?: string;
  isEligible: boolean;
};

type DecisionResponse = { message?: string };

async function submitDecision(
  body: Record<string, string>,
  fallbackMessage: string,
  errorFallback: string,
): Promise<{ error?: string; success?: string }> {
  try {
    const response = await fetch("/api/admin/brigade-verte", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = (await response.json()) as DecisionResponse;
    return response.ok
      ? { success: fallbackMessage }
      : { error: data.message || errorFallback };
  } catch {
    return { error: "Erreur réseau ou indisponibilité serveur." };
  }
}

export function ActionDecisionForm({
  actionId,
  isCurrentlyActive,
  qualificationId,
  isEligible,
}: DecisionFormProps) {
  const router = useRouter();
  const [justificationUrl, setJustificationUrl] = useState("");
  const [qualificationReason, setQualificationReason] = useState("");
  const [revocationReason, setRevocationReason] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  async function submitQualification(event: React.FormEvent) {
    event.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);
    if (!justificationUrl.startsWith("https://")) {
      setErrorMessage("L'URL justificative doit commencer par https://.");
      return;
    }
    if (qualificationReason.trim().length < 5) {
      setErrorMessage("Le motif de qualification doit comporter au moins 5 caractères.");
      return;
    }
    if (!confirmed) {
      setErrorMessage("Veuillez cocher la confirmation explicite de vérification.");
      return;
    }
    setIsSubmitting(true);
    const result = await submitDecision({
      action: "qualify",
      actionId,
      justificationUrl: justificationUrl.trim(),
      qualificationReason: qualificationReason.trim(),
    }, "Action qualifiée avec succès !", "Erreur lors de la qualification.");
    if (result.error) setErrorMessage(result.error);
    if (result.success) {
      setSuccessMessage(result.success);
      router.refresh();
    }
    setIsSubmitting(false);
  }

  async function submitRevocation(event: React.FormEvent) {
    event.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);
    if (!qualificationId) {
      setErrorMessage("Identifiant de qualification manquant.");
      return;
    }
    if (revocationReason.trim().length < 5) {
      setErrorMessage("Le motif de révocation doit comporter au moins 5 caractères.");
      return;
    }
    if (!confirmed) {
      setErrorMessage("Veuillez confirmer la révocation de cette qualification.");
      return;
    }
    setIsSubmitting(true);
    const result = await submitDecision({
      action: "revoke",
      qualificationId,
      revocationReason: revocationReason.trim(),
    }, "Qualification révoquée avec succès.", "Erreur lors de la révocation.");
    if (result.error) setErrorMessage(result.error);
    if (result.success) {
      setSuccessMessage(result.success);
      router.refresh();
    }
    setIsSubmitting(false);
  }

  return (
    <div className="space-y-4">
      {errorMessage ? <div className="rounded border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-200"><InlineFieldError message={errorMessage} /></div> : null}
      {successMessage ? <div className="rounded border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200">{successMessage}</div> : null}
      {isCurrentlyActive ? (
        <ActionRevocationForm
          reason={revocationReason}
          confirmed={confirmed}
          isSubmitting={isSubmitting}
          onReasonChange={setRevocationReason}
          onConfirmedChange={setConfirmed}
          onSubmit={(event) => void submitRevocation(event)}
        />
      ) : (
        <ActionQualificationForm
          justificationUrl={justificationUrl}
          reason={qualificationReason}
          confirmed={confirmed}
          eligible={isEligible}
          requalifying={Boolean(qualificationId)}
          isSubmitting={isSubmitting}
          onJustificationUrlChange={setJustificationUrl}
          onReasonChange={setQualificationReason}
          onConfirmedChange={setConfirmed}
          onSubmit={(event) => void submitQualification(event)}
        />
      )}
    </div>
  );
}
