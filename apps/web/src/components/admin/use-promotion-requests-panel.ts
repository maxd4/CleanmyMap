import { useMemo, useState } from "react";
import type { PromotionRequestRecord } from "@/lib/admin/promotion-requests-store";

export type PromotionRequestActionState = {
  requestId: string;
  action: "accept" | "reject";
} | null;

export function buildPromotionReviewPayload(params: {
  requestId: string;
  action: "accept" | "reject";
  reason: string;
}) {
  return {
    requestId: params.requestId,
    action: params.action,
    reason: params.reason.trim(),
  };
}

export function usePromotionRequestsPanel(initialItems: PromotionRequestRecord[], fr: boolean) {
  const [items, setItems] = useState(initialItems);
  const [query, setQuery] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [actionState, setActionState] = useState<PromotionRequestActionState>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [reasons, setReasons] = useState<Record<string, string>>({});

  const filteredItems = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    if (!normalizedQuery) return items;
    return items.filter((item) => [
      item.submittedByDisplayName,
      item.submittedByEmail ?? "",
      item.submittedByUserId,
      item.submittedByRole,
      item.requestedRole,
      item.motivation,
      item.status,
    ].join(" ").toLowerCase().includes(normalizedQuery));
  }, [items, query]);

  async function reviewRequest(requestId: string, action: "accept" | "reject", reason: string) {
    const normalizedReason = reason.trim();
    if (normalizedReason.length < 5) {
      setErrorMessage(fr
        ? "Saisissez un motif d'au moins 5 caractères."
        : "Enter a reason of at least 5 characters.");
      return;
    }

    setActionState({ requestId, action });
    setErrorMessage(null);
    try {
      const response = await fetch("/api/admin/promotion-requests", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(buildPromotionReviewPayload({ requestId, action, reason: normalizedReason })),
      });
      if (!response.ok) {
        const body = await response.json() as { error?: string };
        throw new Error(body?.error ?? "Impossible de traiter la demande.");
      }

      const payload = await response.json() as { item?: PromotionRequestRecord };
      const updatedItem = payload?.item;
      setItems((current) => current.map((item) => {
        if (updatedItem) return item.id === updatedItem.id ? updatedItem : item;
        return item.id === requestId
          ? { ...item, status: action === "accept" ? "accepted" : "rejected" }
          : item;
      }));
    } catch (error) {
      setErrorMessage(error instanceof Error
        ? error.message
        : fr ? "Une erreur inattendue est survenue." : "An unexpected error occurred.");
    } finally {
      setActionState(null);
    }
  }

  async function copySummary(item: PromotionRequestRecord) {
    const text = [
      `Auteur: ${item.submittedByDisplayName}`,
      `Email: ${item.submittedByEmail ?? "non communiqué"}`,
      `User ID: ${item.submittedByUserId}`,
      "Source: Formulaire de promotion",
      `Rôle actuel: ${item.submittedByRole}`,
      `Rôle demandé: ${item.requestedRole}`,
      `Statut: ${item.status}`,
      `Motivation: ${item.motivation}`,
    ].join("\n");
    await navigator.clipboard.writeText(text);
    setCopiedId(item.id);
    window.setTimeout(() => setCopiedId(null), 1500);
  }

  function updateReason(requestId: string, reason: string) {
    setReasons((current) => ({ ...current, [requestId]: reason }));
  }

  return {
    items,
    filteredItems,
    query,
    setQuery,
    errorMessage,
    actionState,
    copiedId,
    reasons,
    reviewRequest,
    copySummary,
    updateReason,
  };
}
