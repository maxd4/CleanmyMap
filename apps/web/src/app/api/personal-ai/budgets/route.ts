import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuthenticatedAccess } from "@/lib/authz";
import { requireSupabaseClerkRlsClient } from "@/lib/supabase/clerk-rls";
import { getSupabaseAdminClient } from "@/lib/supabase/server";
import { parseRequestJson } from "../declarations/route.shared";

// Vercel no-store justification: personal budgets are private owner data and must never be reused from a shared cache.
const noStore = { "Cache-Control": "private, no-store" };
const schema = z.object({
  monthUtc: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
  metric: z.enum(["TOKENS", "COST"]), currency: z.string().regex(/^[A-Z]{3}$/).nullable(),
  target: z.number().finite().min(0).nullable(), alertEnabled: z.boolean(), alertPercent: z.number().finite().min(1).max(100),
  expectedRevision: z.number().int().min(0),
}).strict().superRefine((value, context) => {
  if ((value.metric === "TOKENS") !== (value.currency === null)) context.addIssue({ code: "custom", message: "Currency and budget metric do not match." });
  if (value.target === null && value.expectedRevision === 0) context.addIssue({ code: "custom", message: "Cannot remove an absent budget." });
  if (value.target !== null && value.target > Number.MAX_SAFE_INTEGER) context.addIssue({ code: "custom", message: "Budget is too large." });
  if (value.metric === "TOKENS" && value.target !== null && !Number.isSafeInteger(value.target)) context.addIssue({ code: "custom", message: "Token budget must be a safe integer." });
});

function projectBudget(row: Record<string, unknown>) {
  const budget = { ...row };
  delete budget.owner_clerk_id;
  return { ...budget, target: row.target === null ? null : Number(row.target), alert_percent: Number(row.alert_percent) };
}

function logStorageFailure(operation: string, step: string, error: unknown) {
  const rawCode = error && typeof error === "object" && "code" in error ? (error as { code?: unknown }).code : null;
  const code = typeof rawCode === "string" && /^[A-Z0-9_]{2,24}$/.test(rawCode) ? rawCode : "UNCLASSIFIED";
  console.error("[personal-ai] storage operation failed", { operation, step, code });
}

export async function GET() {
  const access = await requireAuthenticatedAccess();
  if (!access.ok) return NextResponse.json({ error: "Connexion requise" }, { status: 401, headers: noStore });
  try {
    const client = await requireSupabaseClerkRlsClient();
    const { data, error } = await client.from("personal_ai_monthly_budgets").select("*")
      .eq("owner_clerk_id", access.userId).order("month_utc", { ascending: false }).limit(240);
    if (error) throw error;
    return NextResponse.json({ items: (data ?? []).map((row) => projectBudget(row as Record<string, unknown>)) }, { headers: noStore });
  } catch (error) {
    logStorageFailure("list_budgets", "rls_select", error);
    return NextResponse.json({ error: "Budgets indisponibles" }, { status: 503, headers: noStore });
  }
}

export async function PUT(request: Request) {
  const access = await requireAuthenticatedAccess();
  if (!access.ok) return NextResponse.json({ error: "Connexion requise" }, { status: 401, headers: noStore });
  let input: z.infer<typeof schema>;
  const parsed = await parseRequestJson(request);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: parsed.status, headers: noStore });
  try { input = schema.parse(parsed.value); } catch { return NextResponse.json({ error: "Budget invalide" }, { status: 400, headers: noStore }); }
  try {
    const { data, error } = await getSupabaseAdminClient().rpc("save_personal_ai_budget_for_owner", {
      p_owner_clerk_id: access.userId, p_month_utc: `${input.monthUtc}-01`, p_metric: input.metric,
      p_currency: input.currency, p_target: input.target, p_alert_enabled: input.alertEnabled,
      p_alert_percent: input.alertPercent, p_expected_revision: input.expectedRevision,
    });
    if (error) {
      if (error.code === "40001") return NextResponse.json({ error: "Ce budget a changé dans un autre onglet. Rechargez-le avant de réessayer." }, { status: 409, headers: noStore });
      throw error;
    }
    const item = Array.isArray(data) ? data[0] : data;
    if (input.target === null) {
      return NextResponse.json({ removed: true, item: item ? projectBudget(item as Record<string, unknown>) : null }, { headers: noStore });
    }
    return item ? NextResponse.json({ item: projectBudget(item as Record<string, unknown>) }, { headers: noStore }) : NextResponse.json({ error: "Budget indisponible" }, { status: 503, headers: noStore });
  } catch (error) {
    logStorageFailure("save_budget", "service_role_rpc", error);
    return NextResponse.json({ error: "Enregistrement du budget indisponible" }, { status: 503, headers: noStore });
  }
}
