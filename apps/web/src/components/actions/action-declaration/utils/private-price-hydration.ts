import type { PrivatePriceDraft } from "../collection-draft";
import type { FormState } from "../model";

export const loadingPrivatePrice: PrivatePriceDraft = {
  status: "unknown", euros: "", loadState: "loading",
};

function unavailablePrice(loadState: "forbidden" | "error"): PrivatePriceDraft {
  return { status: "unknown", euros: "", loadState };
}

export async function fetchPrivatePrice(
  actionId: string,
  signal: AbortSignal,
): Promise<PrivatePriceDraft> {
  try {
    const response = await fetch(`/api/actions/${encodeURIComponent(actionId)}/collection-price`, {
      cache: "no-store", signal,
    });
    if (response.status === 401 || response.status === 403) return unavailablePrice("forbidden");
    if (!response.ok) return unavailablePrice("error");
    const body: unknown = await response.json();
    if (!body || typeof body !== "object" || !("status" in body) || !("amountCents" in body)) {
      return unavailablePrice("error");
    }
    if ((body.status === "unknown" || body.status === "free") && body.amountCents === null) {
      return { status: body.status, euros: "", loadState: "loaded" };
    }
    if (body.status === "paid" && typeof body.amountCents === "number" &&
        Number.isInteger(body.amountCents) && body.amountCents > 0 && body.amountCents <= 100000000) {
      return { status: "paid", euros: String(body.amountCents / 100), loadState: "loaded" };
    }
    return unavailablePrice("error");
  } catch {
    return unavailablePrice("error");
  }
}

export function mergePrivatePrice(
  form: FormState,
  price: PrivatePriceDraft,
  localPrice = form.collectionDeclaration?.privatePrice,
): FormState {
  const collection = form.collectionDeclaration;
  if (!collection) return form;
  const privatePrice = localPrice?.changed
    ? { ...localPrice, loadState: price.loadState }
    : price;
  return { ...form, collectionDeclaration: { ...collection, privatePrice } };
}
