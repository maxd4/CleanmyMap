import { z } from "zod";
import { CLIMATE_CONTRIBUTION_OFFERS, CONTRIBUTION_REFERENCE_VERSION, CONTRIBUTION_REVIEWED_ON } from "./ai-climate-contributions";
import { ENVIRONMENTAL_CONTRIBUTIONS, ENVIRONMENTAL_CONTRIBUTION_CATALOG_VERSION } from "./environmental-contribution-catalog";
import type { FootprintScope, GoalContribution } from "./ai-environmental-goal-contract";

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(v => {
  const d = new Date(v + "T00:00:00Z");
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === v;
});
const text = z.string().trim().min(1).max(200);
const count = z.number().finite().nonnegative().max(1e9);
const currencies = new Set(Intl.supportedValuesOf("currency"));
export const contributionCurrency = z.string().regex(/^[A-Z]{3}$/).refine(v => currencies.has(v));
export function currencyScale(currency: string) {
  if (!contributionCurrency.safeParse(currency).success) throw Error("Unsupported currency");
  const digits = new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits;
  if (digits === undefined) throw Error("Currency precision unavailable");
  return 10 ** digits;
}
const common = {
  status: z.enum(["planned", "declared", "documented"]),
  date, scope: z.enum(["operational", "partial_lca"]),
  evidence: text.optional(), milestone: text.optional(),
};
const amount = z.number().int().nonnegative().max(100_000_000);
export const contributionInput = z.discriminatedUnion("kind", [
  z.object({ ...common, kind: z.literal("action"), catalogId: text,
    quantity: count.optional(), unit: text.optional(),
    personalHours: count.optional(), collectiveHours: count.optional(), administrativeHours: count.optional(),
    beneficiary: text.optional() }).strict(),
  z.object({ ...common, kind: z.literal("funding"), project: text, offerId: text.nullable(),
    currency: contributionCurrency, committedMinor: amount.nullable(), paidMinor: amount.nullable() }).strict(),
]).superRefine((v, ctx) => {
  if (v.status === "documented" && !v.evidence) ctx.addIssue({ code: "custom", message: "Justificatif requis." });
  if (v.kind === "action") {
    const item = ENVIRONMENTAL_CONTRIBUTIONS.find(x => x.id === v.catalogId && x.category !== "climate-finance");
    if (!item || (v.quantity !== undefined) !== (v.unit !== undefined))
      ctx.addIssue({ code: "custom", message: "Contribution ou unité invalide." });
  } else {
    if (v.paidMinor !== null && v.committedMinor !== null && v.paidMinor > v.committedMinor)
      ctx.addIssue({ code: "custom", message: "Versement supérieur à l’engagement." });
    if (v.status === "planned" && v.paidMinor !== null && v.paidMinor > 0)
      ctx.addIssue({ code: "custom", message: "Un versement doit être déclaré réalisé." });
  }
});
export type ContributionInput = z.infer<typeof contributionInput>;
export function contributionSnapshot(input: ContributionInput) {
  const offer = input.kind === "funding" && input.offerId
    ? CLIMATE_CONTRIBUTION_OFFERS.find(x => x.id === input.offerId && x.id === input.project && x.currency === input.currency)
    : undefined;
  const tariff = offer && offer.perTonne !== null && input.date >= CONTRIBUTION_REVIEWED_ON
    ? { id: offer.id, kind: offer.kind, perTonne: offer.perTonne, currency: offer.currency,
      version: CONTRIBUTION_REFERENCE_VERSION, reviewedOn: CONTRIBUTION_REVIEWED_ON, source: offer.source } : null;
  return { ...input, catalogVersion: ENVIRONMENTAL_CONTRIBUTION_CATALOG_VERSION, tariff };
}
const tariffSchema = z.object({ id: text, kind: z.enum(["AVOIDANCE", "REMOVAL", "PROJECT"]),
  perTonne: z.number().finite().positive(), currency: z.enum(["EUR", "USD"]), version: text,
  reviewedOn: date, source: z.string().url() });
const saved = z.object({ kind: z.enum(["action", "funding"]), status: z.enum(["planned", "declared", "documented", "cancelled", "verified"]),
  date, scope: z.enum(["operational", "partial_lca"]), catalogVersion: text, tariff: tariffSchema.nullable(),
  project: text.optional(), offerId: text.nullable().optional(), currency: contributionCurrency.optional(),
  committedMinor: z.number().int().nonnegative().nullable().optional(), paidMinor: z.number().int().nonnegative().nullable().optional(),
  evidence: text.optional(), evidenceRecorded: z.boolean().optional() }).passthrough();
export const contributionRow = z.object({ id: z.string().uuid(), version: z.number().int().positive(),
  goalId: z.string().uuid().nullable(), goalVersion: z.number().int().positive().nullable(), snapshot: saved });
export type ContributionRow = z.infer<typeof contributionRow>;

/** A paid amount and a compatible historical tariff yield a conventional comparison only. */
export function conventionalFundingKg(row: ContributionRow): number | null {
  const s = row.snapshot, t = s.tariff;
  if (s.kind !== "funding" || !["declared", "documented", "verified"].includes(s.status) ||
    s.paidMinor == null || !t || s.currency !== t.currency || s.project !== t.id || s.offerId !== t.id ||
    s.date < t.reviewedOn || (s.status === "documented" && !s.evidence && !s.evidenceRecorded)) return null;
  return (s.paidMinor / currencyScale(s.currency)) / t.perTonne * 1000;
}
export function allocatedFundingContributions(rows: readonly ContributionRow[], goalId: string, version: number, scope: FootprintScope): GoalContribution[] {
  return rows.filter(r => r.goalId === goalId && r.goalVersion === version && r.snapshot.scope === scope).flatMap(r => {
    const kg = conventionalFundingKg(r), s = r.snapshot;
    if (s.kind !== "funding" || !s.currency || s.paidMinor == null ||
      !["declared", "documented", "verified"].includes(s.status)) return [];
    const base = { sourceId: r.id, allocationId: r.id, revision: String(r.version), origin: "funding" as const, scope, eligible: true };
    return [...(kg === null ? [] : [{ ...base, unit: "kgCO2e" as const, quantity: kg, proof: "conventional_equivalence" as const }]),
      { ...base, unit: `currency:${s.currency}` as const, quantity: s.paidMinor / currencyScale(s.currency), proof: "declared_payment" as const }];
  });
}
